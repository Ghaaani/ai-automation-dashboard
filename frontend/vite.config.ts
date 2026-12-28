import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';

  return {
    plugins: [react(), tailwind()],
    resolve: { alias: { '@': here('./src') } },
    define: { 'import.meta.env.VITE_DEMO': JSON.stringify(demo ? '1' : '') },
    // The demo is one folder of files that works from any address.
    base: demo ? './' : '/',
    build: { outDir: demo ? 'dist-demo' : 'dist', sourcemap: false, chunkSizeWarningLimit: 700 },
    server: {
      port: 5173,
      strictPort: true,
      fs: { allow: [here('..')] },
      // While developing, the browser talks to one address and Vite passes /api on to Laravel.
      proxy: { '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: true } },
    },
    test: { environment: 'jsdom', globals: true, setupFiles: './src/test-setup.ts', css: false },
  };
});
