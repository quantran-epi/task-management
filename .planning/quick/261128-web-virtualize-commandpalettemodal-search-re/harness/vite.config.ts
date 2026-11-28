import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../..', import.meta.url));

export default defineConfig({
  root,
  base: '/',
  clearScreen: false,
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
  plugins: [react()],
});
