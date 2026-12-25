import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  base: './',
  server: {
    port: 5178,
    host: '127.0.0.1',
    open: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
