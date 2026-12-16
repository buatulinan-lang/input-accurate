// Pemetaan jenis kerusakan -> kode barang jasa di Accurate (diatur superadmin, disimpan di settings/kodeAccurate).
// Accurate hanya menerima kode barang yang benar-benar ada di databasenya, jadi kode tidak boleh dikarang.
import { useEffect, useState } from 'react';
import { doc, onSnapshot, panggilServer } from 'firebase/firestore';
import { db } from './firebase';

export interface KodeBarang {
  kode: string;
  nama: string;
}

export interface KodeAccurate {
  jasa: Record<string, KodeBarang>; // kunci = label kerusakan di DAMAGE_PRESETS
  qc?: KodeBarang; // JASA QC MFLASH CARE
  bundling?: Record<string, KodeBarang>; // kunci = ProdukBundling (lihat bundling.ts)
}

export const KODE_DOC = { koleksi: 'settings', id: 'kodeAccurate' } as const;

export function useKodeAccurate(): KodeAccurate {
  const [val, setVal] = useState<KodeAccurate>({ jasa: {} });
  useEffect(
    () =>
      onSnapshot(
        doc(db, KODE_DOC.koleksi, KODE_DOC.id),
        (snap) => {
          const d = snap.data() as Partial<KodeAccurate> | undefined;
          setVal({ jasa: d?.jasa ?? {}, qc: d?.qc, bundling: d?.bundling ?? {} });
        },
        () => setVal({ jasa: {} })
      ),
    []
  );
  return val;
}

// Daftar barang jasa di database Accurate cabang tertentu (hanya baca, disimpan sementara per cabang).
export interface JasaAccurate {
  no: string;
  name: string;
  unitPrice?: number;
}
const CACHE_JASA = new Map<string, { t: number; d: JasaAccurate[] }>();
export async function muatJasaCabang(cabang: string, segarkan = false): Promise<JasaAccurate[]> {
  const c = CACHE_JASA.get(cabang);
  if (!segarkan && c && Date.now() - c.t < 10 * 60 * 1000) return c.d;
  const j = (await panggilServer('jasa_cabang', { cabang })) as { hasil?: JasaAccurate[] };
  const d = (j.hasil ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
  CACHE_JASA.set(cabang, { t: Date.now(), d });
  return d;
}
export function useJasaCabang(cabang: string): { daftar: JasaAccurate[]; memuat: boolean; galat: string | null } {
  const [st, setSt] = useState<{ daftar: JasaAccurate[]; memuat: boolean; galat: string | null }>({ daftar: [], memuat: true, galat: null });
  useEffect(() => {
    let batal = false;
    setSt((s) => ({ ...s, memuat: true, galat: null }));
    muatJasaCabang(cabang)
      .then((d) => !batal && setSt({ daftar: d, memuat: false, galat: null }))
      .catch((e) => !batal && setSt({ daftar: [], memuat: false, galat: e instanceof Error ? e.message : 'Gagal membaca jasa Accurate' }));
    return () => {
      batal = true;
    };
  }, [cabang]);
  return st;
}
// Nama barang jasa standar MFlash di Accurate (sama di semua database cabang; kodenya berbeda per database).
// Diambil dari faktur penjualan 30 hari terakhir. Dipakai bila superadmin belum memilih jasa sendiri.
export const JASA_STANDAR: Record<string, string[]> = {
  LCD: ['JS HP LCD - INTERFACE'],
  Baterai: ['JS HP BATERAI - INTERFACE'],
  'Konektor cas': ['JS HP PAPAN CAS - NORMAL'],
  Kamera: ['JS HP KAMERA - NORMAL'],
  'Tombol / Flexible': ['JS HP FLEXBILE - NORMAL', 'JS HP FLEXIBLE - NORMAL'],
  'Flexible Z Series': ['JS ALL Z & S SERIES - NORMAL', 'JS HP ALL Z & S SERIES - NORMAL'],
  'Back glass': ['JS HP BACKDOOR - NORMAL'],
  'Keyboard Laptop': ['JS LP KEYBOARD - NORMAL', 'JS LP KEYBOARD - INTERFACE'],
  'SSD / RAM Upgrade': ['JS LP GANTI SSD - INTERFACE', 'JS LP GANTI RAM - INTERFACE'],
  'Mati total (Cek)': ['JS HP - MATI TOTAL'],
  'Ganti mesin / IC': ['JS HP GANTI MESIN - NORMAL', 'JS HP - MATI TOTAL'],
  'Software / Flashing': ['JS HP SOFTWARE - NORMAL'],
};
export const QC_STANDAR = ['JASA QC', 'JASA QC MFLASH CARE'];

const normal = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
// Kode jasa tiap database berbeda: yang dicocokkan adalah NAMA jasanya, lalu dicari kodenya di database cabang.
// Urutan: pilihan superadmin (bila ada) → nama standar MFlash.
export function cariJasaDiCabang(
  simpanan: KodeBarang | undefined,
  daftar: JasaAccurate[],
  standar: string[] = []
): JasaAccurate | undefined {
  const calon = [simpanan?.nama, ...standar].filter((x): x is string => Boolean(x)).map(normal);
  for (const n of calon) {
    const ketemu = daftar.find((x) => normal(x.name) === n);
    if (ketemu) return ketemu;
  }
  return undefined;
}
