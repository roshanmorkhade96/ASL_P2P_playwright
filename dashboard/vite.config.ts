import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiPort = Number(process.env.DASHBOARD_PORT || 4317);

export default defineConfig({
  root: path.resolve(import.meta.dirname, 'web'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@shared': path.resolve(import.meta.dirname, 'shared') } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Host header is kept (changeOrigin false) so the API's host and same-origin checks see the browser's origin.
    proxy: {
      '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
      // Redirects to the reports server (its own port and origin).
      '/reports': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
  },
  // One local bundle; Recharts is most of it. No CDN, nothing loaded from outside this machine.
  build: { outDir: path.resolve(import.meta.dirname, 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});
