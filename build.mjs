import './build-phone.mjs';
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
const common = {
  bundle: true,
  platform: 'node',
  target: 'node18',
  sourcemap: false,
  legalComments: 'eof',
  logLevel: 'warning',
  alias: { 'web-tree-sitter': './node_modules/web-tree-sitter/tree-sitter.cjs' },
};
// הליבה נבנית גם לבד, בלי Electron, בשביל הבדיקות
await build({ ...common, entryPoints: ['core/index.ts'], outfile: 'dist/core.cjs', format: 'cjs' });
for (const f of [
  'web-tree-sitter/tree-sitter.wasm',
  'tree-sitter-python/tree-sitter-python.wasm',
  'tree-sitter-javascript/tree-sitter-javascript.wasm',
  'tree-sitter-typescript/tree-sitter-typescript.wasm',
  'tree-sitter-typescript/tree-sitter-tsx.wasm',
])
  copyFileSync('node_modules/' + f, 'dist/' + f.split('/').pop());

// התוכנה: חלון, מנוע הסנכרון, והמסך. הכול נארז פנימה, כדי שתעבוד גם בלי אינטרנט
const D = 'dist/desktop';
mkdirSync(D + '/ui', { recursive: true });
await build({
  ...common,
  target: 'node22',
  entryPoints: ['desktop/main.ts'],
  outfile: D + '/main.cjs',
  format: 'cjs',
  external: ['electron'],
});
await build({
  ...common,
  target: 'node22',
  entryPoints: ['desktop/preload.ts'],
  outfile: D + '/preload.cjs',
  format: 'cjs',
  external: ['electron'],
});
await build({ ...common, target: 'node22', entryPoints: ['desktop/engine.ts'], outfile: 'dist/engine.cjs', format: 'cjs' });
await build({
  bundle: true,
  entryPoints: ['desktop/ui/app.js'],
  outfile: D + '/ui/app.js',
  format: 'esm',
  target: 'chrome130',
  logLevel: 'error',
});
await build({
  bundle: true,
  entryPoints: ['desktop/ui/fonts.css'],
  outfile: D + '/ui/fonts.css',
  loader: { '.woff2': 'file', '.woff': 'empty' },
  assetNames: '[name]',
  logLevel: 'error',
});
const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'">`;
let html = readFileSync('desktop/ui/index.html', 'utf8');
/** אם הדף שונה והחלפה כבר לא תופסת, הבנייה נופלת. אחרת התוכנה הייתה יוצאת בלי מדיניות האבטחה */
const swap = (find, to) => {
  if (!find.test(html)) throw new Error(`build: ${find} לא נמצא ב-index.html`);
  html = html.replace(find, to);
};
swap(/<link\s+rel="stylesheet"\s+href="https:[^>]+>/, `${csp}<link rel="stylesheet" href="./fonts.css">`);
swap(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
if (/https?:\/\//.test(html)) throw new Error('build: נשארה כתובת חיצונית בדף');
writeFileSync(D + '/ui/index.html', html);
for (const f of ['tree-sitter', 'tree-sitter-python', 'tree-sitter-javascript', 'tree-sitter-typescript', 'tree-sitter-tsx'])
  copyFileSync(`dist/${f}.wasm`, `${D}/${f}.wasm`);
copyFileSync('desktop/connect-claude.cmd', `${D}/connect-claude.cmd`);
