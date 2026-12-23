import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Relative base works cleanly locally, in previews, and on GitHub Pages subpaths
  base: process.env.VITE_BASE_PATH || './',
  plugins: [react(), tailwindcss()],
  worker: {
    format: 'es',
  },
});
