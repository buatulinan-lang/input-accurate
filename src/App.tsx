import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Bell,
  Boxes,
  Calculator,
  CheckSquare,
  ClipboardList,
  ExternalLink,
  FilePlus2,
  Globe,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Recycle,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Wrench,
  X,
} from 'lucide-react';
import { daysRemaining, formatRp, ROLE_LABELS, SUPERADMIN_EMAILS } from './constants';
import {
  extractConfiguredBranches,
  GENERAL_SECRET_SLOT_ID,
  getCurrentLocalSlotKey,
  isSyncAllRunning,
  publishConfiguredBranches,
  runSyncAllBranches,
  useConfiguredBranches,
  useSyncSchedule,
} from './accurateSync';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { CatalogRequestView } from './modules/CatalogRequestView';
import { GoodsReceiptView } from './modules/GoodsReceiptView';
import { NotificationsView } from './modules/NotificationsView';
import { PurchaseOrderView } from './modules/PurchaseOrderView';
import { ScrapFlowView } from './modules/ScrapFlowView';
import { ServiceCalculatorView } from './modules/ServiceCalculatorView';
import { StockAllView } from './modules/StockAllView';
import { OpenPPMonitorView, SLApprovalCenterView } from './modules/StoreLeaderViews';
import { AccurateSecretsView } from './modules/AccurateSecretsView';
import { SuperadminUsersView } from './modules/SuperadminUsersView';
import { TechnicianUnitsView } from './modules/TechnicianUnitsView';
import { seedInitialOperationsData } from './seed';
import type {
  AccurateSecretRecord,
  CatalogRequest,
  InventoryItem,
  NavKey,
  PurchaseOrder,
  PushNotification,
  ScrapOrder,
  ServiceOrder,
  StaffDirectoryEntry,
  Supplier,
  UserProfile,
  UserRole,
} from './types';

interface NavGroup {
  groupTitle: string;
  allowedRoles: UserRole[];
  items: Array<{
    key: NavKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }>;
}

export function App() {
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [rolePreview, setRolePreview] = useState<'ALL' | UserRole>('ALL');
  const isLivePagesDomain =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'input-accurate.pages.dev' ||
      window.location.hostname.endsWith('.input-accurate.pages.dev'));
  const [previewSource, setPreviewSource] = useState<'LOCAL' | 'LIVE_WEB'>('LOCAL');
  const [liveFrameKey, setLiveFrameKey] = useState(0);
  const [activeNav, setActiveNav] = useState<NavKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Live Firestore operational collections
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [catalogRequests, setCatalogRequests] = useState<CatalogRequest[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [serviceOrders, setServiceOrders] = useState<ServiceOrder[]>([]);
  const [scrapOrders, setScrapOrders] = useState<ScrapOrder[]>([]);
  const [notifications, setNotifications] = useState<PushNotification[]>([]);
  const [staffProfiles, setStaffProfiles] = useState<StaffDirectoryEntry[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [accurateSecrets, setAccurateSecrets] = useState<AccurateSecretRecord[]>([]);
  const [secretsLoaded, setSecretsLoaded] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // 1. Auth readiness gate & profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFbUser(u);
      if (!u) {
        setProfile(null);
        setAuthReady(true);
        setDataLoading(false);
        return;
      }

      const email = (u.email || '').toLowerCase();
      const isBootSuperadmin = SUPERADMIN_EMAILS.includes(email);
      const userRef = doc(db, 'users', u.uid);

      try {
        let snap = await getDoc(userRef);
        if (snap.exists()) {
          // sinkronkan peran & cabang dari daftar pengguna di server setiap login
          await setDoc(userRef, { updatedAt: serverTimestamp() }, { merge: true });
          snap = await getDoc(userRef);
          const data = snap.data() as UserProfile;
          setProfile(data);
        } else {
          const displayName =
            email === 'ibrahim.mflash@gmail.com'
              ? 'Ibrahim'
              : email === 'prana.hadi.ff@gmail.com'
              ? 'Prana Hadi'
              : email === 'ceomflash@gmail.com'
              ? 'Zaskanul Tibalky'
              : (u.displayName || email.split('@')[0] || 'Staf MFlash').slice(0, 80);
          const initialRole: UserRole = isBootSuperadmin ? 'SUPERADMIN' : 'CREW_STORE';
          const newProfile: UserProfile = {
            uid: u.uid,
            email,
            displayName,
            role: initialRole,
            branch: 'Pejaten',
            active: true,
          };
          await setDoc(userRef, {
            ...newProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await setDoc(doc(db, 'staffProfiles', u.uid), {
            displayName,
            role: initialRole,
            branch: 'Pejaten',
            active: true,
            updatedAt: serverTimestamp(),
          });
          const baru = await getDoc(userRef);
          setProfile((baru.data() as UserProfile) ?? newProfile);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${u.uid}`);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // 2. Real-time operational listeners (gated strictly on authReady && profile)
  const profileUid = profile?.uid;
  const profileRole = profile?.role;

  useEffect(() => {
    if (!authReady || !profileUid || !profileRole) return;
    setDataLoading(true);
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'inventory'), limit(60000)), // stok per NAMA barang (~30 ribu baris)
        (snap) => {
          setInventory(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryItem, 'id'>) })));
          setDataLoading(false);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'inventory')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'suppliers'), limit(100)),
        (snap) => {
          setSuppliers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'suppliers')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'catalogRequests'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CatalogRequest, 'id'>),
          }));
          setCatalogRequests(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'catalogRequests')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'purchaseOrders'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PurchaseOrder, 'id'>),
          }));
          setPurchaseOrders(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'purchaseOrders')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'serviceOrders'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ServiceOrder, 'id'>),
          }));
          setServiceOrders(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'serviceOrders')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'scrapOrders'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ScrapOrder, 'id'>),
          }));
          setScrapOrders(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'scrapOrders')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), limit(50)),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PushNotification, 'id'>),
          }));
          setNotifications(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'staffProfiles'), limit(500)),
        (snap) => {
          setStaffProfiles(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StaffDirectoryEntry, 'id'>),
            }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'staffProfiles')
      )
    );

    if (profileRole === 'SUPERADMIN' || profileRole === 'STORE_LEADER' || profileRole === 'OWNER') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          (snap) => {
            setUsersList(snap.docs.map((d) => d.data() as UserProfile));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
    }

    if (profileRole === 'SUPERADMIN') {
      setSecretsLoaded(false);
      unsubs.push(
        onSnapshot(
          query(collection(db, 'accurateSecrets'), limit(200)),
          (snap) => {
            setAccurateSecrets(
              snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<AccurateSecretRecord, 'id'>),
              }))
            );
            setSecretsLoaded(true);
          },
          (err) => {
            setSecretsLoaded(true);
            handleFirestoreError(err, OperationType.LIST, 'accurateSecrets');
          }
        )
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [authReady, profileUid, profileRole]);

  // Daftar cabang yang memiliki Token API aktif (non-rahasia, dapat dibaca semua peran untuk Cek Stock All Cabang)
  const { branches: sharedConfiguredBranches, loaded: sharedBranchesLoaded } =
    useConfiguredBranches(Boolean(profile));

  const liveConfiguredBranches = useMemo(
    () => extractConfiguredBranches(accurateSecrets),
    [accurateSecrets]
  );

  const configuredBranches = useMemo(() => {
    if (profile?.role === 'SUPERADMIN' && secretsLoaded) {
      return liveConfiguredBranches;
    }
    return sharedConfiguredBranches;
  }, [profile?.role, secretsLoaded, liveConfiguredBranches, sharedConfiguredBranches]);

  // Saat Superadmin membuka aplikasi atau mengubah Token API, publikasikan daftar nama cabang aktif (tanpa token)
  useEffect(() => {
    if (!profile || profile.role !== 'SUPERADMIN' || !secretsLoaded || !sharedBranchesLoaded) {
      return;
    }
    const sigLive = JSON.stringify(liveConfiguredBranches);
    const sigShared = JSON.stringify(sharedConfiguredBranches);
    if (sigLive !== sigShared) {
      void publishConfiguredBranches(liveConfiguredBranches, profile).catch(() => {
        // abaikan jika jaringan sementara putus
      });
    }
  }, [profile, secretsLoaded, sharedBranchesLoaded, liveConfiguredBranches, sharedConfiguredBranches]);

  // Penjadwalan sinkronisasi Accurate otomatis (aktif selama sesi Superadmin terbuka)
  const { schedule: syncSchedule } = useSyncSchedule(profile?.role === 'SUPERADMIN');
  useEffect(() => {
    if (!profile || profile.role !== 'SUPERADMIN' || !syncSchedule.enabled) return;
    const generalOk = accurateSecrets.some(
      (s) => s.slotId === GENERAL_SECRET_SLOT_ID && s.isConfigured
    );
    if (!generalOk) return;

    const configuredTargets = accurateSecrets
      .filter(
        (s) =>
          s.slotId !== GENERAL_SECRET_SLOT_ID &&
          s.kind !== 'GENERAL_SECRET' &&
          s.active !== false &&
          s.isConfigured
      )
      .sort((a, b) => (Number(a.branchOrder) || 0) - (Number(b.branchOrder) || 0))
      .map((s) => ({
        slotId: s.slotId,
        branchOrder: Number(s.branchOrder) || 0,
        branchCode: s.branchCode || s.slotId.toUpperCase(),
        branchName: s.branchName || s.slotId,
        active: true,
        saved: s,
      }));

    if (configuredTargets.length === 0) return;

    const checkAndRun = () => {
      if (isSyncAllRunning()) return;
      const { slotKey, hhmm, day } = getCurrentLocalSlotKey();
      if (!syncSchedule.days.includes(day)) return;
      if (!syncSchedule.times.includes(hhmm)) return;
      if (syncSchedule.lastRunSlotKey === slotKey) return;

      void runSyncAllBranches({
        targets: configuredTargets,
        currentUser: profile,
        source: 'SCHEDULED',
        slotKey,
      });
    };

    checkAndRun();
    const timer = setInterval(checkAndRun, 20000);
    return () => clearInterval(timer);
  }, [profile, accurateSecrets, syncSchedule]);

  const effectiveRole: UserRole =
    profile?.role === 'SUPERADMIN' && rolePreview !== 'ALL'
      ? rolePreview
      : profile?.role || 'CREW_STORE';

  const counts = useMemo(() => {
    const pendingPO = purchaseOrders.filter((p) => p.status === 'PENDING_SL').length;
    const readyPO = purchaseOrders.filter((p) => p.status === 'APPROVED_SL').length;
    const pendingReq = catalogRequests.filter((r) => r.status === 'PENDING_SL').length;
    const pendingScrap = scrapOrders.filter((s) => s.status === 'PENDING_SL').length;
    const pendingSvcInv = serviceOrders.filter((s) => s.status === 'PENDING_SL').length;
    const openPP = serviceOrders.filter((s) => s.status !== 'INVOICED').length;
    const overdueUnits = serviceOrders.filter(
      (s) => s.status !== 'INVOICED' && daysRemaining(s.dueDate) < 0
    ).length;
    const unreadNotif = notifications.filter(
      (n) => profile && !n.readByUids.includes(profile.uid)
    ).length;

    return {
      totalSLApprovals: pendingPO + pendingReq + pendingScrap + pendingSvcInv,
      readyPO,
      openPP,
      overdueUnits,
      unreadNotif,
    };
  }, [purchaseOrders, catalogRequests, scrapOrders, serviceOrders, notifications, profile]);

  const navGroups: NavGroup[] = useMemo(() => {
    const isSuperAll = profile?.role === 'SUPERADMIN' && rolePreview === 'ALL';
    // OWNER melihat semua menu kecuali menu Superadmin (akun & token)
    const isOwner = profile?.role === 'OWNER';
    const has = (roles: UserRole[]) =>
      isSuperAll || (isOwner ? !(roles.length === 1 && roles[0] === 'SUPERADMIN') : roles.includes(effectiveRole));

    const groups: NavGroup[] = [
      {
        groupTitle: 'Ringkasan',
        allowedRoles: ['SUPERADMIN', 'PURCHASING', 'CREW_STORE', 'TEKNISI', 'STORE_LEADER'],
        items: [{ key: 'overview', label: 'Dasbor Operasional', icon: LayoutDashboard }],
      },
      {
        groupTitle: 'A. Purchasing',
        allowedRoles: ['SUPERADMIN', 'PURCHASING'],
        items: [
          { key: 'stock-all', label: 'Cek Stock All Cabang', icon: Boxes },
          { key: 'requests', label: 'Request Barang & Pemasok', icon: FilePlus2 },
          { key: 'purchase-orders', label: 'Pesanan Pembelian (AI)', icon: ShoppingCart },
        ],
      },
      {
        groupTitle: 'B. Crew Store',
        allowedRoles: ['SUPERADMIN', 'CREW_STORE'],
        items: [
          ...(effectiveRole === 'CREW_STORE'
            ? [
                { key: 'stock-all' as NavKey, label: 'Cek Stock All Cabang', icon: Boxes },
                { key: 'requests' as NavKey, label: 'Request Barang & Pemasok', icon: FilePlus2 },
              ]
            : []),
          {
            key: 'goods-receipt',
            label: 'Penerimaan & Faktur Beli',
            icon: PackageCheck,
            badgeCount: counts.readyPO,
          },
          { key: 'service-calculator', label: 'Kalkulator PP & Faktur Jual', icon: Calculator },
          { key: 'scrap-flow', label: 'Aplikasi Scrap → Faktur', icon: Recycle },
          {
            key: 'notifications',
            label: 'Push Notifikasi Manajerial',
            icon: Bell,
            badgeCount: counts.unreadNotif,
          },
        ],
      },
      {
        groupTitle: 'C. Teknisi',
        allowedRoles: ['SUPERADMIN', 'TEKNISI'],
        items: [
          {
            key: 'technician-units',
            label: 'Pending Unit Teknisi',
            icon: Wrench,
            badgeCount: counts.overdueUnits,
          },
          { key: 'branch-spareparts', label: 'Stok Sparepart Cabang', icon: Boxes },
        ],
      },
      {
        groupTitle: 'D. Store Leader',
        allowedRoles: ['SUPERADMIN', 'STORE_LEADER'],
        items: [
          ...(effectiveRole === 'STORE_LEADER'
            ? [{ key: 'stock-all' as NavKey, label: 'Cek Stock All Cabang', icon: Boxes }]
            : []),
          {
            key: 'open-pp',
            label: 'Cek PP Belum Jadi Faktur',
            icon: ClipboardList,
            badgeCount: counts.openPP,
          },
          {
            key: 'sl-approvals',
            label: 'Approval Terpadu SL',
            icon: CheckSquare,
            badgeCount: counts.totalSLApprovals,
          },
          ...(effectiveRole === 'STORE_LEADER'
            ? [
                {
                  key: 'notifications' as NavKey,
                  label: 'Push Notifikasi Toko',
                  icon: Bell,
                  badgeCount: counts.unreadNotif,
                },
              ]
            : []),
        ],
      },
      {
        groupTitle: 'Superadmin',
        allowedRoles: ['SUPERADMIN'],
        items: [
          { key: 'superadmin-users', label: 'Akun Ibrahim & Prana Hadi', icon: ShieldCheck },
          { key: 'accurate-secrets', label: 'Secret Key & Token Cabang MFlash', icon: KeyRound },
        ],
      },
    ];

    return groups.filter((g) => has(g.allowedRoles));
  }, [profile?.role, rolePreview, effectiveRole, counts]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
    setActiveNav('overview');
    setRolePreview('ALL');
    setPreviewSource('LOCAL');
  }

  // Loading Screen
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-6 h-6 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Memuat sistem operasional MFlash…</p>
        </div>
      </div>
    );
  }

  // Sign-In Screen
  if (!fbUser || !profile) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-bold text-lg flex items-center justify-center">
              M
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 leading-tight">
                Input Accurate MFlash
              </h1>
              <p className="text-xs text-slate-500">Sistem Operasional Multi-Cabang &amp; Multi-Peran</p>
            </div>
          </div>

          <div className="space-y-2 text-sm text-slate-600 leading-relaxed">
            <p>
              Masuk dengan email dan kata sandi yang diberikan pengelola. Email dipakai sebagai tanda tangan di log aktivitas.
            </p>
            <p className="text-xs text-slate-500">
              Superadmin terdaftar: <strong className="text-slate-800">Ibrahim</strong> &amp;{' '}
              <strong className="text-slate-800">Prana Hadi</strong>.
            </p>
          </div>

          {loginError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3">
            <input
              type="email"
              required
              autoComplete="username"
              placeholder="nama@email.com"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Kata sandi"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <button
              type="submit"
              disabled={loginBusy}
              className="w-full h-11 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {loginBusy ? 'Memeriksa…' : 'Masuk'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navLabelMap: Record<NavKey, string> = {
    overview: 'Dasbor Operasional',
    'stock-all': 'Cek Stock All Cabang',
    requests: 'Request Barang, Aktivasi, Rename & Pemasok',
    'purchase-orders': 'Pesanan Pembelian (AI Cabang Terdekat)',
    'goods-receipt': 'Penerimaan Barang & Faktur Pembelian',
    'service-calculator': 'Kalkulator PP & Faktur Penjualan',
    'scrap-flow': 'Aplikasi Scrap → Faktur Penjualan',
    notifications: 'Push Notifikasi Manajerial',
    'technician-units': 'Pending Unit Teknisi',
    'branch-spareparts': `Stok Sparepart Cabang ${profile.branch}`,
    'open-pp': 'Cek PP Belum Jadi Faktur',
    'sl-approvals': 'Approval Terpadu Store Leader',
    'superadmin-users': 'Manajemen Superadmin & Peran',
    'accurate-secrets': 'Secret Key & Token Cabang MFlash',
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-slate-900 text-white text-sm font-bold flex items-center justify-center shrink-0">
            M
          </div>
          <span className="font-bold text-sm tracking-tight text-slate-900 whitespace-nowrap">
            MFlash Ops Hub
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => (
            <div key={group.groupTitle}>
              <p className="px-3 mb-1.5 text-xs font-semibold text-slate-400">
                {group.groupTitle}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={`${group.groupTitle}-${item.key}`}
                      type="button"
                      onClick={() => {
                        setPreviewSource('LOCAL');
                        setActiveNav(item.key);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                        active
                          ? 'bg-slate-900 text-white font-semibold'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badgeCount ? (
                        <span
                          className={`font-mono text-[11px] font-bold shrink-0 ${
                            active ? 'text-slate-200' : 'text-red-700'
                          }`}
                        >
                          {item.badgeCount}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <div className="text-xs">
            <div className="font-bold text-slate-900 truncate">{profile.displayName}</div>
            <div className="text-slate-500 mt-0.5 truncate">
              {ROLE_LABELS[profile.role]} · Cabang {profile.branch}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Keluar
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900">MFlash Ops Hub</span>
              <button
                type="button"
                aria-label="Tutup menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {navGroups.map((group) => (
                <div key={group.groupTitle}>
                  <p className="px-3 mb-1.5 text-xs font-semibold text-slate-400">
                    {group.groupTitle}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeNav === item.key;
                      return (
                        <button
                          key={`mob-${group.groupTitle}-${item.key}`}
                          type="button"
                          onClick={() => {
                            setPreviewSource('LOCAL');
                            setActiveNav(item.key);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium ${
                            active ? 'bg-slate-900 text-white font-semibold' : 'text-slate-700'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badgeCount ? (
                            <span className="font-mono text-[11px] font-bold">
                              {item.badgeCount}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full h-9 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Keluar ({profile.displayName})
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Tutup latar menu"
            className="flex-1 bg-slate-900/30"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Contextual Top Header */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-500 truncate">
              MFlash <span className="mx-1.5">/</span>{' '}
              <span className="text-slate-900 font-semibold">{navLabelMap[activeNav]}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isLivePagesDomain && (
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewSource('LOCAL')}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    previewSource === 'LOCAL'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Preview Terbaru
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSource('LIVE_WEB')}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                    previewSource === 'LIVE_WEB'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>input-accurate.pages.dev</span>
                </button>
              </div>
            )}

            {profile.role === 'SUPERADMIN' && (isLivePagesDomain || previewSource === 'LOCAL') && (
              <select
                aria-label="Filter tampilan peran Superadmin"
                value={rolePreview}
                onChange={(e) => {
                  setRolePreview(e.target.value as 'ALL' | UserRole);
                  setActiveNav('overview');
                }}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 whitespace-nowrap"
              >
                <option value="ALL">Superadmin (Semua Divisi)</option>
                <option value="PURCHASING">Tampilan Purchasing</option>
                <option value="CREW_STORE">Tampilan Crew Store</option>
                <option value="TEKNISI">Tampilan Teknisi</option>
                <option value="STORE_LEADER">Tampilan Store Leader</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                setPreviewSource('LOCAL');
                setActiveNav('notifications');
              }}
              className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums">{counts.unreadNotif}</span>
            </button>
          </div>
        </header>

        {!isLivePagesDomain && previewSource === 'LIVE_WEB' ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="bg-slate-50 border-b border-slate-200 px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-700 min-w-0">
                <Globe className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="font-semibold text-slate-900">Website Live:</span>
                <span className="font-mono text-slate-600 truncate">
                  https://input-accurate.pages.dev
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setLiveFrameKey((k) => k + 1)}
                  className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Muat Ulang
                </button>
                <a
                  href="https://input-accurate.pages.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Tab Baru
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewSource('LOCAL')}
                  className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap"
                >
                  Kembali ke Preview Terbaru
                </button>
              </div>
            </div>
            <iframe
              key={liveFrameKey}
              title="Preview Website Live input-accurate.pages.dev"
              src="https://input-accurate.pages.dev"
              className="w-full flex-1 min-h-[calc(100vh-7.5rem)] border-0 bg-white"
            />
          </div>
        ) : (
        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">
          {profile.role === 'OWNER' && (
            <div className="mb-4 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
              Mode lihat saja — akun Owner bisa membuka semua menu &amp; cabang, tetapi tidak bisa mengubah, mengirim, atau menyetujui data.
            </div>
          )}
          {activeNav === 'overview' && (
            <div className="space-y-6">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {ROLE_LABELS[profile.role]} · Cabang {profile.branch}
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
                  Ringkasan Operasional MFlash
                </h1>
              </div>

              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveNav('sl-approvals')}
                  className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-400 transition-colors"
                >
                  <p className="text-xs text-slate-500">Antrean Approval Store Leader</p>
                  <p className="mt-1.5 text-3xl font-bold font-mono tabular-nums text-amber-700">
                    {counts.totalSLApprovals}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">PO · Request · Scrap · Faktur</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveNav('open-pp')}
                  className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-400 transition-colors"
                >
                  <p className="text-xs text-slate-500">PP Belum Jadi Faktur</p>
                  <p className="mt-1.5 text-3xl font-bold font-mono tabular-nums text-slate-900">
                    {counts.openPP}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Nilai{' '}
                    <span className="font-mono">
                      {formatRp(
                        serviceOrders
                          .filter((s) => s.status !== 'INVOICED')
                          .reduce((a, b) => a + b.totalAmount, 0)
                      )}
                    </span>
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveNav('technician-units')}
                  className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-400 transition-colors"
                >
                  <p className="text-xs text-slate-500">Unit Teknisi Lewat Due Date</p>
                  <p className="mt-1.5 text-3xl font-bold font-mono tabular-nums text-red-700">
                    {counts.overdueUnits}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Perlu update &amp; info customer</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveNav('goods-receipt')}
                  className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-400 transition-colors"
                >
                  <p className="text-xs text-slate-500">PO Siap Diterima Toko</p>
                  <p className="mt-1.5 text-3xl font-bold font-mono tabular-nums text-emerald-700">
                    {counts.readyPO}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Siap buat Penerimaan &amp; Faktur Beli</p>
                </button>
              </div>

              {/* Latest Managerial Push Notification */}
              {notifications[0] && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 max-w-3xl">
                    <div className="text-xs text-slate-500">
                      Notifikasi Manajerial Terbaru · {notifications[0].senderName} ·{' '}
                      {notifications[0].targetBranch}
                    </div>
                    <h2 className="text-sm font-bold text-slate-900">{notifications[0].title}</h2>
                    <p className="text-sm text-slate-600">{notifications[0].message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveNav('notifications')}
                    className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Buka Semua Notifikasi
                  </button>
                </div>
              )}

              {/* Quick Division Matrix */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <h2 className="text-sm font-bold text-slate-900">A. Modul Purchasing</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveNav('stock-all')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Cek Stock All Cabang
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('requests')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Request Barang &amp; Pemasok
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('purchase-orders')}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                    >
                      Pesanan Pembelian (AI)
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <h2 className="text-sm font-bold text-slate-900">B. Modul Crew Store</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveNav('goods-receipt')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Penerimaan &amp; Faktur Beli
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('service-calculator')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Kalkulator PP &amp; Faktur Jual
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('scrap-flow')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Aplikasi Scrap
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <h2 className="text-sm font-bold text-slate-900">C. Modul Teknisi</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveNav('technician-units')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Pending Unit &amp; Template WA
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('branch-spareparts')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Stok Sparepart Cabang
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <h2 className="text-sm font-bold text-slate-900">D. Modul Store Leader</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveNav('open-pp')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Cek PP Belum Jadi Faktur
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('sl-approvals')}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                    >
                      Approval Terpadu SL ({counts.totalSLApprovals})
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeNav === 'stock-all' && (
            <StockAllView
              inventory={inventory}
              loading={dataLoading}
              configuredBranches={configuredBranches}
            />
          )}

          {activeNav === 'branch-spareparts' && (
            <StockAllView
              inventory={inventory}
              loading={dataLoading}
              configuredBranches={configuredBranches}
              sparepartBranchScope={profile.branch}
              allowBranchSwitch={profile.role === 'SUPERADMIN' || profile.role === 'STORE_LEADER' || profile.role === 'OWNER'}
              onQuickRequestRestock={() => setActiveNav('purchase-orders')}
            />
          )}

          {/* Akun Owner: semua isian & tombol di modul kerja dikunci (server juga menolak penulisan) */}
          <fieldset disabled={profile.role === 'OWNER'} className="contents min-w-0 border-0 p-0 m-0">
          {activeNav === 'requests' && (
            <CatalogRequestView
              user={profile}
              inventory={inventory}
              suppliers={suppliers}
              requests={catalogRequests}
            />
          )}

          {activeNav === 'purchase-orders' && (
            <PurchaseOrderView
              user={profile}
              inventory={inventory}
              suppliers={suppliers}
              purchaseOrders={purchaseOrders}
            />
          )}

          {activeNav === 'goods-receipt' && (
            <GoodsReceiptView
              user={profile}
              purchaseOrders={purchaseOrders}
              inventory={inventory}
            />
          )}

          {activeNav === 'service-calculator' && (
            <ServiceCalculatorView
              user={profile}
              inventory={inventory}
              serviceOrders={serviceOrders}
              staffProfiles={staffProfiles}
            />
          )}

          {activeNav === 'scrap-flow' && (
            <ScrapFlowView user={profile} scrapOrders={scrapOrders} />
          )}

          {activeNav === 'notifications' && (
            <NotificationsView
              user={profile}
              notifications={notifications}
              canSendBroadcast={
                profile.role === 'SUPERADMIN' || profile.role === 'STORE_LEADER'
              }
            />
          )}

          {activeNav === 'technician-units' && (
            <TechnicianUnitsView user={profile} serviceOrders={serviceOrders} />
          )}

          {activeNav === 'open-pp' && (
            <OpenPPMonitorView user={profile} serviceOrders={serviceOrders} />
          )}

          {activeNav === 'sl-approvals' && (
            <SLApprovalCenterView
              user={profile}
              purchaseOrders={purchaseOrders}
              catalogRequests={catalogRequests}
              scrapOrders={scrapOrders}
              serviceOrders={serviceOrders}
              inventory={inventory}
            />
          )}

          </fieldset>

          {activeNav === 'superadmin-users' && profile.role === 'SUPERADMIN' && (
            <SuperadminUsersView
              currentUser={profile}
              usersList={usersList}
              staffProfiles={staffProfiles}
            />
          )}

          {activeNav === 'accurate-secrets' && profile.role === 'SUPERADMIN' && (
            <AccurateSecretsView
              currentUser={profile}
              secrets={accurateSecrets}
              inventory={inventory}
            />
          )}
        </main>
        )}
      </div>
    </div>
  );
}

export default App;
