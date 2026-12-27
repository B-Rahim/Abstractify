import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained HTML file: the CLI injects the diagram data into it.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  // The export has arranged every inside already (packages/layout/src/expand.ts): the page is a third of the size without ELK.
  resolve: { alias: { 'elkjs/lib/elk.bundled.js': fileURLToPath(new URL('./src/no-elk.ts', import.meta.url)) } },
  build: { target: 'es2022', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 4000 },
});
