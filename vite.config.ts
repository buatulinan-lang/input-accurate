import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// Hasil build ditulis ke folder public/ (yang ditayangkan Cloudflare Pages).
// Aset statis tambahan (termasuk aplikasi lama di /lama) diambil dari folder static/.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  publicDir: 'static',
  resolve: {
    alias: {
      'firebase/firestore': path.resolve(__dirname, 'src/shim/firestore.ts'),
      'firebase/auth': path.resolve(__dirname, 'src/shim/auth.ts'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    hmr: false,
  },
  build: {
    outDir: 'public',
    emptyOutDir: true,
  },
});
