import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, MapPin, ShoppingCart, Sparkles, Truck } from 'lucide-react';
import { BRANCHES, formatDateTime, formatRp, makeDocId } from '../constants';
import { formatDbError, patchRecord, upsertRecord } from '../dbClient';
import { runSmartLocalStockSearch } from '../smartMatcher';
import type { BranchName, InventoryItem, PurchaseOrder, Supplier, UserProfile } from '../types';

interface Props {
  user: UserProfile;
  inventory: InventoryItem[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
}

interface BranchStockOption {
  itemId: string;
  sku: string;
  itemName: string;
  branch: string;
  availableStock: number;
  distanceKm: number;
  unitPrice: number;
  supplierName: string;
  matchNote: string;
}

interface AiStockSearchResponse {
  recommendation: 'TRANSFER_BRANCH' | 'PO_SUPPLIER';
  summary: string;
  matchedItemId: string;
  matchedSku: string;
  matchedName: string;
  recommendedBranch: string;
  branchOptions: BranchStockOption[];
}

export const PurchaseOrderView: React.FC<Props> = ({
  user,
  inventory,
  suppliers,
  purchaseOrders,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [targetBranch, setTargetBranch] = useState<BranchName>(user.branch);
  const [itemQuery, setItemQuery] = useState('');
  const [qty, setQty] = useState('2');
  const [unitPrice, setUnitPrice] = useState('0');
  const [supplierName, setSupplierName] = useState(suppliers[0]?.name || '');
  const [notes, setNotes] = useState('');

  const [searching, setSearching] = useState(false);
  const [searchEngineMode, setSearchEngineMode] = useState<'AI' | 'LOCAL'>('AI');
  const [aiResult, setAiResult] = useState<AiStockSearchResponse | null>(null);
  const [selectedTransfer, setSelectedTransfer] = useState<BranchStockOption | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);

  function applySearchResult(result: AiStockSearchResponse, mode: 'AI' | 'LOCAL') {
    result.branchOptions.sort((a, b) => a.distanceKm - b.distanceKm);
    setSearchEngineMode(mode);
    setAiResult(result);
    const matchedItem = inventory.find((i) => i.id === result.matchedItemId);
    if (matchedItem) {
      setUnitPrice(String(matchedItem.price));
      if (matchedItem.supplierName) setSupplierName(matchedItem.supplierName);
    }
    if (result.branchOptions.length === 0) {
      // Automatically move to Step 3 PO supplier when no stock exists anywhere
      setStep(3);
    }
  }

  async function runStep2AiSearch(e: React.FormEvent) {
    e.preventDefault();
    if (itemQuery.trim().length < 2) return;
    setSearching(true);
    setFeedback(null);
    setSelectedTransfer(null);
    setStep(2);

    try {
      const res = await fetch('/api/ai/stock-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: itemQuery.trim(),
          qtyNeeded: Math.max(1, Number(qty) || 1),
          targetBranch,
          inventory: inventory.map((i) => ({
            id: i.id,
            sku: i.sku,
            name: i.name,
            category: i.category,
            price: i.price,
            supplierName: i.supplierName,
            active: i.active,
            stockByBranch: i.stockByBranch,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.branchOptions)) {
        throw new Error(data.error || 'Server AI tidak tersedia.');
      }
      applySearchResult(data as AiStockSearchResponse, 'AI');
    } catch {
      // Seamless automatic fallback to smart synonym + Haversine nearest-branch matcher
      const fallback = runSmartLocalStockSearch(itemQuery.trim(), targetBranch, inventory);
      applySearchResult(fallback, 'LOCAL');
    } finally {
      setSearching(false);
    }
  }

  async function confirmBranchTransfer(opt: BranchStockOption) {
    setSaving(true);
    setFeedback(null);
    const id = makeDocId('trf');
    const poNumber = `TRF-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const parsedQty = Math.max(1, Math.min(opt.availableStock, Math.round(Number(qty) || 1)));
    const totalAmount = parsedQty * opt.unitPrice;

    try {
      await upsertRecord('purchaseOrders', id, {
        poNumber,
        orderType: 'TRANSFER_BRANCH',
        itemId: opt.itemId,
        sku: opt.sku,
        itemName: opt.itemName.slice(0, 120),
        qty: parsedQty,
        unitPrice: opt.unitPrice,
        totalAmount,
        targetBranch,
        sourceBranch: opt.branch,
        supplierName: `Transfer Cabang ${opt.branch}`,
        aiSummary: (aiResult?.summary || `Transfer dari cabang terdekat ${opt.branch} (${opt.distanceKm} km).`).slice(0, 500),
        notes: notes.trim().slice(0, 300),
        status: 'APPROVED_SL',
        receiptNo: '',
        invoiceNo: '',
        receivedQty: 0,
        receivedByName: '',
        createdByUid: user.uid,
        createdByName: user.displayName,
        reviewedByUid: user.uid,
        reviewedByName: 'Auto Transfer Antar Cabang',
        reviewNote: `Diambil dari cabang terdekat ${opt.branch} (${opt.distanceKm} km)`,
      });

      const sourceItem = inventory.find((i) => i.id === opt.itemId);
      if (sourceItem && BRANCHES.includes(opt.branch as BranchName)) {
        const srcBr = opt.branch as BranchName;
        const nextStock = {
          ...sourceItem.stockByBranch,
          [srcBr]: Math.max(0, (sourceItem.stockByBranch[srcBr] ?? 0) - parsedQty),
        };
        await patchRecord('inventory', sourceItem.id, {
          stockByBranch: nextStock,
          updatedByUid: user.uid,
        });
      }

      setFeedback({
        ok: true,
        text: `Transfer cabang ${poNumber} dari ${opt.branch} ke ${targetBranch} (${parsedQty} unit) berhasil dibuat dan siap diterima Crew Store ${targetBranch}.`,
      });
      setStep(1);
      setItemQuery('');
      setNotes('');
      setAiResult(null);
      setSelectedTransfer(null);
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal memproses transfer stok antar cabang.') });
    } finally {
      setSaving(false);
    }
  }

  async function submitSupplierPO(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const id = makeDocId('po');
    const poNumber = `PO-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const parsedQty = Math.max(1, Math.round(Number(qty) || 1));
    const parsedPrice = Math.max(0, Number(unitPrice) || 0);
    const itemNameFinal = (aiResult?.matchedName || itemQuery).trim().toUpperCase().slice(0, 120);

    try {
      await upsertRecord('purchaseOrders', id, {
        poNumber,
        orderType: 'PO_SUPPLIER',
        itemId: aiResult?.matchedItemId || '',
        sku: (aiResult?.matchedSku || '').slice(0, 40),
        itemName: itemNameFinal,
        qty: parsedQty,
        unitPrice: parsedPrice,
        totalAmount: parsedQty * parsedPrice,
        targetBranch,
        sourceBranch: '',
        supplierName: (supplierName || 'Pemasok Umum').slice(0, 100),
        aiSummary: (
          aiResult?.summary ||
          'Stok tidak tersedia di cabang manapun. Masuk Pesanan Pembelian pemasok.'
        ).slice(0, 500),
        notes: notes.trim().slice(0, 300),
        status: 'PENDING_SL',
        receiptNo: '',
        invoiceNo: '',
        receivedQty: 0,
        receivedByName: '',
        createdByUid: user.uid,
        createdByName: user.displayName,
        reviewedByUid: '',
        reviewedByName: '',
        reviewNote: '',
      });

      setFeedback({
        ok: true,
        text: `Pesanan Pembelian ${poNumber} berhasil dibuat dan dikirim ke antrean approval Store Leader.`,
      });
      setStep(1);
      setItemQuery('');
      setNotes('');
      setAiResult(null);
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menyimpan Pesanan Pembelian.') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Purchasing · AI Pencarian Stok Cabang Terdekat &amp; Pesanan Pembelian
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Aplikasi Pesanan Pembelian (Step-by-Step)
        </h1>
      </div>

      {/* Stepper Indicator */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { num: 1, title: '01. Input Barang & Cabang', desc: 'Tentukan barang, qty, dan cabang tujuan' },
            { num: 2, title: '02. AI Cek Stok Cabang', desc: 'AI mencari stok di cabang terdekat' },
            { num: 3, title: '03. Transfer / Buat PO', desc: 'Pilih stok terdekat atau otomatis masuk PO' },
          ].map((s) => (
            <div
              key={s.num}
              className={`rounded-lg p-3 border transition-colors ${
                step === s.num
                  ? 'border-slate-900 bg-slate-50'
                  : step > s.num
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="text-xs font-bold text-slate-900">{s.title}</div>
              <div className="text-xs text-slate-500 mt-0.5">{s.desc}</div>
            </div>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl text-sm border flex items-start gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Step 1: Input Item */}
      {step === 1 && (
        <form
          onSubmit={runStep2AiSearch}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">
            Langkah 1: Masukkan Barang yang Dibutuhkan
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Barang atau SKU
              </label>
              <input
                type="text"
                list="po-inventory-list"
                value={itemQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setItemQuery(val);
                  const found = inventory.find(
                    (i) => i.name.toLowerCase() === val.toLowerCase() || i.sku.toLowerCase() === val.toLowerCase()
                  );
                  if (found) {
                    setUnitPrice(String(found.price));
                    setSupplierName(found.supplierName);
                  }
                }}
                placeholder="Ketik mis. LCD iPhone 14, Konektor Cas Oppo A78, atau SKU…"
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
              />
              <datalist id="po-inventory-list">
                {inventory.map((i) => (
                  <option key={i.id} value={i.name}>
                    {i.sku}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Cabang Tujuan
              </label>
              <select
                value={targetBranch}
                onChange={(e) => setTargetBranch(e.target.value as BranchName)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
              >
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jumlah Dibutuhkan (Qty)
              </label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan Kebutuhan (Opsional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mis. untuk antrean service unit pending cabang Pejaten"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center gap-2 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              Cari Stok ke Semua Cabang dengan AI
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* Step 2: AI Search Results & Nearest Branch Picker */}
      {step === 2 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Langkah 2: Hasil Pencarian AI untuk &ldquo;{itemQuery}&rdquo; ({qty} unit · Tujuan {targetBranch})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cabang diurutkan dari jarak terdekat (km) dengan ketersediaan stok aktual.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Ubah Input
            </button>
          </div>

          {searching && (
            <div className="py-10 text-center space-y-2">
              <div className="w-6 h-6 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                AI sedang memindai stok seluruh 6 cabang dan menghitung jarak terdekat…
              </p>
            </div>
          )}

          {aiResult && !searching && (
            <>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-800 space-y-1">
                <div>
                  <span className="font-semibold text-slate-900">
                    {searchEngineMode === 'AI'
                      ? 'Ringkasan AI: '
                      : 'Ringkasan Pencarian Cerdas Cabang: '}
                  </span>
                  {aiResult.summary}
                </div>
                {searchEngineMode === 'LOCAL' && (
                  <p className="text-xs text-slate-500">
                    Berjalan dengan pencocokan sinonim katalog &amp; jarak cabang otomatis (tanpa memerlukan kunci Gemini).
                  </p>
                )}
              </div>

              {aiResult.branchOptions.length > 0 ? (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    Stok Tersedia di Cabang Lain (Urutan Terdekat)
                  </h3>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {aiResult.branchOptions.map((opt, idx) => (
                      <div
                        key={`${opt.itemId}-${opt.branch}-${idx}`}
                        className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">Cabang {opt.branch}</span>
                            <span className="text-xs text-slate-500 font-mono tabular-nums inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5" /> {opt.distanceKm} km dari {targetBranch}
                            </span>
                            {idx === 0 && (
                              <span className="text-xs font-semibold text-emerald-700">
                                · Rekomendasi Terdekat
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 mt-1">
                            {opt.itemName} <span className="font-mono">({opt.sku})</span> · Stok:{' '}
                            <strong className="font-mono text-slate-900">{opt.availableStock} unit</strong> ·{' '}
                            {opt.matchNote}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            setSelectedTransfer(opt);
                            confirmBranchTransfer(opt);
                          }}
                          className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          {saving && selectedTransfer?.branch === opt.branch
                            ? 'Memproses…'
                            : 'Pilih Stok Cabang Ini'}
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-slate-200">
                    <p className="text-xs text-slate-500">
                      Ingin tetap membeli baru ke pemasok (mis. stok cabang kurang)?
                    </p>
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="h-9 px-4 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Lanjut Buat PO Pemasok
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* Step 3: Automatic PO to Supplier */}
      {step === 3 && (
        <form
          onSubmit={submitSupplierPO}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Langkah 3: Pesanan Pembelian (PO) ke Pemasok
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {aiResult?.summary ||
                  'Stok tidak tersedia di cabang manapun — otomatis masuk ke form Pesanan Pembelian.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Kembali ke Langkah 1
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Barang PO
              </label>
              <input
                type="text"
                value={aiResult?.matchedName || itemQuery}
                onChange={(e) => {
                  setItemQuery(e.target.value);
                  if (aiResult) setAiResult({ ...aiResult, matchedName: e.target.value });
                }}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Cabang Penerima
              </label>
              <input
                type="text"
                value={targetBranch}
                readOnly
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Pemasok
              </label>
              <select
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
              >
                <option value="">Pilih pemasok…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Qty Pembelian
              </label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Harga Satuan Estimasi (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
              />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">Total Estimasi PO</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {formatRp((Math.max(1, Number(qty) || 1)) * (Math.max(0, Number(unitPrice) || 0)))}
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="h-10 px-5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center gap-2 disabled:opacity-50"
          >
            <ShoppingCart className="w-4 h-4" />
            {saving ? 'Menyimpan PO…' : 'Ajukan Pesanan Pembelian (Approval SL)'}
          </button>
        </form>
      )}

      {/* PO & Inter-branch Transfer List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Daftar Pesanan Pembelian &amp; Mutasi Stok Antar Cabang
          </h2>
        </div>
        {purchaseOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada pesanan pembelian atau transfer antar cabang.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">No. Dokumen &amp; Barang</th>
                  <th className="py-3 px-4">Sumber / Tujuan</th>
                  <th className="py-3 px-4 text-right">Qty &amp; Total</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {purchaseOrders.map((po) => (
                  <tr key={po.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        <span className="font-mono">{po.poNumber}</span> · {po.itemName}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {po.orderType === 'TRANSFER_BRANCH' ? 'Transfer Cabang' : 'PO Pemasok'} ·{' '}
                        {po.createdByName} · {formatDateTime(po.createdAt)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>
                        {po.orderType === 'TRANSFER_BRANCH'
                          ? `Dari ${po.sourceBranch}`
                          : po.supplierName}
                      </div>
                      <div className="text-slate-900 font-medium mt-0.5">
                        Tujuan: Cabang {po.targetBranch}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{formatRp(po.totalAmount)}</div>
                      <div className="text-xs text-slate-500">{po.qty} unit</div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          po.status === 'RECEIVED'
                            ? 'text-emerald-700 font-semibold'
                            : po.status === 'APPROVED_SL'
                            ? 'text-blue-700 font-semibold'
                            : po.status === 'REJECTED'
                            ? 'text-red-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {po.status === 'RECEIVED'
                          ? `Diterima (${po.invoiceNo || po.receiptNo})`
                          : po.status === 'APPROVED_SL'
                          ? 'Disetujui · Siap Diterima Toko'
                          : po.status === 'REJECTED'
                          ? 'Ditolak SL'
                          : 'Menunggu Approval SL'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
