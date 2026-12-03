import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    open: false,
    host: true,
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
