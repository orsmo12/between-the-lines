import test from 'node:test'; import assert from 'node:assert/strict';
import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { setTimeout as wait } from 'node:timers/promises';
const req = createRequire(import.meta.url), { Engine } = req('../dist/engine.cjs'), core = req('../dist/core.cjs');
const g = (d, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: d, encoding: 'utf8', stdio: 'pipe' });
const body = (n, x = 1) => `def ${n}(items):\n    out = []\n    for i in items:\n        if i.get("a") and i.get("b") and i.get("c"):\n            out.append(i["a"] * ${x} + i["b"] - i["c"])\n        else:\n            out.append(0)\n    return sorted(out, key=lambda v: v * 2)\n\n\n`;
async function setup() {
  const top = mkdtempSync(join(tmpdir(), 'btl-e-')), up = join(top, 'up.git'), a = join(top, 'a'), b = join(top, 'b');
  g(top, 'init', '-q', '--bare', '-b', 'main', up); g(top, 'clone', '-q', up, a); g(a, 'checkout', '-q', '-B', 'main');
  writeFileSync(join(a, 'one.py'), body('alpha') + `def beta(items):\n    total = alpha(items)\n    httpx.post(_url("jobs"), json=total, headers={"a": "b"}, timeout=30, params={"x": 1, "y": 2})\n    return [t for t in total if t and t > 3 and t < 90]\n\n\nTABLE = {"a": alpha}\n`);
  writeFileSync(join(a, 'app.js'), `async function show(id) {\n  const { data } = await SB.from('jobs').select('*').eq('id', id).maybeSingle();\n  if (data && data.title && data.company) return data.title + ' ' + data.company + ' ' + id;\n  return null;\n}\n`);
  g(a, 'add', '.'); g(a, 'commit', '-qm', 'first'); g(a, 'push', '-q', '-u', 'origin', 'main'); g(top, 'clone', '-q', up, b);
  mkdirSync(join(a, '.between-the-lines'), { recursive: true }); writeFileSync(join(a, '.between-the-lines/config.json'), JSON.stringify({ ...core.DEFAULT_CONFIG, tables: ['from', '_url'] }));
  await req('../dist/engine.cjs').initParsers(new URL('../dist', import.meta.url).pathname); let pings = 0; const e = new Engine(a, join(top, 'bak'), w => { if (w === 'code') pings++; }); await e.open(); await e.settled(); pings = 0;
  return { top, a, b, e, pings: () => pings, done: () => { e.stop(); rmSync(top, { recursive: true, force: true }); } };
}
const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await wait(60); } return false; };
const A = 'one.py::function::alpha';

test('כל קו במסך מצביע על שורה אמיתית, והאפליקציה והסוכן נפגשים בטבלה', async () => {
  const s = await setup(); try {
    const x = await s.e.snapshot(), name = i => x.nodes[i].n || x.nodes[i].f, all = x.edges.map(([a, b, v, at]) => `${name(a)}>${name(b)}:${v}:${at}`);
    assert.deepEqual(all.sort(), ['beta>alpha:call:one.py:12', 'beta>jobs:write:one.py:13', 'jobs>show:read:app.js:2', 'one.py>alpha:value:one.py:17']);
    assert.ok(!g(s.a, 'status', '--porcelain').includes('between'), 'הנתונים מוסתרים מ-git');
  } finally { s.done(); }
});
test('שינוי בקובץ מגיע לבד, ומחליש רק את מה שהשתנה', async () => {
  const s = await setup(); try {
    await s.e.learn(A, 3, 'check'); s.e.start(); await wait(300); const p = join(s.a, 'one.py');
    writeFileSync(p, readFileSync(p, 'utf8').replace('def alpha', '# הערה בלבד\ndef alpha')); await wait(1200); assert.equal(s.pings(), 0, 'הערה היא לא שינוי');
    writeFileSync(p, readFileSync(p, 'utf8').replace('* 1 +', '* 7 +') + '\n' + body('gamma'));
    assert.ok(await until(() => s.pings() > 0)); const x = await s.e.snapshot(), n = x.nodes.find(y => y.id === A);
    assert.equal(n.v, 2); assert.equal(n.ch, true); assert.equal(n.m, x.days.length); assert.ok(x.nodes.some(y => y.n === 'gamma'));
    assert.deepEqual(x.sync.last.names.filter(y => y !== 'one.py').sort(), ['alpha', 'gamma']);
    writeFileSync(p, readFileSync(p, 'utf8').replace('* 7 +', '* 1 +')); assert.ok(await until(async () => (await s.e.snapshot()).nodes.find(y => y.id === A).v === 3), 'חזרה לקוד הישן מחזירה את הרמה');
  } finally { s.done(); }
});
test('קוד שנדחף מהענן מתגלה, ונכנס רק כשמבקשים', async () => {
  const s = await setup(); try {
    writeFileSync(join(s.b, 'two.py'), body('delta')); g(s.b, 'add', '.'); g(s.b, 'commit', '-qm', 'cloud'); g(s.b, 'push', '-q');
    assert.equal(await s.e.checkRemote(), true); assert.equal(s.e.sync.behind, 1); assert.ok(!(await s.e.snapshot()).nodes.some(n => n.n === 'delta'));
    await s.e.pull(); await s.e.settled(); const x = await s.e.snapshot(); assert.ok(x.nodes.some(n => n.n === 'delta')); assert.equal(s.e.sync.behind, 0); assert.equal(x.days.length, 2);
  } finally { s.done(); }
});
test('אם יש התנגשות, המשיכה נעצרת ושום קובץ לא נדרס', async () => {
  const s = await setup(); try {
    writeFileSync(join(s.b, 'one.py'), body('alpha', 9)); g(s.b, 'commit', '-qam', 'cloud'); g(s.b, 'push', '-q'); await s.e.checkRemote();
    writeFileSync(join(s.a, 'one.py'), body('alpha', 5)); await assert.rejects(() => s.e.pull(), /מתנגשים/); assert.match(readFileSync(join(s.a, 'one.py'), 'utf8'), /\* 5 \+/);
  } finally { s.done(); }
});
test('הסבר של Claude נבדק: שורה שלא קיימת נזרקת, והתשובה הנכונה במקומה', async () => {
  const s = await setup(), fake = join(s.top, 'bin'), old = process.env.PATH; try {
    mkdirSync(fake); const out = { title: 'סידור', idea: 'א', why: 'ב', why_known: false, alternative: 'ג', lines: [{ line: 3, text: 'עובר על הכול' }, { line: 900, text: 'המצאה' }], question: { text: 'מה יקרה?', answer: 'נכון', wrong: ['לא', 'אולי'], because: 'ככה' } };
    writeFileSync(join(fake, 'r.json'), JSON.stringify({ structured_output: out, total_cost_usd: 0 }));
    if (process.platform === 'win32') writeFileSync(join(fake, 'claude.cmd'), `@type "${join(fake, 'r.json')}"\r\n`); else writeFileSync(join(fake, 'claude'), `#!/bin/sh\ncat >/dev/null\ncat "${join(fake, 'r.json')}"\n`, { mode: 0o755 });
    process.env.PATH = fake + (process.platform === 'win32' ? ';' : ':') + old;
    const l = await s.e.lesson(A, true); assert.deepEqual(l.lines, { 2: 'עובר על הכול' }); assert.equal(l.o[l.a], 'נכון'); assert.equal((await s.e.snapshot()).nodes.find(n => n.id === A).x.t, 'סידור');
    process.env.PATH = old; assert.equal((await s.e.lesson(A, true)).t, 'סידור', 'נשמר, בלי קריאה נוספת');
  } finally { process.env.PATH = old; s.done(); }
});
