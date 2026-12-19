import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
const req = createRequire(import.meta.url),
  { Engine } = req('../dist/engine.cjs'),
  core = req('../dist/core.cjs');
const g = (d, ...a) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], {
    cwd: d,
    encoding: 'utf8',
    stdio: 'pipe',
  });
const body = (n, x = 1) =>
  `def ${n}(items):\n    out = []\n    for i in items:\n        if i.get("a") and i.get("b") and i.get("c"):\n            out.append(i["a"] * ${x} + i["b"] - i["c"])\n        else:\n            out.append(0)\n    return sorted(out, key=lambda v: v * 2)\n\n\n`;
async function setup() {
  const top = mkdtempSync(join(tmpdir(), 'btl-e-')),
    up = join(top, 'up.git'),
    a = join(top, 'a'),
    b = join(top, 'b');
  g(top, 'init', '-q', '--bare', '-b', 'main', up);
  g(top, 'clone', '-q', up, a);
  g(a, 'checkout', '-q', '-B', 'main');
  writeFileSync(
    join(a, 'one.py'),
    body('alpha') +
      `def beta(items):\n    total = alpha(items)\n    httpx.post(_url("jobs"), json=total, headers={"a": "b"}, timeout=30, params={"x": 1, "y": 2})\n    return [t for t in total if t and t > 3 and t < 90]\n\n\nTABLE = {"a": alpha}\n`,
  );
  writeFileSync(
    join(a, 'app.js'),
    `async function show(id) {\n  const { data } = await SB.from('jobs').select('*').eq('id', id).maybeSingle();\n  if (data && data.title && data.company) return data.title + ' ' + data.company + ' ' + id;\n  return null;\n}\n`,
  );
  g(a, 'add', '.');
  g(a, 'commit', '-qm', 'first');
  g(a, 'push', '-q', '-u', 'origin', 'main');
  g(top, 'clone', '-q', up, b);
  mkdirSync(join(a, '.between-the-lines'), { recursive: true });
  writeFileSync(join(a, '.between-the-lines/config.json'), JSON.stringify({ ...core.DEFAULT_CONFIG, tables: ['from', '_url'] }));
  await req('../dist/engine.cjs').initParsers(fileURLToPath(new URL('../dist', import.meta.url)));
  let pings = 0;
  const e = new Engine(a, join(top, 'bak'), (w) => {
    if (w === 'code') pings++;
  });
  await e.open();
  await e.settled();
  pings = 0;
  return {
    top,
    a,
    b,
    e,
    pings: () => pings,
    done: async () => {
      await e.stop();
      await rm(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}
const until = async (f, ms = 8000) => {
  for (const t = Date.now(); Date.now() - t < ms;) {
    if (await f()) return true;
    await wait(60);
  }
  return false;
};
const A = 'one.py::function::alpha';

test('כל קו במסך מצביע על שורה אמיתית, והאפליקציה והסוכן נפגשים בטבלה', async () => {
  const s = await setup();
  try {
    const x = await s.e.snapshot(),
      name = (i) => x.nodes[i].n || x.nodes[i].f,
      all = x.edges.map(([a, b, v, at]) => `${name(a)}>${name(b)}:${v}:${at}`);
    assert.deepEqual(all.sort(), [
      'beta>alpha:call:one.py:12',
      'beta>jobs:write:one.py:13',
      'jobs>show:read:app.js:2',
      'one.py>alpha:value:one.py:17',
    ]);
    assert.ok(
      x.edges.some(([, , v, , code]) => v === 'call' && code === 'total = alpha(items)'),
      'כל קשר מגיע עם השורה שמוכיחה אותו',
    );
    assert.ok(!g(s.a, 'status', '--porcelain').includes('between'), 'הנתונים מוסתרים מ-git');
  } finally {
    await s.done();
  }
});
test('שינוי בקובץ מגיע לבד, ומחליש רק את מה שהשתנה', async () => {
  const s = await setup();
  try {
    await s.e.answer(A, 'question', true);
    s.e.start();
    await wait(300);
    const p = join(s.a, 'one.py');
    writeFileSync(p, readFileSync(p, 'utf8').replace('def alpha', '# הערה בלבד\ndef alpha'));
    await wait(1200);
    assert.equal(s.pings(), 0, 'הערה היא לא שינוי');
    writeFileSync(p, readFileSync(p, 'utf8').replace('* 1 +', '* 7 +') + '\n' + body('gamma'));
    assert.ok(await until(() => s.pings() > 0));
    const x = await s.e.snapshot(),
      n = x.nodes.find((y) => y.id === A);
    assert.equal(n.v, 1);
    assert.equal(n.ch, true);
    assert.equal(n.m, x.days.length);
    assert.ok(x.nodes.some((y) => y.n === 'gamma'));
    assert.deepEqual(x.sync.last.names.filter((y) => y !== 'one.py').sort(), ['alpha', 'gamma']);
    writeFileSync(p, readFileSync(p, 'utf8').replace('* 7 +', '* 1 +'));
    assert.ok(
      await until(async () => (await s.e.snapshot()).nodes.find((y) => y.id === A).v === 2),
      'חזרה לקוד הישן מחזירה את הרמה',
    );
  } finally {
    await s.done();
  }
});
test('קוד שנדחף מהענן מתגלה, ונכנס רק כשמבקשים', async () => {
  const s = await setup();
  try {
    writeFileSync(join(s.b, 'two.py'), body('delta'));
    g(s.b, 'add', '.');
    g(s.b, 'commit', '-qm', 'cloud');
    g(s.b, 'push', '-q');
    assert.equal(await s.e.checkRemote(), true);
    assert.equal(s.e.sync.behind, 1);
    assert.ok(!(await s.e.snapshot()).nodes.some((n) => n.n === 'delta'));
    await s.e.pull();
    await s.e.settled();
    const x = await s.e.snapshot();
    assert.ok(x.nodes.some((n) => n.n === 'delta'));
    assert.equal(s.e.sync.behind, 0);
    assert.equal(x.days.length, 2);
  } finally {
    await s.done();
  }
});
test('אם יש התנגשות, המשיכה נעצרת ושום קובץ לא נדרס', async () => {
  const s = await setup();
  try {
    writeFileSync(join(s.b, 'one.py'), body('alpha', 9));
    g(s.b, 'commit', '-qam', 'cloud');
    g(s.b, 'push', '-q');
    await s.e.checkRemote();
    writeFileSync(join(s.a, 'one.py'), body('alpha', 5));
    await assert.rejects(() => s.e.pull(), /מתנגשים/);
    assert.match(readFileSync(join(s.a, 'one.py'), 'utf8'), /\* 5 \+/);
  } finally {
    await s.done();
  }
});
/** claude מדומה: עונה על auth status, ומחזיר הסבר לכל part שנשלח אליו */
function fakeClaude(top, mode = '') {
  const bin = join(top, 'bin'),
    js = join(bin, 'f.cjs');
  mkdirSync(bin);
  writeFileSync(
    js,
    `const fs=require('fs');if(process.argv[2]==='auth')process.exit(${mode === 'out' ? 1 : 0});let t='';process.stdin.on('data',d=>t+=d).on('end',()=>{fs.appendFileSync(${JSON.stringify(join(top, 'calls'))},JSON.stringify({key:process.env.ANTHROPIC_API_KEY??null,ids:[...t.matchAll(/^id: (.+)$/gm)].map(m=>m[1])})+'\\n');
   const items=[...t.matchAll(/^id: (.+)$/gm)].map((m,i)=>({id:m[1],title:'כותרת '+m[1].split('::').pop(),idea:'א',why:'ב',why_known:false,alternative:'ג',lines:[{line:+/\\n(\\d+)\\| /.exec(t.slice(m.index))[1]+1,text:'שורה'},{line:9000,text:'המצאה'}],question:{text:'מה?',answer:'נכון',wrong:${mode === 'bad' ? "['נכון','נכון']" : "['לא','אולי']"},because:'ככה'}}));
   console.log(JSON.stringify({structured_output:{items},total_cost_usd:0}))})`,
  );
  if (process.platform === 'win32') writeFileSync(join(bin, 'claude.cmd'), `@"${process.execPath}" "${js}" %*\r\n`);
  else writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
  const old = process.env.PATH;
  process.env.PATH = bin + (process.platform === 'win32' ? ';' : ':') + old;
  process.env.ANTHROPIC_API_KEY = 'sk-must-not-leak';
  return {
    calls: () => {
      try {
        return readFileSync(join(top, 'calls'), 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
    off: () => {
      process.env.PATH = old;
      delete process.env.ANTHROPIC_API_KEY;
    },
  };
}
test('הסבר: נבדק, נשמר, ולא נשלח פעמיים. מפתח API לא מגיע ל-claude', async () => {
  const s = await setup(),
    f = fakeClaude(s.top);
  try {
    const l = await s.e.lesson(A);
    assert.equal(Object.keys(l.lines).length, 1, 'שורה שלא קיימת נזרקה');
    assert.equal(l.o[l.a], 'נכון');
    await s.e.lesson(A);
    assert.equal(f.calls().length, 1);
    assert.equal(f.calls()[0].key, null);
  } finally {
    f.off();
    await s.done();
  }
});
test('הסבר לא תקין לא נשמר, ו-claude לא מחובר נותן הודעה ברורה', async () => {
  const s = await setup(),
    f = fakeClaude(s.top, 'bad');
  try {
    await assert.rejects(() => s.e.lesson(A), /לא עבר/);
    assert.ok(!(await s.e.snapshot()).nodes.find((n) => n.id === A).x);
  } finally {
    f.off();
    await s.done();
  }
  const t = await setup(),
    h = fakeClaude(t.top, 'out');
  try {
    await assert.rejects(() => t.e.lesson(A), /לא מחובר/);
    assert.equal(h.calls().length, 0);
  } finally {
    h.off();
    await t.done();
  }
});
test('הכנה מראש: כבויה עד שמדליקים, מאחדת חלקים מאותו קובץ, ומה שנבנה עכשיו ראשון בתור', async () => {
  const s = await setup(),
    f = fakeClaude(s.top);
  try {
    await s.e.checkClaude();
    await wait(300);
    assert.equal(f.calls().length, 0, 'לא משתמשים במנוי בלי שהדלקת');
    await s.e.setAuto(true);
    assert.ok(await until(async () => s.e.next().waiting === 0));
    const sizes = f.calls().map((x) => x.ids.length);
    assert.ok(Math.max(...sizes) > 1, 'כמה חלקים בבקשה אחת');
    const p = join(s.a, 'one.py');
    writeFileSync(p, readFileSync(p, 'utf8') + '\n' + body('gamma'));
    await s.e.refresh();
    assert.ok(s.e.sync.last.ids.includes('one.py::function::gamma'));
    assert.equal(s.e.next().waiting, 1, 'החלק החדש עוד בלי הסבר');
    await s.e.lesson('one.py::function::gamma');
    const n = s.e.next();
    assert.equal(n.q, 'מה נבנה עכשיו');
    assert.deepEqual(n.ids, ['one.py::function::gamma']);
    writeFileSync(p, readFileSync(p, 'utf8').replace('* 1 +', '* 3 +'));
    await s.e.refresh();
    const x = (await s.e.snapshot()).nodes.find((y) => y.id === A).x;
    assert.equal(x.old, true, 'הסבר ישן נשאר לקריאה');
    assert.equal(x.q, undefined, 'בלי שאלה שאולי כבר לא נכונה');
  } finally {
    f.off();
    await s.done();
  }
});
test('התקציב היומי נעצר בלי לקרוא ל-claude', async () => {
  const s = await setup(),
    f = fakeClaude(s.top);
  try {
    for (let i = 0; i < 20; i++) await s.e.store.event({ type: 'call' });
    await assert.rejects(() => s.e.lesson(A), /20/);
    assert.equal(f.calls().length, 0);
  } finally {
    f.off();
    await s.done();
  }
});

test('הסברים מהריפו הפרטי: מתחברים, נקשרים לגרסת הקוד, ומתעדכנים לבד', async () => {
  const s = await setup(),
    req2 = req('../dist/engine.cjs'),
    up = join(s.top, 'data.git'),
    w = join(s.top, 'w');
  try {
    g(s.top, 'init', '-q', '--bare', '-b', 'main', up);
    g(s.top, 'clone', '-q', up, w);
    g(w, 'checkout', '-q', '-B', 'main');
    const blob = g(s.a, 'hash-object', 'one.py').trim(),
      part = (title, code) => ({
        blob,
        title,
        idea: 'א',
        example: 'נכנס 1, יוצא 2',
        why: 'ב',
        why_known: true,
        alternative: 'ג',
        lines: [{ code, text: 'שורה' }],
        question: { text: 'מה?', answer: 'כן', wrong: ['לא', 'אולי'], because: 'ככה' },
      }),
      put = (parts, msg) => {
        mkdirSync(join(w, 'proj/parts'), { recursive: true });
        writeFileSync(join(w, 'proj/parts/one.py.json'), JSON.stringify({ file: 'one.py', about: 'על הקובץ', parts }));
        writeFileSync(
          join(w, 'proj/decisions.json'),
          JSON.stringify([
            {
              id: 'x',
              title: 'למה?',
              answer: 'כי',
              parts: [A, 'gone.py::file'],
              question: { text: 'מה?', answer: 'כן', wrong: ['לא', 'אולי'] },
            },
            { id: 'חסר שאלה', title: 'א', answer: 'ב' },
          ]),
        );
        g(w, 'add', '.');
        g(w, 'commit', '-qm', msg);
        g(w, 'push', '-q', 'origin', 'main');
      };
    put({ alpha: part('ראשון', 'return sorted(out'), ghost: part('אין כזה', 'x') }, 'one');
    const lib = new req2.Library(join(s.top, 'data'), up, 'proj'),
      e = new Engine(
        s.a,
        join(s.top, 'bak2'),
        () => {},
        () => {},
        lib,
      );
    await e.open();
    const at = async (id) => (await e.snapshot()).nodes.find((n) => n.id === id).x;
    assert.equal(e.sync.library, 'none');
    await e.connectLibrary();
    const seen = (await e.snapshot()).nodes;
    assert.equal(seen.find((n) => n.f === 'one.py' && !n.n).d, 'על הקובץ', 'תיאור הקובץ מגיע מההסברים');
    assert.equal(seen.find((n) => n.id === A).x.ex, 'נכנס 1, יוצא 2');
    const [d, ...rest] = (await e.snapshot()).decisions;
    assert.equal(rest.length, 0, 'החלטה לא שלמה לא מוצגת');
    assert.deepEqual(d.parts, [A], 'חלק שלא קיים בקוד יורד');
    assert.equal(d.o[d.a], 'כן');
    await e.decide('x', false);
    assert.ok(!(await e.snapshot()).decisions[0].done);
    await e.decide('x', true);
    assert.ok((await e.snapshot()).decisions[0].done);
    assert.equal((await at(A)).t, 'ראשון');
    assert.deepEqual((await at(A)).lines, { 7: 'שורה' });
    const p = join(s.a, 'one.py');
    writeFileSync(p, '# למעלה\n' + readFileSync(p, 'utf8'));
    await e.refresh();
    await e.importLibrary();
    assert.ok((await at(A)).q, 'שינוי במקום אחר בקובץ לא מיישן הסבר');
    put({ alpha: part('ראשון', 'return sorted(out'), beta: part('שני', 'total = alpha(items)') }, 'two');
    await e.checkRemote();
    assert.equal((await at('one.py::function::beta')).t, 'שני', 'הסבר חדש הגיע לבד');
    writeFileSync(p, readFileSync(p, 'utf8').replace('* 1 +', '* 4 +'));
    const fresh = new Engine(
      s.a,
      join(s.top, 'bak3'),
      () => {},
      () => {},
      new req2.Library(join(s.top, 'data'), up, 'proj'),
    );
    await fresh.open();
    const x = (await fresh.snapshot()).nodes.find((n) => n.id === A).x;
    assert.equal(x.old, true, 'הפונקציה עצמה השתנתה, ולכן ההסבר מסומן כישן');
    assert.equal(x.q, undefined);
    await e.stop();
    await fresh.stop();
  } finally {
    await s.done();
  }
});
test('משיכה אוטומטית רק בעותק של התוכנה, ורק כשאין בו שינויים', async () => {
  const s = await setup();
  try {
    writeFileSync(join(s.b, 'two.py'), body('delta'));
    g(s.b, 'add', '.');
    g(s.b, 'commit', '-qm', 'cloud');
    g(s.b, 'push', '-q');
    const e = new Engine(
      s.a,
      join(s.top, 'bak4'),
      () => {},
      () => {},
      undefined,
      true,
    );
    await e.open();
    writeFileSync(join(s.a, 'app.js'), '// שינוי מקומי');
    await e.checkRemote();
    assert.equal(e.sync.behind, 1, 'יש שינוי מקומי, לא נוגעים');
    g(s.a, 'checkout', '-q', 'app.js');
    await e.checkRemote();
    assert.equal(e.sync.behind, 0);
    assert.ok((await e.snapshot()).nodes.some((n) => n.n === 'delta'));
    await e.stop();
  } finally {
    await s.done();
  }
});

test('הבנה נבנית לאורך זמן: שאלה היום, באג מחר, ושוב אחרי שבוע', async () => {
  const s = await setup();
  try {
    const t0 = new Date('2026-12-01T10:00:00'),
      day = (n) => new Date(+t0 + n * 864e5),
      go = (k, ok, n) => s.e.answer(A, k, ok, day(n));
    assert.equal((await go('question', false, 0)).level, 0, 'טעות לא מדליקה');
    assert.equal((await go('read', true, 0)).level, 1, 'קריאה היא לא הבנה');
    assert.equal((await go('question', true, 0)).level, 2);
    assert.equal((await go('review', true, 0.1)).level, 2, 'באותו יום אתה זוכר, לא בהכרח מבין');
    assert.equal((await go('review', true, 1.1)).level, 3);
    assert.equal((await go('review', true, 2)).level, 3, 'עוד לא הגיע הזמן');
    assert.equal((await go('review', false, 9)).level, 2, 'כישלון מחליש');
    assert.equal((await go('review', true, 11)).level, 3);
    assert.equal((await go('review', true, 19)).level, 4);
    s.e.state.nodes[A].due = '2099-01-01T00:00:00Z';
    assert.deepEqual(s.e.next().review, [], 'אין חזרה לפני הזמן');
    s.e.state.nodes[A].due = '2020-01-01T00:00:00Z';
    assert.deepEqual(s.e.next().review, [A]);
    assert.equal(s.e.next().ids[0], A, 'חזרה קודמת לחומר חדש');
  } finally {
    await s.done();
  }
});
test('תא מהשיטה הישנה, בלי תאריך, חוזר לבדיקה למחרת ולא מקבל רמה בחינם', async () => {
  const s = await setup();
  try {
    await s.e.answer(A, 'question', true, new Date('2026-12-01T10:00:00'));
    const r = s.e.state.nodes[A];
    r.level = 3;
    delete r.due;
    assert.deepEqual(s.e.next().review, [A]);
    assert.ok((await s.e.snapshot()).nodes.find((n) => n.id === A).due, 'גם המסך יודע שהגיע הזמן');
    assert.equal((await s.e.answer(A, 'review', true, new Date('2026-12-01T12:00:00'))).level, 3, 'באותו יום עוד לא');
    delete r.due;
    const a = await s.e.answer(A, 'review', true, new Date('2026-12-02T12:00:00'));
    assert.equal(a.level, 3, 'הרמה הזו מוצדקת רק עכשיו');
    assert.ok(a.due > '2026-12-08');
  } finally {
    await s.done();
  }
});
test('מצא את הבאג עובד גם בפונקציה ארוכה, על קטע רציף מתוכה', async () => {
  const s = await setup();
  try {
    await core.initParsers(fileURLToPath(new URL('../dist', import.meta.url)));
    const src =
      'def long(a, b):\n' +
      Array.from({ length: 90 }, (_, i) => (i % 30 === 10 ? '    if a and b:\n        a += 2' : `    x${i} = a`)).join('\n');
    const u = core.extract('f.py', src).units.find((x) => x.name === 'long'),
      real = src.split('\n');
    for (let i = 0; i < 8; i++) {
      const b = core.plant(u, src, i);
      assert.ok(b.code.length <= 40);
      assert.equal(b.code[b.row], b.now);
      assert.equal(real[b.from + b.row], b.was);
      assert.equal(b.code.filter((l, k) => l !== real[b.from + k]).length, 1);
    }
  } finally {
    await s.done();
  }
});
test('מצא את הבאג: טעות אחת, לא בהערה ולא במחרוזת, והקוד נשאר תקין', async () => {
  const s = await setup(); // טוען את המפרקים
  try {
    await core.initParsers(fileURLToPath(new URL('../dist', import.meta.url)));
    const src = 'def f(a, b):\n    """a and b"""\n    # x == y\n    if a and b:\n        return "a and b"\n    return None\n',
      u = core.extract('f.py', src).units.find((x) => x.name === 'f');
    for (let i = 0; i < 6; i++) {
      const b = core.plant(u, src, i);
      assert.equal(b.row, 3);
      assert.equal(b.now, '    if a or b:');
      assert.equal(core.extract('f.py', b.code.join('\n')).parseErrors, 0);
    }
    const { bug } = await s.e.review(A),
      real = readFileSync(join(s.a, 'one.py'), 'utf8').split('\n');
    assert.equal(bug.code.filter((l, i) => l !== real[i]).length, 1);
  } finally {
    await s.done();
  }
});
test('חוב: מה שנבנה השבוע, מה שהבנת, ומה שוויתרת עליו', async () => {
  const s = await setup();
  try {
    const d0 = s.e.debt();
    assert.equal(d0.paid, 0);
    assert.ok(d0.built >= 2);
    assert.ok(d0.top.some((x) => x.id === A && x.turns === 1));
    await s.e.answer(A, 'question', true);
    assert.equal(s.e.debt().paid, 1);
    assert.equal(s.e.debt().today, 1);
    const b = 'one.py::function::beta';
    await s.e.waive(b, true);
    assert.ok(!s.e.debt().top.some((x) => x.id === b));
    assert.equal(s.e.debt().waived, 1);
    assert.equal((await s.e.snapshot()).nodes.find((n) => n.id === b).v, 0, 'ויתור הוא לא הבנה');
    await s.e.waive(b, false);
    assert.ok(s.e.debt().top.some((x) => x.id === b));
  } finally {
    await s.done();
  }
});

test('טלפון: תשובה עוברת דרך GitHub ונספרת פעם אחת, ורק אם היא על אותו קוד', async () => {
  const s = await setup(),
    { Library, parseAnswers } = req('../dist/engine.cjs'),
    up = join(s.top, 'data.git'),
    w = join(s.top, 'w');
  const { build } = await import('esbuild'),
    out = join(s.top, 'sync.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../phone/sync.js', import.meta.url))],
    bundle: true,
    format: 'esm',
    outfile: out,
  });
  const keys = ['localStorage', 'fetch', 'dispatchEvent'],
    old = keys.map((k) => Object.getOwnPropertyDescriptor(globalThis, k)),
    mem = new Map(),
    put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  let e;
  try {
    g(s.top, 'init', '-q', '--bare', '-b', 'main', up);
    g(s.top, 'clone', '-q', up, w);
    g(w, 'checkout', '-q', '-B', 'main');
    mkdirSync(join(w, 'proj/parts'), { recursive: true });
    writeFileSync(
      join(w, 'proj/parts/one.py.json'),
      JSON.stringify({
        file: 'one.py',
        about: 'קובץ',
        parts: {
          alpha: {
            blob: g(s.a, 'hash-object', 'one.py').trim(),
            title: 'ראשון',
            idea: 'א',
            example: 'ב',
            why: 'ג',
            why_known: true,
            alternative: 'ד',
            lines: [{ code: 'return sorted(out', text: 'שורה' }],
            question: { text: 'מה?', answer: 'כן', wrong: ['לא', 'אולי'], because: 'ככה' },
            again: { text: 'ומה אז?', answer: 'גם', wrong: ['לא', 'אולי'], because: 'ככה' },
          },
        },
      }),
    );
    writeFileSync(
      join(w, 'proj/tours.json'),
      JSON.stringify([{ q: 'איך?', s: [A, 'one.py::function::beta'], p: ['א', 'ב', 'ג'] }]),
    );
    g(w, 'add', '.');
    g(w, 'commit', '-qm', 'one');
    g(w, 'push', '-q', 'origin', 'main');
    e = new Engine(
      s.a,
      join(s.top, 'bak3'),
      () => {},
      () => {},
      new Library(join(s.top, 'data'), up, 'proj'),
    );
    await e.open();
    await e.settled();
    await e.connectLibrary();
    const level = async () => (await e.snapshot()).nodes.find((n) => n.id === A).v,
      heads = () => g(up, 'branch', '--format=%(refname:short)').trim().split('\n');
    await e.syncPhone();
    assert.deepEqual(heads(), ['main'], 'בלי הסכמה לא נכתב כלום');
    await e.setPhone(true);
    assert.equal(e.sync.phone.error, '');
    assert.deepEqual(heads(), ['main', 'phone']);
    const tip = () => g(up, 'rev-parse', 'phone').trim(),
      first = tip();
    await e.syncPhone();
    assert.equal(tip(), first, 'כלום לא השתנה, אז לא דוחפים');

    /* GitHub מדומה מעל אותו ריפו: אותן כתובות, אותם קודי שגיאה */
    let offline = false,
      race = null;
    const gets = [];
    const show = (f) => g(up, 'show', `phone:${f}`),
      reply = (status, body = '') => ({ ok: status < 300, status, text: async () => body, json: async () => JSON.parse(body) });
    put('localStorage', {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => mem.set(k, v),
      removeItem: (k) => mem.delete(k),
    });
    put('dispatchEvent', () => {});
    put('fetch', async (url, opt) => {
      if (offline) throw new TypeError('failed');
      const u = new URL(url),
        f = /contents\/(.+)$/.exec(u.pathname)?.[1];
      assert.equal(u.origin, 'https://api.github.com');
      if (opt.headers.Authorization && opt.headers.Authorization !== 'Bearer good') return reply(401);
      if (u.pathname.endsWith('/commits/HEAD'))
        return u.pathname.includes('/o/data/') ? reply(200, g(up, 'rev-parse', 'main')) : reply(404);
      if (u.pathname.endsWith('/contents/')) {
        gets.length = 0;
        const rows = g(up, 'ls-tree', 'phone').trim().split('\n');
        return reply(
          200,
          JSON.stringify(
            rows
              .map((l) => /^\d+ (\w+) (\w+)\t(.+)$/.exec(l))
              .map(([, t, sha, name]) => ({ name, sha, type: t === 'tree' ? 'dir' : 'file' })),
          ),
        );
      }
      if (!f) return reply(200, '{}');
      /* בלי ref זה הענף הראשי: משם מגיעים הסיפורים */
      if (opt.method !== 'PUT' && !u.searchParams.get('ref')) {
        try {
          return reply(200, g(up, 'show', `main:${f}`));
        } catch {
          return reply(404);
        }
      }
      if (opt.method !== 'PUT') gets.push(f);
      let text;
      try {
        text = show(f);
      } catch {
        if (opt.method !== 'PUT') return reply(404);
      }
      const sha = text === undefined ? undefined : g(up, 'rev-parse', `phone:${f}`).trim();
      if (opt.method !== 'PUT')
        return reply(
          200,
          opt.headers.Accept.includes('raw') ? text : JSON.stringify({ sha, content: Buffer.from(text).toString('base64') }),
        );
      if (race) await race();
      const b = JSON.parse(opt.body);
      if ((b.sha ?? '') !== (text === undefined ? '' : g(up, 'rev-parse', `phone:${f}`).trim())) return reply(409);
      const c = join(s.top, `c${Math.random()}`);
      g(s.top, 'clone', '-q', '-b', 'phone', up, c);
      writeFileSync(join(c, f), Buffer.from(b.content, 'base64'));
      g(c, 'add', '.');
      g(c, 'commit', '-qm', 'answer');
      g(c, 'push', '-q', 'origin', 'phone');
      return reply(200, '{}');
    });
    const { Sync } = await import(pathToFileURL(out).href),
      ph = new Sync();
    await assert.rejects(ph.connect('o/data', 'proj', 'bad'), /לא תקין/);
    assert.equal(mem.get('btl.token'), undefined, 'מפתח שגוי לא נשמר');
    await ph.connect('o/data', 'proj', 'good');
    const p = () => ph.parts().find((x) => x.id === A);
    assert.equal(p().x.t, 'ראשון');
    assert.deepEqual(p().x.lines, [['return sorted(out, key=lambda v: v * 2)', 'שורה']]);
    assert.ok(p().x.r.code.length <= 12 && p().x.r.code[p().x.r.row].trim() !== p().x.r.was, 'השורה עם הטעות נמצאת בקטע');
    assert.deepEqual(ph.brain.routes[0].p, ['א', 'ב', 'ג']);
    assert.ok(!JSON.stringify(ph.brain).includes('httpx.post'), 'קוד בלי הסבר לא נשלח');

    assert.equal(p().x.again.q, 'ומה אז?', 'השאלה השנייה מגיעה לטלפון');

    /* קריאה וטעות נשמרות ועוברות למחשב, ולא רק תשובה נכונה */
    const node = async () => (await e.snapshot()).nodes.find((n) => n.id === A);
    ph.answer(p(), 'read', true);
    ph.answer(p(), 'question', false);
    assert.equal(ph.saved().k, 'wait');
    await ph.busy;
    assert.deepEqual([p().v, p().miss.n, ph.saved().s], [1, 1, 'נשמר']);
    await e.syncPhone();
    assert.deepEqual([(await node()).v, (await node()).miss.n], [1, 1], 'הטעות מסומנת גם במחשב');
    await ph.run();
    assert.deepEqual([ph.mine.length, p().v, p().miss.n], [0, 1, 1], 'הסימן חזר מהמחשב');

    offline = true;
    ph.answer(p(), 'question', true);
    await ph.busy;
    assert.equal(p().v, 2, 'גם בלי רשת רואים את ההתקדמות');
    assert.equal(ph.status().s, 'בלי רשת');
    offline = false;
    await ph.run();
    assert.equal(ph.status().s, 'נשמר');
    assert.equal(p().miss, undefined, 'תשובה נכונה מוחקת את סימן הטעות');
    assert.equal(await level(), 1);
    await e.syncPhone();
    assert.equal(await level(), 2, 'המחשב קלט');
    await e.syncPhone();
    const log = readFileSync(join(s.a, '.between-the-lines/events.jsonl'), 'utf8')
      .split('\n')
      .filter((l) => l.includes('"phone"'));
    assert.equal(log.length, 3, 'אותה תשובה לא נספרת פעמיים');
    await ph.run();
    assert.equal(ph.mine.length, 0);
    assert.equal(ph.status().s, 'מעודכן');

    assert.deepEqual(ph.scenes, {}, 'אין עדיין סיפורים, והסנכרון לא נכשל');
    const tale = { [A]: { steps: [{ say: 'א', show: [['דני', '1']] }] } };
    writeFileSync(join(w, 'proj/scenes.json'), JSON.stringify(tale));
    writeFileSync(join(w, 'x.txt'), 'x');
    g(w, 'add', '.');
    g(w, 'commit', '-qm', 'two');
    g(w, 'push', '-q', 'origin', 'main');
    await ph.run();
    assert.equal(ph.status().s, 'יש חדש שלא כאן', 'הטלפון יודע שהמחשב מאחור');
    assert.deepEqual(ph.scenes, tale, 'סיפור חדש מגיע לטלפון גם לפני שהמחשב נפתח');
    await e.checkRemote();
    await ph.run();
    assert.equal(ph.status().s, 'מעודכן');

    /* פרויקט שני: מופיע לבד, עובר אליו מיד, והתשובות של כל אחד הולכות לתיקייה שלו */
    const two = join(s.top, 'two');
    g(s.top, 'clone', '-q', '-b', 'phone', up, two);
    mkdirSync(join(two, 'other'));
    writeFileSync(join(two, 'other/brain.json'), JSON.stringify({ ...ph.brain, title: 'השני', seen: [] }));
    g(two, 'add', '.');
    g(two, 'commit', '-qm', 'other');
    g(two, 'push', '-q', 'origin', 'phone');
    await ph.run();
    assert.deepEqual(
      ph.projects().map((x) => [x.name, x.title, x.here]),
      [
        ['proj', 'a', true],
        ['other', 'השני', true],
      ],
    );
    await ph.run();
    assert.deepEqual(gets, [], 'פרויקט שלא השתנה לא יורד שוב');
    offline = true;
    await ph.use('other');
    ph.answer(
      ph.parts().find((x) => x.id === A),
      'read',
      true,
    );
    await ph.busy;
    await ph.use('proj');
    assert.equal(ph.mine.length, 0, 'התשובה שייכת רק לפרויקט השני');
    assert.equal(ph.waiting, 1);
    offline = false;
    await ph.run();
    assert.equal(parseAnswers(show('other/answers.jsonl')).length, 1, 'נשלחה גם כשפרויקט אחר פתוח');
    await e.syncPhone();
    assert.equal(parseAnswers(show('other/answers.jsonl')).length, 1, 'המחשב לא נוגע בפרויקט אחר');

    const q = p();
    writeFileSync(join(s.a, 'one.py'), readFileSync(join(s.a, 'one.py'), 'utf8').replace('* 1 +', '* 5 +'));
    await e.refresh();
    const before = await level();
    ph.mine.length = 0;
    ph.answer({ ...q, b: 'קוד ישן' }, 'review', false);
    await ph.busy;
    await e.syncPhone();
    assert.equal(await level(), before, 'תשובה על קוד שכבר השתנה לא נספרת');
    assert.equal(e.sync.phone.error, '');

    /* המחשב והטלפון כותבים באותו רגע: אף תשובה לא הולכת לאיבוד */
    await ph.run();
    race = async () => {
      race = null;
      e.state.nodes[A] = { ...e.state.nodes[A], level: 3 };
      await e.syncPhone();
    };
    ph.answer({ ...p(), b: 'x' }, 'question', true);
    await ph.busy;
    assert.equal(ph.error, '');
    assert.equal(
      parseAnswers(show('proj/answers.jsonl')).some((x) => x.e === ph.mine[0]?.e),
      true,
    );

    assert.equal(parseAnswers('{"e":"1"}\nלא json\n\n').length, 0);
    await e.setPhone(false);
    const still = tip();
    await e.answer(A, 'read', true);
    await e.syncPhone();
    assert.equal(tip(), still, 'כבוי זה כבוי');
  } finally {
    keys.forEach((k, i) => (old[i] ? Object.defineProperty(globalThis, k, old[i]) : delete globalThis[k]));
    await e?.stop();
    await s.done();
  }
});

test('אחרי טעות מגיעה השאלה השנייה, ואחרי שתיים מחכים למחר', () => {
  const { turn, missed } = core,
    d = (t) => new Date(`2026-12-19T${t}:00`);
  assert.equal(turn(undefined, true), 'first');
  const a = missed(undefined, d('14:00'));
  assert.equal(turn(a, true, d('14:01')), 'second');
  assert.equal(turn(a, false, d('14:01')), null, 'אין שאלה שנייה: לא חוזרים על שאלה שהתשובה שלה כבר הוצגה');
  const b = missed(a, d('14:05'));
  assert.equal(turn(b, true, d('23:00')), null);
  assert.equal(turn(b, true, new Date('2026-12-20T09:00:00')), 'first');
});
