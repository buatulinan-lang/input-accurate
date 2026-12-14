import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Database, ShieldCheck, UserPlus } from 'lucide-react';
import { BRANCHES, makeDocId, ROLE_LABELS } from '../constants';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { seedInitialOperationsData } from '../seed';
import type { BranchName, StaffDirectoryEntry, UserProfile, UserRole } from '../types';

interface Props {
  currentUser: UserProfile;
  usersList: UserProfile[];
  staffProfiles: StaffDirectoryEntry[];
}

const ALL_ROLES: UserRole[] = [
  'SUPERADMIN',
  'PURCHASING',
  'CREW_STORE',
  'TEKNISI',
  'STORE_LEADER',
];

export const SuperadminUsersView: React.FC<Props> = ({
  currentUser,
  usersList,
  staffProfiles,
}) => {
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('CREW_STORE');
  const [newBranch, setNewBranch] = useState<BranchName>('Pejaten');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function updateAccountRole(
    account: UserProfile,
    role: UserRole,
    branch: BranchName,
    active: boolean
  ) {
    setSavingId(account.uid);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', account.uid), {
        role,
        branch,
        active,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'staffProfiles', account.uid), {
        displayName: account.displayName,
        role,
        branch,
        active,
        updatedAt: serverTimestamp(),
      });
      setFeedback(`Akses ${account.displayName} diperbarui menjadi ${ROLE_LABELS[role]} (${branch}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${account.uid}`);
    } finally {
      setSavingId(null);
    }
  }

  async function addStaffRoster(e: React.FormEvent) {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setSavingId('new-staff');
    setFeedback(null);
    const id = makeDocId('staff');
    try {
      await setDoc(doc(db, 'staffProfiles', id), {
        displayName: newName.trim().slice(0, 80),
        role: newRole,
        branch: newBranch,
        active: true,
        updatedAt: serverTimestamp(),
      });
      setNewName('');
      setFeedback(`Staf ${newName.trim()} ditambahkan ke direktori operasional (${ROLE_LABELS[newRole]}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staffProfiles/${id}`);
    } finally {
      setSavingId(null);
    }
  }

  async function handleSeedData() {
    setSeeding(true);
    setFeedback(null);
    try {
      const didSeed = await seedInitialOperationsData(currentUser.uid, currentUser.displayName);
      setFeedback(
        didSeed
          ? 'Data operasional awal (Superadmin Ibrahim & Prana Hadi, stok 6 cabang, pemasok, PO, PP, scrap, notifikasi) berhasil dimuat.'
          : 'Data operasional awal sudah pernah dimuat sebelumnya.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal memuat data awal.');
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Superadmin · Pengelolaan Peran &amp; Akses Multi-Cabang
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Manajemen Akun Superadmin &amp; Pembagian Peran
          </h1>
        </div>
        <button
          type="button"
          onClick={handleSeedData}
          disabled={seeding}
          className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Database className="w-3.5 h-3.5" />
          {seeding ? 'Memuat Data Awal…' : 'Muat Data Operasional Awal'}
        </button>
      </div>

      {/* Superadmin Roster Callout */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-slate-900 mt-0.5 shrink-0" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Akun Superadmin Terdaftar (Akses Penuh Seluruh Divisi)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              <strong>Ibrahim</strong> (<span className="font-mono">ibrahim@mflash.id</span>) ·{' '}
              <strong>Prana Hadi</strong> (<span className="font-mono">prana.hadi@mflash.id</span>)
              — memiliki hak akses penuh lintas Purchasing, Crew Store, Teknisi, Store Leader, dan manajemen peran.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Registered Google Accounts Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Akun Login Terdaftar ({usersList.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nama &amp; Email</th>
                <th className="py-3 px-4">Peran</th>
                <th className="py-3 px-4">Cabang</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {usersList.map((u) => (
                <tr key={u.uid}>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{u.displayName}</div>
                    <div className="text-xs font-mono text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`Peran ${u.displayName}`}
                      value={u.role}
                      disabled={savingId === u.uid}
                      onChange={(e) =>
                        updateAccountRole(u, e.target.value as UserRole, u.branch, u.active)
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`Cabang ${u.displayName}`}
                      value={u.branch}
                      disabled={savingId === u.uid}
                      onChange={(e) =>
                        updateAccountRole(u, u.role, e.target.value as BranchName, u.active)
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                    >
                      {BRANCHES.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      disabled={savingId === u.uid || u.uid === currentUser.uid}
                      onClick={() => updateAccountRole(u, u.role, u.branch, !u.active)}
                      className={`text-xs font-semibold ${
                        u.active ? 'text-emerald-700' : 'text-red-700'
                      } disabled:opacity-50`}
                    >
                      {u.active ? 'Aktif (Klik Nonaktifkan)' : 'Nonaktif (Klik Aktifkan)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Operational Staff Directory (Includes Ibrahim, Prana Hadi, Technicians) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900">
          Direktori Staf &amp; Teknisi Operasional ({staffProfiles.length})
        </h2>
        <form onSubmit={addStaffRoster} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama staf / teknisi baru"
            required
            className="h-9 px-3 rounded-lg border border-slate-300 text-sm"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <select
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value as BranchName)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
          >
            {BRANCHES.map((b) => (
              <option key={b} value={b}>
                Cabang {b}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={savingId === 'new-staff'}
            className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" /> Tambah Staf
          </button>
        </form>

        <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
          {staffProfiles.map((s) => (
            <div key={s.id} className="px-4 py-2.5 flex items-center justify-between text-sm">
              <div>
                <span className="font-semibold text-slate-900">{s.displayName}</span>
                <span className="text-xs text-slate-500 ml-2">
                  {ROLE_LABELS[s.role]} · Cabang {s.branch}
                </span>
              </div>
              <span className={`text-xs font-medium ${s.active ? 'text-emerald-700' : 'text-red-700'}`}>
                {s.active ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
