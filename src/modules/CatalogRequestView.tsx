import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
import { BRANCHES, formatDateTime, formatRp, makeDocId } from '../constants';
import { formatDbError, upsertRecord } from '../dbClient';
import { runSmartLocalDuplicateCheck } from '../smartMatcher';
import type {
  CatalogRequest,
  CatalogRequestType,
  InventoryItem,
  ItemCategory,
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

const TYPE_LABELS: Record<CatalogRequestType, string> = {
  ITEM_NEW: 'Request Nama Barang',
  SUPPLIER_NEW: 'Request Pemasok',
  ACTIVATE: 'Aktivasi / Nonaktif Barang',
  RENAME: 'Rename Nama Barang',
};

export const CatalogRequestView: React.FC<Props> = ({
  user,
  inventory,
  suppliers,
  requests,
}) => {
  const [reqType, setReqType] = useState<CatalogRequestType>('ITEM_NEW');
  const [itemName, setItemName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState<ItemCategory>('SPAREPART');
  const [brand, setBrand] = useState('Apple');
  const [price, setPrice] = useState('0');
  const [supplierName, setSupplierName] = useState(suppliers[0]?.name || '');
  const [supplierCity, setSupplierCity] = useState('');
  const [contactName, setContactName] = useState('');
  const [targetItemId, setTargetItemId] = useState('');
  const [newName, setNewName] = useState('');
  const [targetActive, setTargetActive] = useState(true);
  const [reason, setReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);
  const [aiChecking, setAiChecking] = useState(false);
  const [aiResult, setAiResult] = useState<AiDuplicateResult | null>(null);
  const [aiMode, setAiMode] = useState<'AI' | 'LOCAL'>('AI');

  // Automatic real-time duplicate / same-item search across all branches
  const nameToCheck = reqType === 'RENAME' ? newName : itemName;
  const localMatches = useMemo(() => {
    const q = nameToCheck.trim().toLowerCase();
    if (q.length < 3 || reqType === 'SUPPLIER_NEW' || reqType === 'ACTIVATE') return [];
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    return inventory
      .filter((item) => {
        if (reqType === 'RENAME' && item.id === targetItemId) return false;
        const n = `${item.name} ${item.sku} ${item.unitCompat}`.toLowerCase();
        if (n.includes(q)) return true;
        const matchedTokens = tokens.filter((t) => n.includes(t));
        return tokens.length >= 2 && matchedTokens.length >= Math.ceil(tokens.length * 0.6);
      })
      .slice(0, 5);
  }, [nameToCheck, inventory, reqType, targetItemId]);

  const supplierMatches = useMemo(() => {
    if (reqType !== 'SUPPLIER_NEW') return [];
    const q = supplierName.trim().toLowerCase();
    if (q.length < 3) return [];
    return suppliers.filter((s) => s.name.toLowerCase().includes(q));
  }, [reqType, supplierName, suppliers]);

  async function runAiDuplicateCheck() {
    if (nameToCheck.trim().length < 3) return;
    setAiChecking(true);
    setAiResult(null);
    try {
      const res = await fetch('/api/ai/duplicate-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposedName: nameToCheck.trim(),
          category,
          existingItems: inventory.map((i) => ({
            id: i.id,
            sku: i.sku,
            name: i.name,
            category: i.category,
            active: i.active,
            totalStock: BRANCHES.reduce((acc, b) => acc + (i.stockByBranch[b] ?? 0), 0),
            branchesWithStock: BRANCHES.filter((b) => (i.stockByBranch[b] ?? 0) > 0),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.similarItems)) {
        throw new Error(data.error || 'Server AI tidak tersedia.');
      }
      setAiMode('AI');
      setAiResult(data as AiDuplicateResult);
    } catch {
      const localRes = runSmartLocalDuplicateCheck(
        nameToCheck.trim(),
        inventory,
        reqType === 'RENAME' ? targetItemId : undefined
      );
      setAiMode('LOCAL');
      setAiResult(localRes);
    } finally {
      setAiChecking(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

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
    if (reason.trim().length < 2) {
      setFeedback({ text: 'Alasan pengajuan wajib diisi.' });
      return;
    }

    setSubmitting(true);
    const id = makeDocId('req');
    const cleanSku =
      reqType === 'ITEM_NEW'
        ? (sku.trim().toUpperCase() || `ITM-${Date.now().toString().slice(-5)}`).replace(/[^A-Z0-9_-]/g, '-')
        : selectedItem?.sku || '';

    try {
      await upsertRecord('catalogRequests', id, {
        type: reqType,
        itemName: computedItemName.slice(0, 120),
        targetItemId: selectedItem?.id || '',
        newName: reqType === 'RENAME' ? newName.trim().toUpperCase().slice(0, 120) : '',
        sku: cleanSku.slice(0, 40),
        category: reqType === 'SUPPLIER_NEW' ? category : selectedItem?.category || category,
        brand: brand.trim().slice(0, 40) || 'Universal',
        supplierName: supplierName.trim().slice(0, 100),
        supplierCity: supplierCity.trim().slice(0, 60),
        contactName: contactName.trim().slice(0, 80),
        price: Math.max(0, Number(price) || 0),
        targetActive: reqType === 'ACTIVATE' ? targetActive : true,
        reason: reason.trim().slice(0, 300),
        branch: user.branch,
        status: 'PENDING_SL',
        requestedByUid: user.uid,
        requestedByName: user.displayName,
        reviewedByUid: '',
        reviewedByName: '',
        reviewNote: '',
      });

      setItemName('');
      setSku('');
      setNewName('');
      setReason('');
      setAiResult(null);
      setFeedback({
        ok: true,
        text: `${TYPE_LABELS[reqType]} berhasil diajukan dan masuk antrean approval Store Leader.`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal mengajukan request ke Supabase.') });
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
              setReqType(key);
              setFeedback(null);
              setAiResult(null);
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
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">{TYPE_LABELS[reqType]}</h2>

          {reqType === 'ITEM_NEW' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nama Barang Baru (otomatis cari nama sama di cabang lain)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder="Contoh: LCD IPHONE 14 ORIGINAL"
                      required
                      className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                    />
                    <button
                      type="button"
                      onClick={runAiDuplicateCheck}
                      disabled={aiChecking || itemName.trim().length < 3}
                      className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiChecking ? 'Mengecek…' : 'Cek AI'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Usulan SKU / Kode Barang
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder="Contoh: SP-LCD-IP15"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kategori
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ItemCategory)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
                  >
                    <option value="SPAREPART">SPAREPART</option>
                    <option value="AKSESORIS">AKSESORIS</option>
                    <option value="GADGET">GADGET</option>
                    <option value="SCRAP">SCRAP</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Merk</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Apple / Samsung / Lenovo"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Estimasi Harga (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Pemasok Utama
                  </label>
                  <select
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-2 focus:outline-slate-900"
                  >
                    <option value="">Pilih pemasok eksisting…</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name} ({s.city})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {reqType === 'SUPPLIER_NEW' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Pemasok / Vendor Baru
                </label>
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Contoh: PT Global Sparepart Mandiri"
                  required
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
                />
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
                      onClick={runAiDuplicateCheck}
                      disabled={aiChecking || newName.trim().length < 3}
                      className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiChecking ? 'Mengecek…' : 'Cek AI'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Alasan / Catatan untuk Store Leader
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              required
              placeholder="Jelaskan kebutuhan operasional cabang, referensi harga, atau perbaikan nama…"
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

          <button
            type="submit"
            disabled={submitting}
            className="h-10 px-5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Mengirim Pengajuan…' : 'Ajukan ke Store Leader'}
          </button>
        </form>

        {/* Cross-Branch Duplicate Detection Panel */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Deteksi Otomatis Barang Sama di Cabang Lain
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Sistem otomatis mencocokkan nama yang Anda ketik terhadap seluruh katalog lintas cabang untuk mencegah SKU ganda.
            </p>
          </div>

          {reqType === 'SUPPLIER_NEW' ? (
            supplierMatches.length > 0 ? (
              <div className="divide-y divide-slate-200 border border-amber-200 bg-amber-50/60 rounded-lg">
                {supplierMatches.map((s) => (
                  <div key={s.id} className="p-3 text-xs">
                    <div className="font-semibold text-amber-900">{s.name}</div>
                    <div className="text-amber-800 mt-0.5">
                      {s.code} · {s.city} · PIC {s.contactName}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-4 border-t border-slate-200">
                Ketik nama pemasok (min. 3 huruf) untuk memeriksa apakah pemasok sudah terdaftar.
              </p>
            )
          ) : localMatches.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-amber-800">
                Ditemukan {localMatches.length} barang mirip/sama di cabang lain:
              </p>
              <div className="divide-y divide-slate-200 border border-amber-200 bg-amber-50/50 rounded-lg">
                {localMatches.map((m) => {
                  const activeBranches = BRANCHES.filter((b) => (m.stockByBranch[b] ?? 0) > 0);
                  return (
                    <div key={m.id} className="p-3 text-xs">
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="text-slate-600 mt-0.5 font-mono">
                        {m.sku} · {formatRp(m.price)} · {m.active ? 'Aktif' : 'Nonaktif'}
                      </div>
                      <div className="text-slate-600 mt-1">
                        Stok tersedia di:{' '}
                        {activeBranches.length > 0
                          ? activeBranches.map((b) => `${b} (${m.stockByBranch[b]})`).join(', ')
                          : 'Semua cabang kosong (0)'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-4 border-t border-slate-200">
              {nameToCheck.trim().length >= 3
                ? 'Tidak ditemukan kecocokan kata persis di katalog lintas cabang. Anda juga bisa klik "Cek AI" untuk pengecekan sinonim/typo.'
                : 'Ketik minimal 3 huruf pada nama barang untuk pencarian otomatis lintas cabang.'}
            </p>
          )}

          {aiResult && (
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900">
                  {aiMode === 'AI' ? 'Analisis AI Katalog' : 'Analisis Pencocokan Cerdas Katalog'}
                </p>
                {aiMode === 'LOCAL' && (
                  <span className="text-[11px] text-slate-500">Mode lokal otomatis</span>
                )}
              </div>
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

      {/* Request History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Riwayat Pengajuan Request</h2>
        </div>
        {requests.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada pengajuan request katalog atau pemasok.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Jenis &amp; Objek</th>
                  <th className="py-3 px-4">Cabang &amp; Pemohon</th>
                  <th className="py-3 px-4">Alasan</th>
                  <th className="py-3 px-4">Status Approval SL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {r.itemName}
                        {r.type === 'RENAME' && r.newName ? ` → ${r.newName}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {TYPE_LABELS[r.type]} {r.sku ? `· ${r.sku}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="font-medium text-slate-900">{r.branch}</div>
                      <div>
                        {r.requestedByName} · {formatDateTime(r.createdAt)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">{r.reason}</td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          r.status === 'APPROVED'
                            ? 'text-emerald-700 font-semibold'
                            : r.status === 'REJECTED'
                            ? 'text-red-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {r.status === 'APPROVED'
                          ? 'Disetujui SL'
                          : r.status === 'REJECTED'
                          ? 'Ditolak SL'
                          : 'Menunggu SL'}
                      </span>
                      {r.reviewedByName && (
                        <div className="text-slate-500 mt-0.5">
                          oleh {r.reviewedByName}
                          {r.reviewNote ? ` · ${r.reviewNote}` : ''}
                        </div>
                      )}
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
