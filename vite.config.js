import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base: './'` keeps asset paths relative so the build works from any
// GitHub Pages sub-path (https://user.github.io/ootp-krillion/) as well as locally.
export default defineConfig({
  plugins: [react()],
  base: './',
});
