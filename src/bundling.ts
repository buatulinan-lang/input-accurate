// Ketentuan bundling SOP MFlash (nota penjualan > Rp 50.000 wajib bundling).
// Nilai nota = total sebelum bundling. Up harga = tambahan harga bundling yang masuk ke nota.
export type ProdukBundling = 'AJ3D' | 'CJ4P' | 'CB2E' | 'EJ4V' | 'QUANTUM' | 'FIRDAUS';

// Satu produk punya kode barang berbeda di tiap database Accurate cabang, jadi barang dicocokkan dari NAMA
// (semua pola harus cocok). Kode yang dikirim ke Accurate = kode milik database cabang itu (hasil sinkron stok).
export const PRODUK_BUNDLING: Record<ProdukBundling, { nama: string; cocok: RegExp[]; hargaTetap?: number }> = {
  AJ3D: { nama: 'LUNA adapter cable micro 1 port 1.5A AJ-3D', cocok: [/\bLUNA\b/i, /\bAJ-?3D\b/i] },
  CJ4P: { nama: 'LUNA Type-C CJ4P 3A', cocok: [/\bLUNA\b/i, /\bCJ-?4P\b/i] },
  CB2E: { nama: 'LUNA Lightning CB-2E', cocok: [/\bLUNA\b/i, /LIGHTNING/i, /\bCB-?2E\b/i] },
  EJ4V: { nama: 'LUNA earphone EJ-4V', cocok: [/\bLUNA\b/i, /\bEJ-?4V\b/i] },
  QUANTUM: { nama: 'Umair Quantum', cocok: [/\bUMAIR\b/i, /\bQUANTUM\b/i], hargaTetap: 80000 },
  FIRDAUS: { nama: 'Umair Firdaus', cocok: [/\bUMAIR\b/i, /\bFIRDAUS\b/i], hargaTetap: 200000 },
};

export const cocokProduk = (p: ProdukBundling, namaBarang: string) => PRODUK_BUNDLING[p].cocok.every((r) => r.test(namaBarang));

// Satu slot = satu pcs barang; isinya pilihan produk yang boleh dipakai.
export interface TierBundling {
  min: number; // nilai nota minimal (inklusif)
  max: number; // nilai nota maksimal (inklusif)
  up: number;
  label: string;
  slot: ProdukBundling[][];
}

const LUNA3: ProdukBundling[] = ['CJ4P', 'CB2E', 'EJ4V'];
export const TIER_BUNDLING: TierBundling[] = [
  { min: 50001, max: 99999, up: 15000, label: 'LUNA adapter cable micro AJ-3D', slot: [['AJ3D']] },
  { min: 100000, max: 199999, up: 30000, label: '2 pcs LUNA Type-C CJ4P / Lightning CB-2E / earphone EJ-4V', slot: [LUNA3, LUNA3] },
  { min: 200000, max: 399999, up: 50000, label: 'LUNA Type-C CJ4P + earphone EJ-4V', slot: [['CJ4P'], ['EJ4V']] },
  { min: 400000, max: 699999, up: 80000, label: 'Umair Quantum', slot: [['QUANTUM']] },
  { min: 700000, max: 999999, up: 100000, label: 'Umair Quantum + LUNA CJ4P', slot: [['QUANTUM'], ['CJ4P']] },
  { min: 1000000, max: 1499999, up: 120000, label: 'Umair Quantum + LUNA CB-2E / EJ-4V / AJ-3D', slot: [['QUANTUM'], ['CB2E', 'EJ4V', 'AJ3D']] },
  { min: 1500000, max: 2499999, up: 150000, label: 'Umair Quantum + 2 pcs LUNA EJ-4V / AJ-3D', slot: [['QUANTUM'], ['EJ4V', 'AJ3D'], ['EJ4V', 'AJ3D']] },
  { min: 2500000, max: 4999999, up: 250000, label: 'Umair Firdaus + LUNA CJ4P + EJ-4V', slot: [['FIRDAUS'], ['CJ4P'], ['EJ4V']] },
  { min: 5000000, max: Infinity, up: 300000, label: 'Umair Firdaus + 2 pcs LUNA CB-2E / EJ-4V / AJ-3D', slot: [['FIRDAUS'], ['CB2E', 'EJ4V', 'AJ3D'], ['CB2E', 'EJ4V', 'AJ3D']] },
];

export const tierUntuk = (nilaiNota: number) => TIER_BUNDLING.find((t) => nilaiNota >= t.min && nilaiNota <= t.max) ?? null;

// Harga per baris: parfum memakai harga tetap, sisa up harga dibagi rata ke barang LUNA (sisa pembulatan ke baris LUNA pertama).
export function hargaBaris(tier: TierBundling, pilihan: ProdukBundling[]): number[] {
  const tetap = pilihan.map((p) => PRODUK_BUNDLING[p].hargaTetap ?? 0);
  const sisa = tier.up - tetap.reduce((a, b) => a + b, 0);
  const idxLuna = pilihan.map((p, i) => (PRODUK_BUNDLING[p].hargaTetap ? -1 : i)).filter((i) => i >= 0);
  if (!idxLuna.length) return tetap.map((v, i) => (i === 0 ? v + sisa : v));
  const per = Math.floor(sisa / idxLuna.length / 500) * 500;
  const out = [...tetap];
  idxLuna.forEach((i, k) => (out[i] = per + (k === 0 ? sisa - per * idxLuna.length : 0)));
  return out;
}
