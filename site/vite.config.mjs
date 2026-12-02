import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  optimizeDeps: { include: ['bpmn-js/lib/Modeler', 'bpmn-js/lib/NavigatedViewer', 'bpmn-js-token-simulation/lib/simulator/index.js'] },
  server: { fs: { allow: ['..'] } },
});
