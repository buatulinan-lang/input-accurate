import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, panggilServer, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  GENERAL_SECRET_SLOT_ID,
  getNextScheduledRunLabel,
  normalizeTimeHHMM,
  QUICK_TIME_PRESETS,
  runSyncAllBranches,
  saveSyncSchedule,
  subscribeSyncAllProgress,
  syncBranchSlot,
  useSyncSchedule,
  WEEKDAY_OPTIONS,
  type SyncAllProgress,
  type SyncSlotTarget,
} from '../accurateSync';
import { DEFAULT_19_BRANCHES, formatDateTime } from '../constants';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AccurateSecretRecord, InventoryItem, UserProfile } from '../types';
import KodeJasaPanel from './KodeJasaPanel';
import KodeBundlingPanel from './KodeBundlingPanel';

interface Props {
  currentUser: UserProfile;
  secrets: AccurateSecretRecord[];
  inventory?: InventoryItem[];
}

interface BranchSlotItem {
  slotId: string;
  branchOrder: number;
  branchCode: string;
  defaultName: string;
  isCustom?: boolean;
}

interface BranchDraft {
  branchName: string;
  branchCode: string;
  tokenInput: string;
  active: boolean;
}

export const AccurateSecretsView: React.FC<Props> = ({ currentUser, secrets, inventory = [] }) => {
  const secretBySlot = useMemo(() => {
    const map: Record<string, AccurateSecretRecord> = {};
    for (const s of secrets) {
      map[s.slotId] = s;
    }
    return map;
  }, [secrets]);

  const generalRecord = secretBySlot[GENERAL_SECRET_SLOT_ID];
  const { schedule: savedSchedule } = useSyncSchedule(true);

  const [generalSecretInput, setGeneralSecretInput] = useState('');
  const [branchDrafts, setBranchDrafts] = useState<Record<string, BranchDraft>>({});
  const [addedSlots, setAddedSlots] = useState<BranchSlotItem[]>([]);
  const [localHiddenSlotIds, setLocalHiddenSlotIds] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CONFIGURED' | 'EMPTY'>('ALL');

  // Form tambah kolom Token API cabang baru
  const [showAddForm, setShowAddForm] = useState(false);
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchToken, setNewBranchToken] = useState('');
  const [addingBranch, setAddingBranch] = useState(false);

  // Panel setting jadwal sinkronisasi otomatis
  const [showSchedulePanel, setShowSchedulePanel] = useState(false);
  const [schedEnabled, setSchedEnabled] = useState(false);
  const [schedDays, setSchedDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [schedTimes, setSchedTimes] = useState<string[]>(['08:00', '13:00', '18:00']);
  const [newTimeInput, setNewTimeInput] = useState('09:00');
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Progress sinkronisasi seluruh cabang
  const [syncAllProgress, setSyncAllProgress] = useState<SyncAllProgress | null>(null);
  const cancelSyncAllRef = useRef(false);

  // Konfirmasi hapus inline per baris & daftar nonaktif/terhapus
  const [confirmDeleteSlotId, setConfirmDeleteSlotId] = useState<string | null>(null);
  const [deletingSlotId, setDeletingSlotId] = useState<string | null>(null);
  const [restoringSlotId, setRestoringSlotId] = useState<string | null>(null);
  const [showInactiveList, setShowInactiveList] = useState(false);

  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingSlotId, setSavingSlotId] = useState<string | null>(null);
  const [syncingSlotId, setSyncingSlotId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [syncNotes, setSyncNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);

  // Sinkronkan draft form jadwal dengan data tersimpan di Supabase
  useEffect(() => {
    setSchedEnabled(savedSchedule.enabled);
    setSchedDays(savedSchedule.days);
    setSchedTimes(savedSchedule.times);
  }, [savedSchedule.enabled, savedSchedule.days, savedSchedule.times]);

  // Dengarkan status sinkronisasi seluruh cabang (baik manual maupun terjadwal)
  useEffect(() => subscribeSyncAllProgress(setSyncAllProgress), []);

  // Gabungkan slot bawaan (20 cabang), slot tersimpan di server, dan slot baru
  const { activeSlots, inactiveSlots, slotById } = useMemo(() => {
    const activeMap = new Map<string, BranchSlotItem>();
    const inactiveMap = new Map<string, BranchSlotItem>();

    // 1. Slot default cabang MFlash
    for (const preset of DEFAULT_19_BRANCHES) {
      const saved = secretBySlot[preset.slotId];
      const isInactive = saved?.active === false || Boolean(localHiddenSlotIds[preset.slotId]);
      const item: BranchSlotItem = {
        slotId: preset.slotId,
        branchOrder: saved?.branchOrder || preset.branchOrder,
        branchCode: saved?.branchCode || preset.branchCode,
        defaultName: saved?.branchName || preset.defaultName,
      };
      if (isInactive) {
        inactiveMap.set(preset.slotId, item);
      } else {
        activeMap.set(preset.slotId, item);
      }
    }

    // 2. Slot tambahan yang tersimpan di server (vault_status)
    for (const s of secrets) {
      if (s.slotId === GENERAL_SECRET_SLOT_ID || s.kind === 'GENERAL_SECRET') continue;
      if (activeMap.has(s.slotId) || inactiveMap.has(s.slotId)) continue;
      const isInactive = s.active === false || Boolean(localHiddenSlotIds[s.slotId]);
      const item: BranchSlotItem = {
        slotId: s.slotId,
        branchOrder: Number(s.branchOrder) || 99,
        branchCode: s.branchCode || s.slotId.toUpperCase(),
        defaultName: s.branchName || s.slotId,
        isCustom: true,
      };
      if (isInactive) {
        inactiveMap.set(s.slotId, item);
      } else {
        activeMap.set(s.slotId, item);
      }
    }

    // 3. Slot baru yang baru ditambahkan secara lokal (sambil sinkron snapshot server)
    for (const custom of addedSlots) {
      if (localHiddenSlotIds[custom.slotId]) continue;
      const saved = secretBySlot[custom.slotId];
      if (saved?.active === false) {
        inactiveMap.set(custom.slotId, custom);
        continue;
      }
      if (!activeMap.has(custom.slotId)) {
        activeMap.set(custom.slotId, custom);
      }
    }

    const sorter = (a: BranchSlotItem, b: BranchSlotItem) =>
      a.branchOrder - b.branchOrder || a.slotId.localeCompare(b.slotId);

    const activeList = Array.from(activeMap.values()).sort(sorter);
    const inactiveList = Array.from(inactiveMap.values()).sort(sorter);
    const lookup: Record<string, BranchSlotItem> = {};
    for (const item of activeList) lookup[item.slotId] = item;
    for (const item of inactiveList) lookup[item.slotId] = item;

    return {
      activeSlots: activeList,
      inactiveSlots: inactiveList,
      slotById: lookup,
    };
  }, [secrets, secretBySlot, addedSlots, localHiddenSlotIds]);

  function getNextSlotDefaults() {
    const knownIds = new Set<string>();
    let maxOrder = 0;

    for (const preset of DEFAULT_19_BRANCHES) {
      knownIds.add(preset.slotId);
      if (preset.branchOrder > maxOrder) maxOrder = preset.branchOrder;
    }
    for (const s of secrets) {
      if (s.slotId === GENERAL_SECRET_SLOT_ID || s.kind === 'GENERAL_SECRET') continue;
      knownIds.add(s.slotId);
      const order = Number(s.branchOrder) || 0;
      if (order > maxOrder) maxOrder = order;
    }
    for (const custom of addedSlots) {
      knownIds.add(custom.slotId);
      if (custom.branchOrder > maxOrder) maxOrder = custom.branchOrder;
    }

    let nextOrder = maxOrder + 1;
    let slotId = `branch-${String(nextOrder).padStart(2, '0')}`;
    while (knownIds.has(slotId)) {
      nextOrder += 1;
      slotId = `branch-${String(nextOrder).padStart(2, '0')}`;
    }

    return {
      slotId,
      branchOrder: nextOrder,
      branchCode: `MF-${String(nextOrder).padStart(2, '0')}`,
    };
  }

  function openAddBranchForm() {
    const next = getNextSlotDefaults();
    setNewBranchCode(next.branchCode);
    setNewBranchName('');
    setNewBranchToken('');
    setShowAddForm(true);
    setFeedback(null);
  }

  function getBranchDraft(slotId: string): BranchDraft {
    const existing = branchDrafts[slotId];
    if (existing) return existing;
    const saved = secretBySlot[slotId];
    const slot = slotById[slotId];
    return {
      branchName: saved?.branchName || slot?.defaultName || slotId,
      branchCode: saved?.branchCode || slot?.branchCode || 'MF-00',
      tokenInput: '',
      active: saved ? saved.active !== false : true,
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
    // Simpan di brankas server Supabase (inacc-api); nilai asli tidak pernah dikirim balik
    return (await panggilServer('vault_seal', { entries })) as {
      sealed: Array<{ slotId: string; sealedValue: string; maskedHint: string; fingerprint: string }>;
      vaultKeyConfigured: boolean;
    };
  }

  async function handleAddBranchSlot(e: React.FormEvent) {
    e.preventDefault();
    const next = getNextSlotDefaults();
    const cleanCode = (newBranchCode.trim() || next.branchCode).toUpperCase().slice(0, 20);
    const cleanName = newBranchName.trim().slice(0, 80);
    const tokenRaw = newBranchToken.trim();

    if (cleanCode.length < 2) {
      setFeedback({ text: 'Kode cabang minimal 2 karakter.' });
      return;
    }
    if (cleanName.length < 2) {
      setFeedback({ text: 'Nama cabang minimal 2 karakter.' });
      return;
    }
    if (tokenRaw.length > 0 && tokenRaw.length < 4) {
      setFeedback({ text: 'Token API minimal 4 karakter jika ingin langsung disimpan.' });
      return;
    }

    setAddingBranch(true);
    setFeedback(null);
    const newSlot: BranchSlotItem = {
      slotId: next.slotId,
      branchOrder: next.branchOrder,
      branchCode: cleanCode,
      defaultName: cleanName,
      isCustom: true,
    };

    try {
      let sealedValue = '';
      let maskedHint = '';
      let fingerprint = '';
      let isConfigured = false;

      if (tokenRaw.length >= 4) {
        const { sealed } = await sealOnServer([{ slotId: next.slotId, secretValue: tokenRaw }]);
        sealedValue = sealed[0].sealedValue;
        maskedHint = sealed[0].maskedHint;
        fingerprint = sealed[0].fingerprint;
        isConfigured = true;
      }

      let savedOnServer = false;
      try {
        await setDoc(doc(db, 'accurateSecrets', next.slotId), {
          slotId: next.slotId,
          kind: 'BRANCH_TOKEN',
          branchOrder: next.branchOrder,
          branchCode: cleanCode,
          branchName: cleanName,
          sealedValue,
          maskedHint,
          fingerprint,
          isConfigured,
          active: true,
          updatedByUid: currentUser.uid,
          updatedByName: currentUser.displayName,
          updatedAt: serverTimestamp(),
        });
        savedOnServer = true;
      } catch (metaErr) {
        if (tokenRaw.length >= 4) {
          throw metaErr;
        }
      }

      setAddedSlots((prev) => [...prev.filter((x) => x.slotId !== next.slotId), newSlot]);
      setBranchDrafts((prev) => ({
        ...prev,
        [next.slotId]: {
          branchName: cleanName,
          branchCode: cleanCode,
          tokenInput: '',
          active: true,
        },
      }));
      setLocalHiddenSlotIds((prev) => {
        if (!prev[next.slotId]) return prev;
        const copy = { ...prev };
        delete copy[next.slotId];
        return copy;
      });
      setStatusFilter('ALL');
      setSearchQuery('');
      setShowAddForm(false);
      setNewBranchCode('');
      setNewBranchName('');
      setNewBranchToken('');

      setFeedback({
        ok: true,
        text: isConfigured
          ? `Cabang "${cleanName}" (${cleanCode}) berhasil ditambahkan dan Token API tersimpan di server (${maskedHint}).`
          : savedOnServer
          ? `Kolom Token API untuk cabang "${cleanName}" (${cleanCode}) berhasil ditambahkan. Tempel Token API lalu klik Simpan saat siap.`
          : `Kolom Token API untuk cabang "${cleanName}" (${cleanCode}) ditambahkan ke tabel. Tempel Token API lalu klik Simpan untuk menyimpan ke server.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, `accurateSecrets/${next.slotId}`);
      }
      setFeedback({
        text: err instanceof Error ? err.message : `Gagal menambahkan cabang ${cleanName}.`,
      });
    } finally {
      setAddingBranch(false);
    }
  }

  async function handleDeleteBranchSlot(slot: BranchSlotItem) {
    const saved = secretBySlot[slot.slotId];
    const draft = getBranchDraft(slot.slotId);
    const cleanName = (draft.branchName || saved?.branchName || slot.defaultName).trim();
    const cleanCode = (draft.branchCode || saved?.branchCode || slot.branchCode)
      .trim()
      .toUpperCase();

    setDeletingSlotId(slot.slotId);
    setFeedback(null);
    try {
      if (!saved && slot.isCustom) {
        setAddedSlots((prev) => prev.filter((x) => x.slotId !== slot.slotId));
        setBranchDrafts((prev) => {
          const copy = { ...prev };
          delete copy[slot.slotId];
          return copy;
        });
        setConfirmDeleteSlotId(null);
        setFeedback({
          ok: true,
          text: `Kolom Token API cabang "${cleanName}" dihapus dari daftar.`,
        });
        return;
      }

      try {
        await setDoc(doc(db, 'accurateSecrets', slot.slotId), {
          slotId: slot.slotId,
          kind: 'BRANCH_TOKEN',
          branchOrder: saved?.branchOrder || slot.branchOrder,
          branchCode: cleanCode.slice(0, 20),
          branchName: cleanName.slice(0, 80),
          sealedValue: saved?.sealedValue || '',
          maskedHint: saved?.maskedHint || '',
          fingerprint: saved?.fingerprint || '',
          isConfigured: Boolean(saved?.isConfigured),
          active: false,
          updatedByUid: currentUser.uid,
          updatedByName: currentUser.displayName,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (saved) throw err;
        setLocalHiddenSlotIds((prev) => ({ ...prev, [slot.slotId]: true }));
      }

      setAddedSlots((prev) => prev.filter((x) => x.slotId !== slot.slotId));
      setBranchDrafts((prev) => {
        const copy = { ...prev };
        delete copy[slot.slotId];
        return copy;
      });
      setConfirmDeleteSlotId(null);
      setFeedback({
        ok: true,
        text: `Kolom Token API cabang "${cleanName}" (${cleanCode}) berhasil dihapus dari daftar aktif. Anda dapat memulihkannya kapan saja melalui bagian Cabang Dihapus.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, `accurateSecrets/${slot.slotId}`);
      }
      setFeedback({
        text: err instanceof Error ? err.message : `Gagal menghapus kolom cabang ${cleanName}.`,
      });
    } finally {
      setDeletingSlotId(null);
    }
  }

  async function handleRestoreBranchSlot(slot: BranchSlotItem) {
    const saved = secretBySlot[slot.slotId];
    const cleanName = (saved?.branchName || slot.defaultName).trim();
    const cleanCode = (saved?.branchCode || slot.branchCode).trim().toUpperCase();

    setRestoringSlotId(slot.slotId);
    setFeedback(null);
    try {
      if (saved) {
        await setDoc(doc(db, 'accurateSecrets', slot.slotId), {
          slotId: slot.slotId,
          kind: 'BRANCH_TOKEN',
          branchOrder: saved.branchOrder || slot.branchOrder,
          branchCode: cleanCode.slice(0, 20),
          branchName: cleanName.slice(0, 80),
          sealedValue: saved.sealedValue || '',
          maskedHint: saved.maskedHint || '',
          fingerprint: saved.fingerprint || '',
          isConfigured: Boolean(saved.isConfigured),
          active: true,
          updatedByUid: currentUser.uid,
          updatedByName: currentUser.displayName,
          updatedAt: serverTimestamp(),
        });
      }
      setLocalHiddenSlotIds((prev) => {
        const copy = { ...prev };
        delete copy[slot.slotId];
        return copy;
      });
      setFeedback({
        ok: true,
        text: `Kolom Token API cabang "${cleanName}" (${cleanCode}) berhasil dipulihkan ke daftar aktif.`,
      });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : `Gagal memulihkan cabang ${cleanName}.`,
      });
    } finally {
      setRestoringSlotId(null);
    }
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
      const { sealed } = await sealOnServer([{ slotId: GENERAL_SECRET_SLOT_ID, secretValue: raw }]);
      const item = sealed[0];

      await setDoc(doc(db, 'accurateSecrets', GENERAL_SECRET_SLOT_ID), {
        slotId: GENERAL_SECRET_SLOT_ID,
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
        handleFirestoreError(err, OperationType.WRITE, `accurateSecrets/${GENERAL_SECRET_SLOT_ID}`);
      }
      setFeedback({
        text: err instanceof Error ? err.message : 'Gagal menyimpan General Secret Key.',
      });
    } finally {
      setSavingGeneral(false);
    }
  }

  async function handleSaveSingleBranch(slotId: string) {
    const slot = slotById[slotId];
    if (!slot) return;
    const draft = getBranchDraft(slotId);
    const saved = secretBySlot[slotId];
    const cleanName = draft.branchName.trim();
    const cleanCode = draft.branchCode.trim().toUpperCase();
    const tokenRaw = draft.tokenInput.trim();

    if (cleanName.length < 2 || cleanCode.length < 2) {
      setFeedback({ text: `Nama dan kode cabang untuk ${slot.branchCode} minimal 2 karakter.` });
      return;
    }
    if (tokenRaw.length > 0 && tokenRaw.length < 4) {
      setFeedback({ text: `Token API untuk ${cleanName} minimal 4 karakter.` });
      return;
    }
    const metaChanged =
      !saved ||
      cleanName !== saved.branchName ||
      cleanCode !== saved.branchCode ||
      draft.active !== (saved.active !== false);

    if (!saved?.isConfigured && tokenRaw.length === 0 && !metaChanged) {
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
        const { sealed } = await sealOnServer([{ slotId, secretValue: tokenRaw }]);
        sealedValue = sealed[0].sealedValue;
        maskedHint = sealed[0].maskedHint;
        fingerprint = sealed[0].fingerprint;
        isConfigured = true;
      }

      await setDoc(doc(db, 'accurateSecrets', slotId), {
        slotId,
        kind: 'BRANCH_TOKEN',
        branchOrder: saved?.branchOrder || slot.branchOrder,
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
    const slot = slotById[slotId];
    if (!slot) return;
    const saved = secretBySlot[slotId];
    const draft = getBranchDraft(slotId);
    const branchName = (draft.branchName || saved?.branchName || slot.defaultName).trim();
    const branchCode = (draft.branchCode || saved?.branchCode || slot.branchCode)
      .trim()
      .toUpperCase();

    if (!generalRecord?.isConfigured) {
      setFeedback({ text: 'Simpan General Secret Key terlebih dahulu sebelum sinkronisasi.' });
      return;
    }
    if (!saved?.isConfigured) {
      setFeedback({
        text: `Simpan Token API untuk ${branchName} terlebih dahulu sebelum sinkronisasi.`,
      });
      return;
    }

    setSyncingSlotId(slotId);
    setFeedback(null);
    try {
      const result = await syncBranchSlot(
        {
          slotId,
          branchOrder: saved.branchOrder || slot.branchOrder,
          branchCode,
          branchName,
          active: draft.active,
          saved,
        },
        currentUser,
        (id, resolvedName) => updateBranchDraft(id, { branchName: resolvedName })
      );

      setSyncNotes((prev) => ({
        ...prev,
        [slotId]: { ok: result.ok, text: result.message },
      }));
      setFeedback(
        result.ok
          ? {
              ok: true,
              text: `Sinkronisasi cabang ${result.resolvedName} selesai: ${result.message}.`,
            }
          : { text: `Sinkronisasi ${branchName} gagal: ${result.message}` }
      );
    } finally {
      setSyncingSlotId(null);
    }
  }

  async function handleSyncAllBranchesManual() {
    if (!generalRecord?.isConfigured) {
      setFeedback({
        text: 'Simpan General Secret Key terlebih dahulu sebelum sinkronisasi seluruh cabang.',
      });
      return;
    }

    const targets: SyncSlotTarget[] = activeSlots
      .filter((slot) => Boolean(secretBySlot[slot.slotId]?.isConfigured))
      .map((slot) => {
        const saved = secretBySlot[slot.slotId];
        const draft = getBranchDraft(slot.slotId);
        return {
          slotId: slot.slotId,
          branchOrder: saved?.branchOrder || slot.branchOrder,
          branchCode: (draft.branchCode || saved?.branchCode || slot.branchCode)
            .trim()
            .toUpperCase(),
          branchName: (draft.branchName || saved?.branchName || slot.defaultName).trim(),
          active: draft.active,
          saved,
        };
      });

    if (targets.length === 0) {
      setFeedback({
        text: 'Belum ada cabang yang memiliki Token API tersimpan untuk disinkronkan.',
      });
      return;
    }

    cancelSyncAllRef.current = false;
    setFeedback(null);

    const summary = await runSyncAllBranches({
      targets,
      currentUser,
      source: 'MANUAL',
      shouldCancel: () => cancelSyncAllRef.current,
      onAliasResolved: (id, resolvedName) => updateBranchDraft(id, { branchName: resolvedName }),
      onBranchResult: (res) => {
        setSyncNotes((prev) => ({
          ...prev,
          [res.slotId]: { ok: res.ok, text: res.message },
        }));
      },
    });

    if (!summary) {
      setFeedback({ text: 'Proses sinkronisasi seluruh cabang sedang berjalan.' });
      return;
    }

    setFeedback({
      ok: !summary.cancelled && summary.failCount === 0,
      text: `Sinkronisasi seluruh cabang selesai: ${summary.summaryText}.`,
    });
  }

  function handleStopSyncAll() {
    cancelSyncAllRef.current = true;
  }

  function toggleScheduleDay(day: number) {
    setSchedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  }

  function addScheduleTime(raw: string) {
    const norm = normalizeTimeHHMM(raw);
    if (!norm) {
      setFeedback({ text: 'Format jam tidak valid. Gunakan format JJ:MM (mis. 08:00).' });
      return;
    }
    setSchedTimes((prev) => (prev.includes(norm) ? prev : [...prev, norm].sort()));
  }

  function removeScheduleTime(t: string) {
    setSchedTimes((prev) => prev.filter((x) => x !== t));
  }

  async function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (schedEnabled && schedDays.length === 0) {
      setFeedback({ text: 'Pilih minimal 1 hari aktif untuk jadwal sinkronisasi otomatis.' });
      return;
    }
    if (schedEnabled && schedTimes.length === 0) {
      setFeedback({ text: 'Tambahkan minimal 1 waktu sinkronisasi sebelum mengaktifkan jadwal.' });
      return;
    }

    setSavingSchedule(true);
    setFeedback(null);
    try {
      await saveSyncSchedule(
        {
          enabled: schedEnabled,
          days: schedDays,
          times: schedTimes,
        },
        currentUser
      );
      setFeedback({
        ok: true,
        text: schedEnabled
          ? `Jadwal sinkronisasi otomatis aktif pada jam ${schedTimes.join(', ')}.`
          : 'Jadwal sinkronisasi otomatis berhasil dinonaktifkan dan disimpan.',
      });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan jadwal sinkronisasi.',
      });
    } finally {
      setSavingSchedule(false);
    }
  }

  const pendingBranchTokensCount = useMemo(() => {
    let count = 0;
    for (const slot of activeSlots) {
      const draft = branchDrafts[slot.slotId];
      if (!draft) continue;
      const saved = secretBySlot[slot.slotId];
      const hasNewToken = draft.tokenInput.trim().length > 0;
      const hasMetaChange = saved
        ? draft.branchName.trim() !== saved.branchName ||
          draft.branchCode.trim().toUpperCase() !== saved.branchCode ||
          draft.active !== (saved.active !== false)
        : draft.branchName.trim() !== slot.defaultName ||
          draft.branchCode.trim().toUpperCase() !== slot.branchCode;
      if (hasNewToken || hasMetaChange) count += 1;
    }
    return count;
  }, [activeSlots, branchDrafts, secretBySlot]);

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

    for (const slot of activeSlots) {
      const draft = branchDrafts[slot.slotId];
      if (!draft) continue;
      const saved = secretBySlot[slot.slotId];
      const tokenRaw = draft.tokenInput.trim();
      const hasNewToken = tokenRaw.length > 0;
      const hasMetaChange = saved
        ? draft.branchName.trim() !== saved.branchName ||
          draft.branchCode.trim().toUpperCase() !== saved.branchCode ||
          draft.active !== (saved.active !== false)
        : draft.branchName.trim() !== slot.defaultName ||
          draft.branchCode.trim().toUpperCase() !== slot.branchCode;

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
        branchOrder: saved?.branchOrder || slot.branchOrder,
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

  const totalActiveBranches = activeSlots.length;

  const configuredBranchesCount = useMemo(
    () => activeSlots.filter((b) => Boolean(secretBySlot[b.slotId]?.isConfigured)).length,
    [activeSlots, secretBySlot]
  );

  const visibleBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeSlots.filter((slot) => {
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
  }, [activeSlots, searchQuery, statusFilter, secretBySlot, branchDrafts]);

  const isSyncingAll = Boolean(syncAllProgress?.running);
  const nextScheduleLabel = useMemo(() => getNextScheduledRunLabel(savedSchedule), [savedSchedule]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Superadmin · Integrasi API Accurate Cabang MFlash
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Secret Key &amp; Token Cabang MFlash
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSchedulePanel((v) => !v)}
            className={`h-10 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              showSchedulePanel || savedSchedule.enabled
                ? 'border-slate-900 bg-slate-900/5 text-slate-900 hover:bg-slate-900/10'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <CalendarClock className="w-4 h-4" />
            Setting Jadwal Sinkronisasi
            <span
              className={`ml-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                savedSchedule.enabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {savedSchedule.enabled ? `${savedSchedule.times.length} Jam` : 'Off'}
            </span>
          </button>

          {isSyncingAll ? (
            <button
              type="button"
              onClick={handleStopSyncAll}
              className="h-10 px-4 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Hentikan ({syncAllProgress?.current}/{syncAllProgress?.total})
            </button>
          ) : (
            <button
              type="button"
              disabled={
                !generalRecord?.isConfigured ||
                configuredBranchesCount === 0 ||
                Boolean(syncingSlotId) ||
                savingAll
              }
              onClick={handleSyncAllBranchesManual}
              title={
                !generalRecord?.isConfigured
                  ? 'Simpan General Secret Key terlebih dahulu'
                  : configuredBranchesCount === 0
                  ? 'Simpan minimal 1 Token API cabang terlebih dahulu'
                  : `Sinkronisasi manual seluruh ${configuredBranchesCount} cabang yang sudah memiliki Token API`
              }
              className="h-10 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Sinkronisasi Semua Cabang ({configuredBranchesCount})
            </button>
          )}

          {pendingBranchTokensCount > 0 && (
            <button
              type="button"
              disabled={savingAll || isSyncingAll}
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
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
            {configuredBranchesCount} / {totalActiveBranches}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {Math.max(0, totalActiveBranches - configuredBranchesCount)} cabang belum memiliki token
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Jadwal Sinkronisasi Otomatis</p>
          <p
            className={`mt-1 text-base font-bold ${
              savedSchedule.enabled ? 'text-emerald-700' : 'text-slate-700'
            }`}
          >
            {savedSchedule.enabled ? 'Aktif' : 'Nonaktif'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 truncate" title={nextScheduleLabel}>
            {savedSchedule.enabled
              ? `Berikutnya: ${nextScheduleLabel}`
              : 'Klik Setting Jadwal untuk atur waktu'}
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

      {/* Progress Bar Live saat Sinkronisasi Seluruh Cabang */}
      {syncAllProgress?.running && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-emerald-950">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
              <span>
                Sinkronisasi {syncAllProgress.source === 'SCHEDULED' ? 'Terjadwal' : 'Manual'}:{' '}
                Cabang {syncAllProgress.current} dari {syncAllProgress.total} ·{' '}
                <span className="font-bold">{syncAllProgress.currentBranchName}</span>
              </span>
            </div>
            <div className="font-mono text-emerald-900">
              Berhasil: {syncAllProgress.successCount} · Gagal: {syncAllProgress.failCount}
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-emerald-200 overflow-hidden">
            <div
              className="h-full bg-emerald-700 transition-all duration-300"
              style={{
                width: `${Math.round(
                  ((syncAllProgress.current - 1) / Math.max(1, syncAllProgress.total)) * 100
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Panel Setting Jadwal Sinkronisasi Otomatis */}
      {showSchedulePanel && (
        <form
          onSubmit={handleSaveSchedule}
          className="bg-white border border-slate-300 rounded-xl p-6 space-y-5 shadow-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-slate-700" />
                Pengaturan Jadwal Sinkronisasi Otomatis (Semua Cabang)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Atur hari dan waktu-waktu tertentu agar sistem menyinkronkan data barang &amp; pemasok dari seluruh cabang Accurate secara otomatis.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSchedulePanel(false)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" /> Tutup
            </button>
          </div>

          {/* Toggle Aktif / Nonaktif */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Aktifkan Sinkronisasi Terjadwal
              </p>
              <p className="text-xs text-slate-500">
                {schedEnabled
                  ? `Akan berjalan otomatis pada ${schedTimes.length} waktu terpilih di hari aktif.`
                  : 'Saat nonaktif, sinkronisasi hanya dijalankan lewat tombol manual.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={schedEnabled}
              onClick={() => setSchedEnabled((v) => !v)}
              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                schedEnabled ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                  schedEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Pilih Hari Aktif */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">Hari Aktif Sinkronisasi</label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSchedDays([0, 1, 2, 3, 4, 5, 6])}
                  className="font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2"
                >
                  Setiap Hari
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setSchedDays([1, 2, 3, 4, 5, 6])}
                  className="font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2"
                >
                  Senin–Sabtu
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_OPTIONS.map((w) => {
                const selected = schedDays.includes(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    onClick={() => toggleScheduleDay(w.day)}
                    className={`h-9 px-3.5 rounded-lg text-xs font-semibold border transition-colors ${
                      selected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {w.short}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daftar Waktu Tertentu */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                Waktu Sinkronisasi (Jam Lokal Perangkat)
              </label>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">Tambah cepat:</span>
                {QUICK_TIME_PRESETS.map((presetTime) => {
                  const already = schedTimes.includes(presetTime);
                  return (
                    <button
                      key={presetTime}
                      type="button"
                      disabled={already}
                      onClick={() => addScheduleTime(presetTime)}
                      className="px-2 py-0.5 rounded border border-slate-300 bg-white font-mono text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      +{presetTime}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="time"
                  value={newTimeInput}
                  onChange={(e) => setNewTimeInput(e.target.value)}
                  className="h-9 pl-8 pr-3 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-2 focus:outline-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={() => addScheduleTime(newTimeInput)}
                className="h-9 px-3.5 rounded-lg border border-slate-900 bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Jam
              </button>
            </div>

            {schedTimes.length === 0 ? (
              <p className="text-xs text-amber-700">
                Belum ada jam sinkronisasi. Pilih jam di atas lalu klik Tambah Jam.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {schedTimes.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-900"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    {t}
                    <button
                      type="button"
                      onClick={() => removeScheduleTime(t)}
                      aria-label={`Hapus jam ${t}`}
                      className="ml-0.5 text-slate-400 hover:text-red-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Info Ringkasan Terakhir & Tombol Simpan */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 space-y-0.5">
              {savedSchedule.lastRunAtIso ? (
                <p>
                  Sinkronisasi seluruh cabang terakhir:{' '}
                  <strong className="text-slate-800">
                    {formatDateTime(savedSchedule.lastRunAtIso)}
                  </strong>{' '}
                  ({savedSchedule.lastRunSource === 'SCHEDULED' ? 'Terjadwal' : 'Manual'})
                  {savedSchedule.lastRunSummary ? ` — ${savedSchedule.lastRunSummary}` : ''}
                </p>
              ) : (
                <p>Belum ada riwayat sinkronisasi seluruh cabang.</p>
              )}
              <p className="text-[11px] text-slate-400">
                Jadwal tersimpan di database dan otomatis berjalan saat sesi Superadmin terbuka di aplikasi.
              </p>
            </div>

            <button
              type="submit"
              disabled={savingSchedule}
              className="h-10 px-5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              {savingSchedule ? 'Menyimpan Jadwal…' : 'Simpan Jadwal Sinkronisasi'}
            </button>
          </div>
        </form>
      )}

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
              Satu kunci rahasia umum yang dipakai bersama seluruh cabang MFlash. Isi kolom ini hanya jika ingin mengisi pertama kali atau mengganti kunci lama.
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

      {/* Section 2: Branch API Tokens */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              2. Token API per Database Accurate ({totalActiveBranches} Slot Cabang MFlash)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Satu Token API berlaku untuk satu database cabang (satu slot bisa mencakup beberapa cabang, mis. &ldquo;MFlash Klender &amp; Ceger&rdquo;). Anda dapat menambah atau menghapus kolom Token API cabang sesuai kebutuhan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={showAddForm ? () => setShowAddForm(false) : openAddBranchForm}
              className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAddForm ? 'Tutup Form' : 'Tambah Token API'}
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari cabang…"
                className="h-9 w-44 pl-8 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-2 focus:outline-slate-900"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['ALL', `Semua (${totalActiveBranches})`],
                  ['CONFIGURED', `Terisi (${configuredBranchesCount})`],
                  ['EMPTY', `Kosong (${Math.max(0, totalActiveBranches - configuredBranchesCount)})`],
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

        {/* Form Tambah Kolom Token API Cabang Baru */}
        {showAddForm && (
          <form
            onSubmit={handleAddBranchSlot}
            className="p-5 bg-slate-50 border-b border-slate-200 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                Tambah Kolom Token API Cabang Baru
              </p>
              <span className="text-[11px] text-slate-500">
                Token API bersifat opsional saat tambah cabang — bisa diisi langsung atau menyusul.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Kode Cabang
                </label>
                <input
                  type="text"
                  required
                  maxLength={20}
                  value={newBranchCode}
                  onChange={(e) => setNewBranchCode(e.target.value.toUpperCase())}
                  placeholder="MF-21"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-2 focus:outline-slate-900"
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Nama Cabang MFlash
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="Contoh: MFlash Cabang Bekasi Timur"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-2 focus:outline-slate-900"
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Token API Cabang (Opsional)
                </label>
                <input
                  type="password"
                  value={newBranchToken}
                  onChange={(e) => setNewBranchToken(e.target.value)}
                  placeholder="Tempel Token API Accurate (atau kosongkan dulu)…"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-900"
                />
              </div>

              <div className="md:col-span-2 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={
                    addingBranch ||
                    newBranchName.trim().length < 2 ||
                    newBranchCode.trim().length < 2
                  }
                  className="flex-1 h-10 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap transition-colors"
                >
                  {addingBranch
                    ? 'Menambah…'
                    : newBranchToken.trim().length > 0
                    ? 'Tambah & Simpan'
                    : 'Tambahkan'}
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12">No</th>
                <th className="py-3 px-3 w-28">Kode</th>
                <th className="py-3 px-3 min-w-[180px]">Nama Cabang MFlash</th>
                <th className="py-3 px-3 min-w-[250px]">Input Token API Cabang</th>
                <th className="py-3 px-3 min-w-[175px]">Status Token</th>
                <th className="py-3 px-4 text-right min-w-[265px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {visibleBranches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-xs text-slate-500">
                    Tidak ada kolom Token API cabang yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                visibleBranches.map((slot, idx) => {
                  const saved = secretBySlot[slot.slotId];
                  const draft = getBranchDraft(slot.slotId);
                  const isSavingRow = savingSlotId === slot.slotId || savingAll;
                  const isSyncingRow =
                    syncingSlotId === slot.slotId ||
                    (isSyncingAll && syncAllProgress?.currentSlotId === slot.slotId);
                  const isDeletingRow = deletingSlotId === slot.slotId;
                  const isConfirmingDelete = confirmDeleteSlotId === slot.slotId;
                  const isBusy = isSavingRow || isSyncingRow || isDeletingRow || isSyncingAll;
                  const isConfigured = Boolean(saved?.isConfigured);
                  const syncNote = syncNotes[slot.slotId];

                  return (
                    <tr
                      key={slot.slotId}
                      className={`transition-colors ${
                        isSyncingRow ? 'bg-emerald-50/60' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-slate-500">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          aria-label={`Kode cabang ${idx + 1}`}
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
                          aria-label={`Nama cabang ${idx + 1}`}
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
                          {isConfirmingDelete ? (
                            <>
                              <button
                                type="button"
                                disabled={isDeletingRow}
                                onClick={() => handleDeleteBranchSlot(slot)}
                                className="h-9 px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                              >
                                {isDeletingRow ? 'Menghapus…' : 'Ya, Hapus'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingRow}
                                onClick={() => setConfirmDeleteSlotId(null)}
                                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap"
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <>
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
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteSlotId(slot.slotId)}
                                title={`Hapus kolom Token API ${draft.branchName}`}
                                className="h-9 px-2.5 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold hover:bg-red-50 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hapus
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs text-slate-500">
              Menampilkan {visibleBranches.length} dari {totalActiveBranches} slot cabang MFlash. Kolom kosong tidak menimpa token yang sudah tersimpan.
            </p>
            {inactiveSlots.length > 0 && (
              <button
                type="button"
                onClick={() => setShowInactiveList((v) => !v)}
                className="text-xs font-semibold text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 underline underline-offset-2"
              >
                Cabang Dihapus ({inactiveSlots.length})
                {showInactiveList ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={savingAll || isSyncingAll || pendingBranchTokensCount === 0}
            onClick={handleSaveAllChanges}
            className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {savingAll
              ? 'Menyimpan…'
              : `Simpan Semua Perubahan (${pendingBranchTokensCount})`}
          </button>
        </div>

        {/* Daftar Cabang Nonaktif / Terhapus (Soft Delete) dengan opsi Pulihkan */}
        {showInactiveList && inactiveSlots.length > 0 && (
          <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">
              Kolom Token API Cabang yang Dihapus (Nonaktif)
            </p>
            <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
              {inactiveSlots.map((slot) => {
                const saved = secretBySlot[slot.slotId];
                const isRestoring = restoringSlotId === slot.slotId;
                return (
                  <div
                    key={slot.slotId}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-600 mr-2">
                        {saved?.branchCode || slot.branchCode}
                      </span>
                      <span className="font-medium text-slate-800">
                        {saved?.branchName || slot.defaultName}
                      </span>
                      {saved?.isConfigured && (
                        <span className="ml-2 font-mono text-[11px] text-slate-500">
                          · Token tersimpan ({saved.maskedHint})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isRestoring}
                      onClick={() => handleRestoreBranchSlot(slot)}
                      className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isRestoring ? 'Memulihkan…' : 'Pulihkan'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="mt-6">
        <KodeJasaPanel />
        <KodeBundlingPanel inventory={inventory} />
      </div>
    </div>
  );
};
