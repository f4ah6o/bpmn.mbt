import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    ...(mode === 'local-cli' ? { outDir: resolve(root, '../dist/workbench'), emptyOutDir: true } : {}),
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        ...(mode === 'local-cli' ? {} : { compare: resolve(root, 'compare.html') }),
      },
    },
  },
  optimizeDeps: { include: ['bpmn-js/lib/Modeler', 'bpmn-js/lib/NavigatedViewer', 'bpmn-js-token-simulation/lib/simulator/index.js'] },
  server: { fs: { allow: ['..'] } },
}));
