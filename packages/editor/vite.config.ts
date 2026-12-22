import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// `pnpm dev` here talks to a running `abstractify serve` started with the same
// ABSTRACTIFY_TOKEN (the API refuses calls without the server's token).
const api = process.env.ABSTRACTIFY_API ?? 'http://127.0.0.1:4100';
const token = process.env.ABSTRACTIFY_TOKEN ?? '';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'abstractify-dev-token',
      apply: 'serve',
      transformIndexHtml: (html) => html.replace('</head>', `<meta name="abstractify-token" content="${token}"></head>`),
    },
  ],
  resolve: {
    conditions: ['source'],
    // Monaco's own modules, for the parts of it the DSL panel loads (src/monaco.ts).
    alias: { 'monaco-esm': fileURLToPath(new URL('./node_modules/monaco-editor/esm/vs', import.meta.url)) },
  },
  server: { port: 5190, proxy: {
      '/api': {
        target: api,
        changeOrigin: true,
        // The page's origin is the dev server; the API only accepts its own.
        configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
      },
    } },
  build: {
    target: 'es2022',
    // Browsers with their own light-dark(): rewritten for older ones, it is settled once
    // for the whole page, and the sheet could not be light in a dark frame (ADR-0034).
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
    chunkSizeWarningLimit: 4000,
  },
});
