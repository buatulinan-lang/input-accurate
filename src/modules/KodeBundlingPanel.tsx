import React, { useMemo } from 'react';
import { BRANCHES } from '../constants';
import { PRODUK_BUNDLING, TIER_BUNDLING, cocokProduk, type ProdukBundling } from '../bundling';
import type { InventoryItem } from '../types';

const KUNCI = Object.keys(PRODUK_BUNDLING) as ProdukBundling[];
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

// Ringkasan barang bundling SOP. Tidak perlu isi kode: kalkulator mencari barang dari namanya
// di stok database Accurate cabang masing-masing (kode tiap database berbeda).
export default function KodeBundlingPanel({ inventory = [] }: { inventory?: InventoryItem[] }) {
  const ringkas = useMemo(
    () =>
      KUNCI.map((k) => {
        const cocok = inventory.filter((x) => x.active !== false && cocokProduk(k, x.name));
        const kunciStok = new Set<string>();
        let total = 0;
        for (const x of cocok)
          for (const [cab, v] of Object.entries(x.stockByBranch || {}))
            if (/^\d{3} /.test(cab) && Number(v) > 0) {
              kunciStok.add(cab);
              total += Number(v) || 0;
            }
        return { k, kode: cocok.length, cabang: kunciStok.size, total, contoh: cocok[0]?.name };
      }),
    [inventory]
  );

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Barang Bundling SOP</h3>
        <p className="text-xs text-slate-500 mt-1">
          Tidak perlu isi kode. Kalkulator mencari barang dari namanya di stok database Accurate cabang masing-masing,
          karena kode barang tiap database berbeda. Angka di bawah dari sinkron stok terakhir.
        </p>
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-slate-500 text-left">
            <th className="py-1">Produk</th>
            <th className="py-1">Nama di Accurate</th>
            <th className="py-1 text-right">Kode</th>
            <th className="py-1 text-right">Database ada stok</th>
            <th className="py-1 text-right">Total stok</th>
          </tr>
        </thead>
        <tbody>
          {ringkas.map((r) => (
            <tr key={r.k} className="border-t border-slate-100">
              <td className="py-1.5 font-semibold text-slate-800">{PRODUK_BUNDLING[r.k].nama}</td>
              <td className="py-1.5 text-slate-600">{r.contoh ?? <span className="text-red-700">Tidak ditemukan</span>}</td>
              <td className="py-1.5 text-right font-mono">{r.kode}</td>
              <td className="py-1.5 text-right font-mono">{r.cabang} / {BRANCHES.length - 1}</td>
              <td className="py-1.5 text-right font-mono">{r.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold">Lihat tabel ketentuan bundling</summary>
        <table className="w-full mt-2">
          <tbody>
            {TIER_BUNDLING.map((t) => (
              <tr key={t.min} className="border-t border-slate-100">
                <td className="py-1 pr-2 whitespace-nowrap">
                  {t.max === Infinity ? `> ${rp(t.min - 1)}` : `${rp(t.min)} – ${rp(t.max)}`}
                </td>
                <td className="py-1 pr-2 whitespace-nowrap font-semibold">+{rp(t.up)}</td>
                <td className="py-1">{t.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
