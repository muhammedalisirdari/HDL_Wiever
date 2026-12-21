import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Offline guarantee for production builds: a Content-Security-Policy that forbids every
 * network connection (no fetch/XHR/WebSocket, no external scripts, styles, fonts or images).
 * Not applied in dev, where Vite's HMR needs a websocket.
 */
function offlineCsp(): Plugin {
  const csp = [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline' blob:",
    "worker-src 'self' blob: data:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'offline-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: [react(), offlineCsp(), ...(single ? [viteSingleFile()] : [])],
    worker: { format: 'iife' },
    build: {
      outDir: single ? 'dist-single' : 'dist',
      emptyOutDir: true,
      target: 'es2020',
      chunkSizeWarningLimit: 4000,
      modulePreload: { polyfill: false },
    },
  };
});
