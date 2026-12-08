import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';

const formFabric = {
  '^/formfabric-health$': {
    target: 'http://127.0.0.1:8280',
    changeOrigin: true,
    rewrite: () => '/api/health',
  },
};

export default defineConfig({
  base: './',
  plugins: [react()],
  css: { postcss: { plugins: [tailwindcss()] } },
  server: { host: '127.0.0.1', proxy: formFabric },
  preview: { host: '127.0.0.1', port: 4184, strictPort: true, proxy: formFabric },
});
