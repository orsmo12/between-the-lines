import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';

test('מעטפת claude: stdin, סכמה, תיקייה ריקה, וכישלונות ברורים', { skip: process.platform === 'win32' }, async () => {
  const d = mkdtempSync(join(tmpdir(), 'btl-t-')), bin = join(d, 'claude'), out = join(d, 'c.mjs');
  await build({ entryPoints: ['extension/claude.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" } });
  const { askClaude } = await import(out), old = process.env.PATH;
  const fake = body => { writeFileSync(bin, `#!${process.execPath}\nlet s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const a=process.argv.slice(2);${body}})`); chmodSync(bin, 0o755); };
  process.env.PATH = d + delimiter + old;
  try {
    fake(`console.log(JSON.stringify({structured_output:{s,ls:require('fs').readdirSync('.'),env:process.env.BTL_INTERNAL,tools:a[a.indexOf('--tools')+1],schema:JSON.parse(a[a.indexOf('--json-schema')+1]).type},total_cost_usd:0.01}))`);
    const r = await askClaude('שלום "גרשיים" $x', { type: 'object' });
    assert.deepEqual(r.data, { s: 'שלום "גרשיים" $x', ls: [], env: '1', tools: '', schema: 'object' }); assert.equal(r.cost, 0.01);
    fake(`console.log(JSON.stringify({result:'x'}))`); await assert.rejects(askClaude('x', {}), /במבנה המבוקש/);
    fake(`console.log('Not logged in');process.exit(1)`); await assert.rejects(askClaude('x', {}), /Not logged in/);
    fake(`setTimeout(()=>{},5000)`); await assert.rejects(askClaude('x', {}, { timeoutMs: 300 }), /לא ענה בזמן/);
    process.env.PATH = join(d, 'none'); await assert.rejects(askClaude('x', {}), /לא נמצאה/);
  } finally { process.env.PATH = old; }
});
