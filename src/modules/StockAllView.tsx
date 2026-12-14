import React, { useMemo, useState } from 'react';
import { Search, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { BRANCHES, formatRp } from '../constants';
import type { AccurateBranchDirectory, BranchName, InventoryItem, ItemCategory } from '../types';

interface Props {
  inventory: InventoryItem[];
  loading: boolean;
  syncedBranches?: AccurateBranchDirectory[];
  sparepartBranchScope?: BranchName;
  allowBranchSwitch?: boolean;
  onQuickRequestRestock?: (item: InventoryItem, branch: BranchName) => void;
}

export const StockAllView: React.FC<Props> = ({
  inventory,
  loading,
  syncedBranches = [],
  sparepartBranchScope,
  allowBranchSwitch = false,
  onQuickRequestRestock,
}) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ItemCategory>(
    sparepartBranchScope ? 'SPAREPART' : 'ALL'
  );
  const [selectedBranch, setSelectedBranch] = useState<string>(
    sparepartBranchScope || 'ALL'
  );
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const branchColumns = useMemo(() => {
    const orderedAccurate = [...syncedBranches]
      .filter((b) => b.active && b.branchName)
      .sort((a, b) => a.branchOrder - b.branchOrder)
      .map((b) => b.branchName);
    // Kolom dari slot database Accurate yang sudah disinkron (mis. "MFlash Klender & Ceger") yang punya stok,
    // lalu 20 cabang tetap. Nama cabang di luar daftar resmi (sisa data contoh) tidak ditampilkan.
    const dariStok = new Set<string>();
    for (const item of inventory) {
      for (const [k, v] of Object.entries(item.stockByBranch || {})) {
        if ((Number(v) || 0) > 0 && !(BRANCHES as string[]).includes(k) && /accurate|mflash|data lama/i.test(k)) dariStok.add(k);
      }
    }
    const merged: string[] = [...orderedAccurate, ...[...dariStok].filter((k) => !orderedAccurate.includes(k)).sort()];
    for (const def of BRANCHES) {
      if (!merged.includes(def)) merged.push(def);
    }
    return merged;
  }, [syncedBranches, inventory]);

  const isTechSparepartMode = Boolean(sparepartBranchScope);
  const activeBranch: string =
    selectedBranch === 'ALL' ? sparepartBranchScope || branchColumns[0] || 'Pejaten' : selectedBranch;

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
      if (onlyLowStock) {
        if (isTechSparepartMode || selectedBranch !== 'ALL') {
          const br = isTechSparepartMode ? activeBranch : selectedBranch;
          if ((item.stockByBranch[br] ?? 0) > 2) return false;
        } else {
          const total = branchColumns.reduce((sum, b) => sum + (item.stockByBranch[b] ?? 0), 0);
          if (total > 5) return false;
        }
      }
      return true;
    });
  }, [inventory, query, categoryFilter, selectedBranch, onlyLowStock, isTechSparepartMode, activeBranch, branchColumns]);

  const summary = useMemo(() => {
    let totalUnits = 0;
    let outOfStockCount = 0;
    for (const item of filtered) {
      const qty =
        isTechSparepartMode || selectedBranch !== 'ALL'
          ? item.stockByBranch[isTechSparepartMode ? activeBranch : selectedBranch] ?? 0
          : branchColumns.reduce((acc, b) => acc + (item.stockByBranch[b] ?? 0), 0);
      totalUnits += qty;
      if (qty === 0) outOfStockCount += 1;
    }
    return { totalSkus: filtered.length, totalUnits, outOfStockCount };
  }, [filtered, isTechSparepartMode, selectedBranch, activeBranch, branchColumns]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {isTechSparepartMode ? `Teknisi · Cabang ${activeBranch}` : 'Inventori Lintas Cabang'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            {isTechSparepartMode
              ? `Cek Stok Sparepart Cabang ${activeBranch}`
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
              value={activeBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-2 focus:outline-slate-900"
            >
              {branchColumns.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total SKU Ditampilkan</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalSkus}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">
            {isTechSparepartMode ? `Total Unit di ${activeBranch}` : 'Total Unit Tersedia'}
          </p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalUnits}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">SKU Stok Kosong (0)</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">
            {summary.outOfStockCount}
          </p>
        </div>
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

          {!isTechSparepartMode && (
            <select
              aria-label="Filter cabang"
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-2 focus:outline-slate-900"
            >
              <option value="ALL">Semua {branchColumns.length} Cabang</option>
              {branchColumns.map((b) => (
                <option key={b} value={b}>
                  Cabang {b}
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
            Stok Kritis / Kosong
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
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">Tidak ada barang yang cocok dengan filter saat ini.</p>
            <p className="text-xs text-slate-500 mt-1">
              Ubah kata kunci pencarian atau reset filter untuk melihat seluruh katalog.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Barang &amp; SKU</th>
                  <th className="py-3 px-4">Detail</th>
                  <th className="py-3 px-4 text-right">Harga</th>
                  {isTechSparepartMode ? (
                    <>
                      <th className="py-3 px-4">Rak</th>
                      <th className="py-3 px-4 text-right">Stok {activeBranch}</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </>
                  ) : selectedBranch === 'ALL' ? (
                    <>
                      {branchColumns.map((b) => (
                        <th key={b} className="py-3 px-3 text-right whitespace-nowrap">
                          {b}
                        </th>
                      ))}
                      <th className="py-3 px-4 text-right">Total</th>
                    </>
                  ) : (
                    <th className="py-3 px-4 text-right">Stok {selectedBranch}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-sm">
                {filtered.map((item) => {
                  const total = branchColumns.reduce((sum, b) => sum + (item.stockByBranch[b] ?? 0), 0);
                  const branchQty = item.stockByBranch[activeBranch] ?? 0;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{item.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span className="font-mono">{item.sku}</span>
                          <span aria-hidden="true">·</span>
                          <span className={item.active ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                            {item.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>
                          {item.category} <span aria-hidden="true">·</span> {item.brand}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {item.unitCompat || '-'} <span aria-hidden="true">·</span> {item.supplierName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatRp(item.price)}
                      </td>

                      {isTechSparepartMode ? (
                        <>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                            {item.rackLocation || '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={
                                branchQty === 0
                                  ? 'text-red-700 font-bold'
                                  : branchQty <= 2
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-emerald-700 font-semibold'
                              }
                            >
                              {branchQty} unit
                            </span>
                            {branchQty === 0 && (
                              <span className="inline-flex items-center gap-1 ml-2 text-xs text-red-700">
                                <AlertTriangle className="w-3.5 h-3.5" /> Habis
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {onQuickRequestRestock && branchQty <= 1 ? (
                              <button
                                type="button"
                                onClick={() => onQuickRequestRestock(item, activeBranch as BranchName)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:underline whitespace-nowrap"
                              >
                                Minta Restock <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">Tersedia</span>
                            )}
                          </td>
                        </>
                      ) : selectedBranch === 'ALL' ? (
                        <>
                          {branchColumns.map((b) => {
                            const qty = item.stockByBranch[b] ?? 0;
                            return (
                              <td
                                key={b}
                                className={`py-3 px-3 text-right font-mono tabular-nums ${
                                  qty === 0
                                    ? 'text-red-600 font-medium'
                                    : qty <= 2
                                    ? 'text-amber-700 font-medium'
                                    : 'text-slate-900'
                                }`}
                              >
                                {qty}
                              </td>
                            );
                          })}
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                            {total}
                          </td>
                        </>
                      ) : (
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                          <span
                            className={
                              (item.stockByBranch[selectedBranch] ?? 0) === 0
                                ? 'text-red-700'
                                : 'text-slate-900'
                            }
                          >
                            {item.stockByBranch[selectedBranch] ?? 0}
                          </span>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
