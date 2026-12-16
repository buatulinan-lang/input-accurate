import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  MessageSquare,
  Pencil,
  ScanBarcode,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { BRANCHES, formatDateTime, formatRp, makeDocId } from '../constants';
import { formatDbError, patchRecord, upsertRecord } from '../dbClient';
import { runSmartLocalDuplicateCheck } from '../smartMatcher';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { RequestDiscussionThread } from './RequestDiscussionThread';
import type {
  CatalogRequest,
  CatalogRequestType,
  InventoryItem,
  ItemCategory,
  ItemInventoryType,
  ItemUnit,
  Supplier,
  UserProfile,
} from '../types';

interface Props {
  user: UserProfile;
  inventory: InventoryItem[];
  suppliers: Supplier[];
  requests: CatalogRequest[];
}

interface AiDuplicateResult {
  hasSimilar: boolean;
  advice: string;
  similarItems: Array<{
    id: string;
    sku: string;
    name: string;
    similarityReason: string;
    branchesWithStock: string[];
  }>;
}

interface CrossBranchMatch {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  category: ItemCategory;
  price: number;
  purchasePrice?: number;
  sellingPrice?: number;
  active: boolean;
  otherBranchCount: number;
  otherTotalStock: number;
  otherBranchDetails: Array<{ branch: string; qty: number }>;
  totalBranchCount: number;
  totalStock: number;
}

interface SupplierSuggestion {
  id: string;
  code: string;
  name: string;
  city: string;
  contactName: string;
  category: string;
  paymentTerms: string;
  active: boolean;
  otherBranches: string[];
  allBranches: string[];
}

const REQUEST_CATEGORIES: ItemCategory[] = [
  'LAPTOP',
  'HANDPHONE',
  'AKSESORIS',
  'CCTV',
  'PARFUM',
  'SCRAP',
  'SEWA',
  'PRINTER',
  'SMARTWATCH',
  'SPAREPART',
  'VOUCHER',
  'PERDANA',
  'PENDAPATAN JASA QC',
];

const ITEM_TYPES: ItemInventoryType[] = ['Persediaan', 'Non Persediaan'];
const ITEM_UNITS: ItemUnit[] = ['UNIT', 'PCS'];

const TYPE_LABELS: Record<CatalogRequestType, string> = {
  ITEM_NEW: 'Request Nama Barang',
  SUPPLIER_NEW: 'Request Pemasok',
  ACTIVATE: 'Aktivasi / Nonaktif Barang',
  RENAME: 'Rename Nama Barang',
};

function formatNumberWithDots(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const stripped = digits.replace(/^0+(?=\d)/, '');
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseFormattedNumber(formatted: string): number {
  const digits = formatted.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

export const CatalogRequestView: React.FC<Props> = ({
  user,
  inventory,
  suppliers,
  requests,
}) => {
  const [reqType, setReqType] = useState<CatalogRequestType>('ITEM_NEW');

  // Request Nama Barang fields
  const [requestBranch, setRequestBranch] = useState<string>(user.branch);
  const [category, setCategory] = useState<ItemCategory>('HANDPHONE');
  const [itemName, setItemName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [itemType, setItemType] = useState<ItemInventoryType>('Persediaan');
  const [unit, setUnit] = useState<ItemUnit>('UNIT');
  const [purchasePriceInput, setPurchasePriceInput] = useState('');
  const [sellingPriceInput, setSellingPriceInput] = useState('');
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Other request type fields
  const [supplierName, setSupplierName] = useState('');
  const [supplierCity, setSupplierCity] = useState('');
  const [contactName, setContactName] = useState('');
  const [supplierCategory, setSupplierCategory] = useState<string>('SPAREPART');
  const [supplierPaymentTerms, setSupplierPaymentTerms] = useState<string>('TOP 14 Hari');
  const [showSupplierSuggestions, setShowSupplierSuggestions] = useState(false);
  const [targetItemId, setTargetItemId] = useState('');
  const [newName, setNewName] = useState('');
  const [targetActive, setTargetActive] = useState(true);
  const [reason, setReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);
  const [aiResult, setAiResult] = useState<AiDuplicateResult | null>(null);

  // Edit, cancel, discussion, and history filter state across all 4 menus
  const formRef = useRef<HTMLFormElement | null>(null);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | CatalogRequestType>('ALL');

  useEffect(() => {
    if (user.branch && !editingRequestId) {
      setRequestBranch(user.branch);
    }
  }, [user.branch, editingRequestId]);

  const branchOptions = useMemo(() => {
    const list: string[] = [...BRANCHES];
    if (user.branch && !list.includes(user.branch)) {
      list.unshift(user.branch);
    }
    return list;
  }, [user.branch]);

  const purchasePriceVal = parseFormattedNumber(purchasePriceInput);
  const sellingPriceVal = parseFormattedNumber(sellingPriceInput);

  // Automatic real-time cross-branch search, ranked with the MOST branches & stock at the top
  const nameToCheck = reqType === 'RENAME' ? newName : itemName;
  const crossBranchMatches = useMemo<CrossBranchMatch[]>(() => {
    const q = nameToCheck.trim().toLowerCase();
    if (q.length < 1 || reqType === 'SUPPLIER_NEW' || reqType === 'ACTIVATE') return [];
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const currentBranchLower = requestBranch.trim().toLowerCase();

    const matched: CrossBranchMatch[] = [];

    for (const item of inventory) {
      if (reqType === 'RENAME' && item.id === targetItemId) continue;
      const haystack = `${item.name} ${item.sku} ${item.barcode || ''} ${item.unitCompat || ''}`.toLowerCase();
      const exactSub = haystack.includes(q);
      const tokenMatches = tokens.filter((t) => haystack.includes(t));
      const fuzzyMatch =
        tokens.length >= 2 && tokenMatches.length >= Math.ceil(tokens.length * 0.6);

      if (!exactSub && !fuzzyMatch) continue;

      const entries = Object.entries(item.stockByBranch || {});
      const allBranchDetails = entries
        .filter(([, qty]) => Number(qty) > 0)
        .map(([br, qty]) => ({ branch: br, qty: Number(qty) }))
        .sort((a, b) => b.qty - a.qty);

      const otherBranchDetails = allBranchDetails.filter(
        (b) => b.branch.trim().toLowerCase() !== currentBranchLower
      );

      const otherTotalStock = otherBranchDetails.reduce((sum, b) => sum + b.qty, 0);
      const totalStock = allBranchDetails.reduce((sum, b) => sum + b.qty, 0);

      matched.push({
        id: item.id,
        name: item.name,
        sku: item.sku,
        barcode: item.barcode,
        category: item.category,
        price: item.price,
        purchasePrice: item.purchasePrice,
        sellingPrice: item.sellingPrice,
        active: item.active,
        otherBranchCount: otherBranchDetails.length,
        otherTotalStock,
        otherBranchDetails,
        totalBranchCount: allBranchDetails.length,
        totalStock,
      });
    }

    // Group duplicates by normalized name if any exist, keeping highest counts aggregated
    const groupedMap = new Map<string, CrossBranchMatch>();
    for (const m of matched) {
      const key = m.name.trim().toUpperCase();
      const prev = groupedMap.get(key);
      if (!prev) {
        groupedMap.set(key, m);
      } else {
        const branchQtyMap = new Map<string, number>();
        for (const b of prev.otherBranchDetails) {
          branchQtyMap.set(b.branch, (branchQtyMap.get(b.branch) ?? 0) + b.qty);
        }
        for (const b of m.otherBranchDetails) {
          branchQtyMap.set(b.branch, (branchQtyMap.get(b.branch) ?? 0) + b.qty);
        }
        const mergedOther = Array.from(branchQtyMap.entries())
          .map(([branch, qty]) => ({ branch, qty }))
          .sort((a, b) => b.qty - a.qty);
        groupedMap.set(key, {
          ...prev,
          otherBranchDetails: mergedOther,
          otherBranchCount: mergedOther.length,
          otherTotalStock: mergedOther.reduce((s, b) => s + b.qty, 0),
          totalBranchCount: Math.max(prev.totalBranchCount, m.totalBranchCount, mergedOther.length),
          totalStock: prev.totalStock + m.totalStock,
        });
      }
    }

    return Array.from(groupedMap.values())
      .sort((a, b) => {
        // 1. Paling banyak muncul di cabang-cabang lain di posisi teratas
        if (b.otherBranchCount !== a.otherBranchCount) {
          return b.otherBranchCount - a.otherBranchCount;
        }
        // 2. Total stok terbanyak di cabang-cabang lain
        if (b.otherTotalStock !== a.otherTotalStock) {
          return b.otherTotalStock - a.otherTotalStock;
        }
        // 3. Total jumlah cabang keseluruhan
        if (b.totalBranchCount !== a.totalBranchCount) {
          return b.totalBranchCount - a.totalBranchCount;
        }
        // 4. Total stok keseluruhan
        if (b.totalStock !== a.totalStock) {
          return b.totalStock - a.totalStock;
        }
        // 5. Prioritaskan awalan kata yang sama
        const aStarts = a.name.toLowerCase().startsWith(q) ? 1 : 0;
        const bStarts = b.name.toLowerCase().startsWith(q) ? 1 : 0;
        if (bStarts !== aStarts) return bStarts - aStarts;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 8);
  }, [nameToCheck, inventory, reqType, targetItemId, requestBranch]);

  const supplierSuggestions = useMemo<SupplierSuggestion[]>(() => {
    if (reqType !== 'SUPPLIER_NEW') return [];
    const q = supplierName.trim().toLowerCase();
    if (q.length < 1) return [];
    const currentBranchLower = user.branch.trim().toLowerCase();

    // Kumpulkan cabang-cabang yang menggunakan tiap pemasok dari stok inventori & riwayat request
    const branchesBySupplier = new Map<string, Set<string>>();
    const addBranchForSupplier = (rawName: string, branchName: string) => {
      const key = rawName.trim().toLowerCase();
      if (!key || !branchName) return;
      let set = branchesBySupplier.get(key);
      if (!set) {
        set = new Set<string>();
        branchesBySupplier.set(key, set);
      }
      set.add(branchName);
    };

    for (const item of inventory) {
      if (!item.supplierName) continue;
      for (const [br, qty] of Object.entries(item.stockByBranch || {})) {
        if (Number(qty) > 0) addBranchForSupplier(item.supplierName, br);
      }
    }
    for (const req of requests) {
      if (req.type === 'SUPPLIER_NEW' && (req.supplierName || req.itemName) && req.branch) {
        addBranchForSupplier(req.supplierName || req.itemName, req.branch);
      }
    }

    const byName = new Map<string, SupplierSuggestion>();

    // 1. Dari master pemasok (suppliers)
    for (const s of suppliers) {
      const key = s.name.trim().toLowerCase();
      if (!key) continue;
      const allBr = Array.from(branchesBySupplier.get(key) ?? []);
      const otherBr = allBr.filter((b) => b.trim().toLowerCase() !== currentBranchLower);
      byName.set(key, {
        id: s.id,
        code: s.code || '',
        name: s.name.trim(),
        city: s.city || '',
        contactName: s.contactName || '',
        category: s.category || 'SPAREPART',
        paymentTerms: s.paymentTerms || 'TOP 14 Hari',
        active: s.active,
        otherBranches: otherBr,
        allBranches: allBr,
      });
    }

    // 2. Dari riwayat pengajuan pemasok di cabang lain (jika belum masuk master)
    for (const req of requests) {
      if (req.type !== 'SUPPLIER_NEW' || req.status === 'CANCELLED') continue;
      const rawName = (req.supplierName || req.itemName || '').trim();
      const key = rawName.toLowerCase();
      if (!key || byName.has(key)) continue;
      const allBr = Array.from(branchesBySupplier.get(key) ?? (req.branch ? [req.branch] : []));
      const otherBr = allBr.filter((b) => b.trim().toLowerCase() !== currentBranchLower);
      byName.set(key, {
        id: `req-${req.id}`,
        code: '',
        name: rawName,
        city: req.supplierCity || '',
        contactName: req.contactName || '',
        category: req.category || 'SPAREPART',
        paymentTerms: req.supplierPaymentTerms || 'TOP 14 Hari',
        active: true,
        otherBranches: otherBr,
        allBranches: allBr,
      });
    }

    // 3. Dari nama pemasok yang tercatat di katalog barang cabang lain
    for (const item of inventory) {
      const rawName = (item.supplierName || '').trim();
      const key = rawName.toLowerCase();
      if (!key || byName.has(key)) continue;
      const allBr = Array.from(branchesBySupplier.get(key) ?? []);
      const otherBr = allBr.filter((b) => b.trim().toLowerCase() !== currentBranchLower);
      byName.set(key, {
        id: `inv-${item.id}`,
        code: '',
        name: rawName,
        city: '',
        contactName: '',
        category: item.category || 'SPAREPART',
        paymentTerms: 'TOP 14 Hari',
        active: true,
        otherBranches: otherBr,
        allBranches: allBr,
      });
    }

    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    return Array.from(byName.values())
      .filter((s) => {
        const hay = `${s.name} ${s.code} ${s.city} ${s.contactName}`.toLowerCase();
        if (hay.includes(q)) return true;
        return tokens.length >= 2 && tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => {
        if (b.otherBranches.length !== a.otherBranches.length) {
          return b.otherBranches.length - a.otherBranches.length;
        }
        if (b.allBranches.length !== a.allBranches.length) {
          return b.allBranches.length - a.allBranches.length;
        }
        const aStarts = a.name.toLowerCase().startsWith(q) ? 1 : 0;
        const bStarts = b.name.toLowerCase().startsWith(q) ? 1 : 0;
        if (bStarts !== aStarts) return bStarts - aStarts;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 8);
  }, [reqType, supplierName, suppliers, inventory, requests, user.branch]);

  function applySuggestedSupplier(s: SupplierSuggestion) {
    setSupplierName(s.name);
    if (s.city) setSupplierCity(s.city);
    if (s.contactName) setContactName(s.contactName);
    if (s.category) setSupplierCategory(s.category);
    if (s.paymentTerms) setSupplierPaymentTerms(s.paymentTerms);
    setShowSupplierSuggestions(false);
    setFeedback({
      ok: true,
      text: `Data pemasok "${s.name}" berhasil diisi otomatis dari data cabang lain. Anda tetap dapat menyesuaikan isian sebelum diajukan.`,
    });
  }

  function runLocalSmartCheck() {
    if (nameToCheck.trim().length < 2) return;
    const localRes = runSmartLocalDuplicateCheck(
      nameToCheck.trim(),
      inventory,
      reqType === 'RENAME' ? targetItemId : undefined
    );
    setAiResult(localRes);
  }

  function applySuggestedItem(match: CrossBranchMatch) {
    if (reqType === 'RENAME') {
      setNewName(match.name);
      return;
    }
    setItemName(match.name);
    if (REQUEST_CATEGORIES.includes(match.category)) {
      setCategory(match.category);
    }
    if (match.barcode && !barcode.trim()) {
      setBarcode(match.barcode);
    }
    if (match.purchasePrice && !purchasePriceInput) {
      setPurchasePriceInput(formatNumberWithDots(String(match.purchasePrice)));
    }
    const suggestedSell = match.sellingPrice || match.price;
    if (suggestedSell && !sellingPriceInput) {
      setSellingPriceInput(formatNumberWithDots(String(suggestedSell)));
    }
    setShowNameSuggestions(false);
  }

  function resetFormFields() {
    setEditingRequestId(null);
    setRequestBranch(user.branch);
    setItemName('');
    setBarcode('');
    setItemType('Persediaan');
    setUnit('UNIT');
    setPurchasePriceInput('');
    setSellingPriceInput('');
    setSupplierName('');
    setSupplierCity('');
    setContactName('');
    setSupplierCategory('SPAREPART');
    setSupplierPaymentTerms('TOP 14 Hari');
    setShowSupplierSuggestions(false);
    setTargetItemId('');
    setNewName('');
    setTargetActive(true);
    setReason('');
    setAiResult(null);
    setShowNameSuggestions(false);
  }

  function startEditRequest(req: CatalogRequest) {
    if (req.status !== 'PENDING_SL') return;
    setFeedback(null);
    setAiResult(null);
    setShowNameSuggestions(false);
    setShowSupplierSuggestions(false);
    setEditingRequestId(req.id);
    setReqType(req.type);
    setRequestBranch(req.branch || user.branch);
    if (REQUEST_CATEGORIES.includes(req.category as ItemCategory)) {
      setCategory(req.category as ItemCategory);
    }
    if (req.type === 'ITEM_NEW') {
      setItemName(req.itemName || '');
      setBarcode(req.barcode || '');
      setItemType(req.itemType || 'Persediaan');
      setUnit(req.unit || 'UNIT');
      setPurchasePriceInput(
        req.purchasePrice ? formatNumberWithDots(String(req.purchasePrice)) : ''
      );
      const sell = req.sellingPrice ?? req.price;
      setSellingPriceInput(sell ? formatNumberWithDots(String(sell)) : '');
    } else if (req.type === 'SUPPLIER_NEW') {
      setSupplierName(req.supplierName || req.itemName || '');
      setSupplierCity(req.supplierCity || '');
      setContactName(req.contactName || '');
      setSupplierCategory(req.category || 'SPAREPART');
      setSupplierPaymentTerms(req.supplierPaymentTerms || 'TOP 14 Hari');
    } else if (req.type === 'ACTIVATE' || req.type === 'RENAME') {
      setTargetItemId(req.targetItemId || '');
      setTargetActive(req.targetActive);
      setNewName(req.newName || '');
    }
    setReason(req.reason || '');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleCancelRequest(req: CatalogRequest) {
    if (req.status !== 'PENDING_SL') return;
    setCancellingId(req.id);
    setFeedback(null);
    try {
      await patchRecord('catalogRequests', req.id, {
        status: 'CANCELLED',
        cancelledByName: user.displayName,
        cancelledAtIso: new Date().toISOString(),
      });
      if (editingRequestId === req.id) {
        resetFormFields();
      }
      setConfirmCancelId(null);
      setFeedback({
        ok: true,
        text: `Pengajuan "${req.itemName}" berhasil dibatalkan.`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal membatalkan pengajuan.') });
    } finally {
      setCancellingId(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const editingTarget = editingRequestId
      ? requests.find((r) => r.id === editingRequestId)
      : null;
    if (editingRequestId && editingTarget && editingTarget.status !== 'PENDING_SL') {
      setFeedback({
        text: 'Pengajuan ini sudah diproses oleh Store Leader sehingga tidak dapat diubah lagi.',
      });
      resetFormFields();
      return;
    }

    const selectedItem = inventory.find((i) => i.id === targetItemId);
    const computedItemName =
      reqType === 'SUPPLIER_NEW'
        ? supplierName.trim()
        : reqType === 'ACTIVATE' || reqType === 'RENAME'
        ? selectedItem?.name || ''
        : itemName.trim().toUpperCase();

    if (computedItemName.length < 2) {
      setFeedback({ text: 'Nama barang / pemasok wajib diisi minimal 2 karakter.' });
      return;
    }
    if (reqType === 'RENAME' && newName.trim().length < 2) {
      setFeedback({ text: 'Nama barang baru untuk rename wajib diisi.' });
      return;
    }
    if (reqType !== 'ITEM_NEW' && reason.trim().length < 2) {
      setFeedback({ text: 'Alasan pengajuan wajib diisi.' });
      return;
    }
    if (reqType === 'ITEM_NEW' && purchasePriceVal <= 0 && sellingPriceVal <= 0) {
      setFeedback({ text: 'Isi minimal Harga Beli atau Harga Jual barang.' });
      return;
    }

    setSubmitting(true);
    const cleanBarcode = barcode.trim().slice(0, 64);
    const cleanSku =
      reqType === 'ITEM_NEW'
        ? (cleanBarcode || editingTarget?.sku || `ITM-${Date.now().toString().slice(-5)}`)
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '-')
        : selectedItem?.sku || '';

    const finalReason =
      reason.trim() ||
      (reqType === 'ITEM_NEW'
        ? `Pengajuan barang baru (${category} · ${itemType} · ${unit})`
        : '');

    const payload = {
      type: reqType,
      itemName: computedItemName.slice(0, 120),
      targetItemId: selectedItem?.id || '',
      newName: reqType === 'RENAME' ? newName.trim().toUpperCase().slice(0, 120) : '',
      sku: cleanSku.slice(0, 40),
      barcode: reqType === 'ITEM_NEW' ? cleanBarcode : '',
      category:
        reqType === 'SUPPLIER_NEW'
          ? supplierCategory.trim().slice(0, 60) || 'SPAREPART'
          : selectedItem?.category || category,
      itemType: reqType === 'ITEM_NEW' ? itemType : undefined,
      unit: reqType === 'ITEM_NEW' ? unit : undefined,
      brand: '',
      supplierName: reqType === 'SUPPLIER_NEW' ? supplierName.trim().slice(0, 100) : '',
      supplierCity: reqType === 'SUPPLIER_NEW' ? supplierCity.trim().slice(0, 60) : '',
      contactName: reqType === 'SUPPLIER_NEW' ? contactName.trim().slice(0, 80) : '',
      supplierPaymentTerms:
        reqType === 'SUPPLIER_NEW' ? supplierPaymentTerms.trim().slice(0, 40) : '',
      price: reqType === 'ITEM_NEW' ? sellingPriceVal || purchasePriceVal : 0,
      purchasePrice: reqType === 'ITEM_NEW' ? purchasePriceVal : 0,
      sellingPrice: reqType === 'ITEM_NEW' ? sellingPriceVal : 0,
      targetActive: reqType === 'ACTIVATE' ? targetActive : true,
      reason: finalReason.slice(0, 300),
      branch: reqType === 'ITEM_NEW' ? requestBranch || user.branch : user.branch,
    };

    try {
      if (editingRequestId) {
        await patchRecord('catalogRequests', editingRequestId, payload);
        resetFormFields();
        setFeedback({
          ok: true,
          text: `Perubahan pada pengajuan "${computedItemName}" berhasil disimpan dan langsung diperbarui di antrean Store Leader.`,
        });
      } else {
        const id = makeDocId('req');
        await upsertRecord('catalogRequests', id, {
          ...payload,
          status: 'PENDING_SL',
          requestedByUid: user.uid,
          requestedByName: user.displayName,
          reviewedByUid: '',
          reviewedByName: '',
          reviewNote: '',
          messages: [],
        });
        resetFormFields();
        setFeedback({
          ok: true,
          text: `${TYPE_LABELS[reqType]} berhasil diajukan dan masuk antrean approval Store Leader.`,
        });
      }
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menyimpan pengajuan request ke Supabase.') });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Master Katalog &amp; Pemasok · Approval Store Leader
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Aplikasi Request Barang, Aktivasi, Rename &amp; Pemasok
        </h1>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-xl">
        {(Object.keys(TYPE_LABELS) as CatalogRequestType[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              if (editingRequestId && key !== reqType) {
                resetFormFields();
              }
              setReqType(key);
              setFeedback(null);
              setAiResult(null);
              setShowNameSuggestions(false);
              setShowSupplierSuggestions(false);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              reqType === key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {TYPE_LABELS[key]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form */}
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              {editingRequestId ? `Ubah ${TYPE_LABELS[reqType]}` : TYPE_LABELS[reqType]}
            </h2>
            {editingRequestId && (
              <button
                type="button"
                onClick={() => {
                  resetFormFields();
                  setFeedback(null);
                }}
                className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                Batal Ubah
              </button>
            )}
          </div>

          {editingRequestId && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Anda sedang mengubah pengajuan yang masih menunggu persetujuan Store Leader. Perubahan akan langsung tersinkron saat disimpan.
            </div>
          )}

          {reqType === 'ITEM_NEW' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* 1. Cabang (Default sesuai user yang request) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Cabang
                </label>
                <select
                  aria-label="Cabang pengajuan"
                  value={requestBranch}
                  onChange={(e) => setRequestBranch(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
                >
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Default sesuai cabang akun Anda ({user.branch}).
                </p>
              </div>

              {/* 2. Kategori (12 pilihan dropdown) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kategori
                </label>
                <select
                  aria-label="Kategori barang"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ItemCategory)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
                >
                  {REQUEST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Nama Barang + live cross-branch autocomplete (terbanyak di atas) */}
              <div className="sm:col-span-2 relative">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Barang
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={itemName}
                      onFocus={() => setShowNameSuggestions(true)}
                      onChange={(e) => {
                        setItemName(e.target.value);
                        setShowNameSuggestions(true);
                      }}
                      placeholder="Ketik nama barang… (otomatis tampilkan nama di cabang lain)"
                      required
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={runLocalSmartCheck}
                    disabled={itemName.trim().length < 2}
                    className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Cek Mirip
                  </button>
                </div>

                {/* Live Ranked Dropdown: Nama Barang di Cabang Lain (Terbanyak di Posisi Teratas) */}
                {showNameSuggestions && itemName.trim().length >= 1 && crossBranchMatches.length > 0 && (
                  <div className="mt-1.5 border border-slate-300 rounded-xl bg-white shadow-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                      <span>
                        Nama barang yang sudah ada di cabang lain (terbanyak di atas)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowNameSuggestions(false)}
                        className="text-slate-500 hover:text-slate-900"
                      >
                        Tutup
                      </button>
                    </div>
                    <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {crossBranchMatches.map((m, idx) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => applySuggestedItem(m)}
                          className="w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {idx + 1}. {m.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {m.category} · <span className="font-mono">{m.sku}</span>
                              {m.otherBranchDetails.length > 0
                                ? ` · ${m.otherBranchDetails
                                    .slice(0, 4)
                                    .map((b) => `${b.branch} (${b.qty})`)
                                    .join(', ')}${m.otherBranchDetails.length > 4 ? '…' : ''}`
                                : ' · Terdaftar di master (stok cabang lain 0)'}
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono tabular-nums">
                            <div className="text-xs font-bold text-slate-900">
                              {m.otherBranchCount > 0
                                ? `${m.otherBranchCount} cabang lain`
                                : `${m.totalBranchCount} cabang`}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Stok {m.otherBranchCount > 0 ? m.otherTotalStock : m.totalStock}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. BARCODE + tombol Scan kamera HP */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  BARCODE
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Ketik nomor barcode atau klik Scan kamera…"
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ScanBarcode className="w-4 h-4 shrink-0" />
                    <span>Scan Kamera</span>
                  </button>
                </div>
              </div>

              {/* 5. TIPE BARANG (Persediaan / Non Persediaan) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  TIPE BARANG
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg border border-slate-300 bg-slate-50">
                  {ITEM_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setItemType(t)}
                      className={`h-8 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        itemType === t
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* 6. SATUAN (UNIT / PCS) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  SATUAN
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg border border-slate-300 bg-slate-50">
                  {ITEM_UNITS.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setUnit(u)}
                      className={`h-8 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        unit === u
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              {/* 7. Harga Beli (Rp) dengan pemisah titik per 3 digit */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Harga Beli (Rp)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-500 pointer-events-none">
                    Rp
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={purchasePriceInput}
                    onChange={(e) => setPurchasePriceInput(formatNumberWithDots(e.target.value))}
                    placeholder="0"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-2 focus:outline-slate-900"
                  />
                </div>
              </div>

              {/* 8. Harga Jual (Rp) dengan pemisah titik per 3 digit */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Harga Jual (Rp)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-500 pointer-events-none">
                    Rp
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={sellingPriceInput}
                    onChange={(e) => setSellingPriceInput(formatNumberWithDots(e.target.value))}
                    placeholder="0"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-2 focus:outline-slate-900"
                  />
                </div>
              </div>

              {purchasePriceVal > 0 && sellingPriceVal > 0 && (
                <div className="sm:col-span-2 text-xs text-slate-600 font-mono tabular-nums">
                  Selisih / Margin:{' '}
                  <span
                    className={
                      sellingPriceVal >= purchasePriceVal
                        ? 'font-semibold text-emerald-700'
                        : 'font-semibold text-red-700'
                    }
                  >
                    {formatRp(sellingPriceVal - purchasePriceVal)} (
                    {Math.round(((sellingPriceVal - purchasePriceVal) / purchasePriceVal) * 100)}%)
                  </span>
                </div>
              )}
            </div>
          )}

          {reqType === 'SUPPLIER_NEW' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 relative">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Pemasok / Vendor Baru
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={supplierName}
                    onFocus={() => setShowSupplierSuggestions(true)}
                    onChange={(e) => {
                      setSupplierName(e.target.value);
                      setShowSupplierSuggestions(true);
                    }}
                    placeholder="Ketik nama pemasok… (tampilkan saran pemasok cabang lain)"
                    required
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                  />
                </div>

                {/* Live Supplier Suggestion Dropdown (Auto-fill on Select) */}
                {showSupplierSuggestions &&
                  supplierName.trim().length >= 1 &&
                  supplierSuggestions.length > 0 && (
                    <div className="mt-1.5 border border-slate-300 rounded-xl bg-white shadow-lg overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                        <span>
                          Pemasok di cabang lain — klik untuk isi otomatis seluruh kolom
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowSupplierSuggestions(false)}
                          className="text-slate-500 hover:text-slate-900"
                        >
                          Tutup
                        </button>
                      </div>
                      <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                        {supplierSuggestions.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => applySuggestedSupplier(s)}
                            className="w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {s.name}
                                {s.code ? (
                                  <span className="font-mono text-slate-500 ml-1.5">
                                    ({s.code})
                                  </span>
                                ) : null}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {s.city || 'Kota belum diisi'} · PIC: {s.contactName || '—'} ·{' '}
                                {s.category} · {s.paymentTerms}
                              </div>
                              {s.otherBranches.length > 0 && (
                                <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                                  Dipakai di cabang lain: {s.otherBranches.join(', ')}
                                </div>
                              )}
                            </div>
                            <span className="text-[11px] font-semibold text-slate-900 underline whitespace-nowrap shrink-0 mt-0.5">
                              Isi Otomatis
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kota</label>
                <input
                  type="text"
                  value={supplierCity}
                  onChange={(e) => setSupplierCity(e.target.value)}
                  placeholder="Jakarta / Surabaya / Bandung"
                  required
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  PIC / Kontak Sales
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nama PIC & No. WA"
                  required
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kategori Pemasok
                </label>
                <select
                  aria-label="Kategori pemasok"
                  value={supplierCategory}
                  onChange={(e) => setSupplierCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
                >
                  {REQUEST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  {!REQUEST_CATEGORIES.includes(supplierCategory as ItemCategory) &&
                    supplierCategory && (
                      <option value={supplierCategory}>{supplierCategory}</option>
                    )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Termin Pembayaran
                </label>
                <input
                  type="text"
                  list="supplier-terms-suggestions"
                  value={supplierPaymentTerms}
                  onChange={(e) => setSupplierPaymentTerms(e.target.value)}
                  placeholder="Cash / TOP 7 Hari / TOP 14 Hari"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                />
                <datalist id="supplier-terms-suggestions">
                  <option value="Cash / COD" />
                  <option value="TOP 7 Hari" />
                  <option value="TOP 14 Hari" />
                  <option value="TOP 30 Hari" />
                </datalist>
              </div>
            </div>
          )}

          {(reqType === 'ACTIVATE' || reqType === 'RENAME') && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pilih Barang Eksisting
                </label>
                <select
                  value={targetItemId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTargetItemId(id);
                    const found = inventory.find((i) => i.id === id);
                    if (found) setTargetActive(!found.active);
                  }}
                  required
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
                >
                  <option value="">Pilih barang dari katalog…</option>
                  {inventory.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.sku} — {i.name} ({i.active ? 'Aktif' : 'Nonaktif'})
                    </option>
                  ))}
                </select>
              </div>

              {reqType === 'ACTIVATE' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Status Target Setelah Disetujui
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTargetActive(true)}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg border ${
                        targetActive
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Aktifkan Barang
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetActive(false)}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg border ${
                        !targetActive
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Nonaktifkan Barang
                    </button>
                  </div>
                </div>
              )}

              {reqType === 'RENAME' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Usulan Nama Barang Baru
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Masukkan nama standar baru…"
                      required
                      className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                    />
                    <button
                      type="button"
                      onClick={runLocalSmartCheck}
                      disabled={newName.trim().length < 2}
                      className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Cek Mirip
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan untuk Store Leader {reqType === 'ITEM_NEW' ? '(Opsional)' : ''}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              required={reqType !== 'ITEM_NEW'}
              placeholder={
                reqType === 'ITEM_NEW'
                  ? 'Tambahkan catatan opsional untuk Store Leader…'
                  : 'Jelaskan kebutuhan operasional cabang, referensi harga, atau perbaikan nama…'
              }
              className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
            />
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-lg text-sm flex items-start gap-2 border ${
                feedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {submitting
                ? 'Menyimpan…'
                : editingRequestId
                ? 'Simpan Perubahan Pengajuan'
                : 'Ajukan ke Store Leader'}
            </button>
            {editingRequestId && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  resetFormFields();
                  setFeedback(null);
                }}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Batal Ubah
              </button>
            )}
          </div>
        </form>

        {/* Cross-Branch Ranked Reference Panel */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {reqType === 'SUPPLIER_NEW'
                ? 'Pemasok Terdaftar di Cabang Lain'
                : 'Barang Serupa di Cabang Lain (Urutan Terbanyak)'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {reqType === 'SUPPLIER_NEW'
                ? 'Ketik nama pemasok untuk melihat pemasok yang sudah ada di cabang lain. Klik "Isi Otomatis" untuk langsung menyalin Kota, PIC, Kategori, dan Termin.'
                : 'Saat Anda mengetik Nama Barang, daftar barang yang sudah ada di cabang-cabang lain langsung tampil dengan jumlah cabang terbanyak di posisi teratas.'}
            </p>
          </div>

          {reqType === 'SUPPLIER_NEW' ? (
            supplierSuggestions.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-amber-800">
                  Ditemukan {supplierSuggestions.length} pemasok yang cocok di cabang lain:
                </p>
                <div className="divide-y divide-slate-200 border border-amber-200 bg-amber-50/60 rounded-lg">
                  {supplierSuggestions.map((s) => (
                    <div key={s.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-slate-900">
                          {s.name}
                          {s.code ? (
                            <span className="font-mono text-slate-500 ml-1">({s.code})</span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => applySuggestedSupplier(s)}
                          className="text-[11px] font-semibold text-slate-900 underline hover:text-slate-700 whitespace-nowrap shrink-0"
                        >
                          Isi Otomatis
                        </button>
                      </div>
                      <div className="text-slate-600">
                        {s.city || 'Kota —'} · PIC: {s.contactName || '—'} · {s.category} ·{' '}
                        {s.paymentTerms}
                      </div>
                      {s.otherBranches.length > 0 && (
                        <div className="text-slate-700">
                          Cabang lain: <strong>{s.otherBranches.join(', ')}</strong>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-4 border-t border-slate-200">
                {supplierName.trim().length >= 1
                  ? 'Belum ada pemasok dengan nama tersebut di cabang lain. Lanjutkan mengisi data pemasok baru.'
                  : 'Ketik nama pemasok untuk mencari data pemasok dari cabang-cabang lain secara otomatis.'}
              </p>
            )
          ) : crossBranchMatches.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-amber-800">
                Ditemukan {crossBranchMatches.length} nama barang (diurutkan dari cabang lain terbanyak):
              </p>
              <div className="divide-y divide-slate-200 border border-amber-200 bg-amber-50/50 rounded-lg">
                {crossBranchMatches.map((m, idx) => (
                  <div key={m.id} className="p-3 text-xs space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-900">
                        {idx + 1}. {m.name}
                      </div>
                      {(reqType === 'ITEM_NEW' || reqType === 'RENAME') && (
                        <button
                          type="button"
                          onClick={() => applySuggestedItem(m)}
                          className="text-[11px] font-semibold text-slate-900 underline hover:text-slate-700 whitespace-nowrap shrink-0"
                        >
                          Pakai Nama Ini
                        </button>
                      )}
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums">
                      {m.category} · {m.sku} · {formatRp(m.sellingPrice || m.price)} ·{' '}
                      {m.active ? 'Aktif' : 'Nonaktif'}
                    </div>
                    <div className="text-slate-700">
                      <strong className="font-mono tabular-nums">
                        {m.otherBranchCount} cabang lain
                      </strong>
                      {m.otherBranchDetails.length > 0
                        ? ` (total ${m.otherTotalStock}): ${m.otherBranchDetails
                            .map((b) => `${b.branch} (${b.qty})`)
                            .join(', ')}`
                        : ' (belum ada stok di cabang lain)'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-4 border-t border-slate-200">
              {nameToCheck.trim().length >= 1
                ? 'Belum ditemukan nama barang yang cocok di cabang lain. Anda bisa klik "Cek Mirip" untuk memeriksa singkatan/typo.'
                : 'Ketik Nama Barang untuk langsung melihat nama barang yang sudah ada di cabang-cabang lain.'}
            </p>
          )}

          {aiResult && (
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <p className="text-xs font-semibold text-slate-900">
                Analisis Pencocokan Cerdas Katalog
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">{aiResult.advice}</p>
              {aiResult.similarItems.length > 0 && (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {aiResult.similarItems.map((si) => (
                    <div key={si.id} className="p-2.5 text-xs">
                      <div className="font-semibold text-slate-900">
                        {si.name} <span className="font-mono text-slate-500">({si.sku})</span>
                      </div>
                      <div className="text-slate-600 mt-0.5">{si.similarityReason}</div>
                      {si.branchesWithStock.length > 0 && (
                        <div className="text-slate-500 mt-0.5">
                          Cabang berstok: {si.branchesWithStock.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Request History (Covers ALL 4 Request Menus: ITEM_NEW, SUPPLIER_NEW, ACTIVATE, RENAME) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Riwayat Pengajuan Request (Semua 4 Menu)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Selama belum disetujui Store Leader, Anda dapat <strong>Ubah</strong>,{' '}
              <strong>Batalkan</strong>, atau membuka kolom <strong>Diskusi</strong> di semua jenis pengajuan (Barang Baru, Pemasok, Aktivasi, maupun Rename).
            </p>
          </div>
          <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['ALL', `Semua (${requests.length})`],
                ['ITEM_NEW', `Barang (${requests.filter((x) => x.type === 'ITEM_NEW').length})`],
                ['SUPPLIER_NEW', `Pemasok (${requests.filter((x) => x.type === 'SUPPLIER_NEW').length})`],
                ['ACTIVATE', `Aktivasi (${requests.filter((x) => x.type === 'ACTIVATE').length})`],
                ['RENAME', `Rename (${requests.filter((x) => x.type === 'RENAME').length})`],
              ] as const
            ).map(([fk, flabel]) => (
              <button
                key={fk}
                type="button"
                onClick={() => setHistoryFilter(fk)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                  historyFilter === fk
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {flabel}
              </button>
            ))}
          </div>
        </div>
        {requests.filter((r) => historyFilter === 'ALL' || r.type === historyFilter).length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada pengajuan pada kategori ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Jenis &amp; Detail Pengajuan</th>
                  <th className="py-3 px-4">Cabang &amp; Pemohon</th>
                  <th className="py-3 px-4 text-right">Harga / Info Tambahan</th>
                  <th className="py-3 px-4">Status Approval SL</th>
                  <th className="py-3 px-4 text-right">Aksi &amp; Diskusi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {requests
                  .filter((r) => historyFilter === 'ALL' || r.type === historyFilter)
                  .map((r) => {
                  const isPending = r.status === 'PENDING_SL';
                  const canManage =
                    isPending &&
                    (r.requestedByUid === user.uid || user.role === 'SUPERADMIN');
                  const msgCount = Array.isArray(r.messages) ? r.messages.length : 0;
                  const isChatOpen = openChatId === r.id;
                  const isEditingThis = editingRequestId === r.id;
                  const isCancelling = cancellingId === r.id;

                  return (
                    <React.Fragment key={r.id}>
                      <tr className={isEditingThis ? 'bg-amber-50/50' : ''}>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {r.itemName}
                            {r.type === 'RENAME' && r.newName ? ` → ${r.newName}` : ''}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {TYPE_LABELS[r.type]}
                            {r.type === 'ITEM_NEW' && (
                              <>
                                {r.category ? ` · ${r.category}` : ''}
                                {r.itemType ? ` · ${r.itemType}` : ''}
                                {r.unit ? ` · ${r.unit}` : ''}
                                {r.barcode
                                  ? ` · Barcode: ${r.barcode}`
                                  : r.sku
                                  ? ` · ${r.sku}`
                                  : ''}
                              </>
                            )}
                            {r.type === 'SUPPLIER_NEW' && (
                              <>
                                {r.supplierCity ? ` · ${r.supplierCity}` : ''}
                                {r.contactName ? ` · PIC ${r.contactName}` : ''}
                                {r.category ? ` · ${r.category}` : ''}
                                {r.supplierPaymentTerms ? ` · ${r.supplierPaymentTerms}` : ''}
                              </>
                            )}
                            {r.type === 'ACTIVATE' && (
                              <>
                                {' · '}
                                Target: {r.targetActive ? 'Aktifkan Barang' : 'Nonaktifkan Barang'}
                                {r.sku ? ` · ${r.sku}` : ''}
                              </>
                            )}
                            {r.type === 'RENAME' && r.sku ? ` · ${r.sku}` : ''}
                          </div>
                          {r.reason && (
                            <div className="text-xs text-slate-500 mt-0.5">{r.reason}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div className="font-medium text-slate-900">{r.branch}</div>
                          <div>
                            {r.requestedByName} · {formatDateTime(r.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right text-xs font-mono tabular-nums whitespace-nowrap">
                          {r.type === 'ITEM_NEW' ? (
                            <div>
                              <div className="text-slate-600">
                                Beli: {formatRp(r.purchasePrice || 0)}
                              </div>
                              <div className="font-semibold text-slate-900">
                                Jual: {formatRp(r.sellingPrice || r.price || 0)}
                              </div>
                            </div>
                          ) : r.type === 'SUPPLIER_NEW' ? (
                            <span className="font-sans text-slate-600">
                              {r.supplierPaymentTerms || 'TOP 14 Hari'}
                            </span>
                          ) : r.type === 'ACTIVATE' ? (
                            <span className="font-sans font-semibold text-slate-700">
                              {r.targetActive ? 'Aktifkan' : 'Nonaktifkan'}
                            </span>
                          ) : (
                            <span className="font-sans text-slate-600">Ubah Nama</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={
                              r.status === 'APPROVED'
                                ? 'text-emerald-700 font-semibold'
                                : r.status === 'REJECTED'
                                ? 'text-red-700 font-semibold'
                                : r.status === 'CANCELLED'
                                ? 'text-slate-500 font-semibold'
                                : 'text-amber-700 font-semibold'
                            }
                          >
                            {r.status === 'APPROVED'
                              ? 'Disetujui SL'
                              : r.status === 'REJECTED'
                              ? 'Ditolak SL'
                              : r.status === 'CANCELLED'
                              ? 'Dibatalkan'
                              : 'Menunggu SL'}
                          </span>
                          {r.status === 'CANCELLED' && r.cancelledByName && (
                            <div className="text-slate-500 mt-0.5">
                              oleh {r.cancelledByName}
                            </div>
                          )}
                          {r.reviewedByName && (
                            <div className="text-slate-500 mt-0.5">
                              oleh {r.reviewedByName}
                              {r.reviewNote ? ` · ${r.reviewNote}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setOpenChatId(isChatOpen ? null : r.id)}
                              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                                isChatOpen
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : msgCount > 0
                                  ? 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-200'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Diskusi{msgCount > 0 ? ` (${msgCount})` : ''}
                              </span>
                            </button>

                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  disabled={isCancelling}
                                  onClick={() => startEditRequest(r)}
                                  className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                                >
                                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                                  <span>Ubah</span>
                                </button>

                                {confirmCancelId === r.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={isCancelling}
                                      onClick={() => handleCancelRequest(r)}
                                      className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      {isCancelling ? 'Membatalkan…' : 'Ya, Batalkan'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isCancelling}
                                      onClick={() => setConfirmCancelId(null)}
                                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 whitespace-nowrap"
                                    >
                                      Tidak
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isCancelling}
                                    onClick={() => setConfirmCancelId(r.id)}
                                    className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                                  >
                                    <Ban className="w-3.5 h-3.5 shrink-0" />
                                    <span>Batalkan</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isChatOpen && (
                        <tr>
                          <td colSpan={5} className="px-4 py-3 bg-white">
                            <RequestDiscussionThread
                              request={r}
                              currentUser={user}
                              placeholder="Tulis pesan untuk Store Leader mengenai pengajuan ini…"
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setBarcode(code);
          setFeedback({
            ok: true,
            text: `Barcode berhasil dipindai: ${code}`,
          });
        }}
      />
    </div>
  );
};
