import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import path from 'path';

export default defineConfig({
  plugins: [react(), basicSsl()],
  // Absolute, so the weather page also loads its scripts and styles when served from a deep link like /en/gr/attica/athens
  base: '/',
  server: {
    port: 3000,
    host: true,
    proxy: {
      // Forwards to a `vercel dev` instance running separately (e.g. `vercel dev --listen 3001`),
      // so the frontend can be served by Vite (HTTPS, LAN-accessible) while the API still works.
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        list: path.resolve(import.meta.dirname, 'list.html'),
        weather: path.resolve(import.meta.dirname, 'weather.html'),
        profile: path.resolve(import.meta.dirname, 'profile.html'),
        reset: path.resolve(import.meta.dirname, 'reset.html')
      },
    },
  },
  ssr: {
    external: ['@prisma/client'],
  },
});