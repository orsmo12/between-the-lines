import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
const common = { bundle: true, platform: 'node', target: 'node18', sourcemap: false, legalComments: 'eof', logLevel: 'warning',
  alias: { 'web-tree-sitter': './node_modules/web-tree-sitter/tree-sitter.cjs' } };
await build({ ...common, entryPoints: ['extension/extension.ts'], outfile: 'dist/extension.js', format: 'cjs', external: ['vscode'] });
// הליבה נבנית גם לבד, בלי vscode: אם מישהו ייבא אותו בטעות, הבנייה נופלת
await build({ ...common, entryPoints: ['core/index.ts'], outfile: 'dist/core.cjs', format: 'cjs' });
for (const f of ['web-tree-sitter/tree-sitter.wasm', 'tree-sitter-python/tree-sitter-python.wasm', 'tree-sitter-javascript/tree-sitter-javascript.wasm', 'tree-sitter-typescript/tree-sitter-typescript.wasm'])
  copyFileSync('node_modules/' + f, 'dist/' + f.split('/').pop());
