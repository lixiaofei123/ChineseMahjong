import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

function formatBuildVersion(): string {
  const now = new Date();
  // Format in Asia/Shanghai (UTC+8) for clean readable build versions, e.g. v2026.12.20-033642
  const cn = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = cn.getUTCFullYear();
  const m = pad(cn.getUTCMonth() + 1);
  const d = pad(cn.getUTCDate());
  const hh = pad(cn.getUTCHours());
  const mm = pad(cn.getUTCMinutes());
  const ss = pad(cn.getUTCSeconds());
  return `v${y}.${m}.${d}-${hh}${mm}${ss}`;
}

const buildVersion = formatBuildVersion();

function versionJsonPlugin(): Plugin {
  const payload = JSON.stringify({
    version: buildVersion,
    builtAt: new Date().toISOString(),
  });
  return {
    name: 'emit-version-json',
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.end(payload);
      });
    },
    writeBundle(options) {
      const outDir = options.dir || path.resolve(__dirname, 'dist');
      fs.writeFileSync(path.join(outDir, 'version.json'), payload, 'utf-8');
    },
  };
}

export default defineConfig({
  plugins: [react(), versionJsonPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion),
  },
  resolve: {
    alias: {
      '@guobiao/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
