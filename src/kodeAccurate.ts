// Pemetaan jenis kerusakan -> kode barang jasa di Accurate (diatur superadmin, disimpan di settings/kodeAccurate).
// Accurate hanya menerima kode barang yang benar-benar ada di databasenya, jadi kode tidak boleh dikarang.
import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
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
