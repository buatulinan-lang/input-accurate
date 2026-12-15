import React, { useEffect, useState } from 'react';
import { doc, panggilServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { BRANCHES, DAMAGE_PRESETS } from '../constants';
import { KODE_DOC, muatJasaCabang, useKodeAccurate, type KodeBarang } from '../kodeAccurate';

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
  const [membuat, setMembuat] = useState(false);
  // database Accurate sumber daftar jasa (yang disimpan NAMA jasanya; kodenya dicari ulang per cabang saat input)
  const [cabangSumber, setCabangSumber] = useState<string>('Data Lama');

  // Membuat barang jasa yang belum ada, HANYA di database uji "Data Lama", lalu memasangkannya otomatis
  async function buatJasaUji() {
    const perlu: Array<{ label: string; name: string; harga: number }> = [];
    for (const p of DAMAGE_PRESETS) {
      if (pilihan[p.label]) continue;
      perlu.push({ label: p.label, name: p.jasaName.toUpperCase(), harga: p.fee });
    }
    if (!qc) perlu.push({ label: '__QC__', name: 'JASA QC MFLASH CARE', harga: 0 });
    if (!perlu.length) {
      setPesan({ ok: true, text: 'Semua kerusakan dan JASA QC sudah punya kode.' });
      return;
    }
    if (!window.confirm(`Buat ${perlu.length} barang jasa baru di database Accurate uji "Data Lama"?\n\n${perlu.map((x) => '• ' + x.name).join('\n')}`)) return;
    setMembuat(true);
    setPesan(null);
    try {
      const j = (await panggilServer('buat_jasa_uji', { items: perlu.map((x) => ({ name: x.name, harga: x.harga })) })) as {
        hasil: Array<{ name: string; no: string; status: string }>;
      };
      const baru = { ...pilihan };
      let qcBaru = qc;
      for (const x of perlu) {
        const h = j.hasil.find((r) => r.name === x.name);
        if (!h?.no) continue;
        if (x.label === '__QC__') qcBaru = h.no;
        else baru[x.label] = h.no;
      }
      setPilihan(baru);
      setQc(qcBaru);
      await muatDaftar();
      const gagal = j.hasil.filter((r) => !r.no);
      setPesan({
        ok: gagal.length === 0,
        text:
          `${j.hasil.filter((r) => r.status === 'dibuat').length} jasa dibuat, ${j.hasil.filter((r) => r.status === 'sudah ada').length} sudah ada.` +
          (gagal.length ? ` Ditolak: ${gagal.map((g) => `${g.name} (${g.status})`).join('; ')}` : ' Periksa pilihan lalu tekan Simpan kode jasa.'),
      });
    } catch (e) {
      setPesan({ text: e instanceof Error ? e.message : 'Gagal membuat jasa di Accurate.' });
    } finally {
      setMembuat(false);
    }
  }

  useEffect(() => {
    setPilihan(Object.fromEntries(Object.entries(tersimpan.jasa).map(([k, v]) => [k, v.kode])));
    setQc(tersimpan.qc?.kode ?? '');
  }, [tersimpan]);

  async function muatDaftar(segarkan = true) {
    setMemuat(true);
    setGalat(null);
    try {
      const semua = (await muatJasaCabang(cabangSumber, segarkan)).map((x) => ({ no: x.no, name: x.name, unitPrice: x.unitPrice }));
      setDaftar(semua);
      if (!semua.length) setGalat(`Tidak ada barang bertipe Jasa di database Accurate cabang ${cabangSumber}.`);
    } catch (e) {
      setDaftar([]);
      setGalat(e instanceof Error ? e.message : 'Gagal membaca daftar jasa dari Accurate.');
    } finally {
      setMemuat(false);
    }
  }

  useEffect(() => {
    muatDaftar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabangSumber]);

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
        bundling: tersimpan.bundling ?? {},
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
            Pilih barang jasa untuk tiap jenis kerusakan dan JASA QC MFLASH CARE. Yang disimpan adalah <b>nama jasanya</b>;
            saat input, kodenya dicari otomatis di database Accurate cabang masing-masing (kode tiap database berbeda),
            jadi nama jasa harus sama di semua database. Daftar dibaca dari database yang dipilih (hanya baca).
          </p>
          <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700">
            Ambil daftar dari database cabang
            <select
              value={cabangSumber}
              onChange={(e) => setCabangSumber(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 px-2 text-xs bg-white"
            >
              {BRANCHES.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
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

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => muatDaftar(true)}
          disabled={memuat}
          className="h-10 px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-50"
        >
          {memuat ? 'Memuat daftar jasa…' : 'Muat ulang daftar jasa'}
        </button>
        <button
          type="button"
          onClick={buatJasaUji}
          disabled={membuat || memuat}
          className="h-10 px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-50"
          title="Hanya untuk database uji Data Lama"
        >
          {membuat ? 'Membuat jasa…' : 'Buat jasa yang belum ada (Data Lama)'}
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
