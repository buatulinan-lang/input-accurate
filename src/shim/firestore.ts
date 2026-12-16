// Pengganti 'firebase/firestore' yang menyimpan data di Supabase (tabel hub_docs).
// Hanya fungsi yang dipakai aplikasi yang disediakan.
import { supabase, SUPABASE_URL, SUPABASE_KEY } from '../supabase';

// Rahasia Accurate (token per cabang) tidak disimpan di tabel data umum,
// tetapi lewat server inacc-api ke brankas tertutup. Browser hanya melihat status & 4 karakter terakhir.
const KOLEKSI_BRANKAS = 'accurateSecrets';
export async function panggilServer(aksi: string, data: unknown) {
  const { data: s } = await supabase.auth.getSession();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/inacc-api`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}`, apikey: SUPABASE_KEY },
    body: JSON.stringify({ aksi, data }),
  });
  let j: any = {};
  try { j = await r.json(); } catch { /* bukan JSON */ }
  if (!r.ok) throw new Error(j.error || `Server menolak (HTTP ${r.status})`);
  return j;
}
const pendengarBrankas = new Set<() => void>();
const segarkanBrankas = () => pendengarBrankas.forEach((f) => f());
const pendengarKoleksi = new Map<string, Set<() => void>>();
const segarkanKoleksi = (koleksi: string) => {
  pendengarKoleksi.get(koleksi)?.forEach((f) => {
    try { f(); } catch { /* abaikan */ }
  });
};

const SERVER_TS = '__serverTimestamp__';

export type Firestore = { __db: true };
export const getFirestore = (..._a: unknown[]): Firestore => ({ __db: true });

export interface DocumentReference { kind: 'doc'; koleksi: string; id: string; path: string }
export interface CollectionReference { kind: 'col'; koleksi: string; path: string }
export interface Query { kind: 'query'; koleksi: string; max?: number }

export function collection(_db: unknown, koleksi: string): CollectionReference {
  return { kind: 'col', koleksi, path: koleksi };
}
export function doc(_db: unknown, koleksi: string, id?: string): DocumentReference {
  const did = id ?? crypto.randomUUID().replace(/-/g, '');
  return { kind: 'doc', koleksi, id: did, path: `${koleksi}/${did}` };
}
export function limit(n: number) { return { __limit: n }; }
export function query(col: CollectionReference, ...mods: Array<{ __limit?: number }>): Query {
  const m = mods.find((x) => x && x.__limit);
  return { kind: 'query', koleksi: col.koleksi, max: m?.__limit };
}
export function serverTimestamp() { return SERVER_TS as unknown as Timestamp; }

// Timestamp sederhana, cocok dengan pemakaian .toDate()
export class Timestamp {
  constructor(private iso: string) {}
  toDate() { return new Date(this.iso); }
  toMillis() { return new Date(this.iso).getTime(); }
  get seconds() { return Math.floor(this.toMillis() / 1000); }
  toJSON() { return this.iso; }
  static now() { return new Timestamp(new Date().toISOString()); }
}

function siapkan(data: Record<string, unknown>) {
  const now = new Date().toISOString();
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === SERVER_TS) out[k] = { __ts: now };
    else if (v instanceof Timestamp) out[k] = { __ts: v.toDate().toISOString() };
    else if (v instanceof Date) out[k] = { __ts: v.toISOString() };
    else if (v !== undefined) out[k] = v;
  }
  return out;
}
function bangun(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(bangun);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.__ts === 'string' && Object.keys(o).length === 1) return new Timestamp(o.__ts);
    const r: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) r[k] = bangun(x);
    return r;
  }
  return v;
}

class DocSnap {
  constructor(public id: string, private raw: Record<string, unknown> | null, public ref: DocumentReference) {}
  exists() { return this.raw !== null; }
  data(): any { return this.raw ? bangun(this.raw) : undefined; }
}
class QuerySnap {
  constructor(public docs: DocSnap[]) {}
  get size() { return this.docs.length; }
  get empty() { return this.docs.length === 0; }
  forEach(fn: (d: DocSnap) => void) { this.docs.forEach(fn); }
}

function gagal(error: { message: string } | null, op: string, path: string) {
  if (error) throw new Error(`${op} ${path}: ${error.message}`);
}

function isSoftDeleted(raw: Record<string, unknown> | null | undefined): boolean {
  return Boolean(raw && raw.deleted === true);
}

export async function getDoc(ref: DocumentReference) {
  if (ref.koleksi === KOLEKSI_BRANKAS) {
    const all = await getDocs(collection(null, KOLEKSI_BRANKAS));
    const d = all.docs.find((x) => x.id === ref.id);
    return new DocSnap(ref.id, d ? (d.data() as Record<string, unknown>) : null, ref);
  }
  const { data, error } = await supabase.from('hub_docs').select('data').eq('koleksi', ref.koleksi).eq('id', ref.id).maybeSingle();
  gagal(error, 'get', ref.path);
  const raw = (data?.data as Record<string, unknown>) ?? null;
  return new DocSnap(ref.id, isSoftDeleted(raw) ? null : raw, ref);
}
export const getDocFromServer = getDoc;

export async function getDocs(q: Query | CollectionReference) {
  if (q.koleksi === KOLEKSI_BRANKAS) {
    const j = await panggilServer('vault_status', {});
    return new QuerySnap((j.hasil ?? []).map((d: any) => new DocSnap(d.slotId, { ...d, updatedAt: d.updatedAt ? { __ts: d.updatedAt } : null }, doc(null, KOLEKSI_BRANKAS, d.slotId))));
  }
  // Supabase mengembalikan maks. 1.000 baris per permintaan. Koleksi kecil (batas ≤ 1.000): satu permintaan, terbaru dulu.
  // Koleksi besar (stok ~30 ribu baris): dibaca per halaman berurutan memakai id (tanpa offset, supaya tidak timeout).
  // Baris yang dihapus (lunak) disaring langsung di server.
  const max = 'max' in q && q.max ? q.max : 20000;
  const data: Array<{ id: string; data: unknown }> = [];
  if (max <= 1000) {
    const { data: hal, error } = await supabase.from('hub_docs').select('id,data').eq('koleksi', q.koleksi)
      .or('data->>deleted.is.null,data->>deleted.neq.true')
      .order('diubah', { ascending: false }).order('id').limit(max);
    gagal(error, 'list', q.koleksi);
    data.push(...(hal ?? []));
  } else {
    let terakhir = '';
    while (data.length < max) {
      let kueri = supabase.from('hub_docs').select('id,data').eq('koleksi', q.koleksi)
        .or('data->>deleted.is.null,data->>deleted.neq.true')
        .order('id').limit(1000);
      if (terakhir) kueri = kueri.gt('id', terakhir);
      const { data: hal, error } = await kueri;
      gagal(error, 'list', q.koleksi);
      if (!hal || !hal.length) break;
      data.push(...hal);
      terakhir = hal[hal.length - 1].id;
      if (hal.length < 1000) break;
    }
  }
  const visible = data.filter((d) => !isSoftDeleted(d.data as Record<string, unknown>));
  return new QuerySnap(visible.map((d) => new DocSnap(d.id, d.data as Record<string, unknown>, doc(null, q.koleksi, d.id))));
}

export async function setDoc(ref: DocumentReference, data: Record<string, unknown>, opts?: { merge?: boolean }): Promise<void> {
  if (ref.koleksi === KOLEKSI_BRANKAS) {
    // hanya nama/kode/urutan/aktif; nilai rahasia sudah disimpan lewat vault_seal
    await panggilServer('vault_meta', { items: [{ slotId: ref.id, branchOrder: data.branchOrder, branchCode: data.branchCode, branchName: data.branchName, active: data.active }] });
    segarkanBrankas();
    return;
  }
  const payload = { deleted: false, ...data };
  if (opts?.merge) {
    const { data: existing } = await supabase
      .from('hub_docs')
      .select('id')
      .eq('koleksi', ref.koleksi)
      .eq('id', ref.id)
      .maybeSingle();
    if (existing) return updateDoc(ref, payload);
  }
  const { error } = await supabase.from('hub_docs').upsert({ koleksi: ref.koleksi, id: ref.id, data: siapkan(payload) });
  gagal(error, 'set', ref.path);
  segarkanKoleksi(ref.koleksi);
}
export async function addDoc(col: CollectionReference, data: Record<string, unknown>) {
  const ref = doc(null, col.koleksi);
  await setDoc(ref, data);
  return ref;
}
export async function updateDoc(ref: DocumentReference, data: Record<string, unknown>): Promise<void> {
  if (ref.koleksi === KOLEKSI_BRANKAS) return setDoc(ref, data);
  const { error } = await supabase.rpc('hub_update', { p_koleksi: ref.koleksi, p_id: ref.id, p_patch: siapkan(data) });
  gagal(error, 'update', ref.path);
  segarkanKoleksi(ref.koleksi);
}
export async function deleteDoc(ref: DocumentReference): Promise<void> {
  if (ref.koleksi === KOLEKSI_BRANKAS) {
    throw new Error('Menghapus data brankas tidak diizinkan dari aplikasi');
  }
  const { error, count } = await supabase
    .from('hub_docs')
    .delete({ count: 'exact' })
    .eq('koleksi', ref.koleksi)
    .eq('id', ref.id);
  if (!error && (count === null || count > 0)) {
    segarkanKoleksi(ref.koleksi);
    return;
  }
  // Fallback jika kebijakan RLS membatasi DELETE langsung: tandai sebagai terhapus lewat hub_update
  const { error: patchError } = await supabase.rpc('hub_update', {
    p_koleksi: ref.koleksi,
    p_id: ref.id,
    p_patch: siapkan({ deleted: true, active: false, deletedAt: SERVER_TS }),
  });
  gagal(patchError, 'delete', ref.path);
  segarkanKoleksi(ref.koleksi);
}

export function writeBatch(_db: unknown) {
  const ops: Array<{ jenis: 'set' | 'update'; ref: DocumentReference; data: Record<string, unknown>; merge?: boolean }> = [];
  return {
    set(ref: DocumentReference, data: Record<string, unknown>, opts?: { merge?: boolean }) { ops.push({ jenis: 'set', ref, data, merge: opts?.merge }); return this; },
    update(ref: DocumentReference, data: Record<string, unknown>) { ops.push({ jenis: 'update', ref, data }); return this; },
    async commit() {
      // simpan massal per koleksi (500 baris sekali kirim); brankas & update tetap satu per satu
      const massal = new Map<string, Array<{ id: string; data: Record<string, unknown>; ganti: boolean }>>();
      for (const op of ops) {
        if (op.jenis === 'set' && op.ref.koleksi !== KOLEKSI_BRANKAS) {
          const daftar = massal.get(op.ref.koleksi) ?? [];
          daftar.push({ id: op.ref.id, data: siapkan(op.data), ganti: !op.merge });
          massal.set(op.ref.koleksi, daftar);
        } else if (op.jenis === 'set') await setDoc(op.ref, op.data, { merge: op.merge });
        else await updateDoc(op.ref, op.data);
      }
      for (const [koleksi, rows] of massal) {
        for (let i = 0; i < rows.length; i += 500) {
          const { error } = await supabase.rpc('hub_upsert_banyak', { p_koleksi: koleksi, p_rows: rows.slice(i, i + 500) });
          gagal(error, 'batch', koleksi);
        }
        segarkanKoleksi(koleksi);
      }
    },
  };
}

// Data langsung (realtime): ambil awal, lalu ambil ulang setiap ada perubahan pada koleksi itu.
let nomor = 0;
export function onSnapshot(target: DocumentReference, next: (snap: DocSnap) => void, onError?: (e: unknown) => void): () => void;
export function onSnapshot(target: Query | CollectionReference, next: (snap: QuerySnap) => void, onError?: (e: unknown) => void): () => void;
export function onSnapshot(
  target: Query | CollectionReference | DocumentReference,
  next: (snap: any) => void,
  onError?: (e: unknown) => void,
) {
  let hidup = true;
  let jeda: ReturnType<typeof setTimeout> | null = null;
  const besar = target.koleksi === 'inventory';
  const muat = async () => {
    try {
      const snap = target.kind === 'doc' ? await getDoc(target) : await getDocs(target);
      if (hidup) next(snap);
    } catch (e) { if (hidup) onError?.(e); }
  };
  muat();
  if (target.koleksi === KOLEKSI_BRANKAS) {
    pendengarBrankas.add(muat);
    return () => { hidup = false; pendengarBrankas.delete(muat); };
  }
  let setKol = pendengarKoleksi.get(target.koleksi);
  if (!setKol) {
    setKol = new Set();
    pendengarKoleksi.set(target.koleksi, setKol);
  }
  setKol.add(muat);
  const ch = supabase
    .channel(`hub-${target.koleksi}-${++nomor}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'hub_docs', filter: `koleksi=eq.${target.koleksi}` }, () => {
      if (jeda) clearTimeout(jeda);
      jeda = setTimeout(muat, besar ? 8000 : 250);
    })
    .subscribe();
  // cadangan bila realtime terputus (koleksi besar seperti stok barang cukup tiap 5 menit)
  const tiap = setInterval(muat, besar ? 300000 : 30000);
  return () => {
    hidup = false;
    pendengarKoleksi.get(target.koleksi)?.delete(muat);
    if (jeda) clearTimeout(jeda);
    clearInterval(tiap);
    supabase.removeChannel(ch);
  };
}
