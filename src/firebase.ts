// Data & login sekarang di Supabase. Nama berkas tetap 'firebase' supaya modul lain tidak perlu diubah.
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

export const db = getFirestore();
export const auth = getAuth();
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const pesan = error instanceof Error ? error.message : String(error);
  console.error('Kesalahan data:', operationType, path, pesan);
  throw new Error(pesan);
}
