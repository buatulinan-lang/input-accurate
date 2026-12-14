import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { BRANCHES, makeDocId, ROLE_LABELS } from '../constants';
import { deleteRecord, formatDbError, patchRecord, upsertBatch, upsertRecord } from '../dbClient';
import type { BranchName, StaffDirectoryEntry, UserProfile, UserRole } from '../types';

interface Props {
  currentUser: UserProfile;
  usersList: UserProfile[];
  staffProfiles: StaffDirectoryEntry[];
}

interface ParsedStaffRow {
  rowNum: number;
  branch: string;
  displayName: string;
  email: string;
  role: UserRole;
  rawRole: string;
  valid: boolean;
  issue?: string;
}

const ALL_ROLES: UserRole[] = [
  'SUPERADMIN',
  'PURCHASING',
  'CREW_STORE',
  'TEKNISI',
  'STORE_LEADER',
];

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function parseRoleFromExcel(raw: string): UserRole | null {
  const s = raw.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!s) return null;
  if (s.includes('super') || s === 'owner') return 'SUPERADMIN';
  if (s.includes('purch') || s.includes('pembelian') || s === 'buyer') return 'PURCHASING';
  if (s === 'sl' || s.includes('store leader') || s.includes('leader') || s.includes('kepala toko')) {
    return 'STORE_LEADER';
  }
  if (s.includes('teknisi') || s.includes('tech')) return 'TEKNISI';
  if (s.includes('crew') || s.includes('admin') || s.includes('kasir') || s === 'cs') {
    return 'CREW_STORE';
  }
  return null;
}

function makeDeterministicStaffId(email: string, displayName: string, branch: string): string {
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail) {
    const slug = cleanEmail.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    return `staff-em-${slug}`;
  }
  const slug = `${branch}-${displayName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug ? `staff-nm-${slug}` : makeDocId('staff');
}

export const SuperadminUsersView: React.FC<Props> = ({
  currentUser,
  usersList,
  staffProfiles,
}) => {
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('CREW_STORE');
  const [newBranch, setNewBranch] = useState<string>('Pejaten');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);

  // Excel import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importRows, setImportRows] = useState<ParsedStaffRow[]>([]);
  const [importing, setImporting] = useState(false);

  async function updateAccountRole(
    account: UserProfile,
    role: UserRole,
    branch: BranchName,
    active: boolean
  ) {
    setSavingId(account.uid);
    setFeedback(null);
    try {
      await patchRecord('users', account.uid, {
        role,
        branch,
        active,
      });
      await upsertRecord('staffProfiles', account.uid, {
        displayName: account.displayName,
        email: account.email,
        role,
        branch,
        active,
      });
      setFeedback({
        ok: true,
        text: `Akses ${account.displayName} diperbarui menjadi ${ROLE_LABELS[role]} (${branch}).`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal memperbarui peran akun.') });
    } finally {
      setSavingId(null);
    }
  }

  async function addStaffRoster(e: React.FormEvent) {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setSavingId('new-staff');
    setFeedback(null);
    const cleanName = newName.trim().slice(0, 80);
    const cleanEmail = newEmail.trim().toLowerCase().slice(0, 120);
    const cleanBranch = newBranch.trim().slice(0, 80) || 'Pejaten';
    const id = makeDeterministicStaffId(cleanEmail, cleanName, cleanBranch);
    try {
      await upsertRecord('staffProfiles', id, {
        displayName: cleanName,
        email: cleanEmail,
        role: newRole,
        branch: cleanBranch,
        active: true,
      });
      setNewName('');
      setNewEmail('');
      setFeedback({
        ok: true,
        text: `Staf ${cleanName} ditambahkan ke direktori operasional (${ROLE_LABELS[newRole]} · ${cleanBranch}).`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menambahkan staf baru.') });
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteAccount(account: UserProfile) {
    if (account.uid === currentUser.uid) {
      setFeedback({ text: 'Akun yang sedang Anda gunakan tidak dapat dihapus.' });
      return;
    }
    setSavingId(`del-user-${account.uid}`);
    setFeedback(null);
    try {
      await deleteRecord('users', account.uid);
      // Hapus juga profil staf terkait jika ada di direktori
      try {
        await deleteRecord('staffProfiles', account.uid);
      } catch {
        // Abaikan bila entri staffProfiles tidak ada
      }
      setConfirmDeleteKey(null);
      setFeedback({
        ok: true,
        text: `Akun ${account.displayName} (${account.email}) berhasil dihapus.`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menghapus akun pengguna.') });
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteStaff(staff: StaffDirectoryEntry) {
    if (staff.id === currentUser.uid) {
      setFeedback({ text: 'Akun yang sedang Anda gunakan tidak dapat dihapus.' });
      return;
    }
    setSavingId(`del-staff-${staff.id}`);
    setFeedback(null);
    try {
      await deleteRecord('staffProfiles', staff.id);
      // Jika staf juga memiliki akun login dengan ID atau email yang sama, hapus dari daftar akun
      const matchedUser = usersList.find(
        (u) =>
          u.uid !== currentUser.uid &&
          (u.uid === staff.id ||
            (staff.email && u.email.toLowerCase() === staff.email.toLowerCase()))
      );
      if (matchedUser) {
        try {
          await deleteRecord('users', matchedUser.uid);
        } catch {
          // Abaikan jika tidak ada dokumen users
        }
      }
      setConfirmDeleteKey(null);
      setFeedback({
        ok: true,
        text: `Staf ${staff.displayName} berhasil dihapus dari direktori operasional.`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menghapus data staf.') });
    } finally {
      setSavingId(null);
    }
  }

  function handleDownloadTemplate() {
    const sampleData = [
      {
        Cabang: 'Pejaten',
        Nama: 'Andi Saputra',
        Email: 'andi.saputra@mflash.id',
        Peran: 'Teknisi',
      },
      {
        Cabang: 'Bekasi',
        Nama: 'Rina Marlina',
        Email: 'rina.marlina@mflash.id',
        Peran: 'Crew Store',
      },
      {
        Cabang: 'Depok',
        Nama: 'Budi Santoso',
        Email: 'budi.santoso@mflash.id',
        Peran: 'Store Leader',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    ws['!cols'] = [{ wch: 20 }, { wch: 26 }, { wch: 30 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Staff');
    XLSX.writeFile(wb, 'Template_Impor_Staff_MFlash.xlsx');
  }

  async function handleExcelFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setFeedback({ text: 'File Excel tidak memiliki sheet yang dapat dibaca.' });
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });

      if (rawMatrix.length < 2) {
        setFeedback({
          text: 'File Excel kosong atau hanya berisi baris judul. Pastikan ada minimal 1 baris data staf.',
        });
        return;
      }

      // Locate header row (supports row 1 or row 2 in case of title banner)
      let headerIdx = 0;
      let colCabang = -1;
      let colNama = -1;
      let colEmail = -1;
      let colPeran = -1;

      for (let r = 0; r < Math.min(5, rawMatrix.length); r += 1) {
        const row = rawMatrix[r];
        if (!Array.isArray(row)) continue;
        const norm = row.map((cell) => normalizeHeader(String(cell ?? '')));
        const cCab = norm.findIndex((h) => h === 'cabang' || h === 'branch' || h === 'toko' || h === 'lokasi');
        const cNam = norm.findIndex(
          (h) => h === 'nama' || h === 'name' || h === 'namalengkap' || h === 'namastaf' || h === 'namastaff'
        );
        const cEm = norm.findIndex((h) => h === 'email' || h === 'mail' || h === 'alamatemail');
        const cPer = norm.findIndex((h) => h === 'peran' || h === 'role' || h === 'jabatan' || h === 'divisi');
        if (cNam !== -1 && (cCab !== -1 || cEm !== -1 || cPer !== -1)) {
          headerIdx = r;
          colCabang = cCab;
          colNama = cNam;
          colEmail = cEm;
          colPeran = cPer;
          break;
        }
      }

      // Fallback positional order: Cabang, Nama, Email, Peran
      if (colNama === -1) {
        headerIdx = 0;
        colCabang = 0;
        colNama = 1;
        colEmail = 2;
        colPeran = 3;
      }

      const parsed: ParsedStaffRow[] = [];
      for (let i = headerIdx + 1; i < rawMatrix.length; i += 1) {
        const row = rawMatrix[i];
        if (!Array.isArray(row)) continue;

        const branchRaw = colCabang >= 0 ? String(row[colCabang] ?? '').trim() : '';
        const nameRaw = colNama >= 0 ? String(row[colNama] ?? '').trim() : '';
        const emailRaw = colEmail >= 0 ? String(row[colEmail] ?? '').trim().toLowerCase() : '';
        const roleRaw = colPeran >= 0 ? String(row[colPeran] ?? '').trim() : '';

        if (!branchRaw && !nameRaw && !emailRaw && !roleRaw) continue;

        const mappedRole = parseRoleFromExcel(roleRaw);
        const issues: string[] = [];
        if (nameRaw.length < 2) issues.push('Nama wajib diisi');
        if (!branchRaw) issues.push('Cabang kosong');
        if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
          issues.push('Format email tidak valid');
        }
        if (roleRaw && !mappedRole) {
          issues.push(`Peran "${roleRaw}" tidak dikenali`);
        }

        parsed.push({
          rowNum: i + 1,
          branch: (branchRaw || 'Pejaten').slice(0, 80),
          displayName: nameRaw.slice(0, 80),
          email: emailRaw.slice(0, 120),
          role: mappedRole || 'CREW_STORE',
          rawRole: roleRaw || 'Crew Store (default)',
          valid: issues.length === 0,
          issue: issues.length > 0 ? issues.join(' · ') : undefined,
        });
      }

      if (parsed.length === 0) {
        setFeedback({ text: 'Tidak ada baris staf yang ditemukan pada file Excel.' });
        return;
      }

      setImportFileName(file.name);
      setImportRows(parsed);
    } catch (err) {
      setFeedback({
        text:
          err instanceof Error
            ? `Gagal membaca file Excel: ${err.message}`
            : 'Gagal membaca file Excel. Pastikan format file adalah .xlsx, .xls, atau .csv.',
      });
    }
  }

  async function handleConfirmImport() {
    const validRows = importRows.filter((r) => r.valid);
    if (validRows.length === 0) {
      setFeedback({ text: 'Tidak ada baris staf valid untuk diimpor.' });
      return;
    }

    setImporting(true);
    setFeedback(null);
    try {
      const ops = validRows.map((row) => ({
        col: 'staffProfiles' as const,
        id: makeDeterministicStaffId(row.email, row.displayName, row.branch),
        payload: {
          displayName: row.displayName,
          email: row.email,
          role: row.role,
          branch: row.branch,
          active: true,
        },
      }));

      await upsertBatch(ops);

      const skipped = importRows.length - validRows.length;
      setImportRows([]);
      setImportFileName('');
      setFeedback({
        ok: true,
        text: `Berhasil mengimpor ${validRows.length} data staf ke Direktori Staf & Teknisi Operasional${
          skipped > 0 ? ` (${skipped} baris dilewati karena tidak valid)` : ''
        }.`,
      });
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menyimpan hasil impor staf ke Supabase.') });
    } finally {
      setImporting(false);
    }
  }

  const validImportCount = importRows.filter((r) => r.valid).length;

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
              <strong>Ibrahim</strong> (<span className="font-mono">ibrahim.mflash@gmail.com</span>) ·{' '}
              <strong>Prana Hadi</strong> (<span className="font-mono">prana.hadi.ff@gmail.com</span>)
              — memiliki hak akses penuh lintas Purchasing, Crew Store, Teknisi, Store Leader, dan manajemen peran.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Registered Login Accounts Table */}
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
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {usersList.map((u) => {
                const delKey = `user-${u.uid}`;
                const isSelf = u.uid === currentUser.uid;
                const isDeleting = savingId === `del-user-${u.uid}`;
                return (
                  <tr key={u.uid}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{u.displayName}</div>
                      <div className="text-xs font-mono text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        aria-label={`Peran ${u.displayName}`}
                        value={u.role}
                        disabled={savingId === u.uid || isDeleting}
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
                        disabled={savingId === u.uid || isDeleting}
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
                        disabled={savingId === u.uid || isSelf || isDeleting}
                        onClick={() => updateAccountRole(u, u.role, u.branch, !u.active)}
                        className={`text-xs font-semibold ${
                          u.active ? 'text-emerald-700' : 'text-red-700'
                        } disabled:opacity-50`}
                      >
                        {u.active ? 'Aktif (Klik Nonaktifkan)' : 'Nonaktif (Klik Aktifkan)'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isSelf ? (
                        <span className="text-xs text-slate-400">Akun aktif Anda</span>
                      ) : confirmDeleteKey === delKey ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteAccount(u)}
                            className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                          >
                            {isDeleting ? 'Menghapus…' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteKey(null)}
                            className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteKey(delKey)}
                          className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Operational Staff Directory + Excel Import */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Direktori Staf &amp; Teknisi Operasional ({staffProfiles.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Impor massal dari Excel (<span className="font-mono">.xlsx / .xls / .csv</span>) dengan kolom:{' '}
              <strong className="text-slate-700">Cabang, Nama, Email, Peran</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Template Excel
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Impor Staff (Excel)
            </button>
          </div>
        </div>

        {/* Excel Import Preview Panel */}
        {importRows.length > 0 && (
          <div className="border border-slate-300 rounded-xl bg-slate-50/70 overflow-hidden space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="font-bold text-slate-900">{importFileName}</span>
                <span className="text-slate-600">
                  · {validImportCount} dari {importRows.length} baris siap diimpor
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setImportRows([]);
                    setImportFileName('');
                  }}
                  className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Batal
                </button>
                <button
                  type="button"
                  disabled={importing || validImportCount === 0}
                  onClick={handleConfirmImport}
                  className="h-8 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
                >
                  {importing
                    ? 'Mengimpor ke Database…'
                    : `Simpan ${validImportCount} Staf ke Direktori`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-64 border border-slate-200 rounded-lg bg-white">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-2 px-3 w-12">Baris</th>
                    <th className="py-2 px-3">Cabang</th>
                    <th className="py-2 px-3">Nama</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">Peran</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {importRows.map((row) => (
                    <tr key={`${row.rowNum}-${row.email}-${row.displayName}`}>
                      <td className="py-2 px-3 font-mono text-slate-500">{row.rowNum}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{row.branch}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {row.displayName || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-600">{row.email || '—'}</td>
                      <td className="py-2 px-3 text-slate-800">{ROLE_LABELS[row.role]}</td>
                      <td className="py-2 px-3">
                        {row.valid ? (
                          <span className="font-semibold text-emerald-700">Siap Impor</span>
                        ) : (
                          <span className="font-semibold text-red-700">{row.issue}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Manual Single Staff Add Form */}
        <form onSubmit={addStaffRoster} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama staf / teknisi"
            required
            className="h-10 min-w-0 px-3 rounded-lg border border-slate-300 bg-white text-sm xl:col-span-3"
          />
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="Email (opsional)"
            className="h-10 min-w-0 px-3 rounded-lg border border-slate-300 bg-white text-sm xl:col-span-3"
          />
          <select
            aria-label="Peran staf baru"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="h-10 min-w-0 px-3 rounded-lg border border-slate-300 bg-white text-sm xl:col-span-2"
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <input
            type="text"
            list="staff-branch-suggestions"
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value)}
            placeholder="Nama cabang"
            required
            className="h-10 min-w-0 px-3 rounded-lg border border-slate-300 bg-white text-sm xl:col-span-2"
          />
          <datalist id="staff-branch-suggestions">
            {BRANCHES.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <button
            type="submit"
            disabled={savingId === 'new-staff'}
            className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 sm:col-span-2 xl:col-span-2"
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Tambah Staf</span>
          </button>
        </form>

        <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
          {staffProfiles.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              Belum ada data staf di direktori. Tambahkan manual atau klik <strong>Impor Staff (Excel)</strong>.
            </div>
          ) : (
            staffProfiles.map((s) => {
              const delKey = `staff-${s.id}`;
              const isSelf = s.id === currentUser.uid;
              const isDeleting = savingId === `del-staff-${s.id}`;
              return (
                <div
                  key={s.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">{s.displayName}</span>
                    {s.email && (
                      <span className="text-xs font-mono text-slate-500 ml-2">{s.email}</span>
                    )}
                    <span className="text-xs text-slate-500 ml-2">
                      · {ROLE_LABELS[s.role] || s.role} · Cabang {s.branch}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-xs font-medium ${s.active ? 'text-emerald-700' : 'text-red-700'}`}>
                      {s.active ? 'Aktif' : 'Nonaktif'}
                    </span>
                    {!isSelf &&
                      (confirmDeleteKey === delKey ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteStaff(s)}
                            className="h-7 px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                          >
                            {isDeleting ? 'Menghapus…' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteKey(null)}
                            className="h-7 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteKey(delKey)}
                          className="h-7 px-2.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
