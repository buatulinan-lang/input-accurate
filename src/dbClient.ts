import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';

export type CollectionName =
  | 'users'
  | 'staffProfiles'
  | 'inventory'
  | 'suppliers'
  | 'catalogRequests'
  | 'purchaseOrders'
  | 'serviceOrders'
  | 'scrapOrders'
  | 'notifications'
  | 'accurateSecrets'
  | 'branches'
  | 'meta';

const localListeners = new Set<(col: CollectionName) => void>();

export function emitDbChange(col: CollectionName): void {
  localListeners.forEach((cb) => {
    try {
      cb(col);
    } catch {
      // Ignore subscriber errors so one callback never blocks others
    }
  });
}

export function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; details?: string };
  const code = String(e.code || '');
  const msg = String(e.message || '') + ' ' + String(e.details || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  );
}

export function formatDbError(err: unknown, fallback = 'Gagal menyimpan data ke Supabase.'): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message || '').trim();
    if (msg) return msg;
  }
  return fallback;
}

export async function getRecord<T>(col: CollectionName, id: string): Promise<T | null> {
  const snap = await getDoc(doc(db, col, id));
  if (!snap.exists()) return null;
  const data = snap.data() as Record<string, unknown>;
  return { ...data, id: snap.id } as T;
}

export async function listCollection<T>(col: CollectionName, maxRows = 500): Promise<T[]> {
  const snap = await getDocs(query(collection(db, col), limit(maxRows)));
  return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as T));
}

export async function upsertRecord(
  col: CollectionName,
  id: string,
  payload: Record<string, unknown>
): Promise<void> {
  const cleanPayload: Record<string, unknown> = {
    ...payload,
    updatedAt: serverTimestamp(),
  };
  if (!('createdAt' in cleanPayload) || cleanPayload.createdAt === undefined) {
    cleanPayload.createdAt = serverTimestamp();
  }
  delete cleanPayload.id;
  await setDoc(doc(db, col, id), cleanPayload, { merge: true });
  emitDbChange(col);
}

export async function createRecord(
  col: CollectionName,
  payload: Record<string, unknown>,
  explicitId?: string
): Promise<string> {
  const id =
    explicitId ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${col}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await upsertRecord(col, id, payload);
  return id;
}

export async function patchRecord(
  col: CollectionName,
  id: string,
  patch: Record<string, unknown>
): Promise<void> {
  const cleanPatch: Record<string, unknown> = {
    ...patch,
    updatedAt: serverTimestamp(),
  };
  delete cleanPatch.id;
  await updateDoc(doc(db, col, id), cleanPatch);
  emitDbChange(col);
}

export async function deleteRecord(col: CollectionName, id: string): Promise<void> {
  await deleteDoc(doc(db, col, id));
  emitDbChange(col);
}

export async function upsertBatch(
  ops: Array<{ col: CollectionName; id: string; payload: Record<string, unknown> }>
): Promise<void> {
  if (ops.length === 0) return;
  const batch = writeBatch(db);
  const touched = new Set<CollectionName>();

  for (const op of ops) {
    const cleanPayload: Record<string, unknown> = {
      ...op.payload,
      updatedAt: serverTimestamp(),
    };
    if (!('createdAt' in cleanPayload) || cleanPayload.createdAt === undefined) {
      cleanPayload.createdAt = serverTimestamp();
    }
    delete cleanPayload.id;
    batch.set(doc(db, op.col, op.id), cleanPayload, { merge: true });
    touched.add(op.col);
  }

  await batch.commit();
  touched.forEach((col) => emitDbChange(col));
}

export function subscribeAllChanges(
  collections: CollectionName[],
  onChange: (col: CollectionName) => void
): () => void {
  const allowed = new Set<CollectionName>(collections);
  const localHandler = (col: CollectionName) => {
    if (allowed.has(col)) onChange(col);
  };
  localListeners.add(localHandler);

  const unsubs = collections.map((col) =>
    onSnapshot(collection(db, col), () => {
      onChange(col);
    })
  );

  return () => {
    localListeners.delete(localHandler);
    unsubs.forEach((u) => u());
  };
}
