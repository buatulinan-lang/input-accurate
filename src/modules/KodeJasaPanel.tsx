import React, { useEffect, useState } from 'react';
import { doc, panggilServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { DAMAGE_PRESETS } from '../constants';
import { KODE_DOC, useKodeAccurate, type KodeBarang } from '../kodeAccurate';

interface JasaAccurate {
  no: string;
  name: string;
  unitPrice?: number;
}

// Superadmin memilih kode jasa Accurate untuk tiap jenis kerusakan dan untuk JASA QC MFLASH CARE.
// Pilihan diambil dari daftar barang bertipe Jasa di database Accurate (hanya baca), tidak diketik manual.
export default function KodeJasaPanel() {
  const tersimpan = useKodeAccurate();
  const [daftar, setDaftar] = useState<JasaAccurate[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [pilihan, setPilihan] = useState<Record<string, string>>({});
  const [qc, setQc] = useState('');
  const [menyimpan, setMenyimpan] = useState(false);
  const [pesan, setPesan] = useState<{ ok?: boolean; text: string } | null>(null);

  useEffect(() => {
    setPilihan(Object.fromEntries(Object.entries(tersimpan.jasa).map(([k, v]) => [k, v.kode])));
    setQc(tersimpan.qc?.kode ?? '');
  }, [tersimpan]);

  async function muatDaftar() {
    setMemuat(true);
    setGalat(null);
    try {
      const semua: JasaAccurate[] = [];
      for (let page = 1; page <= 5; page++) {
        const j = (await panggilServer('contoh_barang', {
          n: 100,
          filter: [
            ['filter.itemType.op', 'EQUAL'],
            ['filter.itemType.val[0]', 'SERVICE'],
            ['sp.page', String(page)],
          ],
        })) as { d?: JasaAccurate[]; sp?: { pageCount?: number } };
        semua.push(...(j.d ?? []));
        if (!j.sp?.pageCount || page >= j.sp.pageCount) break;
      }
      semua.sort((a, b) => a.name.localeCompare(b.name));
      setDaftar(semua);
      if (!semua.length) setGalat('Tidak ada barang bertipe Jasa di database Accurate ini.');
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Gagal membaca daftar jasa dari Accurate.');
    } finally {
      setMemuat(false);
    }
  }

  useEffect(() => {
    muatDaftar();
  }, []);

  const cari = (kode: string): KodeBarang | undefined => {
    if (!kode) return undefined;
    const j = daftar.find((x) => x.no === kode);
    const lama = Object.values(tersimpan.jasa).find((x) => x.kode === kode) ?? (tersimpan.qc?.kode === kode ? tersimpan.qc : undefined);
    return { kode, nama: j?.name ?? lama?.nama ?? kode };
  };

  async function simpan() {
    setMenyimpan(true);
    setPesan(null);
    try {
      const jasa: Record<string, KodeBarang> = {};
      for (const p of DAMAGE_PRESETS) {
        const k = cari(pilihan[p.label] ?? '');
        if (k) jasa[p.label] = k;
      }
      const qcK = cari(qc);
      await setDoc(doc(db, KODE_DOC.koleksi, KODE_DOC.id), {
        jasa,
        ...(qcK ? { qc: qcK } : {}),
        updatedAt: serverTimestamp(),
      });
      setPesan({ ok: true, text: 'Kode jasa Accurate tersimpan.' });
    } catch (e) {
      setPesan({ text: e instanceof Error ? e.message : 'Gagal menyimpan.' });
    } finally {
      setMenyimpan(false);
    }
  }

  const opsi = (nilai: string) => (
    <>
      <option value="">— Belum diatur —</option>
      {nilai && !daftar.some((d) => d.no === nilai) && <option value={nilai}>{cari(nilai)?.nama} ({nilai})</option>}
      {daftar.map((d) => (
        <option key={d.no} value={d.no}>
          {d.name} ({d.no}){d.unitPrice ? ` · Rp ${Number(d.unitPrice).toLocaleString('id-ID')}` : ''}
        </option>
      ))}
    </>
  );

  const belum = DAMAGE_PRESETS.filter((p) => !pilihan[p.label]).length + (qc ? 0 : 1);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Kode Jasa Accurate</h3>
          <p className="text-xs text-slate-500 mt-1">
            Pilih barang jasa di Accurate untuk tiap jenis kerusakan dan JASA QC MFLASH CARE. Tanpa kode yang benar,
            Accurate menolak Pengiriman Pesanan. Daftar dibaca dari database Accurate (hanya baca).
          </p>
        </div>
        <span className={`text-xs font-semibold ${belum ? 'text-red-700' : 'text-emerald-700'}`}>
          {belum ? `${belum} belum diatur` : 'Lengkap'}
        </span>
      </div>

      {galat && <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">{galat}</div>}

      <div className="grid gap-3 sm:grid-cols-2">
        {DAMAGE_PRESETS.map((p) => (
          <label key={p.label} className="block">
            <span className="block text-xs font-semibold text-slate-700 mb-1">{p.label}</span>
            <select
              value={pilihan[p.label] ?? ''}
              onChange={(e) => setPilihan((s) => ({ ...s, [p.label]: e.target.value }))}
              disabled={memuat}
              className="w-full h-10 rounded-xl border border-slate-300 px-2 text-xs bg-white"
            >
              {opsi(pilihan[p.label] ?? '')}
            </select>
          </label>
        ))}
        <label className="block sm:col-span-2">
          <span className="block text-xs font-semibold text-slate-700 mb-1">JASA QC MFLASH CARE</span>
          <select
            value={qc}
            onChange={(e) => setQc(e.target.value)}
            disabled={memuat}
            className="w-full h-10 rounded-xl border border-slate-300 px-2 text-xs bg-white"
          >
            {opsi(qc)}
          </select>
          {!memuat && daftar.length > 0 && !daftar.some((d) => /QC/i.test(d.name)) && (
            <span className="block text-[11px] text-amber-700 mt-1">
              Belum ada barang jasa "JASA QC MFLASH CARE" di Accurate. Buat dulu di Accurate (tipe Jasa), lalu tekan Muat ulang.
            </span>
          )}
        </label>
      </div>

      {pesan && (
        <div className={`rounded-xl px-3 py-2 text-xs ${pesan.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          {pesan.text}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={muatDaftar}
          disabled={memuat}
          className="h-10 px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-50"
        >
          {memuat ? 'Memuat daftar jasa…' : 'Muat ulang daftar jasa'}
        </button>
        <button
          type="button"
          onClick={simpan}
          disabled={menyimpan || memuat}
          className="h-10 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
        >
          {menyimpan ? 'Menyimpan…' : 'Simpan kode jasa'}
        </button>
      </div>
    </section>
  );
}
