import type { BranchName, ScrapGrade, UserRole, WorkStatus } from './types';

// Sama dengan daftar cabang di aplikasi MFlash lainnya (Monitoring Operasional / Daily Checklist)
export const BRANCHES: BranchName[] = [
  // SEMENTARA untuk uji coba: database Accurate "000 MFlash Klender & Ceger (Data Lama)". Hapus saat aplikasi siap dipakai cabang.
  'Data Lama',
  'Bintara',
  'Ceger',
  'Cibinong',
  'Cibubur',
  'Cikampek',
  'Cilangkap',
  'Cimanggis',
  'Cinere',
  'Condet',
  'Dramaga',
  'Jatiasih',
  'Jatibening',
  'Jatimulya',
  'Jatiwaringin',
  'Karawang',
  'Klender',
  'Pejaten',
  'Radjiman',
  'Sawangan',
  'Warbong',
];

// Perkiraan titik wilayah cabang (untuk mengurutkan cabang terdekat)
export const BRANCH_COORDS: Record<BranchName, { lat: number; lng: number }> = {
  'Data Lama': { lat: -6.2155, lng: 106.8986 },
  Bintara: { lat: -6.2266, lng: 106.9506 },
  Ceger: { lat: -6.2716, lng: 106.7125 },
  Cibinong: { lat: -6.4817, lng: 106.854 },
  Cibubur: { lat: -6.3682, lng: 106.8932 },
  Cikampek: { lat: -6.4142, lng: 107.456 },
  Cilangkap: { lat: -6.3366, lng: 106.898 },
  Cimanggis: { lat: -6.3713, lng: 106.863 },
  Cinere: { lat: -6.3349, lng: 106.7845 },
  Condet: { lat: -6.285, lng: 106.8604 },
  Dramaga: { lat: -6.5543, lng: 106.7425 },
  Jatiasih: { lat: -6.301, lng: 106.959 },
  Jatibening: { lat: -6.2575, lng: 106.9447 },
  Jatimulya: { lat: -6.2593, lng: 107.0218 },
  Jatiwaringin: { lat: -6.2706, lng: 106.9093 },
  Karawang: { lat: -6.3227, lng: 107.3376 },
  Klender: { lat: -6.2155, lng: 106.8986 },
  Pejaten: { lat: -6.2789, lng: 106.8427 },
  Radjiman: { lat: -6.206, lng: 106.96 },
  Sawangan: { lat: -6.4002, lng: 106.777 },
  Warbong: { lat: -6.251, lng: 106.833 },
};

export function distanceBetweenBranches(a: BranchName, b: BranchName): number {
  if (a === b) return 0;
  const ca = BRANCH_COORDS[a];
  const cb = BRANCH_COORDS[b];
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(cb.lat - ca.lat);
  const dLng = rad(cb.lng - ca.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(ca.lat)) * Math.cos(rad(cb.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

export const SUPERADMIN_EMAILS = [
  'ibrahim.mflash@gmail.com',
  'prana.hadi.ff@gmail.com',
];

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPERADMIN: 'Superadmin',
  PURCHASING: 'Purchasing',
  CREW_STORE: 'Crew Store',
  TEKNISI: 'Teknisi',
  STORE_LEADER: 'Store Leader',
  OWNER: 'Owner (lihat saja)',
};

export const WORK_STATUSES: WorkStatus[] = [
  'Belum dikerjakan',
  'Diagnosa',
  'Menunggu sparepart',
  'Sedang dikerjakan',
  'QC',
  'Selesai',
];

export const SCRAP_GRADES: ScrapGrade[] = [
  'Grade A - Fungsi Sebagian',
  'Grade B - Mati Total / Kanibal',
  'Grade C - Limbah PCB / Logam',
];

export const SERVICE_CATEGORIES = [
  'SERVICE HP',
  'SERVICE LAPTOP',
  'SERVICE CPU',
  'SERVICE PRINTER',
  'OTHER',
] as const;

export const ACCESSORIES_OPTIONS = [
  'Charger',
  'Casing',
  'SIM card',
  'Memory card',
  'Tas',
  'Unit saja',
] as const;

export interface DamagePreset {
  label: string;
  jasaName: string;
  fee: number;
  requiresPart: boolean;
  isZSeries?: boolean;
}

export const DAMAGE_PRESETS: DamagePreset[] = [
  { label: 'LCD', jasaName: 'JS LCD INTERFACE', fee: 250000, requiresPart: true },
  { label: 'Baterai', jasaName: 'JS BATERAI', fee: 100000, requiresPart: true },
  { label: 'Konektor cas', jasaName: 'JS KONEKTOR CAS', fee: 100000, requiresPart: true },
  { label: 'Kamera', jasaName: 'JS KAMERA', fee: 150000, requiresPart: true },
  { label: 'Tombol / Flexible', jasaName: 'JS FLEXIBLE NORMAL', fee: 100000, requiresPart: false },
  { label: 'Flexible Z Series', jasaName: 'JS FLEXIBLE Z SERIES', fee: 700000, requiresPart: false, isZSeries: true },
  { label: 'Back glass', jasaName: 'JS BACK GLASS', fee: 150000, requiresPart: false },
  { label: 'Keyboard Laptop', jasaName: 'JS KEYBOARD', fee: 150000, requiresPart: true },
  { label: 'SSD / RAM Upgrade', jasaName: 'JS SSD / RAM', fee: 100000, requiresPart: true },
  { label: 'Mati total (Cek)', jasaName: 'JASA CEK MATI TOTAL', fee: 0, requiresPart: false },
  { label: 'Ganti mesin / IC', jasaName: 'JS GANTI MESIN', fee: 500000, requiresPart: false },
  { label: 'Software / Flashing', jasaName: 'JS SOFTWARE', fee: 100000, requiresPart: false },
];

export function calcQcFee(preset: DamagePreset): number {
  if (preset.fee <= 0) return 0;
  if (preset.isZSeries) return Math.round((preset.fee * 3) / 7);
  return Math.max(10000, Math.round(preset.fee * 0.1));
}

export function formatRp(n: number): string {
  return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
}

export function formatDateTime(ts: unknown): string {
  if (!ts) return '-';
  let date: Date | null = null;
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  }
  if (!date || Number.isNaN(date.getTime())) return '-';
  return (
    date.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }) +
    ' · ' +
    date.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    })
  );
}

export function daysRemaining(dueDate: string): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const parts = dueDate.split('-').map(Number);
  if (parts.length !== 3) return 0;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function makeEmptyStockMap(): Record<BranchName, number> {
  return Object.fromEntries(BRANCHES.map((b) => [b, 0])) as Record<BranchName, number>;
}

export interface MFlashBranchSlot {
  slotId: string;
  branchOrder: number;
  branchCode: string;
  defaultName: string;
}

// Satu slot = satu database Accurate. Nama slot memuat nama cabang yang dicakup (mis. 'MFlash Klender & Ceger').
export const DEFAULT_19_BRANCHES: MFlashBranchSlot[] = [
  { slotId: 'branch-01', branchOrder: 1, branchCode: 'MF-01', defaultName: 'MFlash Bintara' },
  { slotId: 'branch-02', branchOrder: 2, branchCode: 'MF-02', defaultName: 'MFlash Ceger' },
  { slotId: 'branch-03', branchOrder: 3, branchCode: 'MF-03', defaultName: 'MFlash Cibinong' },
  { slotId: 'branch-04', branchOrder: 4, branchCode: 'MF-04', defaultName: 'MFlash Cibubur' },
  { slotId: 'branch-05', branchOrder: 5, branchCode: 'MF-05', defaultName: 'MFlash Cikampek' },
  { slotId: 'branch-06', branchOrder: 6, branchCode: 'MF-06', defaultName: 'MFlash Cilangkap' },
  { slotId: 'branch-07', branchOrder: 7, branchCode: 'MF-07', defaultName: 'MFlash Cimanggis' },
  { slotId: 'branch-08', branchOrder: 8, branchCode: 'MF-08', defaultName: 'MFlash Cinere' },
  { slotId: 'branch-09', branchOrder: 9, branchCode: 'MF-09', defaultName: 'MFlash Condet' },
  { slotId: 'branch-10', branchOrder: 10, branchCode: 'MF-10', defaultName: 'MFlash Dramaga' },
  { slotId: 'branch-11', branchOrder: 11, branchCode: 'MF-11', defaultName: 'MFlash Jatiasih' },
  { slotId: 'branch-12', branchOrder: 12, branchCode: 'MF-12', defaultName: 'MFlash Jatibening' },
  { slotId: 'branch-13', branchOrder: 13, branchCode: 'MF-13', defaultName: 'MFlash Jatimulya' },
  { slotId: 'branch-14', branchOrder: 14, branchCode: 'MF-14', defaultName: 'MFlash Jatiwaringin' },
  { slotId: 'branch-15', branchOrder: 15, branchCode: 'MF-15', defaultName: 'MFlash Karawang' },
  { slotId: 'branch-16', branchOrder: 16, branchCode: 'MF-16', defaultName: 'MFlash Klender' },
  { slotId: 'branch-17', branchOrder: 17, branchCode: 'MF-17', defaultName: 'MFlash Pejaten' },
  { slotId: 'branch-18', branchOrder: 18, branchCode: 'MF-18', defaultName: 'MFlash Radjiman' },
  { slotId: 'branch-19', branchOrder: 19, branchCode: 'MF-19', defaultName: 'MFlash Sawangan' },
  { slotId: 'branch-20', branchOrder: 20, branchCode: 'MF-20', defaultName: 'MFlash Warbong' },
];
