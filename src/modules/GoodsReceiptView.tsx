import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, PackageCheck } from 'lucide-react';
import { formatDateTime, formatRp } from '../constants';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { InventoryItem, PurchaseOrder, UserProfile } from '../types';

interface Props {
  user: UserProfile;
  purchaseOrders: PurchaseOrder[];
  inventory: InventoryItem[];
}

export const GoodsReceiptView: React.FC<Props> = ({
  user,
  purchaseOrders,
  inventory,
}) => {
  const readyOrders = useMemo(
    () => purchaseOrders.filter((po) => po.status === 'APPROVED_SL'),
    [purchaseOrders]
  );
  const receivedOrders = useMemo(
    () => purchaseOrders.filter((po) => po.status === 'RECEIVED'),
    [purchaseOrders]
  );

  const [selectedId, setSelectedId] = useState<string>('');
  const selectedPO = readyOrders.find((p) => p.id === selectedId) || readyOrders[0] || null;

  const [receivedQty, setReceivedQty] = useState<string>('');
  const [supplierInvoiceRef, setSupplierInvoiceRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleReceiveAndInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPO) return;
    setSaving(true);
    setFeedback(null);

    const qtyNum = Math.max(1, Math.round(Number(receivedQty || selectedPO.qty)));
    const stamp = String(Date.now()).slice(-4);
    const receiptNo = `RI-${new Date().getFullYear()}-${stamp}`;
    const invoiceNo =
      supplierInvoiceRef.trim().slice(0, 50) || `FB-${new Date().getFullYear()}-${stamp}`;

    try {
      await updateDoc(doc(db, 'purchaseOrders', selectedPO.id), {
        status: 'RECEIVED',
        receiptNo,
        invoiceNo,
        receivedQty: qtyNum,
        receivedByName: user.displayName,
        updatedAt: serverTimestamp(),
      });

      // Automatically increment branch inventory stock if linked to master inventory item
      const matchedItem =
        inventory.find((i) => i.id === selectedPO.itemId) ||
        inventory.find((i) => i.sku && i.sku === selectedPO.sku);

      if (matchedItem) {
        const nextStock = {
          ...matchedItem.stockByBranch,
          [selectedPO.targetBranch]:
            (matchedItem.stockByBranch[selectedPO.targetBranch] ?? 0) + qtyNum,
        };
        await updateDoc(doc(db, 'inventory', matchedItem.id), {
          stockByBranch: nextStock,
          updatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }

      setFeedback(
        `Penerimaan Barang ${receiptNo} dan Faktur Pembelian ${invoiceNo} selesai diproses. Stok cabang ${selectedPO.targetBranch} bertambah +${qtyNum} unit.`
      );
      setReceivedQty('');
      setSupplierInvoiceRef('');
      setSelectedId('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `purchaseOrders/${selectedPO.id}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Crew Store · Tarik dari Pesanan Pembelian Purchasing
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Penerimaan Barang &amp; Faktur Pembelian
        </h1>
      </div>

      {feedback && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Approved PO Queue */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-bold text-slate-900">
              PO / Transfer Siap Diterima ({readyOrders.length})
            </h2>
          </div>
          {readyOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Tidak ada Pesanan Pembelian yang menunggu penerimaan saat ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {readyOrders.map((po) => {
                const isSelected = selectedPO?.id === po.id;
                return (
                  <button
                    key={po.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(po.id);
                      setReceivedQty(String(po.qty));
                    }}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold">{po.poNumber}</span>
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isSelected ? 'text-slate-200' : 'text-slate-600'
                        }`}
                      >
                        {po.qty} unit · {formatRp(po.totalAmount)}
                      </span>
                    </div>
                    <div className="font-semibold text-sm mt-1">{po.itemName}</div>
                    <div
                      className={`text-xs mt-1 ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {po.supplierName} → Cabang {po.targetBranch}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Receipt & Purchase Invoice Form */}
        <form
          onSubmit={handleReceiveAndInvoice}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">
            Verifikasi Fisik &amp; Terbitkan Faktur Pembelian
          </h2>

          {!selectedPO ? (
            <p className="text-sm text-slate-500 py-6">
              Pilih salah satu Pesanan Pembelian di sebelah kiri untuk memproses penerimaan barang.
            </p>
          ) : (
            <>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="font-bold text-slate-900 text-sm">
                  {selectedPO.poNumber} — {selectedPO.itemName}
                </div>
                <div className="text-slate-600">
                  Pemasok / Sumber: {selectedPO.supplierName} · Tujuan Cabang {selectedPO.targetBranch}
                </div>
                <div className="text-slate-600 font-mono">
                  Qty PO: {selectedPO.qty} unit · Harga Satuan: {formatRp(selectedPO.unitPrice)} · Total:{' '}
                  {formatRp(selectedPO.totalAmount)}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Qty Diterima Fisik
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={selectedPO.qty}
                    value={receivedQty || String(selectedPO.qty)}
                    onChange={(e) => setReceivedQty(e.target.value)}
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    No. Faktur Pembelian / Surat Jalan
                  </label>
                  <input
                    type="text"
                    value={supplierInvoiceRef}
                    onChange={(e) => setSupplierInvoiceRef(e.target.value)}
                    placeholder="Kosongkan untuk nomor otomatis FB-…"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-2 focus:outline-slate-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <PackageCheck className="w-4 h-4" />
                {saving
                  ? 'Memproses Penerimaan…'
                  : 'Terima Barang, Tambah Stok & Buat Faktur Pembelian'}
              </button>
            </>
          )}
        </form>
      </div>

      {/* History of Purchase Invoices */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Riwayat Penerimaan Barang &amp; Faktur Pembelian ({receivedOrders.length})
          </h2>
        </div>
        {receivedOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada penerimaan barang yang selesai diproses.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">No. Penerimaan &amp; Faktur</th>
                  <th className="py-3 px-4">Referensi PO &amp; Barang</th>
                  <th className="py-3 px-4">Cabang &amp; Penerima</th>
                  <th className="py-3 px-4 text-right">Qty &amp; Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {receivedOrders.map((po) => (
                  <tr key={po.id}>
                    <td className="py-3 px-4 font-mono text-xs">
                      <div className="font-bold text-slate-900">{po.invoiceNo}</div>
                      <div className="text-slate-500">{po.receiptNo}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{po.itemName}</div>
                      <div className="text-xs text-slate-500">
                        {po.poNumber} · {po.supplierName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="font-medium text-slate-900">Cabang {po.targetBranch}</div>
                      <div>
                        {po.receivedByName} · {formatDateTime(po.updatedAt)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-emerald-700">+{po.receivedQty} unit</div>
                      <div className="text-xs text-slate-500">{formatRp(po.totalAmount)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
