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
const normal = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
// Kode jasa tiap database berbeda: yang disimpan adalah NAMA jasanya, lalu dicari kodenya di database cabang
export function cariJasaDiCabang(simpanan: KodeBarang | undefined, daftar: JasaAccurate[]): JasaAccurate | undefined {
  if (!simpanan) return undefined;
  const n = normal(simpanan.nama || '');
  return daftar.find((x) => normal(x.name) === n);
}
