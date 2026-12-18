import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const win = process.platform === 'win32',
  d = mkdtempSync(join(tmpdir(), 'btl בדיקה ')),
  out = join(d, 'c.mjs');
/** ב-Windows התקנה דרך npm יוצרת claude.cmd, ולכן גם כאן */
const fake = (body) => {
  writeFileSync(
    join(d, 'fake.cjs'),
    `let s='';process.stdin.setEncoding('utf8').on('data',d=>s+=d).on('end',()=>{const a=process.argv.slice(2);${body}})`,
  );
  if (win) writeFileSync(join(d, 'claude.cmd'), `@ECHO off\r\n"${process.execPath}" "%~dp0fake.cjs" %*\r\n`);
  else {
    writeFileSync(join(d, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${join(d, 'fake.cjs')}" "$@"\n`);
    chmodSync(join(d, 'claude'), 0o755);
  }
};
test('מעטפת claude: stdin בעברית, סכמה אמיתית, תיקייה ריקה, וכישלונות ברורים', async () => {
  await build({
    entryPoints: ['desktop/claude.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out,
    logLevel: 'error',
    banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
  });
  const { askClaude } = await import(pathToFileURL(out).href),
    c = createRequire(import.meta.url)('../dist/core.cjs');
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH'),
    old = process.env[key];
  const schema = c.gradeRequest({ rubric: [] }, '').schema;
  process.env[key] = d + delimiter + old;
  try {
    fake(
      `console.log(JSON.stringify({structured_output:{s,ls:require('fs').readdirSync('.'),env:process.env.BTL_INTERNAL,tools:a[a.indexOf('--tools')+1],schema:JSON.parse(a[a.indexOf('--json-schema')+1])},total_cost_usd:0.01}))`,
    );
    const r = await askClaude('שלום "גרשיים" $x %PATH% & <b>', schema);
    assert.deepEqual(r.data, { s: 'שלום "גרשיים" $x %PATH% & <b>', ls: [], env: '1', tools: '', schema });
    assert.equal(r.cost, 0.01);
    fake(`console.log(JSON.stringify({result:'x'}))`);
    await assert.rejects(askClaude('x', schema), /במבנה המבוקש/);
    fake(`console.log('Not logged in');process.exit(1)`);
    await assert.rejects(askClaude('x', schema), /Not logged in/);
    fake(
      `console.log(JSON.stringify({type:'result',is_error:true,total_cost_usd:0,result:'Please run /login'}));process.exit(1)`,
    );
    await assert.rejects(askClaude('x', schema), /לענות: Please run \/login$/);
    fake(`setTimeout(()=>{},4000)`);
    await assert.rejects(askClaude('x', schema, { timeoutMs: 300 }), /לא ענה בזמן/);
    if (!win) {
      process.env[key] = join(d, 'none');
      await assert.rejects(askClaude('x', schema), /לא נמצאה/);
    }
  } finally {
    process.env[key] = old;
  }
});
