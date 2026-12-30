import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const isSingleFile = mode === 'single';
  return {
    base: './',
    plugins: isSingleFile ? [react(), viteSingleFile()] : [react()],
    build: {
      outDir: isSingleFile ? 'dist-standalone' : 'dist',
      copyPublicDir: !isSingleFile,
      target: 'es2022',
      assetsInlineLimit: isSingleFile ? 100000000 : 4096,
    },
  };
});
