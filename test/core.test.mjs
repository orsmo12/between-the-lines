import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)),
  dist = join(here, '..', 'dist');
const c = createRequire(import.meta.url)(join(dist, 'core.cjs'));
before(() => c.initParsers(dist));

const PY = (name = 'rank', extra = '') =>
  `def ${name}(jobs, plan):\n    # דירוג\n    out = []\n    for j in jobs:\n        if j["score"] > plan["min"] and j["open"]:\n            out.append(normalize(j, plan))\n${extra}    out.sort(key=lambda x: x["score"])\n    return out[:plan["limit"]]\n`;
const fn = (text, path = 'a.py', name) =>
  c.extract(path, text).units.find((u) => u.kind !== 'file' && (!name || u.qname === name));

test('פורמט, הערות ו-CRLF לא משנים טביעה; לוגיקה והזחה כן', () => {
  const a = fn(PY());
  assert.equal(a.body, fn(PY().replace('# דירוג', '# משהו אחר').replace('out = []', 'out  =  []')).body);
  assert.equal(a.body, fn(PY().replaceAll('\n', '\r\n')).body);
  assert.notEqual(a.body, fn(PY().replace('>', '>=')).body);
  const two = 'def f(a):\n    if a:\n        b()\n        c()\n',
    moved = 'def f(a):\n    if a:\n        b()\n    c()\n';
  assert.notEqual(fn(two).body, fn(moved).body);
  const js = 'function f(a){const t=a.map(x=>x+1);return t.filter(x=>x>2)}';
  assert.equal(
    fn(js, 'a.js').body,
    fn('function f(a) {\n  // הערה\n  const t = a.map(x => x + 1);\n  return t.filter(x => x > 2)\n}', 'a.js').body,
  );
});
test('שינוי שם שומר על body ומשנה sig; docstring הוא הערה', () => {
  const a = fn(PY()),
    b = fn(PY('score_all'));
  assert.equal(a.body, b.body);
  assert.notEqual(a.sig, b.sig);
  assert.equal(a.body, fn(PY().replace('    # דירוג\n', '    """מסביר"""\n')).body);
});
test('צמתים: מתודות, קשטים, מקוננות, שמות כפולים, module.exports', () => {
  const p = c.extract(
    'a.py',
    'class A:\n    @property\n    def x(self):\n        def inner():\n            return 1\n        return inner()\n',
  );
  assert.deepEqual(
    p.units.map((u) => u.id),
    ['a.py::file', 'a.py::class::A', 'a.py::method::A.x'],
  );
  assert.equal(p.units[2].start.row, 1);
  const j = c.extract(
    'a.js',
    'module.exports = async (req, res) => { res.end() };\nconst f = x => x; function f2(){}\nif (a) { function g(){} } else { function g(){} }',
  );
  assert.deepEqual(j.units.map((u) => u.id).slice(1), [
    'a.js::function::module.exports',
    'a.js::function::f',
    'a.js::function::f2',
    'a.js::function::g',
    'a.js::function::g#2',
  ]);
  assert.equal(
    c.extract(
      'a.ts',
      'export class S { private x = 1; go = async (a: number): Promise<void> => { this.run(a) }; run(a: number) { return a } }',
    ).parseErrors,
    0,
  );
});
test('עברית לפני פונקציה באותה שורה: עמודות ב-UTF-16 כמו ב-VS Code', () => {
  const t = 'const s = "שלום"; function f(a) { return a }',
    u = fn(t, 'a.js', 'f');
  assert.equal(t.slice(u.start.col, u.end.col), 'function f(a) { return a }');
});

const proj = (files, config = {}) => {
  const facts = Object.entries(files).map(([p, t]) => c.extract(p, t)),
    cfg = { ...c.DEFAULT_CONFIG, ...config };
  return { facts, cfg, g: c.buildGraph(facts, cfg) };
};
test('קישור: ייבוא, מרחב משותף, onclick, ומשתנה מקומי עם אותו שם', () => {
  const { g } = proj({
    'p/a.py': 'from p.b import run as go\nfrom . import b\ndef x():\n    go()\ndef y():\n    b.run()\ndef z(run):\n    run()\n',
    'p/b.py': 'def run():\n    pass\n',
  });
  assert.deepEqual([...g.usedBy.get('p/b.py::function::run')].sort(), ['p/a.py::function::x', 'p/a.py::function::y']);
  const js = {
    'u/a.js': 'function openIt(){}',
    'u/b.js': 'function draw(){return `<b onclick="openIt(1)">`}\nfunction no(openIt){openIt()}',
  };
  assert.equal(proj(js).g.usedBy.size, 0);
  const s = proj(js, { sharedScope: [['u/*.js']] }).g;
  assert.deepEqual([...s.usedBy.get('u/a.js::function::openIt')], ['u/b.js::function::draw']);
  assert.equal(s.calledBy.size, 0);
});
test('React: תגית מפעילה רכיב, ייבוא ברירת מחדל ו-lazy מגיעים לפונקציה', () => {
  const long = (n, inside) =>
      `export default function ${n}({ a, b }) {\n  const c = a ? b : a + b;\n  return <div onClick={() => c}>{c ? ${inside} : null}<b>{a}</b></div>;\n}\n`,
    files = {
      'src/App.jsx': `import Table from './Table';\nconst Late = lazy(() => import('./Late'));\n${long('App', '<><Table a={1} /><Late /></>')}`,
      'src/Table.jsx': long('Table', '<i />'),
      'src/Late.tsx': long('Late', '<i />'),
    },
    facts = Object.entries(files).map(([p, t]) => c.extract(p, t)),
    gr = c.buildGraph(facts, c.DEFAULT_CONFIG);
  assert.deepEqual(
    facts.map((f) => f.parseErrors),
    [0, 0, 0],
  );
  assert.deepEqual([...gr.uses.get('src/App.jsx::function::App')].sort(), [
    'src/Late.tsx::function::Late',
    'src/Table.jsx::function::Table',
  ]);
});

test('חיפוש: ההשלמה והתוצאה הראשונה מסכימות, ומילה חלקית מושלמת', async () => {
  const { complete, index, search } = await import('../look/search.js'),
    heads = ['מה קורה כשה-AI מגיע למגבלה?', 'מה קורה כשמכסת ה-AI נגמרת', 'לזכור את המכסה בין ריצות'],
    ix = index(heads.map((title, id) => ({ id, title, idea: 'הקוד שומר את המכסה.' })));
  assert.equal('מה קו' + complete(heads, 'מה קו'), heads[0]);
  assert.equal(search(ix, 'מה קו')[0].id, 0);
  assert.equal(complete(heads, 'איך לזכ'), 'ור');
  assert.equal(complete(heads, 'מה קורה '), 'כשה-AI מגיע למגבלה?');
  assert.deepEqual([complete(heads, ''), complete(heads, 'מ'), complete(heads, 'בלוקצ׳יין')], ['', '', '']);
});

test('משקלים: תמיד 100, שכבה ריקה מתחלקת, תיקון ידני משנה', () => {
  const f = { 'a.py': PY(), 'b.py': 'X = 1\n', 'c.sql': 'create table x (id int);' };
  for (const tiers of [
    { core: ['a.py'], infra: ['b.py'], extension: ['c.sql'] },
    { core: ['*'], infra: [], extension: [] },
  ])
    for (const overrides of [{}, { 'a.py': 3 }, { 'b.py': 0 }]) {
      const { facts, cfg, g } = proj(f, { tiers, overrides, exclude: [] }),
        t = c.tierResolver(cfg),
        w = c.computeWeights(facts, (p) => t(p), g, cfg);
      assert.ok(Math.abs([...w.values()].reduce((a, b) => a + b, 0) - 100) < 1e-9);
    }
});
const units = (t) => new Map(c.extract('a.py', t).units.map((u) => [u.id, u]));
test('שינוי: הרמה לא יורדת, והחזרה לקוד הישן מכבה את הסימון', () => {
  const s = c.emptyState(),
    a = units(PY()),
    id = 'a.py::function::rank';
  c.setLevel(s, a.get(id), 2, 'check');
  const b = units(PY().replace('>', '>='));
  c.reconcile(s, b);
  assert.equal(s.nodes[id].level, 2);
  assert.equal(c.changed(s.nodes[id], b.get(id)), true);
  c.reconcile(s, a);
  assert.equal(c.changed(s.nodes[id], a.get(id)), false);
});
test('שינוי שם מעביר רמה; נעלם נשמר וחוזר; שני מועמדים = לא מנחשים', () => {
  const id = 'a.py::function::rank',
    mk = () => {
      const s = c.emptyState();
      c.setLevel(s, units(PY()).get(id), 2, 'check');
      return s;
    };
  let s = mk();
  c.reconcile(s, units(PY('better')));
  assert.equal(s.nodes['a.py::function::better'].level, 2);
  s = mk();
  c.reconcile(s, units('x = 1\n'));
  assert.equal(s.gone[id].level, 2);
  c.reconcile(s, units(PY()));
  assert.equal(s.nodes[id].level, 2);
  assert.deepEqual(s.gone, {});
  s = mk();
  c.reconcile(s, units(PY('one') + PY('two')));
  assert.deepEqual(Object.keys(s.nodes), []);
  assert.ok(s.gone[id]);
});
test('גרסת טביעה חדשה לא מסמנת "השתנה"', () => {
  const s = c.emptyState(),
    a = units(PY()),
    id = 'a.py::function::rank';
  c.setLevel(s, a.get(id), 2, 'check');
  s.fpv = 0;
  s.nodes[id].body = 'old';
  c.reconcile(s, a);
  assert.equal(c.changed(s.nodes[id], a.get(id)), false);
  assert.equal(s.fpv, c.FPV);
});
test('שמירה: קובץ פגום לא נדרס, גיבוי ושחזור, git נשאר נקי, נתיב בעברית', async () => {
  const root = mkdtempSync(join(tmpdir(), 'פרויקט ')),
    bk = join(root, '..', 'bk-' + Date.now());
  execFileSync('git', ['init', '-q'], { cwd: root });
  mkdirSync(join(root, 'קוד'));
  writeFileSync(join(root, 'קוד', 'א.py'), PY());
  const st = new c.Store(root, bk);
  await st.init(JSON.stringify(c.DEFAULT_CONFIG));
  const p = await new c.Scanner(root).scan(c.parseConfig(await st.readConfig()));
  assert.deepEqual(
    p.files.map((f) => f.path),
    ['קוד/א.py'],
  );
  const s = await st.load();
  c.setLevel(s, c.unitsOf(p)[1], 2, 'check');
  await Promise.all([st.save(s), st.save(s)]);
  assert.doesNotMatch(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }), /between/);
  const f = join(st.dir, 'learntree.json');
  writeFileSync(f, '{"schema":1,');
  await assert.rejects(st.load());
  assert.equal(readFileSync(f, 'utf8'), '{"schema":1,');
  await st.restore((await st.backups())[0]);
  assert.equal(Object.values((await st.load()).nodes)[0].level, 2);
  rmSync(root, { recursive: true });
  rmSync(bk, { recursive: true });
});
test('"מחר" מתחיל ב-04:00', () => {
  assert.equal(new Date(c.tomorrow(new Date(2026, 0, 5, 23, 0))).getTime(), new Date(2026, 0, 6, 4).getTime());
  assert.equal(new Date(c.tomorrow(new Date(2026, 0, 6, 1, 0))).getTime(), new Date(2026, 0, 6, 4).getTime());
});

const FJ = process.env.FINDJOB;
test('findjob: כל השאלות מול הטקסט הגולמי', { skip: !FJ || !existsSync(FJ) }, async () => {
  const p = await new c.Scanner(FJ).scan(c.FINDJOB_CONFIG),
    h = await c.readHistory(FJ),
    q = new c.Quizzer(
      p.graph,
      h,
      p.files.map((f) => f.path),
    );
  assert.equal(
    p.files.reduce((s, f) => s + f.parseErrors, 0),
    0,
  );
  const fns = [...p.graph.units.values()].filter((u) => u.kind === 'function' || u.kind === 'method'),
    src = {};
  const text = (u) => {
    const l = (src[u.file] ??= readFileSync(join(FJ, u.file), 'utf8').split('\n')).slice(u.start.row, u.end.row + 1);
    l[l.length - 1] = l.at(-1).slice(0, u.end.col);
    l[0] = l[0].slice(u.start.col);
    return l.join('\n');
  };
  const last = (u) => u.name.split('.').pop(),
    has = (t, w) => new RegExp('(^|[^\\w$])' + w.replace(/\$/g, '\\$') + '($|[^\\w$])').test(t);
  const tag = (o) => fns.some((u) => o === `${u.qname} (${u.file})`);
  const named = (o) => fns.filter((u) => u.qname === o || `${u.qname} (${u.file})` === o);
  let n = 0;
  for (const u of c.unitsOf(p))
    for (let a = 0; a < 8; a++)
      for (const x of q.pair(u, a)) {
        n++;
        assert.equal(new Set(x.options).size, 4);
        if (['callers', 'callees', 'impact', 'defines'].includes(x.template))
          assert.equal(new Set(x.options.map(tag)).size, 1, 'תשובה אחת נראית אחרת: ' + x.options);
        x.options.forEach((o, i) => {
          const right = i === x.answer,
            why = `${x.text} -> ${o}`;
          if (x.template === 'callers')
            assert.equal(
              named(o).some((y) => has(text(y), last(u))),
              right,
              why,
            );
          if (x.template === 'callees')
            assert.equal(
              named(o).some((y) => has(text(u), last(y))),
              right,
              why,
            );
          if (x.template === 'condition') assert.equal(text(u).replace(/\s+/g, '').includes(o.replace(/\s+/g, '')), right, why);
          if (x.template === 'impact' && !right) assert.ok(!named(o).some((y) => has(text(y), last(u))), why);
        });
      }
  console.log(`נבדקו ${n} שאלות`);
});
