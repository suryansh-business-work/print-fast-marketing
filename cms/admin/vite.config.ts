import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const workspaceRoot = path.resolve(__dirname, '../..');
const api = process.env.CMS_API_PROXY || 'http://localhost:9004';

// Served by the CMS server at print-fast.com/admin/.
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  envDir: workspaceRoot,
  server: {
    port: Number(process.env.CMS_ADMIN_PORT || 9005),
    proxy: {
      '/api/cms': { target: api, changeOrigin: true },
      '/media': { target: api, changeOrigin: true },
      '/blog': { target: api, changeOrigin: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1500 },
});
