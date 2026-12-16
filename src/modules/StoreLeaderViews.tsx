import React, { useMemo, useState } from 'react';
import { Bell, CheckCircle2, MessageSquare, XCircle } from 'lucide-react';
import {
  BRANCHES,
  daysRemaining,
  formatDateTime,
  formatRp,
  makeDocId,
  makeEmptyStockMap,
} from '../constants';
import { formatDbError, patchRecord, upsertRecord } from '../dbClient';
import { RequestDiscussionThread } from './RequestDiscussionThread';
import type {
  BranchName,
  CatalogRequest,
  InventoryItem,
  ItemCategory,
  PurchaseOrder,
  ScrapOrder,
  ServiceOrder,
  UserProfile,
} from '../types';

/* ===== D2: Monitor PP Belum Jadi Faktur Penjualan ===== */

interface OpenPPProps {
  user: UserProfile;
  serviceOrders: ServiceOrder[];
}

export const OpenPPMonitorView: React.FC<OpenPPProps> = ({ user, serviceOrders }) => {
  const [branchFilter, setBranchFilter] = useState<'ALL' | BranchName>('ALL');
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const openList = useMemo(() => {
    return serviceOrders
      .filter((s) => s.status !== 'INVOICED')
      .filter((s) => branchFilter === 'ALL' || s.branch === branchFilter)
      .sort((a, b) => daysRemaining(a.dueDate) - daysRemaining(b.dueDate));
  }, [serviceOrders, branchFilter]);

  const totalPendingValue = openList.reduce((acc, s) => acc + s.totalAmount, 0);

  async function sendReminderPush(order: ServiceOrder) {
    setRemindingId(order.id);
    setFeedback(null);
    const id = makeDocId('notif');
    try {
      await upsertRecord('notifications', id, {
        title: `Pengingat Penutupan PP ${order.ppNumber}`,
        message: `Mohon Crew Store & Teknisi cabang ${order.branch} menindaklanjuti ${order.ppNumber} (${order.customerName} · ${order.unitBrand} ${order.unitModel}, status: ${order.workStatus}) agar segera diproses menjadi Faktur Penjualan.`,
        priority: daysRemaining(order.dueDate) < 0 ? 'URGENT' : 'IMPORTANT',
        targetBranch: order.branch,
        targetRole: 'Crew Store',
        senderUid: user.uid,
        senderName: user.displayName,
        senderRole: user.role,
        readByUids: [user.uid],
      });
      setFeedback(`Pengingat push notifikasi terkirim ke tim cabang ${order.branch} untuk ${order.ppNumber}.`);
    } catch (err) {
      setFeedback(formatDbError(err, 'Gagal mengirim pengingat.'));
    } finally {
      setRemindingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Store Leader · Kontrol Penutupan Nota</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Pengiriman Pesanan (PP) Belum Jadi Faktur Penjualan
          </h1>
        </div>
        <select
          aria-label="Filter cabang"
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value as 'ALL' | BranchName)}
          className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
        >
          <option value="ALL">Semua Cabang</option>
          {BRANCHES.map((b) => (
            <option key={b} value={b}>
              Cabang {b}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total PP Belum Difakturkan</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {openList.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Menunggu Approval Faktur SL</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {openList.filter((o) => o.status === 'PENDING_SL').length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Nilai Omzet Tertunda</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatRp(totalPendingValue)}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {openList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Seluruh Pengiriman Pesanan telah terkonversi menjadi Faktur Penjualan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">No. PP &amp; Customer</th>
                  <th className="py-3 px-4">Unit &amp; Teknisi</th>
                  <th className="py-3 px-4">Due Date &amp; Status</th>
                  <th className="py-3 px-4 text-right">Estimasi Total</th>
                  <th className="py-3 px-4 text-right">Tindak Lanjut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {openList.map((o) => {
                  const rem = daysRemaining(o.dueDate);
                  return (
                    <tr key={o.id}>
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900 text-xs">{o.ppNumber}</div>
                        <div className="font-semibold text-slate-900">{o.customerName}</div>
                        <div className="text-xs text-slate-500">Cabang {o.branch}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div className="font-medium text-slate-900">
                          {o.unitBrand} {o.unitModel} · {o.damageType}
                        </div>
                        <div>
                          Teknisi: {o.technicianName} · Status: {o.workStatus}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div
                          className={`font-mono ${
                            rem < 0
                              ? 'text-red-700 font-bold'
                              : rem <= 1
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-700'
                          }`}
                        >
                          Due {o.dueDate} ({rem < 0 ? `Terlambat ${Math.abs(rem)}h` : `Sisa ${rem}h`})
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {o.status === 'PENDING_SL'
                            ? 'Sudah diajukan ke Approval SL'
                            : o.status === 'REJECTED'
                            ? 'Ditolak · Perlu revisi Crew'
                            : 'PP Terbuka · Belum diajukan'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatRp(o.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={remindingId === o.id}
                          onClick={() => sendReminderPush(o)}
                          className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Bell className="w-3.5 h-3.5" />
                          {remindingId === o.id ? 'Mengirim…' : 'Ingatkan Tim'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ===== D3: Aplikasi Approval Terpadu Store Leader ===== */

interface ApprovalProps {
  user: UserProfile;
  purchaseOrders: PurchaseOrder[];
  catalogRequests: CatalogRequest[];
  scrapOrders: ScrapOrder[];
  serviceOrders: ServiceOrder[];
  inventory: InventoryItem[];
}

type ApprovalTab = 'PO' | 'CATALOG' | 'SCRAP' | 'INVOICE';

export const SLApprovalCenterView: React.FC<ApprovalProps> = ({
  user,
  purchaseOrders,
  catalogRequests,
  scrapOrders,
  serviceOrders,
  inventory,
}) => {
  const [tab, setTab] = useState<ApprovalTab>('PO');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [openCatalogChatId, setOpenCatalogChatId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const pendingPOs = useMemo(
    () => purchaseOrders.filter((p) => p.status === 'PENDING_SL'),
    [purchaseOrders]
  );
  const pendingReqs = useMemo(
    () => catalogRequests.filter((r) => r.status === 'PENDING_SL'),
    [catalogRequests]
  );
  const pendingScraps = useMemo(
    () => scrapOrders.filter((s) => s.status === 'PENDING_SL'),
    [scrapOrders]
  );
  const pendingInvoices = useMemo(
    () => serviceOrders.filter((s) => s.status === 'PENDING_SL'),
    [serviceOrders]
  );

  async function decidePO(po: PurchaseOrder, approve: boolean) {
    setBusyId(po.id);
    setFeedback(null);
    try {
      await patchRecord('purchaseOrders', po.id, {
        status: approve ? 'APPROVED_SL' : 'REJECTED',
        reviewedByUid: user.uid,
        reviewedByName: user.displayName,
        reviewNote: (reviewNotes[po.id] || (approve ? 'Disetujui SL' : 'Ditolak SL')).slice(0, 240),
      });
      setFeedback(
        approve
          ? `Pesanan Pembelian ${po.poNumber} disetujui dan diteruskan ke Crew Store untuk penerimaan barang.`
          : `Pesanan Pembelian ${po.poNumber} ditolak.`
      );
    } catch (err) {
      setFeedback(formatDbError(err, 'Gagal memproses persetujuan PO.'));
    } finally {
      setBusyId(null);
    }
  }

  async function decideCatalogRequest(req: CatalogRequest, approve: boolean) {
    setBusyId(req.id);
    setFeedback(null);
    try {
      if (approve) {
        if (req.type === 'ITEM_NEW') {
          const itemId = makeDocId('inv');
          const cleanSku = (req.sku || `SKU-${Date.now().toString().slice(-5)}`)
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '-');
          const validCategories: ItemCategory[] = [
            'LAPTOP',
            'HANDPHONE',
            'AKSESORIS',
            'CCTV',
            'PARFUM',
            'SCRAP',
            'SEWA',
            'PRINTER',
            'SMARTWATCH',
            'SPAREPART',
            'VOUCHER',
            'PERDANA',
            'PENDAPATAN JASA QC',
            'GADGET',
          ];
          const cat: ItemCategory = validCategories.includes(req.category as ItemCategory)
            ? (req.category as ItemCategory)
            : 'SPAREPART';
          const sellingPrice = Math.max(0, Number(req.sellingPrice ?? req.price) || 0);
          const purchasePrice = Math.max(0, Number(req.purchasePrice) || 0);
          await upsertRecord('inventory', itemId, {
            sku: cleanSku,
            barcode: (req.barcode || '').slice(0, 64),
            name: req.itemName.toUpperCase().slice(0, 120),
            category: cat,
            itemType: req.itemType || 'Persediaan',
            unit: req.unit || 'UNIT',
            brand: (req.brand || 'Universal').slice(0, 40),
            unitCompat: req.itemName.slice(0, 80),
            supplierName: (req.supplierName || 'Pemasok Umum').slice(0, 100),
            price: sellingPrice || purchasePrice,
            purchasePrice,
            sellingPrice,
            active: true,
            rackLocation: 'RAK-BARU',
            stockByBranch: makeEmptyStockMap(),
            updatedByUid: user.uid,
          });
        } else if (req.type === 'SUPPLIER_NEW') {
          const supId = makeDocId('sup');
          await upsertRecord('suppliers', supId, {
            code: `SUP-${Date.now().toString().slice(-4)}`,
            name: (req.supplierName || req.itemName).slice(0, 100),
            city: (req.supplierCity || 'Jakarta').slice(0, 60),
            contactName: (req.contactName || '-').slice(0, 80),
            category: (req.category || 'SPAREPART').slice(0, 60),
            paymentTerms: (req.supplierPaymentTerms || 'TOP 14 Hari').slice(0, 40),
            active: true,
          });
        } else if (req.type === 'ACTIVATE' && req.targetItemId) {
          const existsItem = inventory.find((i) => i.id === req.targetItemId);
          if (existsItem) {
            await patchRecord('inventory', req.targetItemId, {
              active: req.targetActive,
              updatedByUid: user.uid,
            });
          }
        } else if (req.type === 'RENAME' && req.targetItemId && req.newName) {
          const existsItem = inventory.find((i) => i.id === req.targetItemId);
          if (existsItem) {
            await patchRecord('inventory', req.targetItemId, {
              name: req.newName.toUpperCase().slice(0, 120),
              updatedByUid: user.uid,
            });
          }
        }
      }

      await patchRecord('catalogRequests', req.id, {
        status: approve ? 'APPROVED' : 'REJECTED',
        reviewedByUid: user.uid,
        reviewedByName: user.displayName,
        reviewNote: (reviewNotes[req.id] || (approve ? 'Disetujui SL' : 'Ditolak SL')).slice(0, 240),
      });

      setFeedback(
        approve
          ? `Request ${req.itemName} disetujui dan langsung diterapkan ke master data.`
          : `Request ${req.itemName} ditolak.`
      );
    } catch (err) {
      setFeedback(formatDbError(err, 'Gagal memproses persetujuan katalog.'));
    } finally {
      setBusyId(null);
    }
  }

  async function decideScrap(s: ScrapOrder, approve: boolean) {
    setBusyId(s.id);
    setFeedback(null);
    try {
      await patchRecord('scrapOrders', s.id, {
        status: approve ? 'APPROVED_SL' : 'REJECTED',
        reviewedByUid: user.uid,
        reviewedByName: user.displayName,
        reviewNote: (reviewNotes[s.id] || (approve ? 'Disetujui SL' : 'Ditolak SL')).slice(0, 240),
      });
      setFeedback(
        approve
          ? `Pengajuan Scrap ${s.scrapNumber} disetujui dan siap diproses Crew Store menjadi Faktur Penjualan.`
          : `Pengajuan Scrap ${s.scrapNumber} ditolak.`
      );
    } catch (err) {
      setFeedback(formatDbError(err, 'Gagal memproses persetujuan scrap.'));
    } finally {
      setBusyId(null);
    }
  }

  async function decideServiceInvoice(o: ServiceOrder, approve: boolean) {
    setBusyId(o.id);
    setFeedback(null);
    try {
      const fpNumber = approve
        ? `FP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`
        : '';
      await patchRecord('serviceOrders', o.id, {
        status: approve ? 'INVOICED' : 'REJECTED',
        fpNumber,
        reviewedByUid: user.uid,
        reviewedByName: user.displayName,
        reviewNote: (reviewNotes[o.id] || (approve ? 'Faktur disetujui SL' : 'Perlu revisi')).slice(0, 240),
      });
      setFeedback(
        approve
          ? `Faktur Penjualan ${fpNumber} disetujui dan diterbitkan untuk ${o.ppNumber}.`
          : `Pengajuan Faktur ${o.ppNumber} dikembalikan ke Crew Store.`
      );
    } catch (err) {
      setFeedback(formatDbError(err, 'Gagal memproses persetujuan faktur.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Store Leader · Pusat Persetujuan Operasional Terpadu
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Aplikasi Approval Store Leader
        </h1>
      </div>

      {/* Category Tabs */}
      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-xl">
        {(
          [
            ['PO', `Pesanan Pembelian (${pendingPOs.length})`],
            ['CATALOG', `Request Barang / Aktivasi / Rename / Pemasok (${pendingReqs.length})`],
            ['SCRAP', `Flow Proses Scrap (${pendingScraps.length})`],
            ['INVOICE', `Faktur Penjualan Service (${pendingInvoices.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              tab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Tab 1: Purchase Orders */}
      {tab === 'PO' && (
        <div className="space-y-3">
          {pendingPOs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Tidak ada Pesanan Pembelian Purchasing yang menunggu approval.
            </div>
          ) : (
            pendingPOs.map((po) => (
              <div
                key={po.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 font-mono">
                      {po.poNumber} · Cabang Tujuan {po.targetBranch} · {formatDateTime(po.createdAt)}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{po.itemName}</h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Pemasok: <strong>{po.supplierName}</strong> · Qty:{' '}
                      <span className="font-mono font-bold">{po.qty} unit</span> · Diajukan oleh{' '}
                      {po.createdByName}
                    </p>
                    {po.aiSummary && (
                      <p className="text-xs text-slate-500 mt-1">Catatan AI: {po.aiSummary}</p>
                    )}
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs text-slate-500">Total PO</div>
                    <div className="text-lg font-bold text-slate-900">{formatRp(po.totalAmount)}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                  <input
                    type="text"
                    value={reviewNotes[po.id] || ''}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [po.id]: e.target.value }))
                    }
                    placeholder="Catatan review SL (opsional)…"
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId === po.id}
                    onClick={() => decidePO(po, false)}
                    className="h-9 px-3.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50 inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Tolak
                  </button>
                  <button
                    type="button"
                    disabled={busyId === po.id}
                    onClick={() => decidePO(po, true)}
                    className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Setujui PO
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Catalog & Supplier Requests */}
      {tab === 'CATALOG' && (
        <div className="space-y-3">
          {pendingReqs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Tidak ada request nama barang, aktivasi, rename, atau pemasok yang menunggu approval.
            </div>
          ) : (
            pendingReqs.map((r) => {
              const msgCount = Array.isArray(r.messages) ? r.messages.length : 0;
              const isChatOpen = openCatalogChatId === r.id;
              return (
                <div
                  key={r.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500">
                        {r.type === 'ITEM_NEW'
                          ? 'Request Nama Barang'
                          : r.type === 'SUPPLIER_NEW'
                          ? 'Request Pemasok'
                          : r.type === 'ACTIVATE'
                          ? 'Aktivasi / Nonaktif Barang'
                          : 'Rename Nama Barang'}{' '}
                        · Cabang {r.branch} · {r.requestedByName} · {formatDateTime(r.createdAt)}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-0.5">
                        {r.itemName}
                        {r.type === 'RENAME' && r.newName ? ` → ${r.newName}` : ''}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {r.category ? `Kategori: ${r.category} · ` : ''}
                        {r.itemType ? `${r.itemType} · ` : ''}
                        {r.unit ? `Satuan: ${r.unit} · ` : ''}
                        {r.barcode ? `Barcode: ${r.barcode} · ` : r.sku ? `SKU: ${r.sku} · ` : ''}
                        {r.type === 'ACTIVATE'
                          ? `Target Status: ${r.targetActive ? 'AKTIFKAN' : 'NONAKTIFKAN'} · `
                          : ''}
                        {r.type === 'SUPPLIER_NEW' && r.supplierCity
                          ? `Kota: ${r.supplierCity} · `
                          : ''}
                        {r.type === 'SUPPLIER_NEW' && r.contactName
                          ? `PIC: ${r.contactName} · `
                          : ''}
                        {r.type === 'SUPPLIER_NEW' && r.supplierPaymentTerms
                          ? `Termin: ${r.supplierPaymentTerms} · `
                          : ''}
                        {r.type !== 'SUPPLIER_NEW' && r.supplierName
                          ? `Pemasok: ${r.supplierName} · `
                          : ''}
                        {r.reason ? `Catatan: ${r.reason}` : ''}
                      </p>
                    </div>
                    {(r.sellingPrice || r.purchasePrice || r.price > 0) && (
                      <div className="text-right font-mono tabular-nums">
                        {r.purchasePrice ? (
                          <div className="text-xs text-slate-500">
                            Beli: {formatRp(r.purchasePrice)}
                          </div>
                        ) : null}
                        <div className="text-xs text-slate-500">Harga Jual</div>
                        <div className="text-base font-bold text-slate-900">
                          {formatRp(r.sellingPrice || r.price)}
                        </div>
                      </div>
                    )}
                  </div>

                  {isChatOpen && (
                    <RequestDiscussionThread
                      request={r}
                      currentUser={user}
                      placeholder={`Tulis catatan revisi atau pertanyaan untuk ${r.requestedByName}…`}
                    />
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                    <input
                      type="text"
                      value={reviewNotes[r.id] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="Catatan review SL (opsional)…"
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setOpenCatalogChatId(isChatOpen ? null : r.id)}
                      className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        isChatOpen
                          ? 'bg-slate-900 text-white border-slate-900'
                          : msgCount > 0
                          ? 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-200'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                      <span>Diskusi{msgCount > 0 ? ` (${msgCount})` : ''}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => decideCatalogRequest(r, false)}
                      className="h-9 px-3.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Tolak
                    </button>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => decideCatalogRequest(r, true)}
                      className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Setujui &amp; Terapkan
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 3: Scrap Flow */}
      {tab === 'SCRAP' && (
        <div className="space-y-3">
          {pendingScraps.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Tidak ada pengajuan flow proses scrap yang menunggu approval.
            </div>
          ) : (
            pendingScraps.map((s) => (
              <div
                key={s.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 font-mono">
                      {s.scrapNumber} · Cabang {s.branch} · {formatDateTime(s.createdAt)}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{s.itemName}</h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {s.grade} · {s.qty} unit · Pembeli: <strong>{s.buyerName}</strong> · Diajukan{' '}
                      {s.createdByName}
                    </p>
                    {s.notes && <p className="text-xs text-slate-500 mt-1">Catatan: {s.notes}</p>}
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs text-slate-500">Nilai Bersih Scrap</div>
                    <div className="text-lg font-bold text-slate-900">{formatRp(s.netValue)}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                  <input
                    type="text"
                    value={reviewNotes[s.id] || ''}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [s.id]: e.target.value }))
                    }
                    placeholder="Catatan review SL…"
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => decideScrap(s, false)}
                    className="h-9 px-3.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50 inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Tolak
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => decideScrap(s, true)}
                    className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Setujui Proses Scrap
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 4: Service Sales Invoices */}
      {tab === 'INVOICE' && (
        <div className="space-y-3">
          {pendingInvoices.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Tidak ada pengajuan Faktur Penjualan Service yang menunggu approval.
            </div>
          ) : (
            pendingInvoices.map((o) => (
              <div
                key={o.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 font-mono">
                      {o.ppNumber} · Cabang {o.branch} · {formatDateTime(o.createdAt)}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">
                      {o.customerName} — {o.unitBrand} {o.unitModel} ({o.damageType})
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Teknisi {o.technicianName} · Admin {o.adminName} · Jasa {formatRp(o.serviceFee)} ·
                      QC {formatRp(o.qcFee)} · Part {formatRp(o.partsTotal)} · Bundling{' '}
                      {formatRp(o.bundlingTotal)}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs text-slate-500">Total Faktur</div>
                    <div className="text-lg font-bold text-slate-900">{formatRp(o.totalAmount)}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                  <input
                    type="text"
                    value={reviewNotes[o.id] || ''}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [o.id]: e.target.value }))
                    }
                    placeholder="Catatan review SL…"
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId === o.id}
                    onClick={() => decideServiceInvoice(o, false)}
                    className="h-9 px-3.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50 inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Tolak
                  </button>
                  <button
                    type="button"
                    disabled={busyId === o.id}
                    onClick={() => decideServiceInvoice(o, true)}
                    className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Setujui &amp; Terbitkan Faktur
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
