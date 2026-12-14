# Aturan Pengembangan Input Accurate MFlash

Wajib diikuti setiap perubahan, termasuk perubahan lewat Google AI Studio.

## 1. Mulai dari versi terbaru
Selalu tarik versi terbaru dari GitHub (`buatulinan-lang/input-accurate`, branch `main`) sebelum mulai mengubah. Jangan menimpa perubahan orang lain.

## 2. Database & login memakai Supabase, bukan Firebase
- Kode tetap memanggil `firebase/firestore` dan `firebase/auth`, tetapi keduanya dialihkan ke `src/shim/` lewat alias di `vite.config.ts` dan `tsconfig.json`.
- Jangan memasang paket `firebase`. Jangan mengubah `src/shim/*`, `src/supabase.ts`, `src/firebase.ts`, `vite.config.ts`, `tsconfig.json` tanpa koordinasi.
- Login memakai email + kata sandi (akun dibuat pengelola). Jangan kembalikan login Google.

## 3. Hosting = Cloudflare Pages statis
- Build command `npm run build`, output `public`, Node 22 (`.node-version`).
- Tidak ada server Node. `server.ts` dan endpoint `/api/...` tidak berjalan di situs.
- Logika server (Accurate, token, sinkron) ada di Supabase Edge Function `inacc-api`, dipanggil lewat `panggilServer(aksi, data)` dari `src/shim/firestore.ts`. Butuh aksi server baru? Koordinasikan dulu, jangan membuat endpoint `/api` baru.
- Folder `public/` adalah hasil build otomatis; jangan diedit manual. Aplikasi lama ada di `static/lama`; jangan dihapus.

## 4. Keamanan Accurate
- Token API & Signature Secret tidak boleh disimpan di browser, localStorage, koleksi data, atau log. Simpan hanya lewat menu Secret Key & Token (aksi `vault_seal`).
- Ke Accurate hanya boleh MEMBUAT Pengiriman Pesanan, Pesanan Penjualan, dan Faktur Penjualan. Tidak ada edit atau hapus dokumen Accurate.
- Membaca dari Accurate hanya daftar pelanggan, barang, stok, gudang, dan pemasok.

## 5. Data
- Daftar cabang = 20 cabang MFlash di `BRANCHES` (`src/constants.ts`), sama dengan aplikasi MFlash lain. Jangan ganti dengan cabang contoh.
- Jangan menambahkan data contoh/seed otomatis ke database (database ini dipakai sungguhan).
- Data tidak dihapus permanen; hapus = ditandai terhapus. Menghapus akun = menonaktifkan login.
- Peran & cabang pengguna diatur server, bukan dari browser.

## 6. Setiap push ke `main` langsung tayang ke semua cabang
Pastikan `npm run build` sukses dan coba dulu di preview sebelum push. Kalau ragu, push ke branch lain (mis. `dev`) dulu.
