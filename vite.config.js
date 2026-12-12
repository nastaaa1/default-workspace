import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project site: https://<user>.github.io/<repo>/
const GITHUB_PAGES_BASE = '/default-workspace/';

/**
 * GitHub Pages не отдаёт index.html для вложенных SPA-маршрутов.
 * Копия index.html в 404.html позволяет открыть /default-workspace/book/:id
 * напрямую: Pages отдаст 404.html, а React Router разберёт исходный путь.
 */
function githubPagesSpaFallback() {
  let outDir;

  return {
    name: 'github-pages-spa-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'));
    },
  };
}

export default defineConfig(({ mode }) => ({
  // Локальный dev остаётся на корне, production-сборка — под /default-workspace/.
  base: mode === 'development' ? '/' : GITHUB_PAGES_BASE,
  plugins: [react(), githubPagesSpaFallback()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
}));
