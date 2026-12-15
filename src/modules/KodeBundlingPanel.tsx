import React, { useEffect, useState } from 'react';
import { doc, panggilServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { KODE_DOC, useKodeAccurate, type KodeBarang } from '../kodeAccurate';
import { PRODUK_BUNDLING, TIER_BUNDLING, type ProdukBundling } from '../bundling';

const KUNCI = Object.keys(PRODUK_BUNDLING) as ProdukBundling[];
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

// Superadmin memasangkan barang bundling SOP ke kode barang Accurate.
export default function KodeBundlingPanel() {
  const tersimpan = useKodeAccurate();
  const [kode, setKode] = useState<Record<string, KodeBarang>>({});
  const [proses, setProses] = useState(false);
  const [pesan, setPesan] = useState<{ ok?: boolean; text: string } | null>(null);

  useEffect(() => setKode(tersimpan.bundling ?? {}), [tersimpan]);

  async function simpan(baru: Record<string, KodeBarang>) {
    await setDoc(doc(db, KODE_DOC.koleksi, KODE_DOC.id), {
      jasa: tersimpan.jasa,
      ...(tersimpan.qc ? { qc: tersimpan.qc } : {}),
      bundling: baru,
      updatedAt: serverTimestamp(),
    });
  }

  async function cariAtauBuat() {
    const perlu = KUNCI.filter((k) => !kode[k]?.kode);
    if (!perlu.length) {
      setPesan({ ok: true, text: 'Semua barang bundling sudah punya kode.' });
      return;
    }
    if (
      !window.confirm(
        `Cari di database Accurate uji "Data Lama", lalu buat yang belum ada (tipe Persediaan):\n\n${perlu
          .map((k) => '• ' + PRODUK_BUNDLING[k].namaAccurate)
          .join('\n')}`
      )
    )
      return;
    setProses(true);
    setPesan(null);
    try {
      const j = (await panggilServer('buat_barang_uji', {
        items: perlu.map((k) => ({ name: PRODUK_BUNDLING[k].namaAccurate, harga: PRODUK_BUNDLING[k].hargaTetap ?? 0, jenis: 'INVENTORY' })),
      })) as { hasil: Array<{ name: string; no: string; status: string }> };
      const baru = { ...kode };
      for (const k of perlu) {
        const h = j.hasil.find((r) => r.name === PRODUK_BUNDLING[k].namaAccurate);
        if (h?.no) baru[k] = { kode: h.no, nama: h.name };
      }
      setKode(baru);
      await simpan(baru);
      const gagal = j.hasil.filter((r) => !r.no);
      setPesan({
        ok: !gagal.length,
        text:
          `${j.hasil.filter((r) => r.status === 'dibuat').length} barang dibuat, ${j.hasil.filter((r) => r.status === 'sudah ada').length} sudah ada. Kode tersimpan.` +
          (gagal.length ? ` Ditolak: ${gagal.map((g) => `${g.name} (${g.status})`).join('; ')}` : ''),
      });
    } catch (e) {
      setPesan({ text: e instanceof Error ? e.message : 'Gagal memproses barang bundling.' });
    } finally {
      setProses(false);
    }
  }

  async function simpanManual() {
    setProses(true);
    setPesan(null);
    try {
      const bersih: Record<string, KodeBarang> = {};
      for (const k of KUNCI) {
        const v = kode[k]?.kode?.trim();
        if (v) bersih[k] = { kode: v, nama: kode[k]?.nama || PRODUK_BUNDLING[k].namaAccurate };
      }
      await simpan(bersih);
      setPesan({ ok: true, text: 'Kode barang bundling tersimpan.' });
    } catch (e) {
      setPesan({ text: e instanceof Error ? e.message : 'Gagal menyimpan.' });
    } finally {
      setProses(false);
    }
  }

  const belum = KUNCI.filter((k) => !kode[k]?.kode).length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Barang Bundling SOP</h3>
          <p className="text-xs text-slate-500 mt-1">Kode barang Accurate untuk produk bundling. Paket dipilih otomatis dari nilai nota.</p>
        </div>
        <span className={`text-xs font-semibold ${belum ? 'text-red-700' : 'text-emerald-700'}`}>{belum ? `${belum} belum diatur` : 'Lengkap'}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {KUNCI.map((k) => (
          <label key={k} className="block">
            <span className="block text-xs font-semibold text-slate-700 mb-1">{PRODUK_BUNDLING[k].nama}</span>
            <input
              value={kode[k]?.kode ?? ''}
              onChange={(e) => setKode((s) => ({ ...s, [k]: { kode: e.target.value.toUpperCase(), nama: s[k]?.nama ?? PRODUK_BUNDLING[k].namaAccurate } }))}
              placeholder="Kode barang Accurate"
              className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-mono"
            />
          </label>
        ))}
      </div>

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

      {pesan && (
        <div className={`rounded-xl px-3 py-2 text-xs ${pesan.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          {pesan.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={cariAtauBuat} disabled={proses} className="h-10 px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-50">
          {proses ? 'Memproses…' : 'Cari / buat barang bundling (Data Lama)'}
        </button>
        <button type="button" onClick={simpanManual} disabled={proses} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">
          Simpan kode bundling
        </button>
      </div>
    </section>
  );
}
