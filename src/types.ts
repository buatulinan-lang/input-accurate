export type BranchName =
  | 'Data Lama'
  | 'Bintara'
  | 'Ceger'
  | 'Cibinong'
  | 'Cibubur'
  | 'Cikampek'
  | 'Cilangkap'
  | 'Cimanggis'
  | 'Cinere'
  | 'Condet'
  | 'Dramaga'
  | 'Jatiasih'
  | 'Jatibening'
  | 'Jatimulya'
  | 'Jatiwaringin'
  | 'Karawang'
  | 'Klender'
  | 'Pejaten'
  | 'Radjiman'
  | 'Sawangan'
  | 'Warbong';

export type UserRole =
  | 'SUPERADMIN'
  | 'PURCHASING'
  | 'CREW_STORE'
  | 'TEKNISI'
  | 'STORE_LEADER'
  | 'OWNER'; // lihat saja: semua menu & cabang, tidak bisa mengubah apa pun

export type ItemCategory =
  | 'LAPTOP'
  | 'HANDPHONE'
  | 'AKSESORIS'
  | 'CCTV'
  | 'PARFUM'
  | 'SCRAP'
  | 'SEWA'
  | 'PRINTER'
  | 'SMARTWATCH'
  | 'SPAREPART'
  | 'VOUCHER'
  | 'PERDANA'
  | 'PENDAPATAN JASA QC'
  | 'GADGET';

export type ItemInventoryType = 'Persediaan' | 'Non Persediaan';

export type ItemUnit = 'UNIT' | 'PCS';

export type CatalogRequestType = 'ITEM_NEW' | 'SUPPLIER_NEW' | 'ACTIVATE' | 'RENAME';

export type WorkStatus =
  | 'Belum dikerjakan'
  | 'Diagnosa'
  | 'Menunggu sparepart'
  | 'Sedang dikerjakan'
  | 'QC'
  | 'Selesai';

export type ScrapGrade =
  | 'Grade A - Fungsi Sebagian'
  | 'Grade B - Mati Total / Kanibal'
  | 'Grade C - Limbah PCB / Logam';

export type NotificationPriority = 'NORMAL' | 'IMPORTANT' | 'URGENT';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  branch: BranchName;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffDirectoryEntry {
  id: string;
  displayName: string;
  email?: string;
  role: UserRole;
  branch: string;
  active: boolean;
  updatedAt?: unknown;
}

export type StockByBranch = Record<string, number>;

export interface InventoryItem {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  category: ItemCategory;
  itemType?: ItemInventoryType;
  unit?: ItemUnit;
  brand: string;
  unitCompat: string;
  supplierName: string;
  price: number;
  purchasePrice?: number;
  sellingPrice?: number;
  active: boolean;
  rackLocation: string;
  stockByBranch: StockByBranch;
  // kode barang di tiap database Accurate cabang (kunci sama dengan stockByBranch); satu barang = satu nama
  skuByBranch?: Record<string, string>;
  // harga modal (HPP rata-rata Accurate) — terakhir & per database cabang
  cost?: number;
  costByBranch?: Record<string, number>;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  city: string;
  contactName: string;
  category: string;
  paymentTerms: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CatalogRequestMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  createdAtIso: string;
}

export interface CatalogRequest {
  id: string;
  type: CatalogRequestType;
  itemName: string;
  targetItemId: string;
  newName: string;
  sku: string;
  barcode?: string;
  category: string;
  itemType?: ItemInventoryType;
  unit?: ItemUnit;
  brand: string;
  supplierName: string;
  supplierCity: string;
  contactName: string;
  supplierPaymentTerms?: string;
  price: number;
  purchasePrice?: number;
  sellingPrice?: number;
  targetActive: boolean;
  reason: string;
  branch: string;
  status: 'PENDING_SL' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  requestedByUid: string;
  requestedByName: string;
  reviewedByUid: string;
  reviewedByName: string;
  reviewNote: string;
  cancelledByName?: string;
  cancelledAtIso?: string;
  messages?: CatalogRequestMessage[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  orderType: 'PO_SUPPLIER' | 'TRANSFER_BRANCH';
  itemId: string;
  sku: string;
  itemName: string;
  qty: number;
  unitPrice: number;
  totalAmount: number;
  targetBranch: BranchName;
  sourceBranch: string;
  supplierName: string;
  aiSummary: string;
  notes: string;
  status: 'PENDING_SL' | 'APPROVED_SL' | 'RECEIVED' | 'REJECTED';
  receiptNo: string;
  invoiceNo: string;
  receivedQty: number;
  receivedByName: string;
  createdByUid: string;
  createdByName: string;
  reviewedByUid: string;
  reviewedByName: string;
  reviewNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceOrder {
  id: string;
  ppNumber: string;
  fpNumber: string;
  branch: BranchName;
  customerName: string;
  customerPhone: string;
  unitBrand: string;
  unitModel: string;
  category: string;
  damageType: string;
  technicianName: string;
  adminName: string;
  workStatus: WorkStatus;
  dueDate: string; // YYYY-MM-DD
  dpAmount: number;
  serviceFee: number;
  qcFee: number;
  partsTotal: number;
  bundlingTotal: number;
  benefitDiscount: number;
  totalAmount: number;
  scannedSkus: string[];
  accessories: string[];
  notes: string;
  techNotes: string;
  status: 'OPEN_PP' | 'PENDING_SL' | 'INVOICED' | 'REJECTED';
  createdByUid: string;
  createdByName: string;
  reviewedByUid: string;
  reviewedByName: string;
  reviewNote: string;
  accurateCustomerNo?: string;
  accurateSynced?: boolean;
  accurateDocId?: string; // id dokumen PP di server inacc-api (untuk lanjut ke Faktur)
  accuratePayload?: Record<string, unknown>; // isian PP yang dikirim ke Accurate (tanpa PIN)
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScrapOrder {
  id: string;
  scrapNumber: string;
  fpNumber: string;
  branch: BranchName;
  itemName: string;
  grade: ScrapGrade;
  qty: number;
  salvageValue: number;
  handlingCost: number;
  netValue: number;
  buyerName: string;
  notes: string;
  status: 'PENDING_SL' | 'APPROVED_SL' | 'IN_PROCESS' | 'INVOICED' | 'REJECTED';
  createdByUid: string;
  createdByName: string;
  reviewedByUid: string;
  reviewedByName: string;
  reviewNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PushNotification {
  id: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  targetBranch: string;
  targetRole: string;
  senderUid: string;
  senderName: string;
  senderRole: string;
  readByUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccurateConnectionStatus = 'UNTESTED' | 'CONNECTED' | 'ERROR';

export interface AccurateSecretRecord {
  id: string;
  slotId: string;
  kind: 'GENERAL_SECRET' | 'BRANCH_TOKEN';
  branchOrder: number;
  branchCode: string;
  branchName: string;
  sealedValue: string;
  maskedHint: string;
  fingerprint: string;
  isConfigured: boolean;
  active: boolean;
  accurateDbId?: string;
  accurateDbAlias?: string;
  accurateHost?: string;
  connectionStatus?: AccurateConnectionStatus;
  connectionMessage?: string;
  lastTestedAtIso?: string;
  lastSyncedAtIso?: string;
  lastSyncItemCount?: number;
  lastSyncSupplierCount?: number;
  updatedByUid: string;
  updatedByName: string;
  updatedAt?: unknown;
}

export interface AccurateBranchDirectory {
  id: string;
  slotId: string;
  branchOrder: number;
  branchCode: string;
  branchName: string;
  accurateDbId: string;
  accurateDbAlias: string;
  lastSyncedAtIso: string;
  itemCount: number;
  supplierCount: number;
  active: boolean;
  updatedAt?: unknown;
}

export type NavKey =
  | 'overview'
  | 'stock-all'
  | 'requests'
  | 'purchase-orders'
  | 'goods-receipt'
  | 'service-calculator'
  | 'scrap-flow'
  | 'notifications'
  | 'technician-units'
  | 'branch-spareparts'
  | 'open-pp'
  | 'sl-approvals'
  | 'superadmin-users'
  | 'accurate-secrets';
