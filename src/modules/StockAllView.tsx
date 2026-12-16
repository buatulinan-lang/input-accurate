import React, { useEffect, useMemo, useState } from 'react';
import { Search, ArrowUpRight, AlertTriangle } from 'lucide-react';
import {
  getBranchStockQty,
  resolveBranchStockKey,
  type ConfiguredBranchEntry,
} from '../accurateSync';
import { BRANCHES, formatRp } from '../constants';
import type { BranchName, InventoryItem, ItemCategory } from '../types';

interface Props {
  inventory: InventoryItem[];
  loading: boolean;
  configuredBranches?: ConfiguredBranchEntry[];
  sparepartBranchScope?: BranchName;
  allowBranchSwitch?: boolean;
  onQuickRequestRestock?: (item: InventoryItem, branch: BranchName) => void;
}

const PAGE_STEP = 100;

export const StockAllView: React.FC<Props> = ({
  inventory,
  loading,
  configuredBranches = [],
  sparepartBranchScope,
  allowBranchSwitch = false,
  onQuickRequestRestock,
}) => {
  const isTechSparepartMode = Boolean(sparepartBranchScope);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ItemCategory>(
    sparepartBranchScope ? 'SPAREPART' : 'ALL'
  );
  const [selectedBranch, setSelectedBranch] = useState<string>(
    sparepartBranchScope || 'ALL'
  );
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);

  // Di menu Cek Stock All Cabang: HANYA tampilkan cabang yang Token API-nya sudah diinput & aktif.
  // Di mode Sparepart Cabang Teknisi: gunakan cabang terkonfigurasi + fallback cabang teknisi/daftar cabang agar tidak kosong.
  const branchColumns = useMemo<ConfiguredBranchEntry[]>(() => {
    const ordered = [...configuredBranches]
      .filter((b) => Boolean(b.branchName))
      .sort((a, b) => a.branchOrder - b.branchOrder || a.slotId.localeCompare(b.slotId));

    if (!isTechSparepartMode) {
      return ordered;
    }

    if (ordered.length > 0) {
      const hasScope =
        sparepartBranchScope &&
        ordered.some(
          (b) =>
            b.branchName.toLowerCase() === sparepartBranchScope.toLowerCase() ||
            b.stockKey.toLowerCase() === sparepartBranchScope.toLowerCase() ||
            b.branchName.replace(/^mflash\s+/i, '').trim().toLowerCase() ===
              sparepartBranchScope.toLowerCase()
        );
      if (hasScope || !sparepartBranchScope) return ordered;
      return [
        {
          slotId: `scope-${sparepartBranchScope}`,
          branchOrder: 0,
          branchCode: 'CABANG',
          branchName: sparepartBranchScope,
          stockKey: resolveBranchStockKey(sparepartBranchScope),
        },
        ...ordered,
      ];
    }

    return BRANCHES.map((b, idx) => ({
      slotId: `branch-fallback-${idx + 1}`,
      branchOrder: idx + 1,
      branchCode: `MF-${String(idx + 1).padStart(2, '0')}`,
      branchName: b,
      stockKey: resolveBranchStockKey(b),
    }));
  }, [configuredBranches, isTechSparepartMode, sparepartBranchScope]);

  // Pastikan pilihan cabang valid jika daftar cabang berubah
  useEffect(() => {
    if (!isTechSparepartMode && selectedBranch !== 'ALL') {
      const exists = branchColumns.some((b) => b.slotId === selectedBranch);
      if (!exists) setSelectedBranch('ALL');
    }
  }, [branchColumns, isTechSparepartMode, selectedBranch]);

  // Reset paginasi saat filter berubah
  useEffect(() => {
    setVisibleLimit(PAGE_STEP);
  }, [query, categoryFilter, selectedBranch, onlyLowStock]);

  const activeTechBranchEntry: ConfiguredBranchEntry = useMemo(() => {
    if (isTechSparepartMode) {
      const found = branchColumns.find(
        (b) =>
          b.branchName === selectedBranch ||
          b.slotId === selectedBranch ||
          b.stockKey === selectedBranch ||
          b.branchName.replace(/^mflash\s+/i, '').trim().toLowerCase() ===
            selectedBranch.toLowerCase()
      );
      if (found) return found;
      const fallbackName = sparepartBranchScope || branchColumns[0]?.branchName || 'Pejaten';
      return {
        slotId: 'tech-active',
        branchOrder: 0,
        branchCode: 'CABANG',
        branchName: fallbackName,
        stockKey: resolveBranchStockKey(fallbackName),
      };
    }
    return (
      branchColumns.find((b) => b.slotId === selectedBranch) ||
      branchColumns[0] || {
        slotId: 'none',
        branchOrder: 0,
        branchCode: '-',
        branchName: '-',
        stockKey: '-',
      }
    );
  }, [isTechSparepartMode, branchColumns, selectedBranch, sparepartBranchScope]);

  const selectedAllBranchEntry = useMemo(
    () =>
      !isTechSparepartMode && selectedBranch !== 'ALL'
        ? branchColumns.find((b) => b.slotId === selectedBranch) || null
        : null,
    [isTechSparepartMode, selectedBranch, branchColumns]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    return inventory.filter((item) => {
      if (isTechSparepartMode && item.category !== 'SPAREPART') return false;
      if (!isTechSparepartMode && categoryFilter !== 'ALL' && item.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.sku} ${item.name} ${item.brand} ${item.unitCompat} ${item.supplierName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (isTechSparepartMode) {
        if (onlyLowStock) {
          const qty = getBranchStockQty(item, activeTechBranchEntry);
          if (qty > 2) return false;
        }
        return true;
      }

      // Di menu Cek Stock All Cabang: wajib hanya cabang yang memiliki Token API & hanya stok >= 1
      if (branchColumns.length === 0) return false;

      if (selectedAllBranchEntry) {
        const qty = getBranchStockQty(item, selectedAllBranchEntry);
        if (qty < 1) return false;
        if (onlyLowStock && qty > 2) return false;
        return true;
      }

      const total = branchColumns.reduce((sum, b) => sum + getBranchStockQty(item, b), 0);
      if (total < 1) return false;
      if (onlyLowStock && total > 5) return false;
      return true;
    });
  }, [
    inventory,
    query,
    categoryFilter,
    onlyLowStock,
    isTechSparepartMode,
    activeTechBranchEntry,
    selectedAllBranchEntry,
    branchColumns,
  ]);

  const summary = useMemo(() => {
    let totalUnits = 0;
    let outOfStockCount = 0;
    for (const item of filtered) {
      const qty = isTechSparepartMode
        ? getBranchStockQty(item, activeTechBranchEntry)
        : selectedAllBranchEntry
        ? getBranchStockQty(item, selectedAllBranchEntry)
        : branchColumns.reduce((acc, b) => acc + getBranchStockQty(item, b), 0);
      totalUnits += qty;
      if (qty === 0) outOfStockCount += 1;
    }
    return { totalSkus: filtered.length, totalUnits, outOfStockCount };
  }, [
    filtered,
    isTechSparepartMode,
    activeTechBranchEntry,
    selectedAllBranchEntry,
    branchColumns,
  ]);

  const visibleItems = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {isTechSparepartMode
              ? `Teknisi · Cabang ${activeTechBranchEntry.branchName}`
              : 'Inventori Lintas Cabang · Khusus Cabang Terhubung Token API (Stok ≥ 1)'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            {isTechSparepartMode
              ? `Cek Stok Sparepart Cabang ${activeTechBranchEntry.branchName}`
              : 'Cek Stok Seluruh Cabang'}
          </h1>
        </div>
        {isTechSparepartMode && allowBranchSwitch && (
          <div className="flex items-center gap-2">
            <label htmlFor="tech-branch-switch" className="text-xs font-medium text-slate-600">
              Cabang:
            </label>
            <select
              id="tech-branch-switch"
              value={activeTechBranchEntry.branchName}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-2 focus:outline-slate-900"
            >
              {branchColumns.map((b) => (
                <option key={b.slotId} value={b.branchName}>
                  {b.branchName}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">
            {isTechSparepartMode ? 'Total SKU Ditampilkan' : 'Total SKU Tersedia (Stok ≥ 1)'}
          </p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalSkus.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">
            {isTechSparepartMode
              ? `Total Unit di ${activeTechBranchEntry.branchName}`
              : selectedAllBranchEntry
              ? `Total Unit di ${selectedAllBranchEntry.branchName}`
              : 'Total Unit Tersedia'}
          </p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalUnits.toLocaleString('id-ID')}
          </p>
        </div>
        {isTechSparepartMode ? (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">SKU Stok Kosong (0)</p>
            <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">
              {summary.outOfStockCount.toLocaleString('id-ID')}
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Cabang Terhubung API</p>
            <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {branchColumns.length}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Hanya cabang yang Token API-nya terisi
            </p>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3 justify-between">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari SKU, nama barang, tipe HP/laptop, atau pemasok…"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-900"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isTechSparepartMode && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'SPAREPART', 'AKSESORIS', 'GADGET'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    categoryFilter === cat
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat === 'ALL' ? 'Semua' : cat}
                </button>
              ))}
            </div>
          )}

          {!isTechSparepartMode && branchColumns.length > 0 && (
            <select
              aria-label="Filter cabang"
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-2 focus:outline-slate-900"
            >
              <option value="ALL">Semua {branchColumns.length} Cabang API</option>
              {branchColumns.map((b) => (
                <option key={b.slotId} value={b.slotId}>
                  {b.branchName}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setOnlyLowStock((prev) => !prev)}
            className={`h-10 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              onlyLowStock
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {isTechSparepartMode ? 'Stok Kritis / Kosong' : 'Stok Menipis (1–5)'}
          </button>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 rounded bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : !isTechSparepartMode && branchColumns.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-800">
              Belum ada cabang dengan Token API yang diinput.
            </p>
            <p className="text-xs text-slate-500">
              Isi Token API cabang dan jalankan sinkronisasi di menu{' '}
              <strong className="text-slate-700">Secret Key &amp; Token Cabang MFlash</strong> agar stok cabang tampil di sini.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {isTechSparepartMode
                ? 'Tidak ada barang yang cocok dengan filter saat ini.'
                : 'Tidak ada barang dengan stok ≥ 1 yang cocok dengan filter saat ini.'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {isTechSparepartMode
                ? 'Ubah kata kunci pencarian atau reset filter untuk melihat seluruh katalog.'
                : 'Hanya barang dengan stok minimal 1 unit di cabang terhubung Token API yang ditampilkan.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Barang &amp; SKU</th>
                    <th className="py-3 px-4">Detail</th>
                    <th className="py-3 px-4 text-right">Harga Modal</th>
                    {isTechSparepartMode ? (
                      <>
                        <th className="py-3 px-4">Rak</th>
                        <th className="py-3 px-4 text-right">
                          Stok {activeTechBranchEntry.branchName}
                        </th>
                        <th className="py-3 px-4 text-right">Aksi</th>
                      </>
                    ) : selectedAllBranchEntry ? (
                      <th className="py-3 px-4 text-right whitespace-nowrap">
                        Stok {selectedAllBranchEntry.branchName}
                      </th>
                    ) : (
                      <>
                        {branchColumns.map((b) => (
                          <th key={b.slotId} className="py-3 px-3 text-right whitespace-nowrap">
                            {b.branchName}
                          </th>
                        ))}
                        <th className="py-3 px-4 text-right">Total</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-sm">
                  {visibleItems.map((item) => {
                    const total = branchColumns.reduce(
                      (sum, b) => sum + getBranchStockQty(item, b),
                      0
                    );
                    const techQty = isTechSparepartMode
                      ? getBranchStockQty(item, activeTechBranchEntry)
                      : 0;
                    const singleQty = selectedAllBranchEntry
                      ? getBranchStockQty(item, selectedAllBranchEntry)
                      : 0;

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                            <span className="font-mono">{item.sku}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                item.active
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-red-700 font-medium'
                              }
                            >
                              {item.active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div>
                            {item.category} <span aria-hidden="true">·</span> {item.brand}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {item.unitCompat || '-'} <span aria-hidden="true">·</span>{' '}
                            {item.supplierName}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatRp(item.cost ?? 0)}
                        </td>

                        {isTechSparepartMode ? (
                          <>
                            <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                              {item.rackLocation || '-'}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                              <span
                                className={
                                  techQty === 0
                                    ? 'text-red-700 font-bold'
                                    : techQty <= 2
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-emerald-700 font-semibold'
                                }
                              >
                                {techQty} unit
                              </span>
                              {techQty === 0 && (
                                <span className="inline-flex items-center gap-1 ml-2 text-xs text-red-700">
                                  <AlertTriangle className="w-3.5 h-3.5" /> Habis
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {onQuickRequestRestock && techQty <= 1 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onQuickRequestRestock(
                                      item,
                                      activeTechBranchEntry.branchName as BranchName
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline whitespace-nowrap"
                                >
                                  Minta Restock <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">Tersedia</span>
                              )}
                            </td>
                          </>
                        ) : selectedAllBranchEntry ? (
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                            <span
                              className={
                                singleQty <= 2 ? 'text-amber-700' : 'text-slate-900'
                              }
                            >
                              {singleQty}
                            </span>
                          </td>
                        ) : (
                          <>
                            {branchColumns.map((b) => {
                              const qty = getBranchStockQty(item, b);
                              return (
                                <td
                                  key={b.slotId}
                                  className={`py-3 px-3 text-right font-mono tabular-nums ${
                                    qty === 0
                                      ? 'text-slate-300'
                                      : qty <= 2
                                      ? 'text-amber-700 font-medium'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {qty >= 1 ? qty : '—'}
                                </td>
                              );
                            })}
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                              {total}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filtered.length > visibleItems.length && (
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  Menampilkan {visibleItems.length.toLocaleString('id-ID')} dari{' '}
                  {filtered.length.toLocaleString('id-ID')} SKU tersedia.
                </span>
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_STEP)}
                  className="h-8 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold hover:bg-slate-50"
                >
                  Tampilkan {Math.min(PAGE_STEP, filtered.length - visibleItems.length)} SKU Lagi
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
