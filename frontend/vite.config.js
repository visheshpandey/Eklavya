// Build config: bundles and minifies the app's modules into a few hashed files in dist/. The tests run on the
// source files; `npm run dev` serves them with hot reload on port 3000.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Files the app loads by plain path at runtime (classic scripts, the GLB model, icons): copied to dist unchanged.
const COPY = ['config.js', 'js/wake.js', 'sw.js', 'manifest.webmanifest', 'icons', 'assets',
  'vendor/gsap.min.js', 'vendor/MotionPathPlugin.min.js', 'vendor/ScrollTrigger.min.js', 'vendor/lottie_light.min.js', 'vendor/confetti.browser.js'];

const copyStatic = () => ({
  name: 'copy-static',
  apply: 'build',
  closeBundle() {
    for (const path of COPY) {
      const to = resolve('dist', path);
      mkdirSync(resolve(to, '..'), { recursive: true });
      if (existsSync(path)) cpSync(path, to, { recursive: true });
    }
  },
});

// The manifest and icons are linked by plain path (the manifest names the icons relative to itself), so point the built page
// back at the copied originals instead of Vite's hashed duplicates.
const keepPlainPaths = () => ({
  name: 'keep-plain-paths',
  apply: 'build',
  closeBundle() {
    for (const page of ['index.html', 'admin.html', 'live.html', 'privacy.html', 'help.html', 'terms.html']) {
      const file = resolve('dist', page);
      if (!existsSync(file)) continue;
      writeFileSync(file, readFileSync(file, 'utf8')
        .replace(/\/build\/manifest-[\w-]+\.webmanifest/g, '/manifest.webmanifest')
        .replace(/\/build\/icon-192-[\w-]+\.png/g, '/icons/icon-192.png')
        .replace(/\/build\/icon-[\w-]+\.svg/g, '/icons/icon.svg'));
    }
  },
});

export default defineConfig({
  plugins: [react(), copyStatic(), keepPlainPaths()],
  publicDir: false,
  server: { port: 3000 },
  preview: { port: 3000 },
  resolve: {
    alias: [
      { find: /^three\/addons\//, replacement: resolve('vendor/three-addons') + '/' },
      { find: /^three$/, replacement: resolve('vendor/three.module.min.js') },
    ],
  },
  build: {
    outDir: 'dist',
    assetsDir: 'build',   // not "assets": that folder already holds the avatar model
    target: 'es2022',
    assetsInlineLimit: 0,   // the print stylesheet must stay a file: the CSP does not allow data: styles
    chunkSizeWarningLimit: 700,
    rollupOptions: { input: { index: resolve('index.html'), admin: resolve('admin.html'), live: resolve('live.html'), privacy: resolve('privacy.html'), help: resolve('help.html'), terms: resolve('terms.html') } },
  },
});
