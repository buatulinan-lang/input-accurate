import { getRecord, upsertBatch, type CollectionName } from './dbClient';

function addDaysIso(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function seedInitialOperationsData(actorUid: string, actorName: string): Promise<boolean> {
  // Dimatikan: database ini dipakai sungguhan, data contoh tidak boleh masuk (lihat ATURAN-PENGEMBANGAN.md).
  if (actorUid || actorName || true) return false;
  const existing = await getRecord<{ id: string }>('meta', 'seed_v1');
  if (existing) {
    return false;
  }

  const nowIso = new Date().toISOString();
  const ops: Array<{ col: CollectionName; id: string; payload: Record<string, unknown> }> = [];

  // 1. Operational Staff Directory (explicitly setting Ibrahim & Prana Hadi as Superadmins)
  const staffEntries = [
    { id: 'staff-ibrahim', displayName: 'Ibrahim', role: 'SUPERADMIN', branch: 'Pejaten', active: true },
    { id: 'staff-prana-hadi', displayName: 'Prana Hadi', role: 'SUPERADMIN', branch: 'Pejaten', active: true },
    { id: 'staff-sl-pejaten', displayName: 'Raka Pratama', role: 'STORE_LEADER', branch: 'Pejaten', active: true },
    { id: 'staff-purch-hq', displayName: 'Nadia Kusuma', role: 'PURCHASING', branch: 'Pejaten', active: true },
    { id: 'staff-crew-bekasi', displayName: 'Sinta Dewi', role: 'CREW_STORE', branch: 'Bekasi', active: true },
    { id: 'staff-tech-andi', displayName: 'Andi Saputra', role: 'TEKNISI', branch: 'Pejaten', active: true },
    { id: 'staff-tech-bayu', displayName: 'Bayu Wijaya', role: 'TEKNISI', branch: 'Bekasi', active: true },
    { id: 'staff-tech-dedi', displayName: 'Dedi Kurniawan', role: 'TEKNISI', branch: 'Depok', active: true },
  ];

  for (const s of staffEntries) {
    ops.push({
      col: 'staffProfiles',
      id: s.id,
      payload: {
        displayName: s.displayName,
        role: s.role,
        branch: s.branch,
        active: s.active,
        updatedAt: nowIso,
      },
    });
  }

  // 2. Suppliers
  const suppliers = [
    { id: 'sup-sinar-part', code: 'SUP-001', name: 'PT Sinar Part Nusantara', city: 'Jakarta Barat', contactName: 'Hendra Wijaya', category: 'SPAREPART', paymentTerms: 'TOP 14 Hari', active: true },
    { id: 'sup-luna-acc', code: 'SUP-002', name: 'CV Luna Aksesoris Jaya', city: 'Tangerang', contactName: 'Dewi Lestari', category: 'AKSESORIS', paymentTerms: 'COD / Transfer', active: true },
    { id: 'sup-maju-laptop', code: 'SUP-003', name: 'Maju Komponen Laptop', city: 'Bandung', contactName: 'Agus Setiawan', category: 'SPAREPART', paymentTerms: 'TOP 7 Hari', active: true },
  ];

  for (const sup of suppliers) {
    ops.push({
      col: 'suppliers',
      id: sup.id,
      payload: {
        code: sup.code,
        name: sup.name,
        city: sup.city,
        contactName: sup.contactName,
        category: sup.category,
        paymentTerms: sup.paymentTerms,
        active: sup.active,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });
  }

  // 3. Cross-Branch Inventory
  const inventoryItems = [
    {
      id: 'inv-sp-lcd-ip14',
      sku: 'SP-LCD-IP14',
      name: 'LCD IPHONE 14 ORIGINAL PULL',
      category: 'SPAREPART',
      brand: 'Apple',
      unitCompat: 'iPhone 14',
      supplierName: 'PT Sinar Part Nusantara',
      price: 1350000,
      active: true,
      rackLocation: 'RAK-A1',
      stockByBranch: { Pejaten: 0, Bekasi: 4, Depok: 2, Tangerang: 1, Bogor: 0, Bandung: 3 },
    },
    {
      id: 'inv-sp-bat-ip13',
      sku: 'SP-BAT-IP13',
      name: 'BATERAI IPHONE 13 HIGH CAPACITY',
      category: 'SPAREPART',
      brand: 'Apple',
      unitCompat: 'iPhone 13',
      supplierName: 'PT Sinar Part Nusantara',
      price: 450000,
      active: true,
      rackLocation: 'RAK-A2',
      stockByBranch: { Pejaten: 6, Bekasi: 3, Depok: 5, Tangerang: 2, Bogor: 1, Bandung: 4 },
    },
    {
      id: 'inv-sp-lcd-a54',
      sku: 'SP-LCD-A54',
      name: 'LCD SAMSUNG GALAXY A54 AMOLED',
      category: 'SPAREPART',
      brand: 'Samsung',
      unitCompat: 'Samsung Galaxy A54',
      supplierName: 'PT Sinar Part Nusantara',
      price: 750000,
      active: true,
      rackLocation: 'RAK-B1',
      stockByBranch: { Pejaten: 2, Bekasi: 0, Depok: 3, Tangerang: 0, Bogor: 2, Bandung: 1 },
    },
    {
      id: 'inv-sp-con-a78',
      sku: 'SP-CON-A78',
      name: 'KONEKTOR CAS OPPO A78 FLEX',
      category: 'SPAREPART',
      brand: 'Oppo',
      unitCompat: 'Oppo A78',
      supplierName: 'PT Sinar Part Nusantara',
      price: 120000,
      active: true,
      rackLocation: 'RAK-B3',
      stockByBranch: { Pejaten: 0, Bekasi: 0, Depok: 0, Tangerang: 0, Bogor: 0, Bandung: 0 },
    },
    {
      id: 'inv-sp-kbd-lnv3',
      sku: 'SP-KBD-LNV3',
      name: 'KEYBOARD LENOVO IDEAPAD 3 BACKLIGHT',
      category: 'SPAREPART',
      brand: 'Lenovo',
      unitCompat: 'Lenovo IdeaPad 3',
      supplierName: 'Maju Komponen Laptop',
      price: 285000,
      active: true,
      rackLocation: 'RAK-C1',
      stockByBranch: { Pejaten: 3, Bekasi: 1, Depok: 0, Tangerang: 2, Bogor: 0, Bandung: 5 },
    },
    {
      id: 'inv-aks-tg-ip14',
      sku: 'LUNA-TG-IP14',
      name: 'TEMPERED GLASS LUNA IPHONE 14',
      category: 'AKSESORIS',
      brand: 'Apple',
      unitCompat: 'iPhone 14',
      supplierName: 'CV Luna Aksesoris Jaya',
      price: 45000,
      active: true,
      rackLocation: 'ETALASE-1',
      stockByBranch: { Pejaten: 12, Bekasi: 8, Depok: 10, Tangerang: 6, Bogor: 5, Bandung: 9 },
    },
    {
      id: 'inv-aks-kbl-tc',
      sku: 'LUNA-KBL-TC',
      name: 'KABEL TYPE-C LUNA FAST 1M',
      category: 'AKSESORIS',
      brand: 'Universal',
      unitCompat: 'Universal Type-C',
      supplierName: 'CV Luna Aksesoris Jaya',
      price: 45000,
      active: true,
      rackLocation: 'ETALASE-2',
      stockByBranch: { Pejaten: 15, Bekasi: 11, Depok: 7, Tangerang: 9, Bogor: 4, Bandung: 10 },
    },
    {
      id: 'inv-ben-stk-01',
      sku: 'BEN-STK-01',
      name: 'STICKER ANTI GORES LUNA',
      category: 'AKSESORIS',
      brand: 'Universal',
      unitCompat: 'Benefit MFlash Care HP',
      supplierName: 'CV Luna Aksesoris Jaya',
      price: 3000,
      active: true,
      rackLocation: 'KASIR-1',
      stockByBranch: { Pejaten: 25, Bekasi: 20, Depok: 18, Tangerang: 15, Bogor: 12, Bandung: 20 },
    },
  ];

  for (const item of inventoryItems) {
    ops.push({
      col: 'inventory',
      id: item.id,
      payload: {
        sku: item.sku,
        name: item.name,
        category: item.category,
        brand: item.brand,
        unitCompat: item.unitCompat,
        supplierName: item.supplierName,
        price: item.price,
        active: item.active,
        rackLocation: item.rackLocation,
        stockByBranch: item.stockByBranch,
        updatedByUid: actorUid,
        updatedAt: nowIso,
      },
    });
  }

  // 4. Sample Catalog Request awaiting SL approval
  ops.push({
    col: 'catalogRequests',
    id: 'req-demo-01',
    payload: {
      type: 'ITEM_NEW',
      itemName: 'LCD IPHONE 15 PRO OLED',
      targetItemId: '',
      newName: '',
      sku: 'SP-LCD-IP15P',
      category: 'SPAREPART',
      brand: 'Apple',
      supplierName: 'PT Sinar Part Nusantara',
      supplierCity: 'Jakarta Barat',
      contactName: 'Hendra Wijaya',
      price: 2150000,
      targetActive: true,
      reason: 'Permintaan service iPhone 15 Pro meningkat di Pejaten dan Bekasi',
      branch: 'Pejaten',
      status: 'PENDING_SL',
      requestedByUid: actorUid,
      requestedByName: actorName,
      reviewedByUid: '',
      reviewedByName: '',
      reviewNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 5. Sample Purchase Orders
  ops.push({
    col: 'purchaseOrders',
    id: 'po-demo-01',
    payload: {
      poNumber: 'PO-2026-0101',
      orderType: 'PO_SUPPLIER',
      itemId: 'inv-sp-con-a78',
      sku: 'SP-CON-A78',
      itemName: 'KONEKTOR CAS OPPO A78 FLEX',
      qty: 10,
      unitPrice: 120000,
      totalAmount: 1200000,
      targetBranch: 'Pejaten',
      sourceBranch: '',
      supplierName: 'PT Sinar Part Nusantara',
      aiSummary: 'Stok 0 di seluruh 6 cabang. Direkomendasikan langsung masuk Pesanan Pembelian ke PT Sinar Part Nusantara.',
      notes: 'Stok kosong di semua cabang, urgent untuk antrean service.',
      status: 'PENDING_SL',
      receiptNo: '',
      invoiceNo: '',
      receivedQty: 0,
      receivedByName: '',
      createdByUid: actorUid,
      createdByName: actorName,
      reviewedByUid: '',
      reviewedByName: '',
      reviewNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  ops.push({
    col: 'purchaseOrders',
    id: 'po-demo-02',
    payload: {
      poNumber: 'PO-2026-0098',
      orderType: 'PO_SUPPLIER',
      itemId: 'inv-sp-bat-ip13',
      sku: 'SP-BAT-IP13',
      itemName: 'BATERAI IPHONE 13 HIGH CAPACITY',
      qty: 5,
      unitPrice: 450000,
      totalAmount: 2250000,
      targetBranch: 'Bekasi',
      sourceBranch: '',
      supplierName: 'PT Sinar Part Nusantara',
      aiSummary: 'Disetujui SL untuk restock cabang Bekasi.',
      notes: 'Siap diterima oleh Crew Store cabang Bekasi.',
      status: 'APPROVED_SL',
      receiptNo: '',
      invoiceNo: '',
      receivedQty: 0,
      receivedByName: '',
      createdByUid: actorUid,
      createdByName: actorName,
      reviewedByUid: actorUid,
      reviewedByName: 'Raka Pratama',
      reviewNote: 'Disetujui sesuai proyeksi mingguan.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 6. Sample Service Orders
  ops.push({
    col: 'serviceOrders',
    id: 'svc-demo-01',
    payload: {
      ppNumber: 'PP-2026-0412',
      fpNumber: '',
      branch: 'Pejaten',
      customerName: 'Budi Santoso',
      customerPhone: '081288991122',
      unitBrand: 'Apple',
      unitModel: 'iPhone 14',
      category: 'SERVICE HP',
      damageType: 'LCD',
      technicianName: 'Andi Saputra',
      adminName: actorName,
      workStatus: 'Menunggu sparepart',
      dueDate: addDaysIso(-1),
      dpAmount: 300000,
      serviceFee: 250000,
      qcFee: 25000,
      partsTotal: 1350000,
      bundlingTotal: 45000,
      benefitDiscount: 0,
      totalAmount: 1670000,
      scannedSkus: ['SP-LCD-IP14', 'LUNA-TG-IP14'],
      accessories: ['Casing', 'SIM card'],
      notes: 'Layar bergaris hijau, menunggu transfer LCD dari Bekasi.',
      techNotes: 'Sudah cek konektor mesin normal, perlu ganti unit LCD.',
      status: 'OPEN_PP',
      createdByUid: actorUid,
      createdByName: actorName,
      reviewedByUid: '',
      reviewedByName: '',
      reviewNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  ops.push({
    col: 'serviceOrders',
    id: 'svc-demo-02',
    payload: {
      ppNumber: 'PP-2026-0415',
      fpNumber: '',
      branch: 'Pejaten',
      customerName: 'Rina Marlina',
      customerPhone: '081344556677',
      unitBrand: 'Samsung',
      unitModel: 'Galaxy A54',
      category: 'SERVICE HP',
      damageType: 'LCD',
      technicianName: 'Andi Saputra',
      adminName: actorName,
      workStatus: 'Sedang dikerjakan',
      dueDate: addDaysIso(0),
      dpAmount: 200000,
      serviceFee: 250000,
      qcFee: 22000,
      partsTotal: 750000,
      bundlingTotal: 45000,
      benefitDiscount: 3000,
      totalAmount: 1067000,
      scannedSkus: ['SP-LCD-A54', 'LUNA-KBL-TC', 'BEN-STK-01'],
      accessories: ['Unit saja'],
      notes: 'Touchscreen tidak merespon sebagian.',
      techNotes: 'Pemasangan LCD selesai, sedang tahap uji sentuh dan QC.',
      status: 'PENDING_SL',
      createdByUid: actorUid,
      createdByName: actorName,
      reviewedByUid: '',
      reviewedByName: '',
      reviewNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  ops.push({
    col: 'serviceOrders',
    id: 'svc-demo-03',
    payload: {
      ppNumber: 'PP-2026-0418',
      fpNumber: '',
      branch: 'Bekasi',
      customerName: 'Dimas Prasetyo',
      customerPhone: '085712349876',
      unitBrand: 'Lenovo',
      unitModel: 'IdeaPad 3',
      category: 'SERVICE LAPTOP',
      damageType: 'Keyboard Laptop',
      technicianName: 'Bayu Wijaya',
      adminName: actorName,
      workStatus: 'Diagnosa',
      dueDate: addDaysIso(2),
      dpAmount: 100000,
      serviceFee: 150000,
      qcFee: 15000,
      partsTotal: 285000,
      bundlingTotal: 0,
      benefitDiscount: 0,
      totalAmount: 450000,
      scannedSkus: ['SP-KBD-LNV3'],
      accessories: ['Charger', 'Tas'],
      notes: 'Beberapa tombol huruf tidak berfungsi.',
      techNotes: 'Sedang pengecekan jalur flexible keyboard.',
      status: 'OPEN_PP',
      createdByUid: actorUid,
      createdByName: actorName,
      reviewedByUid: '',
      reviewedByName: '',
      reviewNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 7. Sample Scrap Order awaiting SL approval
  ops.push({
    col: 'scrapOrders',
    id: 'scr-demo-01',
    payload: {
      scrapNumber: 'SCR-2026-0021',
      fpNumber: '',
      branch: 'Pejaten',
      itemName: 'LOT 3 UNIT EX-SERVICE LOGIC BOARD & LCD PECAH',
      grade: 'Grade B - Mati Total / Kanibal',
      qty: 3,
      salvageValue: 650000,
      handlingCost: 50000,
      netValue: 600000,
      buyerName: 'CV Reklamasi Elektronik Jaya',
      notes: 'Unit sudah melewati masa simpan 90 hari dan dikonfirmasi scrap.',
      status: 'PENDING_SL',
      createdByUid: actorUid,
      createdByName: actorName,
      reviewedByUid: '',
      reviewedByName: '',
      reviewNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 8. Sample Managerial Push Notification
  ops.push({
    col: 'notifications',
    id: 'notif-demo-01',
    payload: {
      title: 'Target Penutupan Pengiriman Pesanan (PP) Mingguan',
      message:
        'Seluruh Crew Store dan Teknisi harap menuntaskan unit berstatus QC hari ini agar PP segera diajukan menjadi Faktur Penjualan sebelum pukul 18.00 WIB.',
      priority: 'IMPORTANT',
      targetBranch: 'Semua Cabang',
      targetRole: 'Semua Tim',
      senderUid: actorUid,
      senderName: 'Ibrahim',
      senderRole: 'SUPERADMIN',
      readByUids: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 9. Sentinel doc
  ops.push({
    col: 'meta',
    id: 'seed_v1',
    payload: {
      seededByUid: actorUid,
      seededAt: nowIso,
    },
  });

  await upsertBatch(ops);
  return true;
}
