import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { applySecurityPolicy } from '../tools/build-security.mjs';

export default defineConfig(({ mode }) => ({
  base: mode === 'preview' ? '/v14/socios/' : '/socios/',
  plugins: [react(), {
    name: 'production-security-policy',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: applySecurityPolicy },
  }],
  build: {
    outDir: mode === 'preview' ? '../v14/socios' : '../socios',
    emptyOutDir: true,
  },
}));
