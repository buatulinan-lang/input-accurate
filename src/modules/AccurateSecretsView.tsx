import React, { useMemo, useState } from 'react';
import { doc, panggilServer, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { DEFAULT_19_BRANCHES, formatDateTime, makeEmptyStockMap } from '../constants';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { AccurateSecretRecord, UserProfile } from '../types';

interface Props {
  currentUser: UserProfile;
  secrets: AccurateSecretRecord[];
}

interface BranchDraft {
  branchName: string;
  branchCode: string;
  tokenInput: string;
  active: boolean;
}

const GENERAL_SLOT_ID = 'general-secret-key';

export const AccurateSecretsView: React.FC<Props> = ({ currentUser, secrets }) => {
  const secretBySlot = useMemo(() => {
    const map: Record<string, AccurateSecretRecord> = {};
    for (const s of secrets) {
      map[s.slotId] = s;
    }
    return map;
  }, [secrets]);

  const generalRecord = secretBySlot[GENERAL_SLOT_ID];

  const [generalSecretInput, setGeneralSecretInput] = useState('');
  const [branchDrafts, setBranchDrafts] = useState<Record<string, BranchDraft>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CONFIGURED' | 'EMPTY'>('ALL');

  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingSlotId, setSavingSlotId] = useState<string | null>(null);
  const [syncingSlotId, setSyncingSlotId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [syncNotes, setSyncNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);

  function getBranchDraft(slotId: string): BranchDraft {
    const existing = branchDrafts[slotId];
    if (existing) return existing;
    const saved = secretBySlot[slotId];
    const preset = DEFAULT_19_BRANCHES.find((b) => b.slotId === slotId);
    return {
      branchName: saved?.branchName || preset?.defaultName || slotId,
      branchCode: saved?.branchCode || preset?.branchCode || 'MF-00',
      tokenInput: '',
      active: saved ? saved.active : true,
    };
  }

  function updateBranchDraft(slotId: string, patch: Partial<BranchDraft>) {
    setBranchDrafts((prev) => ({
      ...prev,
      [slotId]: {
        ...getBranchDraft(slotId),
        ...patch,
      },
    }));
  }

  async function sealOnServer(entries: Array<{ slotId: string; secretValue: string }>) {
    // 1. Daftarkan juga ke brankas server lokal (untuk sinkronisasi Accurate langsung saat inacc-api belum punya vault_sync)
    try {
      const token = (await auth.currentUser?.getIdToken()) ?? '';
      if (token) {
        await fetch('/api/accurate-config/vault-register', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ entries }),
        });
      }
    } catch {
      // Diabaikan jika berjalan di hosting statis tanpa server Express lokal
    }

    // 2. Simpan di brankas server Supabase (inacc-api); nilai asli tidak pernah dikirim balik
    return (await panggilServer('vault_seal', { entries })) as {
      sealed: Array<{ slotId: string; sealedValue: string; maskedHint: string; fingerprint: string }>;
      vaultKeyConfigured: boolean;
    };
  }

  async function handleSaveGeneralSecret(e: React.FormEvent) {
    e.preventDefault();
    const raw = generalSecretInput.trim();
    if (raw.length < 4) {
      setFeedback({ text: 'General Secret Key minimal 4 karakter.' });
      return;
    }

    setSavingGeneral(true);
    setFeedback(null);
    try {
      const { sealed } = await sealOnServer([{ slotId: GENERAL_SLOT_ID, secretValue: raw }]);
      const item = sealed[0];

      await setDoc(doc(db, 'accurateSecrets', GENERAL_SLOT_ID), {
        slotId: GENERAL_SLOT_ID,
        kind: 'GENERAL_SECRET',
        branchOrder: 0,
        branchCode: 'GENERAL',
        branchName: 'General Signature Secret Key (Seluruh Cabang)',
        sealedValue: item.sealedValue,
        maskedHint: item.maskedHint,
        fingerprint: item.fingerprint,
        isConfigured: true,
        active: true,
        updatedByUid: currentUser.uid,
        updatedByName: currentUser.displayName,
        updatedAt: serverTimestamp(),
      });

      setGeneralSecretInput('');
      setFeedback({
        ok: true,
        text: `General Secret Key tersimpan di server (${item.maskedHint}). Nilai asli tidak ditampilkan lagi demi keamanan.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, `accurateSecrets/${GENERAL_SLOT_ID}`);
      }
      setFeedback({
        text: err instanceof Error ? err.message : 'Gagal menyimpan General Secret Key.',
      });
    } finally {
      setSavingGeneral(false);
    }
  }

  async function handleSaveSingleBranch(slotId: string) {
    const preset = DEFAULT_19_BRANCHES.find((b) => b.slotId === slotId);
    if (!preset) return;
    const draft = getBranchDraft(slotId);
    const saved = secretBySlot[slotId];
    const cleanName = draft.branchName.trim();
    const cleanCode = draft.branchCode.trim().toUpperCase();
    const tokenRaw = draft.tokenInput.trim();

    if (cleanName.length < 2 || cleanCode.length < 2) {
      setFeedback({ text: `Nama dan kode cabang untuk ${preset.branchCode} minimal 2 karakter.` });
      return;
    }
    if (!saved?.isConfigured && tokenRaw.length < 4) {
      setFeedback({
        text: `Masukkan Token API untuk ${cleanName} (minimal 4 karakter) sebelum menyimpan.`,
      });
      return;
    }

    setSavingSlotId(slotId);
    setFeedback(null);
    try {
      let sealedValue = saved?.sealedValue || '';
      let maskedHint = saved?.maskedHint || '';
      let fingerprint = saved?.fingerprint || '';
      let isConfigured = saved?.isConfigured || false;

      if (tokenRaw.length > 0) {
        if (tokenRaw.length < 4) {
          throw new Error('Token API minimal 4 karakter.');
        }
        const { sealed } = await sealOnServer([{ slotId, secretValue: tokenRaw }]);
        sealedValue = sealed[0].sealedValue;
        maskedHint = sealed[0].maskedHint;
        fingerprint = sealed[0].fingerprint;
        isConfigured = true;
      }

      await setDoc(doc(db, 'accurateSecrets', slotId), {
        slotId,
        kind: 'BRANCH_TOKEN',
        branchOrder: preset.branchOrder,
        branchCode: cleanCode.slice(0, 20),
        branchName: cleanName.slice(0, 80),
        sealedValue,
        maskedHint,
        fingerprint,
        isConfigured,
        active: draft.active,
        updatedByUid: currentUser.uid,
        updatedByName: currentUser.displayName,
        updatedAt: serverTimestamp(),
      });

      updateBranchDraft(slotId, { tokenInput: '' });
      setFeedback({
        ok: true,
        text: tokenRaw
          ? `Token API cabang ${cleanName} tersimpan di server (${maskedHint}).`
          : `Pengaturan cabang ${cleanName} berhasil diperbarui tanpa mengubah token eksisting.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, `accurateSecrets/${slotId}`);
      }
      setFeedback({
        text: err instanceof Error ? err.message : `Gagal menyimpan cabang ${cleanName}.`,
      });
    } finally {
      setSavingSlotId(null);
    }
  }

  async function handleSyncSingleBranch(slotId: string) {
    const preset = DEFAULT_19_BRANCHES.find((b) => b.slotId === slotId);
    if (!preset) return;
    const saved = secretBySlot[slotId];
    const draft = getBranchDraft(slotId);
    const branchName = (draft.branchName || saved?.branchName || preset.defaultName).trim();
    const branchCode = (draft.branchCode || saved?.branchCode || preset.branchCode).trim().toUpperCase();

    if (!generalRecord?.isConfigured) {
      setFeedback({ text: 'Simpan General Secret Key terlebih dahulu sebelum sinkronisasi.' });
      return;
    }
    if (!saved?.isConfigured) {
      setFeedback({ text: `Simpan Token API untuk ${branchName} terlebih dahulu sebelum sinkronisasi.` });
      return;
    }

    setSyncingSlotId(slotId);
    setFeedback(null);

    try {
      // 1. Coba sinkronisasi melalui brankas server Supabase (inacc-api)
      let res: Record<string, unknown> | null = null;
      let serverErr: Error | null = null;
      try {
        res = (await panggilServer('vault_sync', {
          slotId,
          branchCode,
          branchName,
        })) as Record<string, unknown>;
      } catch (err) {
        serverErr = err instanceof Error ? err : new Error('Gagal memanggil sinkronisasi server.');
      }

      // 2. Cadangan otomatis: gunakan endpoint server lokal /api/accurate-config/sync-slot
      if (!res) {
        const token = (await auth.currentUser?.getIdToken()) ?? '';
        const localResp = await fetch('/api/accurate-config/sync-slot', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            slotId,
            freshGeneralSecret: generalSecretInput.trim() || undefined,
            freshBranchToken: draft.tokenInput.trim() || undefined,
          }),
        });
        const localJson = (await localResp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!localResp.ok) {
          throw new Error(
            typeof localJson.error === 'string'
              ? localJson.error
              : serverErr?.message || 'Gagal menyinkronkan data cabang.'
          );
        }
        res = localJson;
      }

      if (!res) {
        throw serverErr || new Error('Endpoint sinkronisasi cabang belum aktif di server.');
      }

      const dbObj =
        res.database && typeof res.database === 'object'
          ? (res.database as { dbAlias?: string; dbId?: string })
          : {};
      const resolvedName = (dbObj.dbAlias || String(res.branchName || '') || branchName).slice(0, 80);
      const rawItems = Array.isArray(res.items) ? (res.items as Array<Record<string, unknown>>) : [];
      const rawSuppliers = Array.isArray(res.suppliers)
        ? (res.suppliers as Array<Record<string, unknown>>)
        : [];
      const itemCount =
        typeof res.itemCount === 'number' ? res.itemCount : rawItems.length;
      const supplierCount =
        typeof res.supplierCount === 'number' ? res.supplierCount : rawSuppliers.length;

      // Perbarui nama cabang otomatis jika Accurate mengembalikan alias database
      if (resolvedName && resolvedName !== saved.branchName) {
        updateBranchDraft(slotId, { branchName: resolvedName });
        await setDoc(doc(db, 'accurateSecrets', slotId), {
          slotId,
          kind: 'BRANCH_TOKEN',
          branchOrder: preset.branchOrder,
          branchCode,
          branchName: resolvedName,
          active: draft.active,
          updatedByUid: currentUser.uid,
          updatedByName: currentUser.displayName,
          updatedAt: serverTimestamp(),
        });
      }

      // Simpan barang & pemasok hasil tarik (bila dikembalikan dalam respons)
      if (rawItems.length > 0 || rawSuppliers.length > 0) {
        const batch = writeBatch(db);
        const ts = serverTimestamp();

        for (const item of rawItems.slice(0, 100)) {
          const sku = String(item.sku || '').trim().toUpperCase();
          if (!sku) continue;
          const itemId = `acc-item-${sku.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 60)}`;
          const baseStock: Record<string, number> = { ...makeEmptyStockMap() };
          baseStock[resolvedName] = Math.max(0, Math.round(Number(item.availableQty) || 0));
          batch.set(
            doc(db, 'inventory', itemId),
            {
              sku,
              name: String(item.name || sku).slice(0, 120),
              category: String(item.category || 'SPAREPART'),
              brand: 'Accurate',
              unitCompat: '-',
              supplierName: 'Accurate Online',
              price: Math.max(0, Number(item.price) || 0),
              active: item.active !== false,
              rackLocation: '-',
              stockByBranch: baseStock,
              updatedByUid: currentUser.uid,
              updatedAt: ts,
            },
            { merge: true }
          );
        }

        for (const sup of rawSuppliers.slice(0, 40)) {
          const name = String(sup.name || '').trim();
          if (name.length < 2) continue;
          const code = String(sup.code || `V-${Date.now()}`).slice(0, 30);
          const supId = `acc-sup-${code.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 60)}`;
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
      }

      const okMsg =
        typeof res.message === 'string' && res.message.trim()
          ? res.message.trim()
          : `Tersinkron (${itemCount} barang · ${supplierCount} pemasok)`;

      setSyncNotes((prev) => ({ ...prev, [slotId]: { ok: true, text: okMsg } }));
      setFeedback({
        ok: true,
        text: `Sinkronisasi cabang ${resolvedName} selesai: ${okMsg}.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Gagal menyinkronkan data cabang ${branchName}.`;
      setSyncNotes((prev) => ({ ...prev, [slotId]: { ok: false, text: msg } }));
      setFeedback({ text: `Sinkronisasi ${branchName} gagal: ${msg}` });
    } finally {
      setSyncingSlotId(null);
    }
  }

  const pendingBranchTokensCount = useMemo(() => {
    let count = 0;
    for (const slot of DEFAULT_19_BRANCHES) {
      const draft = branchDrafts[slot.slotId];
      if (!draft) continue;
      const saved = secretBySlot[slot.slotId];
      const hasNewToken = draft.tokenInput.trim().length > 0;
      const hasMetaChange =
        saved &&
        (draft.branchName.trim() !== saved.branchName ||
          draft.branchCode.trim().toUpperCase() !== saved.branchCode ||
          draft.active !== saved.active);
      if (hasNewToken || hasMetaChange) count += 1;
    }
    return count;
  }, [branchDrafts, secretBySlot]);

  async function handleSaveAllChanges() {
    const toSeal: Array<{ slotId: string; secretValue: string }> = [];
    const changedSlots: Array<{
      slotId: string;
      branchOrder: number;
      branchCode: string;
      branchName: string;
      active: boolean;
      hasNewToken: boolean;
    }> = [];

    for (const slot of DEFAULT_19_BRANCHES) {
      const draft = branchDrafts[slot.slotId];
      if (!draft) continue;
      const saved = secretBySlot[slot.slotId];
      const tokenRaw = draft.tokenInput.trim();
      const hasNewToken = tokenRaw.length > 0;
      const hasMetaChange =
        Boolean(saved) &&
        (draft.branchName.trim() !== saved.branchName ||
          draft.branchCode.trim().toUpperCase() !== saved.branchCode ||
          draft.active !== saved.active);

      if (!hasNewToken && !hasMetaChange) continue;

      if (hasNewToken && tokenRaw.length < 4) {
        setFeedback({
          text: `Token API untuk ${draft.branchName} minimal 4 karakter.`,
        });
        return;
      }

      if (hasNewToken) {
        toSeal.push({ slotId: slot.slotId, secretValue: tokenRaw });
      }
      changedSlots.push({
        slotId: slot.slotId,
        branchOrder: slot.branchOrder,
        branchCode: (draft.branchCode.trim().toUpperCase() || slot.branchCode).slice(0, 20),
        branchName: (draft.branchName.trim() || slot.defaultName).slice(0, 80),
        active: draft.active,
        hasNewToken,
      });
    }

    if (changedSlots.length === 0) {
      setFeedback({ text: 'Belum ada perubahan token atau nama cabang yang perlu disimpan.' });
      return;
    }

    setSavingAll(true);
    setFeedback(null);
    try {
      const sealedMap: Record<
        string,
        { sealedValue: string; maskedHint: string; fingerprint: string }
      > = {};

      if (toSeal.length > 0) {
        const { sealed } = await sealOnServer(toSeal);
        for (const s of sealed) {
          sealedMap[s.slotId] = s;
        }
      }

      const batch = writeBatch(db);
      const ts = serverTimestamp();

      for (const item of changedSlots) {
        const saved = secretBySlot[item.slotId];
        const sealed = sealedMap[item.slotId];
        batch.set(doc(db, 'accurateSecrets', item.slotId), {
          slotId: item.slotId,
          kind: 'BRANCH_TOKEN',
          branchOrder: item.branchOrder,
          branchCode: item.branchCode,
          branchName: item.branchName,
          sealedValue: sealed ? sealed.sealedValue : saved?.sealedValue || '',
          maskedHint: sealed ? sealed.maskedHint : saved?.maskedHint || '',
          fingerprint: sealed ? sealed.fingerprint : saved?.fingerprint || '',
          isConfigured: sealed ? true : Boolean(saved?.isConfigured),
          active: item.active,
          updatedByUid: currentUser.uid,
          updatedByName: currentUser.displayName,
          updatedAt: ts,
        });
      }

      await batch.commit();

      setBranchDrafts((prev) => {
        const next = { ...prev };
        for (const item of changedSlots) {
          if (next[item.slotId]) {
            next[item.slotId] = { ...next[item.slotId], tokenInput: '' };
          }
        }
        return next;
      });

      setFeedback({
        ok: true,
        text: `${changedSlots.length} cabang berhasil disimpan (${toSeal.length} Token API baru disimpan).`,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, 'accurateSecrets');
      }
      setFeedback({
        text: err instanceof Error ? err.message : 'Gagal menyimpan perubahan massal.',
      });
    } finally {
      setSavingAll(false);
    }
  }

  const configuredBranchesCount = useMemo(
    () =>
      DEFAULT_19_BRANCHES.filter((b) => Boolean(secretBySlot[b.slotId]?.isConfigured)).length,
    [secretBySlot]
  );

  const visibleBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DEFAULT_19_BRANCHES.filter((slot) => {
      const saved = secretBySlot[slot.slotId];
      const draft = branchDrafts[slot.slotId];
      const name = (draft?.branchName || saved?.branchName || slot.defaultName).toLowerCase();
      const code = (draft?.branchCode || saved?.branchCode || slot.branchCode).toLowerCase();
      const isConf = Boolean(saved?.isConfigured);

      if (statusFilter === 'CONFIGURED' && !isConf) return false;
      if (statusFilter === 'EMPTY' && isConf) return false;
      if (q && !name.includes(q) && !code.includes(q) && !String(slot.branchOrder).includes(q)) {
        return false;
      }
      return true;
    });
  }, [searchQuery, statusFilter, secretBySlot, branchDrafts]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Superadmin · Integrasi API Accurate 19 Cabang MFlash
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Pengaturan Secret Key General &amp; Token API 19 Cabang
          </h1>
        </div>
        {pendingBranchTokensCount > 0 && (
          <button
            type="button"
            disabled={savingAll}
            onClick={handleSaveAllChanges}
            className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            {savingAll
              ? 'Menyimpan Perubahan…'
              : `Simpan Semua Perubahan (${pendingBranchTokensCount} Cabang)`}
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">General Secret Key</p>
          <p
            className={`mt-1 text-xl font-bold ${
              generalRecord?.isConfigured ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {generalRecord?.isConfigured ? 'Terisi' : 'Belum Diisi'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            {generalRecord?.isConfigured ? generalRecord.maskedHint : 'Wajib diisi untuk signature API'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Token API Cabang Terisi</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {configuredBranchesCount} / 19
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {19 - configuredBranchesCount} cabang belum memiliki token
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Keamanan Penyimpanan</p>
          <p className="mt-1 text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" /> Khusus Superadmin (Write-Only)
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Disimpan di server dan tidak bisa dibaca dari browser; nilai asli tidak ditampilkan kembali.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl text-sm border flex items-start gap-2 ${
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

      {/* Section 1: 1 General Secret Key */}
      <form
        onSubmit={handleSaveGeneralSecret}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-700" />
              1. General Secret Key (Signature Secret Accurate)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Satu kunci rahasia umum yang dipakai bersama seluruh 19 cabang MFlash. Isi kolom ini hanya jika ingin mengisi pertama kali atau mengganti kunci lama.
            </p>
          </div>
          <div className="text-right text-xs">
            {generalRecord?.isConfigured ? (
              <>
                <div className="font-semibold text-emerald-700 font-mono">
                  Terisi · {generalRecord.maskedHint}
                </div>
                <div className="text-slate-500 mt-0.5">
                  Diubah {generalRecord.updatedByName} · {formatDateTime(generalRecord.updatedAt)}
                </div>
              </>
            ) : (
              <span className="font-semibold text-red-700">Belum diisi</span>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="password"
              value={generalSecretInput}
              onChange={(e) => setGeneralSecretInput(e.target.value)}
              placeholder={
                generalRecord?.isConfigured
                  ? 'Tempel General Secret Key baru untuk mengganti (kosongkan jika tidak diubah)…'
                  : 'Tempel General Signature Secret Key Accurate…'
              }
              autoComplete="off"
              spellCheck={false}
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-2 focus:outline-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={savingGeneral || generalSecretInput.trim().length < 4}
            className="h-10 px-5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0 transition-colors"
          >
            {savingGeneral ? 'Menyimpan…' : 'Simpan General Secret Key'}
          </button>
        </div>
      </form>

      {/* Section 2: 19 Branch API Tokens */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              2. Token API per Cabang (19 Cabang MFlash)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Satu Token API berlaku untuk satu database cabang. Nama dan kode cabang dapat disesuaikan langsung pada kolom tabel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari cabang…"
                className="h-9 w-48 pl-8 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-2 focus:outline-slate-900"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['ALL', 'Semua (19)'],
                  ['CONFIGURED', `Terisi (${configuredBranchesCount})`],
                  ['EMPTY', `Kosong (${19 - configuredBranchesCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    statusFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12">No</th>
                <th className="py-3 px-3 w-28">Kode</th>
                <th className="py-3 px-3 min-w-[180px]">Nama Cabang MFlash</th>
                <th className="py-3 px-3 min-w-[260px]">Input Token API Cabang</th>
                <th className="py-3 px-3 min-w-[180px]">Status Token</th>
                <th className="py-3 px-4 text-right min-w-[210px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {visibleBranches.map((slot) => {
                const saved = secretBySlot[slot.slotId];
                const draft = getBranchDraft(slot.slotId);
                const isSavingRow = savingSlotId === slot.slotId || savingAll;
                const isSyncingRow = syncingSlotId === slot.slotId;
                const isBusy = isSavingRow || isSyncingRow;
                const isConfigured = Boolean(saved?.isConfigured);
                const syncNote = syncNotes[slot.slotId];

                return (
                  <tr key={slot.slotId} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-slate-500">
                      {String(slot.branchOrder).padStart(2, '0')}
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        aria-label={`Kode cabang ${slot.branchOrder}`}
                        value={draft.branchCode}
                        onChange={(e) =>
                          updateBranchDraft(slot.slotId, {
                            branchCode: e.target.value.toUpperCase(),
                          })
                        }
                        maxLength={20}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-2 focus:outline-slate-900"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        aria-label={`Nama cabang ${slot.branchOrder}`}
                        value={draft.branchName}
                        onChange={(e) =>
                          updateBranchDraft(slot.slotId, { branchName: e.target.value })
                        }
                        maxLength={80}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-2 focus:outline-slate-900"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="password"
                        aria-label={`Token API ${draft.branchName}`}
                        value={draft.tokenInput}
                        onChange={(e) =>
                          updateBranchDraft(slot.slotId, { tokenInput: e.target.value })
                        }
                        placeholder={
                          isConfigured
                            ? 'Isi untuk mengganti token lama…'
                            : 'Tempel Token API cabang…'
                        }
                        autoComplete="off"
                        spellCheck={false}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-900"
                      />
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {isConfigured ? (
                        <div>
                          <div className="font-mono font-semibold text-emerald-700">
                            Terisi · {saved.maskedHint}
                          </div>
                          <div className="text-slate-500 mt-0.5 truncate max-w-[200px]">
                            {saved.updatedByName} · {formatDateTime(saved.updatedAt)}
                          </div>
                          {syncNote && (
                            <div
                              className={`mt-0.5 truncate max-w-[220px] font-medium ${
                                syncNote.ok ? 'text-emerald-700' : 'text-red-700'
                              }`}
                              title={syncNote.text}
                            >
                              {syncNote.text}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="font-medium text-amber-700">Belum diisi</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSaveSingleBranch(slot.slotId)}
                          className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {savingSlotId === slot.slotId ? 'Menyimpan…' : 'Simpan'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || !isConfigured || !generalRecord?.isConfigured}
                          onClick={() => handleSyncSingleBranch(slot.slotId)}
                          title={
                            !generalRecord?.isConfigured
                              ? 'Simpan General Secret Key terlebih dahulu'
                              : !isConfigured
                              ? 'Simpan Token API cabang ini terlebih dahulu'
                              : `Sinkronisasi data cabang ${draft.branchName} dari Accurate`
                          }
                          className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isSyncingRow ? 'animate-spin' : ''}`} />
                          {isSyncingRow ? 'Sinkron…' : 'Sinkronisasi'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Menampilkan {visibleBranches.length} dari 19 cabang MFlash. Kolom kosong tidak menimpa token yang sudah tersimpan.
          </p>
          <button
            type="button"
            disabled={savingAll || pendingBranchTokensCount === 0}
            onClick={handleSaveAllChanges}
            className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {savingAll
              ? 'Menyimpan…'
              : `Simpan Semua Perubahan (${pendingBranchTokensCount})`}
          </button>
        </div>
      </div>
    </div>
  );
};
