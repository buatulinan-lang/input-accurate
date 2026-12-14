import type { BranchName, ScrapGrade, UserRole, WorkStatus } from './types';

export const BRANCHES: BranchName[] = [
  'Pejaten',
  'Bekasi',
  'Depok',
  'Tangerang',
  'Bogor',
  'Bandung',
];

export const BRANCH_COORDS: Record<BranchName, { lat: number; lng: number }> = {
  Pejaten: { lat: -6.2789, lng: 106.8427 },
  Depok: { lat: -6.3856, lng: 106.8307 },
  Bekasi: { lat: -6.2383, lng: 106.9756 },
  Tangerang: { lat: -6.1783, lng: 106.6319 },
  Bogor: { lat: -6.5971, lng: 106.806 },
  Bandung: { lat: -6.9175, lng: 107.6191 },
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
  return {
    Pejaten: 0,
    Bekasi: 0,
    Depok: 0,
    Tangerang: 0,
    Bogor: 0,
    Bandung: 0,
  };
}

export interface MFlashBranchSlot {
  slotId: string;
  branchOrder: number;
  branchCode: string;
  defaultName: string;
}

export const DEFAULT_19_BRANCHES: MFlashBranchSlot[] = [
  { slotId: 'branch-01', branchOrder: 1, branchCode: 'MF-01', defaultName: 'Cabang 01 (Menunggu Sync Accurate)' },
  { slotId: 'branch-02', branchOrder: 2, branchCode: 'MF-02', defaultName: 'Cabang 02 (Menunggu Sync Accurate)' },
  { slotId: 'branch-03', branchOrder: 3, branchCode: 'MF-03', defaultName: 'Cabang 03 (Menunggu Sync Accurate)' },
  { slotId: 'branch-04', branchOrder: 4, branchCode: 'MF-04', defaultName: 'Cabang 04 (Menunggu Sync Accurate)' },
  { slotId: 'branch-05', branchOrder: 5, branchCode: 'MF-05', defaultName: 'Cabang 05 (Menunggu Sync Accurate)' },
  { slotId: 'branch-06', branchOrder: 6, branchCode: 'MF-06', defaultName: 'Cabang 06 (Menunggu Sync Accurate)' },
  { slotId: 'branch-07', branchOrder: 7, branchCode: 'MF-07', defaultName: 'Cabang 07 (Menunggu Sync Accurate)' },
  { slotId: 'branch-08', branchOrder: 8, branchCode: 'MF-08', defaultName: 'Cabang 08 (Menunggu Sync Accurate)' },
  { slotId: 'branch-09', branchOrder: 9, branchCode: 'MF-09', defaultName: 'Cabang 09 (Menunggu Sync Accurate)' },
  { slotId: 'branch-10', branchOrder: 10, branchCode: 'MF-10', defaultName: 'Cabang 10 (Menunggu Sync Accurate)' },
  { slotId: 'branch-11', branchOrder: 11, branchCode: 'MF-11', defaultName: 'Cabang 11 (Menunggu Sync Accurate)' },
  { slotId: 'branch-12', branchOrder: 12, branchCode: 'MF-12', defaultName: 'Cabang 12 (Menunggu Sync Accurate)' },
  { slotId: 'branch-13', branchOrder: 13, branchCode: 'MF-13', defaultName: 'Cabang 13 (Menunggu Sync Accurate)' },
  { slotId: 'branch-14', branchOrder: 14, branchCode: 'MF-14', defaultName: 'Cabang 14 (Menunggu Sync Accurate)' },
  { slotId: 'branch-15', branchOrder: 15, branchCode: 'MF-15', defaultName: 'Cabang 15 (Menunggu Sync Accurate)' },
  { slotId: 'branch-16', branchOrder: 16, branchCode: 'MF-16', defaultName: 'Cabang 16 (Menunggu Sync Accurate)' },
  { slotId: 'branch-17', branchOrder: 17, branchCode: 'MF-17', defaultName: 'Cabang 17 (Menunggu Sync Accurate)' },
  { slotId: 'branch-18', branchOrder: 18, branchCode: 'MF-18', defaultName: 'Cabang 18 (Menunggu Sync Accurate)' },
  { slotId: 'branch-19', branchOrder: 19, branchCode: 'MF-19', defaultName: 'Cabang 19 (Menunggu Sync Accurate)' },
];
