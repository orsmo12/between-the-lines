import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import * as c from '../core/index';
import { askClaude } from './claude';
import { checkLesson, LESSON_V, lessonRequest, type Lesson } from './lesson';

const quiet = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' });
const git = (cwd: string, ...args: string[]) => new Promise<string>((ok, no) => execFile('git', ['-c', 'core.quotepath=off', ...args], { cwd, env: quiet(), maxBuffer: 512 << 20, encoding: 'utf8', windowsHide: true, timeout: 120_000 }, (e, so) => e ? no(e) : ok(so)));
const sha = (s: string) => createHash('sha1').update(s).digest('hex');
const isFile = (u: c.Unit) => u.kind === 'file' || u.kind === 'opaque';
const EMPTY: Growth = { head: '', key: '', days: [], birth: {}, last: {} };
const PALETTE = ['#ff6f61', '#39d0ff', '#ffcf3f', '#6fe38f', '#ff67c8', '#6d9bff', '#ffa24a', '#b79bff'];

export interface Sync { at: string; last: { when: string; ids: string[]; names: string[] } | null; branch: string; remote: 'none' | 'ok' | 'error'; behind: number; watching: boolean; reading: boolean }
interface Growth { head: string; key: string; days: string[]; birth: Record<string, number>; last: Record<string, [string, number]> }

/**
 * כל הסנכרון עם פרויקט אחד, בלי שום קשר לחלון. מקורות המידע:
 * הקבצים בדיסק (חי), git המקומי (היסטוריה), ו-GitHub (רק בדיקה אם יש עדכונים).
 */
export class Engine {
  readonly store: c.Store; project!: c.Project; state!: c.LearnState; history!: c.History;
  private scanner: c.Scanner; private growth?: Growth; private config!: c.Config; private watcher?: FSWatcher; private timers: NodeJS.Timeout[] = [];
  private busy: Promise<unknown> = Promise.resolve(); private head = ''; private bodies = new Map<string, string>(); private closed = false;
  sync: Sync = { at: '', last: null, branch: '', remote: 'none', behind: 0, watching: false, reading: false };
  constructor(readonly root: string, backupDir: string, private notify: (what: 'code' | 'status') => void = () => {}, private log: (m: string) => void = () => {}) { this.store = new c.Store(root, backupDir); this.scanner = new c.Scanner(root); }

  static async check(root: string) {
    // התיקייה שהמשתמש בחר, גם אם Windows רשם עליה בעלים אחר. תקף רק לתהליך הזה
    Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: root.replaceAll('\\', '/') }); try { return (await git(root, 'rev-parse', '--show-toplevel')).trim(); } catch { throw new Error('זו לא תיקייה של פרויקט עם git.'); } }
  async open() {
    const findjob = existsSync(join(this.root, 'agent_core/agents/hunter.py')) && existsSync(join(this.root, 'prototype/src/app3.js'));
    const preset = findjob ? c.FINDJOB_CONFIG : c.DEFAULT_CONFIG;
    await this.store.init(JSON.stringify(preset, null, 2) + '\n');
    const raw = JSON.parse(await this.store.readConfig() ?? '{}');
    if (findjob) { raw.areas ??= c.FINDJOB_CONFIG.areas; raw.tables ??= c.FINDJOB_CONFIG.tables; } // הגדרות מגרסה קודמת
    this.config = c.parseConfig(JSON.stringify(raw)); this.state = await this.store.load();
    await this.refresh(true);
  }

  /** סריקה אחת בכל פעם. קובץ שלא השתנה לא מפורק שוב */
  refresh(first = false): Promise<boolean> { const r = this.busy.then(() => this.scan(first), () => this.scan(first)); this.busy = r.catch(() => {}); return r; }
  private async scan(first: boolean): Promise<boolean> {
    const head = (await git(this.root, 'rev-parse', 'HEAD').catch(() => '')).trim(), newHead = head !== this.head;
    this.project = await this.scanner.scan(this.config);
    if (c.reconcile(this.state, this.project.graph.units).dirty) await this.store.save(this.state);
    if (newHead || !this.history) { this.history = await c.readHistory(this.root); this.head = head; this.growth = await this.cached(head) ?? { ...this.growth ?? EMPTY, head }; if (this.growth.key === '' || this.growth.days.length === 0 || newHead) void this.catchUp(head); this.sync.branch = (await git(this.root, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '')).trim(); }
    const us = c.unitsOf(this.project), diff = us.filter(u => this.bodies.get(u.id) !== u.body + u.sig), gone = this.bodies.size - (us.length - us.filter(u => !this.bodies.has(u.id)).length);
    this.bodies = new Map(us.map(u => [u.id, u.body + u.sig])); this.sync.at = new Date().toISOString();
    if (first) return true;
    if (diff.length || gone > 0) this.sync.last = { when: this.sync.at, ids: diff.map(u => u.id), names: diff.slice(0, 4).map(u => u.qname || basename(u.file)) };
    return diff.length > 0 || gone > 0 || newHead;
  }

  /** מתי כל חלק נולד ומתי השתנה לאחרונה, מתוך git. נשמר, ומתחדש רק כשיש commit חדש */
  private growthKey = () => sha(JSON.stringify([this.config.exclude, this.config.tiers, c.FPV])).slice(0, 12);
  private async cached(head: string) { const g = await this.store.readCache('growth.json') as Growth | undefined; return g?.head === head && g.key === this.growthKey() ? g : undefined; }
  /** קריאת כל ההיסטוריה בפעם הראשונה לוקחת זמן, ולכן המוח מופיע קודם והיא מגיעה אחריו */
  private catching: Promise<void> = Promise.resolve();
  private catchUp(head: string) { return this.catching = this.catching.then(async () => { if (!head || this.closed || this.head !== head || await this.cached(head)) return; this.sync.reading = true; this.notify('status'); const g = await this.grow(head); this.sync.reading = false; if (this.head === head && !this.closed) { this.growth = g; this.notify('code'); } }).catch(e => { this.sync.reading = false; this.log(`היסטוריה: ${e.message}`); }); }
  settled = () => this.catching;
  private async grow(head: string): Promise<Growth> {
    const key = this.growthKey(), old = await this.store.readCache('growth.json') as Growth | undefined;
    const inc = old && old.key === key && old.head && await git(this.root, 'merge-base', '--is-ancestor', old.head, head).then(() => true, () => false);
    const g: Growth = inc ? { ...old!, head } : { head, key, days: [], birth: {}, last: {} }, tier = c.tierResolver(this.config);
    const raw = await git(this.root, 'log', '--reverse', '--first-parent', '-m', '--raw', '--no-renames', '--no-abbrev', '--relative', '--format=%x01%cs', ...(inc ? [`${old!.head}..${head}`] : [head]));
    const commits = raw.split('\x01').slice(1).map(t => { const [day, ...ls] = t.split('\n'); return { day: day.trim(), files: ls.map(l => /^:\d+ \d+ \w+ (\w+) \w\t(.+)$/.exec(l)).filter(m => m && !/^0+$/.test(m[1]) && c.langOf(m[2]) && tier(m[2]) && tier(m[2]) !== 'excluded') as RegExpExecArray[] }; });
    const blobs = await this.blobs([...new Set(commits.flatMap(x => x.files.map(m => m[1])))]);
    for (const x of commits) {
      if (this.closed) throw new Error('נעצר'); await new Promise(r => setImmediate(r)); // החלון נשאר חי בזמן הקריאה
      const i = g.days.length; g.days.push(x.day);
      for (const [, b, f] of x.files) for (const u of c.extract(f, blobs.get(b) ?? '').units) if (u.measured) { g.birth[u.id] ??= i; if (g.last[u.id]?.[0] !== u.body) g.last[u.id] = [u.body, i]; }
    }
    await this.store.writeCache('growth.json', g); return g;
  }
  private blobs(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>(); if (!ids.length) return Promise.resolve(out);
    return new Promise((ok, no) => {
      const p = spawn('git', ['cat-file', '--batch'], { cwd: this.root, windowsHide: true }), parts: Buffer[] = [];
      p.stdout.on('data', d => parts.push(d)); p.on('error', no);
      p.on('close', () => { const b = Buffer.concat(parts); let i = 0; while (i < b.length) { const e = b.indexOf(10, i); if (e < 0) break; const [id, type, size] = b.toString('utf8', i, e).split(' '); if (type === 'missing') { i = e + 1; continue; } const n = +size; out.set(id, b.toString('utf8', e + 1, e + 1 + n)); i = e + 2 + n; } ok(out); });
      p.stdin.on('error', () => {}); p.stdin.end(ids.join('\n') + '\n');
    });
  }

  /** הרמה שמוצגת. קוד שהשתנה יורד דרגה, וחתימה שהשתנתה יורדת ל"ראיתי". מה שנשמר לא נמחק */
  level(u: c.Unit): number { const r = this.state.nodes[u.id]; if (!r) return 0; if (r.sig !== u.sig) return Math.min(1, r.level); return r.body !== u.body ? Math.max(Math.min(1, r.level), r.level - 1) : r.level; }

  private areas() {
    if (this.config.areas.length) { const is = this.config.areas.map(a => c.matcher(a.files)); return { list: this.config.areas.map(({ name, text, color }) => ({ name, text, color })), of: (f: string) => { const i = is.findIndex(m => m(f)); return i < 0 ? this.nearest(f) : i; } }; }
    // פרויקט בלי הגדרות: התיקיות הגדולות, וכל השאר יחד
    const files = this.project.files.map(f => f.path), count = new Map<string, number>(), dir = (f: string) => f.split('/').slice(0, -1).slice(0, 2).join('/') || 'שורש הפרויקט';
    files.forEach(f => count.set(dir(f), (count.get(dir(f)) ?? 0) + 1)); const top = [...count].sort((a, b) => b[1] - a[1]).map(x => x[0]), more = top.length > 8, names = more ? [...top.slice(0, 7), 'כל השאר'] : top;
    return { list: names.map((name, i) => ({ name, text: '', color: PALETTE[i] })), of: (f: string) => { const i = names.indexOf(dir(f)); return i < 0 ? names.length - 1 : i; } };
  }
  /** קובץ חדש שעוד לא שויך: הולך לתחום שהכי מחובר אליו */
  private nearest(f: string) {
    const is = this.config.areas.map(a => c.matcher(a.files)), votes = is.map(() => 0);
    for (const e of this.project.graph.edges) { const a = this.project.graph.units.get(e.from)!.file, b = this.project.graph.units.get(e.to)!.file, o = a === f ? b : b === f ? a : ''; if (o && o !== f) { const i = is.findIndex(m => m(o)); if (i >= 0) votes[i]++; } }
    return Math.max(0, votes.indexOf(Math.max(...votes)));
  }

  async snapshot() {
    const have = new Set(await readdir(join(this.store.dir, 'cache')).catch(() => [] as string[]));
    const p = this.project, us = c.unitsOf(p), { list, of } = this.areas(), g = this.growth!, now = g.days.length, ix = new Map(us.map((u, i) => [u.id, i])), areaOf = new Map(p.files.map(f => [f.path, of(f.path)])), src = new Map<string, string[]>();
    for (const f of p.files) src.set(f.path, (await readFile(join(this.root, f.path), 'utf8').catch(() => '')).split(/\r?\n/));
    const nodes: any[] = us.map(u => {
      const t = src.get(u.file)!.slice(u.start.row, u.end.row + 1), r = this.state.nodes[u.id], l = g.last[u.id];
      return { id: u.id, n: isFile(u) ? '' : u.qname, f: u.file, a: areaOf.get(u.file), w: +(p.weights.get(u.id) ?? 0).toFixed(4), b: g.birth[u.id] ?? now, m: l && l[0] === u.body ? l[1] : now, d: u.doc.split('\n').slice(0, 2).join(' ').slice(0, 230), l: u.start.row + 1,
        k: isFile(u) ? '' : t.slice(0, 60).map(x => x.slice(0, 200)).join('\n'), more: isFile(u) ? 0 : Math.max(0, t.length - 60), v: this.level(u), ch: !!r && r.level > 0 && c.changed(r, u) };
    });
    for (const [i, u] of us.entries()) if (have.has(this.lessonKey(u))) nodes[i].x = this.forScreen(u, await this.store.readCache(this.lessonKey(u)));
    // פונקציה קטנה נלמדת עם הקובץ שלה, ולכן גם הקשרים שלה שייכים אליו
    const home = (id: string) => ix.get(id) ?? ix.get(`${p.graph.units.get(id)!.file}::file`), seen = new Map<string, number>(), edges: any[] = [];
    const add = (a: number | undefined, b: number | undefined, via: string, f: string, row: number) => { if (a === undefined || b === undefined || a === b) return; const k = `${a},${b}`; if (seen.has(k)) return; seen.set(k, 1); edges.push([a, b, via, `${f}:${row + 1}`]); };
    for (const e of p.graph.edges) add(home(e.from), home(e.to), e.via, p.graph.units.get(e.from)!.file, e.row);
    for (const [name, l] of p.graph.tables) {
      const i = nodes.length, votes = new Map<number, number>(); l.forEach(e => { const a = areaOf.get(p.graph.units.get(e.from)!.file)!; votes.set(a, (votes.get(a) ?? 0) + 1); });
      const ends = l.map(e => home(e.from)).filter((x): x is number => x !== undefined); if (!ends.length) continue;
      nodes.push({ id: `table::${name}`, n: name, f: '', t: 1, a: [...votes].sort((a, b) => b[1] - a[1])[0][0], w: 0, b: Math.min(...ends.map(x => nodes[x].b)), m: 0, d: '', l: 0, k: '', more: 0, v: 0 });
      for (const e of l) e.via === 'write' ? add(home(e.from), i, 'write', p.graph.units.get(e.from)!.file, e.row) : add(i, home(e.from), 'read', p.graph.units.get(e.from)!.file, e.row);
    }
    const from = new Date(Date.now() - 7 * 864e5), wk = c.localDay(from), week = g.days.findIndex(d => d >= wk);
    return { name: basename(this.root), areas: list, nodes, edges, days: g.days.length ? g.days : [c.localDay()], week: week < 0 ? now : week, tours: await this.tours(nodes), sync: this.sync, layout: await this.store.readCache('layout.json') ?? {} };
  }
  /** מסלולים שמורים לפי מזהים. מסלול שאחת התחנות שלו נמחקה מהקוד לא מוצג */
  private async tours(nodes: { id: string }[]) {
    const at = new Map(nodes.map((n, i) => [n.id, i])), all = await readFile(join(this.store.dir, 'tours.json'), 'utf8').then(JSON.parse, () => []) as { q: string; s: string[]; r?: string[] }[];
    return all.filter(t => t.s.every(id => at.has(id))).map(t => ({ q: t.q, s: t.s.map(id => at.get(id)!), ...(t.r?.every(id => at.has(id)) ? { r: t.r.map(id => at.get(id)!) } : {}) }));
  }
  saveLayout = (l: unknown) => this.store.writeCache('layout.json', l);

  private unit(id: string) { const u = this.project.graph.units.get(id); if (!u?.measured) throw new Error('החלק הזה כבר לא קיים בקוד.'); return u; }
  async learn(id: string, level: 1 | 2 | 3, via: 'self' | 'check') {
    const u = this.unit(id), shown = this.level(u); c.setLevel(this.state, u, Math.max(level, shown) as c.Level, via);
    await this.store.save(this.state); await this.store.event({ type: 'level', id, level, via }); return this.level(u);
  }
  /** שאלה מתוך הקוד עצמו, בלי מודל ובלי טוקנים */
  question(id: string, attempt = 0): c.Question | null { const u = this.unit(id); return new c.Quizzer(this.project.graph, this.history, this.project.files.map(f => f.path)).pair(u, attempt)[0] ?? null; }

  private lessonKey = (u: c.Unit) => `lesson-${sha(`${LESSON_V}|${u.id}|${u.sig}|${u.body}`).slice(0, 20)}.json`;
  /** במסך השורות נספרות מתחילת הפונקציה */
  private forScreen = (u: c.Unit, l: Lesson) => ({ t: l.title, idea: l.idea, why: l.why, whyKnown: l.whyKnown, alt: l.alt, q: l.q, o: l.o, a: l.a, because: l.because, lines: Object.fromEntries(Object.entries(l.lines).map(([k, t]) => [+k - u.start.row - 1, t])) });
  async lesson(id: string, ask: boolean) {
    const u = this.unit(id), name = this.lessonKey(u), hit = await this.store.readCache(name); if (hit?.v === LESSON_V) return this.forScreen(u, hit); if (!ask) return null;
    if (await this.store.callsToday() >= this.config.dailyCalls) throw new Error(`הגעת ל-${this.config.dailyCalls} הסברים היום. אפשר להמשיך מחר.`);
    const source = await readFile(join(this.root, u.file), 'utf8'), why = await c.whyOf(this.root, u.file, u.start.row, u.end.row, this.history), q = lessonRequest(u, this.project, source, why);
    await this.store.event({ type: 'call', for: 'lesson', id });
    const r = await askClaude(q.prompt, q.schema, { model: this.config.model }); await this.store.event({ type: 'reply', id, ms: r.ms, cost: r.cost });
    const l = checkLesson(r.data, u, this.project, source, parseInt(sha(u.id + u.body).slice(0, 6), 16)); await this.store.writeCache(name, l); return this.forScreen(u, l);
  }

  /** מאזין לקבצים. כל שינוי מחכה לרגע שקט, ואז נסרק רק מה שהשתנה */
  start() {
    let t: NodeJS.Timeout | undefined; const soon = (ms: number) => { clearTimeout(t); t = setTimeout(() => this.refresh().then(ch => { if (ch && !this.closed) this.notify('code'); }, e => this.log(`סריקה נכשלה: ${e.message}`)), ms); };
    try {
      this.watcher = watch(this.root, { recursive: true }, (_, f) => { const p = String(f ?? '').replaceAll('\\', '/'); if (/(^|\/)(node_modules|\.between-the-lines|\.next|dist|__pycache__|\.venv)(\/|$)/.test(p)) return; if (p.startsWith('.git/') && !/^\.git\/(HEAD|refs\/heads\/.*|packed-refs)$/.test(p)) return; soon(400); });
      this.watcher.on('error', e => { this.sync.watching = false; this.log(`ההאזנה לקבצים נעצרה: ${e.message}`); this.notify('status'); }); this.sync.watching = true;
    } catch (e) { this.log(`אי אפשר להאזין לקבצים: ${(e as Error).message}`); }
    this.timers.push(setInterval(() => soon(0), 60_000)); // רשת ביטחון, אם מערכת ההפעלה פספסה אירוע
    const far = () => this.checkRemote().then(ch => { if (ch && !this.closed) this.notify('status'); }); void far(); this.timers.push(setInterval(far, 300_000));
  }
  stop() { this.closed = true; this.watcher?.close(); this.timers.forEach(clearInterval); }

  /** git fetch לא נוגע בקבצים של המשתמש. רק ככה יודעים שסוכן בענן דחף קוד */
  async checkRemote(): Promise<boolean> {
    const was = `${this.sync.remote}${this.sync.behind}`;
    if (!(await git(this.root, 'remote').catch(() => '')).trim()) this.sync.remote = 'none';
    else try { await git(this.root, 'fetch', '--quiet'); this.sync.behind = +(await git(this.root, 'rev-list', '--count', 'HEAD..@{u}')).trim(); this.sync.remote = 'ok'; } catch (e) { this.sync.remote = 'error'; this.log(`GitHub: ${(e as Error).message}`); }
    return was !== `${this.sync.remote}${this.sync.behind}`;
  }
  /** רק התקדמות ישרה. אם יש שינויים מקומיים שמתנגשים, git עוצר ושום דבר לא נדרס */
  async pull() { try { await git(this.root, 'merge', '--ff-only', '@{u}'); } catch { throw new Error('יש אצלך שינויים שמתנגשים עם מה שב-GitHub. צריך למשוך את העדכונים ידנית.'); } this.sync.behind = 0; await this.refresh(); }
}
export { initParsers } from '../core/parse';
