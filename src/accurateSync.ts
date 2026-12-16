import { useEffect, useState } from 'react';
import { doc, onSnapshot, panggilServer, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { supabase } from './supabase';

async function panggilRpc(fn: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
}
import type { AccurateSecretRecord, InventoryItem, UserProfile } from './types';

export const GENERAL_SECRET_SLOT_ID = 'general-secret-key';
export const SYNC_SCHEDULE_DOC = { koleksi: 'settings', id: 'syncSchedule' } as const;
export const CONFIGURED_BRANCHES_DOC = { koleksi: 'settings', id: 'configuredBranches' } as const;

export interface ConfiguredBranchEntry {
  slotId: string;
  branchOrder: number;
  branchCode: string;
  branchName: string;
  stockKey: string;
}

export function resolveBranchStockKey(branchName: string): string {
  const clean = branchName.trim();
  return /data lama/i.test(clean) ? 'Data Lama' : clean;
}

export function extractConfiguredBranches(
  secrets: AccurateSecretRecord[]
): ConfiguredBranchEntry[] {
  return secrets
    .filter(
      (s) =>
        s.slotId !== GENERAL_SECRET_SLOT_ID &&
        s.kind !== 'GENERAL_SECRET' &&
        Boolean(s.isConfigured) &&
        s.active !== false
    )
    .sort((a, b) => (Number(a.branchOrder) || 0) - (Number(b.branchOrder) || 0) || a.slotId.localeCompare(b.slotId))
    .map((s) => {
      const name = (s.branchName || s.slotId).trim();
      return {
        slotId: s.slotId,
        branchOrder: Number(s.branchOrder) || 0,
        branchCode: (s.branchCode || s.slotId.toUpperCase()).trim(),
        branchName: name,
        stockKey: resolveBranchStockKey(name),
      };
    });
}

export function useConfiguredBranches(active = true): {
  branches: ConfiguredBranchEntry[];
  loaded: boolean;
} {
  const [branches, setBranches] = useState<ConfiguredBranchEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!active) return;
    return onSnapshot(
      doc(db, CONFIGURED_BRANCHES_DOC.koleksi, CONFIGURED_BRANCHES_DOC.id),
      (snap) => {
        if (!snap.exists()) {
          setBranches([]);
          setLoaded(true);
          return;
        }
        const d = snap.data() as { branches?: unknown } | undefined;
        const raw = Array.isArray(d?.branches) ? d.branches : [];
        const parsed: ConfiguredBranchEntry[] = raw
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x) => {
            const name = String(x.branchName || x.slotId || '').trim();
            return {
              slotId: String(x.slotId || ''),
              branchOrder: Number(x.branchOrder) || 0,
              branchCode: String(x.branchCode || '').trim(),
              branchName: name,
              stockKey: String(x.stockKey || resolveBranchStockKey(name)).trim(),
            };
          })
          .filter((x) => Boolean(x.slotId && x.branchName))
          .sort((a, b) => a.branchOrder - b.branchOrder || a.slotId.localeCompare(b.slotId));
        setBranches(parsed);
        setLoaded(true);
      },
      () => {
        setBranches([]);
        setLoaded(true);
      }
    );
  }, [active]);

  return { branches, loaded };
}

export async function publishConfiguredBranches(
  branches: ConfiguredBranchEntry[],
  currentUser: UserProfile
): Promise<void> {
  // Hanya metadata publik cabang (slotId, urutan, kode, nama); tidak pernah menyimpan token/rahasia.
  await setDoc(doc(db, CONFIGURED_BRANCHES_DOC.koleksi, CONFIGURED_BRANCHES_DOC.id), {
    branches,
    updatedByUid: currentUser.uid,
    updatedByName: currentUser.displayName,
    updatedAt: serverTimestamp(),
  });
}

// Kunci barang dari nama (huruf besar, tanpa spasi ganda) dan id dokumen yang stabil untuk nama itu
export function kunciNamaBarang(nama: string): string {
  return nama.replace(/\s+/g, ' ').trim().toUpperCase();
}
export function idBarangDariNama(kunci: string): string {
  let h = 5381;
  for (let i = 0; i < kunci.length; i++) h = ((h << 5) + h + kunci.charCodeAt(i)) >>> 0;
  const slug = kunci.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return `acc-nm-${slug}-${h.toString(36)}`;
}

export function getBranchStockQty(
  item: InventoryItem,
  branch: Pick<ConfiguredBranchEntry, 'branchName' | 'stockKey'>
): number {
  const stockMap = item.stockByBranch || {};
  if (branch.stockKey in stockMap) {
    return Math.max(0, Number(stockMap[branch.stockKey]) || 0);
  }
  if (branch.branchName in stockMap) {
    return Math.max(0, Number(stockMap[branch.branchName]) || 0);
  }
  const stripped = branch.branchName.replace(/^mflash\s+/i, '').trim();
  if (stripped && stripped in stockMap) {
    return Math.max(0, Number(stockMap[stripped]) || 0);
  }
  const targets = new Set(
    [branch.stockKey, branch.branchName, stripped].filter(Boolean).map((s) => s.toLowerCase())
  );
  for (const [k, v] of Object.entries(stockMap)) {
    if (targets.has(k.trim().toLowerCase())) {
      return Math.max(0, Number(v) || 0);
    }
  }
  return 0;
}

export interface SyncScheduleConfig {
  enabled: boolean;
  times: string[]; // format "HH:MM", terurut naik
  days: number[]; // 0=Minggu, 1=Senin, ..., 6=Sabtu
  lastRunAtIso?: string;
  lastRunSlotKey?: string; // "YYYY-MM-DD HH:MM" agar tidak dobel di menit yang sama
  lastRunSource?: 'MANUAL' | 'SCHEDULED';
  lastRunSummary?: string;
  updatedByUid?: string;
  updatedByName?: string;
  updatedAt?: unknown;
}

export const DEFAULT_SYNC_SCHEDULE: SyncScheduleConfig = {
  enabled: false,
  times: ['08:00', '13:00', '18:00'],
  days: [1, 2, 3, 4, 5, 6],
};

export const WEEKDAY_OPTIONS: Array<{ day: number; short: string; label: string }> = [
  { day: 1, short: 'Sen', label: 'Senin' },
  { day: 2, short: 'Sel', label: 'Selasa' },
  { day: 3, short: 'Rab', label: 'Rabu' },
  { day: 4, short: 'Kam', label: 'Kamis' },
  { day: 5, short: 'Jum', label: 'Jumat' },
  { day: 6, short: 'Sab', label: 'Sabtu' },
  { day: 0, short: 'Min', label: 'Minggu' },
];

export const QUICK_TIME_PRESETS = ['08:00', '10:00', '13:00', '17:00', '21:00'] as const;

export function normalizeTimeHHMM(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (Number.isNaN(hh) || Number.isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function sanitizeTimes(list: unknown): string[] {
  if (!Array.isArray(list)) return [...DEFAULT_SYNC_SCHEDULE.times];
  const unique = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const norm = normalizeTimeHHMM(item);
    if (norm) unique.add(norm);
  }
  return Array.from(unique).sort();
}

export function sanitizeDays(list: unknown): number[] {
  if (!Array.isArray(list)) return [...DEFAULT_SYNC_SCHEDULE.days];
  const unique = new Set<number>();
  for (const item of list) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && n <= 6) unique.add(n);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function getCurrentLocalSlotKey(now = new Date()): {
  slotKey: string;
  hhmm: string;
  day: number;
} {
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const hhmm = `${hh}:${mm}`;
  return {
    slotKey: `${y}-${mo}-${d} ${hhmm}`,
    hhmm,
    day: now.getDay(),
  };
}

export function getNextScheduledRunLabel(
  schedule: SyncScheduleConfig,
  now = new Date()
): string {
  if (!schedule.enabled) return 'Jadwal otomatis nonaktif';
  const times = sanitizeTimes(schedule.times);
  const days = new Set(sanitizeDays(schedule.days));
  if (times.length === 0 || days.size === 0) return 'Belum ada hari atau jam dipilih';

  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  for (let offset = 0; offset < 8; offset += 1) {
    const candidateDay = (now.getDay() + offset) % 7;
    if (!days.has(candidateDay)) continue;

    for (const t of times) {
      const [h, m] = t.split(':').map(Number);
      const mins = h * 60 + m;
      if (offset === 0 && mins <= currentMinutes) continue;
      if (offset === 0) return `Hari ini · ${t}`;
      if (offset === 1) return `Besok (${dayNames[candidateDay]}) · ${t}`;
      return `${dayNames[candidateDay]} · ${t}`;
    }
  }

  return 'Menunggu jadwal berikutnya';
}

export function useSyncSchedule(active = true): {
  schedule: SyncScheduleConfig;
  loaded: boolean;
} {
  const [schedule, setSchedule] = useState<SyncScheduleConfig>(DEFAULT_SYNC_SCHEDULE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!active) return;
    return onSnapshot(
      doc(db, SYNC_SCHEDULE_DOC.koleksi, SYNC_SCHEDULE_DOC.id),
      (snap) => {
        if (!snap.exists()) {
          setSchedule(DEFAULT_SYNC_SCHEDULE);
          setLoaded(true);
          return;
        }
        const d = snap.data() as Partial<SyncScheduleConfig>;
        setSchedule({
          enabled: Boolean(d.enabled),
          times: Array.isArray(d.times) ? sanitizeTimes(d.times) : DEFAULT_SYNC_SCHEDULE.times,
          days: Array.isArray(d.days) ? sanitizeDays(d.days) : DEFAULT_SYNC_SCHEDULE.days,
          lastRunAtIso: typeof d.lastRunAtIso === 'string' ? d.lastRunAtIso : undefined,
          lastRunSlotKey: typeof d.lastRunSlotKey === 'string' ? d.lastRunSlotKey : undefined,
          lastRunSource:
            d.lastRunSource === 'MANUAL' || d.lastRunSource === 'SCHEDULED'
              ? d.lastRunSource
              : undefined,
          lastRunSummary: typeof d.lastRunSummary === 'string' ? d.lastRunSummary : undefined,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
          updatedByName: typeof d.updatedByName === 'string' ? d.updatedByName : undefined,
          updatedAt: d.updatedAt,
        });
        setLoaded(true);
      },
      () => {
        setSchedule(DEFAULT_SYNC_SCHEDULE);
        setLoaded(true);
      }
    );
  }, [active]);

  return { schedule, loaded };
}

export async function saveSyncSchedule(
  patch: Partial<SyncScheduleConfig>,
  currentUser: UserProfile
): Promise<void> {
  await setDoc(
    doc(db, SYNC_SCHEDULE_DOC.koleksi, SYNC_SCHEDULE_DOC.id),
    {
      ...patch,
      ...(patch.times !== undefined ? { times: sanitizeTimes(patch.times) } : {}),
      ...(patch.days !== undefined ? { days: sanitizeDays(patch.days) } : {}),
      updatedByUid: currentUser.uid,
      updatedByName: currentUser.displayName,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export interface SyncSlotTarget {
  slotId: string;
  branchOrder: number;
  branchCode: string;
  branchName: string;
  active: boolean;
  saved?: AccurateSecretRecord;
}

export interface SyncSingleResult {
  ok: boolean;
  slotId: string;
  branchName: string;
  resolvedName: string;
  itemCount: number;
  supplierCount: number;
  message: string;
}

export async function syncBranchSlot(
  target: SyncSlotTarget,
  currentUser: UserProfile,
  onAliasResolved?: (slotId: string, resolvedName: string) => void
): Promise<SyncSingleResult> {
  const { slotId, branchOrder, branchCode, branchName, active, saved } = target;
  try {
    const res = (await panggilServer('vault_sync', {
      slotId,
      branchCode,
      branchName,
    })) as Record<string, unknown> | null;

    if (!res) {
      throw new Error('Endpoint sinkronisasi cabang belum aktif di server.');
    }

    const dbObj =
      res.database && typeof res.database === 'object'
        ? (res.database as { dbAlias?: string; dbId?: string })
        : {};
    const resolvedName = (
      dbObj.dbAlias ||
      String(res.branchName || '') ||
      branchName
    ).slice(0, 80);
    const rawItems = Array.isArray(res.items)
      ? (res.items as Array<Record<string, unknown>>)
      : [];
    const rawSuppliers = Array.isArray(res.suppliers)
      ? (res.suppliers as Array<Record<string, unknown>>)
      : [];
    const itemCount =
      typeof res.itemCount === 'number' ? res.itemCount : rawItems.length;
    const supplierCount =
      typeof res.supplierCount === 'number' ? res.supplierCount : rawSuppliers.length;

    // Perbarui nama cabang otomatis jika Accurate mengembalikan alias database
    if (resolvedName && saved && resolvedName !== saved.branchName) {
      onAliasResolved?.(slotId, resolvedName);
      await setDoc(doc(db, 'accurateSecrets', slotId), {
        slotId,
        kind: 'BRANCH_TOKEN',
        branchOrder,
        branchCode,
        branchName: resolvedName,
        active,
        updatedByUid: currentUser.uid,
        updatedByName: currentUser.displayName,
        updatedAt: serverTimestamp(),
      });
    }

    // Simpan barang & pemasok hasil tarik (bila dikembalikan dalam respons)
    let pending0: { stockKey: string; ids: string[] } | null = null;
    if (rawItems.length > 0 || rawSuppliers.length > 0) {
      const batch = writeBatch(db);
      const ts = serverTimestamp();

      // Acuan barang = NAMA, bukan kode: kode barang tiap database Accurate cabang berbeda, dan kode yang sama
      // bisa berarti barang lain di database lain. Satu nama = satu dokumen; kode per cabang di skuByBranch.
      const stockKey = /data lama/i.test(resolvedName) ? 'Data Lama' : resolvedName;
      const perNama = new Map<string, { nama: string; sku: string; qty: number; price: number; category: string; categoryAccurate: string; cost: number; active: boolean }>();
      for (const item of rawItems.slice(0, 8000)) {
        const sku = String(item.sku || '').trim().toUpperCase();
        const nama = String(item.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!sku || !nama) continue;
        const kunci = kunciNamaBarang(nama);
        const qty = Math.max(0, Math.round(Number(item.availableQty) || 0));
        const lama = perNama.get(kunci);
        if (lama) {
          // nama sama dengan kode berbeda di satu database: stok dijumlah, kode yang dipakai = stok terbanyak
          if (qty > lama.qty) lama.sku = sku;
          lama.qty += qty;
          continue;
        }
        perNama.set(kunci, {
          nama,
          sku,
          qty,
          price: Math.max(0, Number(item.price) || 0),
          category: String(item.category || 'SPAREPART'),
          categoryAccurate: String((item as { categoryAccurate?: string }).categoryAccurate || ''),
          cost: Math.max(0, Number((item as { cost?: number }).cost) || 0),
          active: item.active !== false,
        });
      }
      const idTersentuh: string[] = [];
      for (const [kunci, it] of perNama) {
        const itemId = idBarangDariNama(kunci);
        idTersentuh.push(itemId);
        batch.set(
          doc(db, 'inventory', itemId),
          {
            sku: it.sku,
            name: it.nama,
            category: it.category,
            // kategori barang asli di Accurate (mis. HANDPHONE, LAPTOP, PARFUM)
            ...(it.categoryAccurate ? { categoryAccurate: it.categoryAccurate } : {}),
            // harga modal dari Accurate (HPP rata-rata)
            ...(it.cost > 0 ? { cost: it.cost, costByBranch: { [stockKey]: it.cost } } : {}),
            brand: 'Accurate',
            unitCompat: '-',
            supplierName: 'Accurate Online',
            price: it.price,
            active: it.active,
            rackLocation: '-',
            // hanya kolom database ini yang ditulis; cabang lain tidak disentuh (digabung di server)
            stockByBranch: { [stockKey]: it.qty },
            skuByBranch: { [stockKey]: it.sku },
            updatedByUid: currentUser.uid,
            updatedAt: ts,
          },
          { merge: true }
        );
      }
      pending0 = { stockKey, ids: idTersentuh };

      for (const sup of rawSuppliers.slice(0, 40)) {
        const name = String(sup.name || '').trim();
        if (name.length < 2) continue;
        const code = String(sup.code || `V-${Date.now()}`).slice(0, 30);
        const supId = `acc-sup-${code
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .slice(0, 60)}`;
        batch.set(
          doc(db, 'suppliers', supId),
          {
            code,
            name: name.slice(0, 100),
            city: String(sup.city || 'Indonesia').slice(0, 60),
            contactName: String(sup.contactName || '-').slice(0, 80),
            category: 'Accurate Sync',
            paymentTerms: 'NET 14',
            active: sup.active !== false,
            updatedAt: ts,
          },
          { merge: true }
        );
      }

      await batch.commit();
      // barang yang tidak muncul lagi di database ini (stok habis) → stok cabang ini dijadikan 0
      if (pending0) await panggilRpc('hub_stok_nol', { p_kunci: pending0.stockKey, p_ids: pending0.ids });
    }

    const okMsg =
      typeof res.message === 'string' && res.message.trim()
        ? res.message.trim()
        : `Tersinkron (${itemCount} barang · ${supplierCount} pemasok)`;

    return {
      ok: true,
      slotId,
      branchName,
      resolvedName,
      itemCount,
      supplierCount,
      message: okMsg,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : `Gagal menyinkronkan data cabang ${branchName}.`;
    return {
      ok: false,
      slotId,
      branchName,
      resolvedName: branchName,
      itemCount: 0,
      supplierCount: 0,
      message: msg,
    };
  }
}

export interface SyncAllProgress {
  running: boolean;
  source: 'MANUAL' | 'SCHEDULED';
  current: number;
  total: number;
  currentSlotId: string;
  currentBranchName: string;
  successCount: number;
  failCount: number;
  totalItems: number;
  totalSuppliers: number;
  cancelled: boolean;
}

export interface SyncAllSummary {
  total: number;
  successCount: number;
  failCount: number;
  totalItems: number;
  totalSuppliers: number;
  cancelled: boolean;
  summaryText: string;
}

let syncAllInFlight = false;
const progressListeners = new Set<(p: SyncAllProgress | null) => void>();
let latestProgress: SyncAllProgress | null = null;

function emitProgress(p: SyncAllProgress | null) {
  latestProgress = p;
  progressListeners.forEach((fn) => {
    try {
      fn(p);
    } catch {
      // abaikan
    }
  });
}

export function isSyncAllRunning(): boolean {
  return syncAllInFlight;
}

export function subscribeSyncAllProgress(
  listener: (p: SyncAllProgress | null) => void
): () => void {
  progressListeners.add(listener);
  listener(latestProgress);
  return () => {
    progressListeners.delete(listener);
  };
}

export async function runSyncAllBranches(params: {
  targets: SyncSlotTarget[];
  currentUser: UserProfile;
  source: 'MANUAL' | 'SCHEDULED';
  slotKey?: string;
  shouldCancel?: () => boolean;
  onBranchResult?: (result: SyncSingleResult) => void;
  onAliasResolved?: (slotId: string, resolvedName: string) => void;
}): Promise<SyncAllSummary | null> {
  if (syncAllInFlight) return null;
  const { targets, currentUser, source, slotKey, shouldCancel, onBranchResult, onAliasResolved } =
    params;
  if (targets.length === 0) return null;

  syncAllInFlight = true;
  let successCount = 0;
  let failCount = 0;
  let totalItems = 0;
  let totalSuppliers = 0;
  let cancelled = false;

  // Catat slotKey lebih awal jika dipicu jadwal agar tab lain tidak ikut memicu di menit yang sama
  if (source === 'SCHEDULED' && slotKey) {
    try {
      await setDoc(
        doc(db, SYNC_SCHEDULE_DOC.koleksi, SYNC_SCHEDULE_DOC.id),
        {
          lastRunSlotKey: slotKey,
          lastRunSource: 'SCHEDULED',
          lastRunAtIso: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch {
      // tetap lanjutkan sinkronisasi
    }
  }

  try {
    for (let i = 0; i < targets.length; i += 1) {
      if (shouldCancel?.()) {
        cancelled = true;
        break;
      }

      const target = targets[i];
      emitProgress({
        running: true,
        source,
        current: i + 1,
        total: targets.length,
        currentSlotId: target.slotId,
        currentBranchName: target.branchName,
        successCount,
        failCount,
        totalItems,
        totalSuppliers,
        cancelled: false,
      });

      const res = await syncBranchSlot(target, currentUser, onAliasResolved);
      if (res.ok) {
        successCount += 1;
        totalItems += res.itemCount;
        totalSuppliers += res.supplierCount;
      } else {
        failCount += 1;
      }
      onBranchResult?.(res);
    }

    const doneCount = successCount + failCount;
    const summaryText = cancelled
      ? `Dihentikan (${doneCount}/${targets.length} cabang diproses · ${successCount} berhasil, ${failCount} gagal)`
      : `${successCount}/${targets.length} cabang berhasil${
          failCount > 0 ? `, ${failCount} gagal` : ''
        } (${totalItems.toLocaleString('id-ID')} barang · ${totalSuppliers.toLocaleString('id-ID')} pemasok)`;

    try {
      await setDoc(
        doc(db, SYNC_SCHEDULE_DOC.koleksi, SYNC_SCHEDULE_DOC.id),
        {
          lastRunAtIso: new Date().toISOString(),
          ...(slotKey ? { lastRunSlotKey: slotKey } : {}),
          lastRunSource: source,
          lastRunSummary: summaryText,
        },
        { merge: true }
      );
    } catch {
      // abaikan jika gagal menulis catatan log jadwal
    }

    return {
      total: targets.length,
      successCount,
      failCount,
      totalItems,
      totalSuppliers,
      cancelled,
      summaryText,
    };
  } finally {
    syncAllInFlight = false;
    emitProgress(null);
  }
}
