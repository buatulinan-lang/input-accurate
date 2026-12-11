# Input Accurate MFlash
Front end input Pengiriman Pesanan, Pesanan Penjualan, dan Faktur Penjualan ke Accurate Online.
- `public/` : halaman web (Cloudflare Pages, build command kosong, output directory `public`)
- Backend: Supabase proyek `input-accurate-mflash` (tabel `inacc_*`, fungsi `inacc-api`)
- Aturan: server hanya boleh MEMBUAT dokumen (save baru). Tidak ada edit/hapus. Token Accurate tidak pernah ada di repo atau browser.
