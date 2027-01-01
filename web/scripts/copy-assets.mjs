import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
mkdirSync(distDir, { recursive: true });
cpSync(resolve(root, 'public'), distDir, { recursive: true });

// Bundle official Firebase Web SDK ESM modules locally (same-origin, zero external CDN dependency)
const fbVendorDir = resolve(distDir, 'vendor', 'firebase');
mkdirSync(fbVendorDir, { recursive: true });
const fbSrcDir = resolve(root, 'node_modules', 'firebase');
if (existsSync(resolve(fbSrcDir, 'firebase-app.js'))) {
  cpSync(resolve(fbSrcDir, 'firebase-app.js'), resolve(fbVendorDir, 'firebase-app.js'));
}
if (existsSync(resolve(fbSrcDir, 'firebase-auth.js'))) {
  const rawAuth = readFileSync(resolve(fbSrcDir, 'firebase-auth.js'), 'utf8');
  const localAuth = rawAuth.replace(
    /https:\/\/www\.gstatic\.com\/firebasejs\/[^"']+\/firebase-app\.js/g,
    './firebase-app.js',
  );
  writeFileSync(resolve(fbVendorDir, 'firebase-auth.js'), localAuth, 'utf8');
}

// Include firebase-applet-config.json so Cloud Run /api/firebase-config resolves cleanly
const fbConfigPath = resolve(root, '..', 'firebase-applet-config.json');
if (existsSync(fbConfigPath)) {
  cpSync(fbConfigPath, resolve(distDir, 'firebase-applet-config.json'));
}

console.log('[web] copied static assets & Firebase Auth ESM bundles to dist/');
