import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
/** הטלפון נבנה לבד, בלי Electron. כך שירות האחסון לא מוריד את כל התוכנה */
const D = 'dist/phone';
mkdirSync(D, { recursive: true });
await build({
  bundle: true,
  entryPoints: ['phone/app.js'],
  outfile: `${D}/app.js`,
  format: 'esm',
  target: ['chrome111', 'safari16.4'],
  minify: true,
  logLevel: 'error',
});
await build({
  bundle: true,
  entryPoints: ['phone/fonts.css'],
  outfile: `${D}/fonts.css`,
  loader: { '.woff2': 'file', '.woff': 'empty' },
  assetNames: '[name]',
  logLevel: 'error',
});
for (const f of [
  'index.html',
  'app.css',
  'sw.js',
  'manifest.webmanifest',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
])
  copyFileSync(`phone/${f}`, `${D}/${f}`);
