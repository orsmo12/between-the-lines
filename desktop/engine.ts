import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import * as c from '../core/index';
import { Library, type LibraryState } from './library';
import { askClaude, claudeLink, type Link } from './claude';
import { checkLesson, LESSON_V, lessonRequest, type Lesson } from './lesson';

const quiet = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' });
const git = (cwd: string, ...args: string[]) =>
  new Promise<string>((ok, no) =>
    execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      { cwd, env: quiet(), maxBuffer: 512 << 20, encoding: 'utf8', windowsHide: true, timeout: 120_000 },
      (e, so) => (e ? no(e) : ok(so)),
    ),
  );
const sha = (s: string) => createHash('sha1').update(s).digest('hex');
/** שתי השורות הראשונות של ההערה בקוד, בלי קווי קישוט כמו ═════ */
const plain = (doc: string) =>
  doc
    .replace(/[═─━=*_~#-]{3,}/g, ' ')
    .split('\n')
    .filter((l) => l.trim())
    .slice(0, 2)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\d{1,2}\.\d{1,2}:\s*/, '') // תאריך השינוי. מועיל למי שכתב, לא למי שלומד
    .slice(0, 230);
/** טביעה קצרה של הפונקציה. לפיה יודעים שהתשובה מהטלפון היא על אותו קוד */
const mark = (u: c.Unit) => sha(u.body + u.sig).slice(0, 12);
interface PhoneAnswer {
  e: string;
  t: string;
  id: string;
  kind: c.Kind3;
  ok: boolean;
  b: string;
}
/** הקובץ מגיע מבחוץ, ולכן כל שורה נבדקת. שורה פגומה נזרקת, והשאר נקלטות */
export function parseAnswers(text: string): PhoneAnswer[] {
  const out: PhoneAnswer[] = [];
  for (const l of text.split('\n').slice(-2000))
    try {
      const x = JSON.parse(l);
      if (
        [x.e, x.t, x.id, x.b].every((v) => typeof v === 'string' && v && v.length < 400) &&
        ['read', 'question', 'review'].includes(x.kind) &&
        typeof x.ok === 'boolean' &&
        !Number.isNaN(+new Date(x.t))
      )
        out.push(x);
    } catch {
      /* שורה ריקה או פגומה */
    }
  return out.sort((a, b) => +new Date(a.t) - +new Date(b.t));
}
/** בטלפון נכנסות 12 שורות. החלון זז לפי השורה, כדי שהמקום בו לא יסגיר את הטעות */
const ROWS = 12;
function shortReview(r: Awaited<ReturnType<Engine['review']>>) {
  if (!r) return null;
  if ('q' in r && r.q) return { q: r.q.text, o: r.q.options, a: r.q.answer, because: r.q.why };
  const b = (r as { bug: c.Bug }).bug,
    from = Math.max(0, Math.min(b.row - 2 - (b.row % 7), b.code.length - ROWS)),
    code = b.code.slice(from, from + ROWS),
    pad = Math.min(...code.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return { code: code.map((l) => l.slice(pad)), row: b.row - from, was: b.was.trim() };
}
const isFile = (u: c.Unit) => u.kind === 'file' || u.kind === 'opaque';
const EMPTY: Growth = { head: '', key: '', days: [], birth: {}, last: {}, turns: {} };
const PALETTE = ['#ff6f61', '#39d0ff', '#ffcf3f', '#6fe38f', '#ff67c8', '#6d9bff', '#ffa24a', '#b79bff'];

/** כמה הסברים מוכנים מחכים לך, וכמה נכנסים לבקשה אחת */
const AHEAD = 12,
  BATCH = 4;
export interface Prep {
  link: Link;
  auto: boolean;
  busy: string[];
  done: number;
  calls: number;
  limit: number;
  error: string;
}
export interface Sync {
  at: string;
  last: { when: string; ids: string[]; names: string[] } | null;
  branch: string;
  remote: 'none' | 'ok' | 'error';
  behind: number;
  watching: boolean;
  reading: boolean;
  /** הריפו הפרטי עם ההסברים */
  library: LibraryState;
  /** הטלפון: כבוי עד שמדליקים. at = הפעם האחרונה שהמחשב דיבר עם הענף שלו */
  phone: { on: boolean; at: string; error: string };
}
interface Growth {
  head: string;
  key: string;
  days: string[];
  birth: Record<string, number>;
  last: Record<string, [string, number]>;
  /** כמה commits שינו כל פונקציה */
  turns: Record<string, number>;
}

/**
 * כל הסנכרון עם פרויקט אחד, בלי שום קשר לחלון. מקורות המידע:
 * הקבצים בדיסק (חי), git המקומי (היסטוריה), ו-GitHub (רק בדיקה אם יש עדכונים).
 */
export class Engine {
  readonly store: c.Store;
  project!: c.Project;
  state!: c.LearnState;
  history!: c.History;
  private scanner: c.Scanner;
  private growth?: Growth;
  private config!: c.Config;
  private watcher?: FSWatcher;
  private timers: NodeJS.Timeout[] = [];
  private busy: Promise<unknown> = Promise.resolve();
  private head = '';
  private bodies = new Map<string, string>();
  private closed = false;
  sync: Sync = {
    at: '',
    last: null,
    branch: '',
    remote: 'none',
    behind: 0,
    watching: false,
    reading: false,
    library: 'none',
    phone: { on: false, at: '', error: '' },
  };
  constructor(
    readonly root: string,
    backupDir: string,
    private notify: (what: 'code' | 'status' | 'lessons') => void = () => {},
    private log: (m: string) => void = () => {},
    private library?: Library,
    /** עותק ששייך לתוכנה ואף אחד לא עורך בו. רק שם מושכים קוד לבד */
    private ownCopy = false,
  ) {
    if (library) this.sync.library = library.state;
    this.store = new c.Store(root, backupDir);
    this.scanner = new c.Scanner(root);
  }

  static async check(root: string) {
    // התיקייה שהמשתמש בחר, גם אם Windows רשם עליה בעלים אחר. תקף רק לתהליך הזה
    Object.assign(process.env, {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'safe.directory',
      GIT_CONFIG_VALUE_0: root.replaceAll('\\', '/'),
    });
    try {
      return (await git(root, 'rev-parse', '--show-toplevel')).trim();
    } catch {
      throw new Error('זו לא תיקייה של פרויקט עם git.');
    }
  }
  title = '';
  /** ההגדרות: קודם מה שכתוב במאגר ההסברים, ואחר כך מה שבתוכנה. משקלים אישיים נשארים של המשתמש */
  private async configure() {
    const findjob =
      existsSync(join(this.root, 'agent_core/agents/hunter.py')) && existsSync(join(this.root, 'prototype/src/app3.js'));
    const preset = findjob ? c.FINDJOB_CONFIG : c.DEFAULT_CONFIG;
    await this.store.init(JSON.stringify(preset, null, 2) + '\n');
    const mine = JSON.parse((await this.store.readConfig()) ?? '{}'),
      lib = (await this.library?.about()) ?? {},
      raw = { ...mine, ...lib.config, overrides: mine.overrides, dailyCalls: mine.dailyCalls, model: mine.model };
    this.title = typeof lib.title === 'string' ? lib.title : '';
    if (findjob) {
      raw.areas ??= c.FINDJOB_CONFIG.areas;
      raw.tables ??= c.FINDJOB_CONFIG.tables;
    } // הגדרות מגרסה קודמת
    const next = JSON.stringify(raw),
      changed = next !== this.configText;
    this.configText = next;
    if (changed) this.config = c.parseConfig(next);
    return changed;
  }
  private configText = '';
  async open() {
    await this.configure();
    this.state = await this.store.load();
    await this.loadLessons();
    this.prep.auto = !!(await this.store.readCache('prep.json'))?.auto;
    this.prep.limit = this.config.dailyCalls;
    this.sync.phone.on = !!(await this.store.readCache('phone.json'))?.on;
    await this.refresh(true);
    await this.importLibrary().catch((e) => this.log(`הסברים: ${e.message}`));
  }

  /** סריקה אחת בכל פעם. קובץ שלא השתנה לא מפורק שוב */
  refresh(first = false): Promise<boolean> {
    const r = this.busy.then(
      () => this.scan(first),
      () => this.scan(first),
    );
    this.busy = r.catch(() => {});
    return r;
  }
  private async scan(first: boolean): Promise<boolean> {
    const head = (await git(this.root, 'rev-parse', 'HEAD').catch(() => '')).trim(),
      newHead = head !== this.head;
    this.project = await this.scanner.scan(this.config);
    if (c.reconcile(this.state, this.project.graph.units).dirty) await this.store.save(this.state);
    if (newHead || !this.history) {
      this.history = await c.readHistory(this.root);
      this.head = head;
      this.growth = (await this.cached(head)) ?? { ...(this.growth ?? EMPTY), head };
      if (this.growth.key === '' || this.growth.days.length === 0 || newHead) void this.catchUp(head);
      this.sync.branch = (await git(this.root, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '')).trim();
    }
    const us = c.unitsOf(this.project),
      diff = us.filter((u) => this.bodies.get(u.id) !== u.body + u.sig),
      gone = this.bodies.size - (us.length - us.filter((u) => !this.bodies.has(u.id)).length);
    this.bodies = new Map(us.map((u) => [u.id, u.body + u.sig]));
    this.sync.at = new Date().toISOString();
    if (first) return true;
    if (diff.length || gone > 0) {
      // באותה בנייה (הפסקה של עד 20 דקות) השינויים מצטברים לרשימה אחת
      this.calm();
      const l = this.sync.last,
        live = new Set(us.map((u) => u.id)),
        ids = [
          ...new Set([...diff.map((u) => u.id), ...(l && Date.now() - +new Date(l.when) < 20 * 60_000 ? l.ids : [])]),
        ].filter((i) => live.has(i));
      this.sync.last = {
        when: this.sync.at,
        ids,
        names: ids.slice(0, 4).map((i) => {
          const u = this.project.graph.units.get(i)!;
          return u.qname || basename(u.file);
        }),
      };
    }
    return diff.length > 0 || gone > 0 || newHead;
  }

  /** מתי כל חלק נולד ומתי השתנה לאחרונה, מתוך git. נשמר, ומתחדש רק כשיש commit חדש */
  private growthKey = () => sha(JSON.stringify([2, this.config.exclude, this.config.tiers, c.FPV])).slice(0, 12);
  private async cached(head: string) {
    const g = (await this.store.readCache('growth.json')) as Growth | undefined;
    return g?.head === head && g.key === this.growthKey() ? g : undefined;
  }
  /** קריאת כל ההיסטוריה בפעם הראשונה לוקחת זמן, ולכן המוח מופיע קודם והיא מגיעה אחריו */
  private catching: Promise<void> = Promise.resolve();
  private catchUp(head: string) {
    return (this.catching = this.catching
      .then(async () => {
        if (!head || this.closed || this.head !== head || (await this.cached(head))) return;
        this.sync.reading = true;
        this.notify('status');
        const g = await this.grow(head);
        this.sync.reading = false;
        if (this.head === head && !this.closed) {
          this.growth = g;
          this.notify('code');
        }
      })
      .catch((e) => {
        this.sync.reading = false;
        this.log(`היסטוריה: ${e.message}`);
      }));
  }
  settled = () => this.catching;
  private async grow(head: string): Promise<Growth> {
    const key = this.growthKey(),
      old = (await this.store.readCache('growth.json')) as Growth | undefined;
    const inc =
      old &&
      old.key === key &&
      old.head &&
      (await git(this.root, 'merge-base', '--is-ancestor', old.head, head).then(
        () => true,
        () => false,
      ));
    const g: Growth = inc ? { ...old!, head } : { head, key, days: [], birth: {}, last: {}, turns: {} },
      tier = c.tierResolver(this.config);
    const raw = await git(
      this.root,
      'log',
      '--reverse',
      '--first-parent',
      '-m',
      '--raw',
      '--no-renames',
      '--no-abbrev',
      '--relative',
      '--format=%x01%cs',
      ...(inc ? [`${old!.head}..${head}`] : [head]),
    );
    const commits = raw
      .split('\x01')
      .slice(1)
      .map((t) => {
        const [day, ...ls] = t.split('\n');
        return {
          day: day.trim(),
          files: ls
            .map((l) => /^:\d+ \d+ \w+ (\w+) \w\t(.+)$/.exec(l))
            .filter(
              (m) => m && !/^0+$/.test(m[1]) && c.langOf(m[2]) && tier(m[2]) && tier(m[2]) !== 'excluded',
            ) as RegExpExecArray[],
        };
      });
    const blobs = await this.blobs([...new Set(commits.flatMap((x) => x.files.map((m) => m[1])))]);
    for (const x of commits) {
      if (this.closed) throw new Error('נעצר');
      await new Promise((r) => setImmediate(r)); // החלון נשאר חי בזמן הקריאה
      const i = g.days.length;
      g.days.push(x.day);
      for (const [, b, f] of x.files)
        for (const u of c.extract(f, blobs.get(b) ?? '').units)
          if (u.measured) {
            g.birth[u.id] ??= i;
            if (g.last[u.id]?.[0] !== u.body) {
              g.last[u.id] = [u.body, i];
              g.turns[u.id] = (g.turns[u.id] ?? 0) + 1;
            }
          }
    }
    await this.store.writeCache('growth.json', g);
    return g;
  }
  private blobs(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!ids.length) return Promise.resolve(out);
    return new Promise((ok, no) => {
      const p = spawn('git', ['cat-file', '--batch'], { cwd: this.root, windowsHide: true }),
        parts: Buffer[] = [];
      p.stdout.on('data', (d) => parts.push(d));
      p.on('error', no);
      p.on('close', () => {
        const b = Buffer.concat(parts);
        let i = 0;
        while (i < b.length) {
          const e = b.indexOf(10, i);
          if (e < 0) break;
          const [id, type, size] = b.toString('utf8', i, e).split(' ');
          if (type === 'missing') {
            i = e + 1;
            continue;
          }
          const n = +size;
          out.set(id, b.toString('utf8', e + 1, e + 1 + n));
          i = e + 2 + n;
        }
        ok(out);
      });
      p.stdin.on('error', () => {});
      p.stdin.end(ids.join('\n') + '\n');
    });
  }

  /** הרמה שמוצגת. קוד שהשתנה יורד דרגה, וחתימה שהשתנתה יורדת ל"ראיתי". מה שנשמר לא נמחק */
  level(u: c.Unit): number {
    const r = this.state.nodes[u.id];
    if (!r) return 0;
    if (r.sig !== u.sig) return Math.min(1, r.level);
    return r.body !== u.body ? Math.max(Math.min(1, r.level), r.level - 1) : r.level;
  }

  private areas() {
    if (this.config.areas.length) {
      const is = this.config.areas.map((a) => c.matcher(a.files));
      return {
        list: this.config.areas.map(({ name, text, color }) => ({ name, text, color })),
        of: (f: string) => {
          const i = is.findIndex((m) => m(f));
          return i < 0 ? this.nearest(f) : i;
        },
      };
    }
    // פרויקט בלי הגדרות: התיקיות הגדולות, וכל השאר יחד
    const files = this.project.files.map((f) => f.path),
      count = new Map<string, number>(),
      dir = (f: string) => f.split('/').slice(0, -1).slice(0, 2).join('/') || 'שורש הפרויקט';
    files.forEach((f) => count.set(dir(f), (count.get(dir(f)) ?? 0) + 1));
    const top = [...count].sort((a, b) => b[1] - a[1]).map((x) => x[0]),
      more = top.length > 8,
      names = more ? [...top.slice(0, 7), 'כל השאר'] : top;
    return {
      list: names.map((name, i) => ({ name, text: '', color: PALETTE[i] })),
      of: (f: string) => {
        const i = names.indexOf(dir(f));
        return i < 0 ? names.length - 1 : i;
      },
    };
  }
  /** קובץ חדש שעוד לא שויך: הולך לתחום שהכי מחובר אליו */
  private nearest(f: string) {
    const is = this.config.areas.map((a) => c.matcher(a.files)),
      votes = is.map(() => 0);
    for (const e of this.project.graph.edges) {
      const a = this.project.graph.units.get(e.from)!.file,
        b = this.project.graph.units.get(e.to)!.file,
        o = a === f ? b : b === f ? a : '';
      if (o && o !== f) {
        const i = is.findIndex((m) => m(o));
        if (i >= 0) votes[i]++;
      }
    }
    return Math.max(0, votes.indexOf(Math.max(...votes)));
  }

  async snapshot() {
    const p = this.project,
      us = c.unitsOf(p),
      { list, of } = this.areas(),
      g = this.growth!,
      now = g.days.length,
      ix = new Map(us.map((u, i) => [u.id, i])),
      areaOf = new Map(p.files.map((f) => [f.path, of(f.path)])),
      src = new Map<string, string[]>();
    for (const f of p.files) src.set(f.path, (await readFile(join(this.root, f.path), 'utf8').catch(() => '')).split(/\r?\n/));
    const nodes: any[] = us.map((u) => {
      const t = src.get(u.file)!.slice(u.start.row, u.end.row + 1),
        r = this.state.nodes[u.id],
        l = g.last[u.id];
      return {
        id: u.id,
        n: isFile(u) ? '' : u.qname,
        f: u.file,
        ...(isFile(u) && this.names.has(u.file) ? { h: this.names.get(u.file) } : {}),
        a: areaOf.get(u.file),
        w: +(p.weights.get(u.id) ?? 0).toFixed(4),
        b: g.birth[u.id] ?? now,
        m: l && l[0] === u.body ? l[1] : now,
        d: (isFile(u) && this.about.get(u.file)) || plain(u.doc),
        l: u.start.row + 1,
        k: isFile(u)
          ? ''
          : t
              .slice(0, 60)
              .map((x) => x.slice(0, 200))
              .join('\n'),
        more: isFile(u) ? 0 : Math.max(0, t.length - 60),
        v: this.level(u),
        ch: !!r && r.level > 0 && c.changed(r, u),
        due: this.dueAt(u),
        miss: r?.miss && !c.changed(r, u) ? r.miss : undefined,
        no: this.state.waived?.includes(u.id) || undefined,
      };
    });
    us.forEach((u, i) => {
      const x = this.forScreen(u);
      if (x) nodes[i].x = x;
    });
    // פונקציה קטנה נלמדת עם הקובץ שלה, ולכן גם הקשרים שלה שייכים אליו
    const home = (id: string) => ix.get(id) ?? ix.get(`${p.graph.units.get(id)!.file}::file`),
      seen = new Map<string, number>(),
      edges: any[] = [];
    /** השורה שמוכיחה את הקשר. שורה ארוכה נחתכת סביב השם */
    const quote = (f: string, row: number, name: string) => {
      const t = (src.get(f)?.[row] ?? '').trim();
      if (t.length <= 120) return t;
      const i = Math.max(0, Math.min(t.indexOf(name) - 40, t.length - 120));
      return `${i ? '…' : ''}${t.slice(i, i + 120)}${i + 120 < t.length ? '…' : ''}`;
    };
    const add = (a: number | undefined, b: number | undefined, via: string, f: string, row: number, name: string) => {
      if (a === undefined || b === undefined || a === b) return;
      const k = `${a},${b}`;
      if (seen.has(k)) return;
      seen.set(k, 1);
      edges.push([a, b, via, `${f}:${row + 1}`, quote(f, row, name)]);
    };
    for (const e of p.graph.edges)
      add(home(e.from), home(e.to), e.via, p.graph.units.get(e.from)!.file, e.row, p.graph.units.get(e.to)!.name);
    for (const [name, l] of p.graph.tables) {
      const i = nodes.length,
        votes = new Map<number, number>();
      l.forEach((e) => {
        const a = areaOf.get(p.graph.units.get(e.from)!.file)!;
        votes.set(a, (votes.get(a) ?? 0) + 1);
      });
      const ends = l.map((e) => home(e.from)).filter((x): x is number => x !== undefined);
      if (!ends.length) continue;
      nodes.push({
        id: `table::${name}`,
        n: name,
        f: '',
        t: 1,
        a: [...votes].sort((a, b) => b[1] - a[1])[0][0],
        w: 0,
        b: Math.min(...ends.map((x) => nodes[x].b)),
        m: 0,
        d: '',
        l: 0,
        k: '',
        more: 0,
        v: 0,
      });
      for (const e of l)
        e.via === 'write'
          ? add(home(e.from), i, 'write', p.graph.units.get(e.from)!.file, e.row, name)
          : add(i, home(e.from), 'read', p.graph.units.get(e.from)!.file, e.row, name);
    }
    const from = new Date(Date.now() - 7 * 864e5),
      wk = c.localDay(from),
      week = g.days.findIndex((d) => d >= wk);
    return {
      name: basename(this.root),
      title: this.title || basename(this.root),
      areas: list,
      nodes,
      edges,
      days: g.days.length ? g.days : [c.localDay()],
      week: week < 0 ? now : week,
      tours: await this.tours(nodes),
      decisions: await this.decisions(nodes),
      scenes: (await this.library?.scenes()) ?? {},
      sync: this.sync,
      prep: this.prep,
      next: this.next(),
      debt: this.debt(),
      layout: (await this.store.readCache('layout.json')) ?? {},
    };
  }
  /** מסלולים שמורים לפי מזהים. מסלול שאחת התחנות שלו נמחקה מהקוד לא מוצג */
  private async tours(nodes: { id: string }[]) {
    const at = new Map(nodes.map((n, i) => [n.id, i])),
      mine = (await this.library?.tours()) ?? [],
      all = (mine.length ? mine : await readFile(join(this.store.dir, 'tours.json'), 'utf8').then(JSON.parse, () => [])) as {
        q: string;
        s: string[];
        r?: string[];
      }[];
    return all
      .filter((t) => t.s.every((id) => at.has(id)))
      .map((t) => ({
        q: t.q,
        s: t.s.map((id) => at.get(id)!),
        ...(t.r?.every((id) => at.has(id)) ? { r: t.r.map((id) => at.get(id)!) } : {}),
      }));
  }
  /** חלק שנמחק מהקוד יורד מההחלטה, וההחלטה עצמה נשארת */
  private async decisions(nodes: { id: string }[]) {
    const at = new Set(nodes.map((n) => n.id));
    return ((await this.library?.decisions()) ?? []).map(({ question: q, ...d }) => {
      const a = parseInt(sha(d.id + q.text).slice(0, 6), 16) % (q.wrong.length + 1),
        o = [...q.wrong];
      o.splice(a, 0, q.answer);
      return {
        ...d,
        parts: (d.parts ?? []).filter((p) => at.has(p)),
        sources: d.sources ?? [],
        q: q.text,
        o,
        a,
        because: q.because,
        done: this.state.decisions?.[d.id],
      };
    });
  }
  async decide(id: string, ok: boolean) {
    await this.store.event({ type: 'decision', id, ok });
    if (!ok) return;
    this.state.decisions = { ...this.state.decisions, [id]: new Date().toISOString() };
    await this.store.save(this.state);
  }
  saveLayout = (l: unknown) => this.store.writeCache('layout.json', l);

  private unit(id: string) {
    const u = this.project.graph.units.get(id);
    if (!u?.measured) throw new Error('החלק הזה כבר לא קיים בקוד.');
    return u;
  }
  /** הכלל עצמו ב-core/level.ts. from = תשובה שהגיעה מהטלפון */
  async answer(id: string, kind: c.Kind3, ok: boolean, now = new Date(), from?: 'phone') {
    const u = this.unit(id),
      was = this.level(u),
      due = this.due(u, now),
      old = !this.state.nodes[id]?.due; // רמה מהשיטה הישנה: תשובה אחת, בלי תאריך חזרה
    const level = c.nextLevel(was, kind, ok, due, old);
    await this.store.event({ type: 'answer', id, kind, ok, level, ...(from ? { from, when: now.toISOString() } : {}) });
    if (!from) this.phoneSoon();
    if (kind === 'question' && !ok) {
      /* הרמה לא זזה, אבל הטעות נשמרת: התחנה מסומנת, והשאלה חוזרת */
      const o = this.state.nodes[id] ?? c.setLevel(this.state, u, was as c.Level, 'check', now);
      o.miss = c.missed(o.miss, now);
      await this.store.save(this.state);
      return { level: was, due: this.dueAt(u), miss: o.miss };
    }
    /* קריאה חוזרת של חלק שכבר הבנת לא משנה כלום. גם אם הקוד השתנה: קריאה לבד לא מאשרת את הקוד החדש */
    const o = this.state.nodes[id];
    if (kind === 'read' && o && (o.level >= 2 || (o.level === 1 && !c.changed(o, u))))
      return { level: was, due: this.dueAt(u), miss: o.miss };
    const r = c.setLevel(this.state, u, level, kind === 'read' ? 'self' : 'check', now);
    if (kind !== 'read') delete r.miss;
    if (level < 2) delete r.due;
    else if (level !== was || due || !r.due) r.due = c.nextDue(level, now);
    await this.store.save(this.state);
    return { level, due: r.due, miss: r.miss };
  }
  /** מתי לבדוק שוב. תא מהשיטה הישנה נשמר בלי תאריך, ולכן הבדיקה שלו היא למחרת הלימוד */
  private dueAt(u: c.Unit) {
    const r = this.state.nodes[u.id];
    return r?.due ?? (r && r.level >= 2 ? c.tomorrow(new Date(r.levelAt)) : undefined);
  }
  /** הגיע הזמן לבדוק שוב, והקוד הוא עדיין אותו קוד */
  private due(u: c.Unit, now = new Date()) {
    const r = this.state.nodes[u.id],
      at = this.dueAt(u);
    return !!at && this.level(u) >= 2 && !c.changed(r, u) && +new Date(at) <= +now;
  }
  /** "מצא את הבאג", או שאלה מהקוד כשאין בפונקציה מקום הוגן לשתול בו טעות */
  async review(id: string) {
    const u = this.unit(id),
      seed = parseInt(sha(`${u.body}${this.dueAt(u) ?? ''}`).slice(0, 8), 16),
      bug = c.plant(u, await readFile(join(this.root, u.file), 'utf8'), seed);
    if (bug) return { bug };
    /* אין מקום הוגן לטעות: שאלה על מצב אמיתי, ורק בלי הסבר שאלה על הקשרים בקוד */
    const l = this.lessons.get(this.lessonKey(u)),
      w = l?.again ?? l;
    if (w) return { q: { text: w.q, options: w.o, answer: w.a, why: w.because } };
    const q = this.question(id, seed % 5) ?? this.question(id);
    return q ? { q } : null;
  }
  async waive(id: string, on: boolean) {
    const s = new Set(this.state.waived ?? []);
    if (on) s.add(this.unit(id).id);
    else s.delete(id);
    this.state.waived = [...s];
    await this.store.save(this.state);
    await this.store.event({ type: 'waive', id, on });
  }

  /** שאלה מתוך הקוד עצמו, בלי מודל ובלי טוקנים */
  question(id: string, attempt = 0): c.Question | null {
    const u = this.unit(id);
    return (
      new c.Quizzer(
        this.project.graph,
        this.history,
        this.project.files.map((f) => f.path),
      ).pair(u, attempt)[0] ?? null
    );
  }

  private lessonKey = (u: c.Unit) => `lesson-${sha(`${LESSON_V}|${u.id}|${u.sig}|${u.body}`).slice(0, 20)}.json`;
  private lessons = new Map<string, Lesson>();
  private latest = new Map<string, Lesson>();
  private about = new Map<string, string>();
  private names = new Map<string, string>();
  private keep(name: string, l: Lesson) {
    this.lessons.set(name, l);
    const o = this.latest.get(l.id);
    if (l.id && (!o || o.at <= l.at)) this.latest.set(l.id, l);
  }
  private async loadLessons() {
    const dir = join(this.store.dir, 'cache');
    for (const f of await readdir(dir).catch(() => [] as string[]))
      if (f.startsWith('lesson-')) {
        const l = await this.store.readCache(f);
        if (l?.v === LESSON_V) this.keep(f, l);
      }
  }
  /**
   * הסברים שכתב Claude בזמן שבנה. כל הסבר רשום על גרסה מסוימת של הקובץ (blob של git),
   * וכך יודעים בדיוק אם הפונקציה השתנתה מאז, גם אם שאר הקובץ השתנה.
   */
  async importLibrary() {
    if (!this.library || this.library.state === 'none') return;
    const files = await this.library.read(this.log),
      p = this.project,
      ids = files.flatMap((f) => Object.values(f.parts).map((x) => x?.blob)),
      blobs = await this.blobs([...new Set(ids.filter((b): b is string => /^[0-9a-f]{40}$/.test(b ?? '')))]),
      then = new Map<string, c.Unit[]>();
    const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
    this.about = new Map(files.flatMap((f) => (typeof f.about === 'string' ? [[f.file, f.about.trim()] as const] : [])));
    this.names = new Map(
      files.flatMap((f) => (typeof f.name === 'string' && f.name.trim() ? [[f.file, f.name.trim()] as const] : [])),
    );
    for (const f of files) {
      const here = p.files.find((x) => x.path === f.file)?.units.filter((u) => u.measured && !isFile(u)) ?? [];
      if (!here.length) continue;
      const source = await readFile(join(this.root, f.file), 'utf8'),
        rows = source.split(/\r?\n/).map(squash);
      for (const [name, d] of Object.entries(f.parts)) {
        const u = here.find((x) => x.qname === name);
        if (!u) continue;
        try {
          const lines = (Array.isArray(d.lines) ? d.lines : []).flatMap(({ code, text }) => {
            const want = squash(String(code)),
              r = rows.findIndex((row, i) => i >= u.start.row && i <= u.end.row && want && row.includes(want));
            return r < 0 ? [] : [{ line: r + 1, text }];
          });
          const l = checkLesson({ ...d, lines }, u, p, source, parseInt(sha(u.id + u.body).slice(0, 6), 16)),
            key = `${d.blob}:${f.file}`;
          if (d.blob && blobs.has(d.blob) && !then.has(key)) then.set(key, c.extract(f.file, blobs.get(d.blob)!).units);
          const old = then.get(key)?.find((x) => x.qname === name),
            fresh = old ? old.body === u.body && old.sig === u.sig : lines.length === d.lines.length;
          if (fresh) this.keep(this.lessonKey(u), l);
          else if (!this.latest.has(u.id)) this.latest.set(u.id, { ...l, lines: {}, at: '' });
        } catch (e) {
          this.log(`הסבר לא תקין, ${f.file} ${name}: ${(e as Error).message}`);
        }
      }
    }
  }
  async connectLibrary() {
    if (!this.library) throw new Error('לא נמצא ריפו של הסברים לפרויקט הזה.');
    await this.library.connect();
    this.sync.library = this.library.state;
    if (await this.configure()) await this.refresh(true);
    await this.importLibrary();
    this.notify('code');
  }
  private ready = (u: c.Unit) => this.lessons.has(this.lessonKey(u));
  /** הקוד השתנה מאז שההסבר נכתב? ההסבר הישן נשאר לקריאה, בלי השורות ובלי השאלה */
  private forScreen(u: c.Unit) {
    const now = this.lessons.get(this.lessonKey(u)),
      l = now ?? this.latest.get(u.id);
    if (!l) return;
    return {
      t: l.title,
      idea: l.idea,
      ex: l.ex,
      why: l.why,
      whyKnown: l.whyKnown,
      alt: l.alt,
      ...(now
        ? {
            q: l.q,
            o: l.o,
            a: l.a,
            because: l.because,
            again: l.again,
            lines: Object.fromEntries(Object.entries(l.lines).map(([k, t]) => [+k - u.start.row - 1, t])),
          }
        : { old: true, lines: {} }),
    };
  }

  ready4screen() {
    return Object.fromEntries(
      c
        .unitsOf(this.project)
        .map((u) => [u.id, this.forScreen(u)])
        .filter((x) => x[1]),
    );
  }
  prep: Prep = { link: 'missing', auto: false, busy: [], done: 0, calls: 0, limit: 20, error: '' };
  private working: Promise<unknown> = Promise.resolve();
  async checkClaude() {
    const was = this.prep.link;
    this.prep.link = await claudeLink();
    this.prep.calls = await this.store.callsToday();
    this.prep.limit = this.config.dailyCalls;
    if (was !== this.prep.link && !this.closed) {
      this.notify('status');
      if (this.prep.link === 'ok') this.ahead();
    }
    return this.prep.link;
  }

  /** בקשה אחת לכמה חלקים מאותו קובץ. כל הסבר נבדק לבד, ומה שלא תקין לא נשמר */
  private explain(us: c.Unit[]): Promise<string[]> {
    const run = async () => {
      us = us.filter((u) => !this.ready(u) && this.project.graph.units.get(u.id)?.body === u.body);
      if (!us.length || this.closed) return [];
      if ((this.prep.calls = await this.store.callsToday()) >= this.config.dailyCalls)
        throw new Error(`הגעת ל-${this.config.dailyCalls} הבקשות של היום. ממשיכים מחר.`);
      this.prep.busy = us.map((u) => u.id);
      this.prep.error = '';
      this.notify('status');
      try {
        const jobs = [];
        for (const u of us)
          jobs.push({
            u,
            source: await readFile(join(this.root, u.file), 'utf8'),
            commits: await c.whyOf(this.root, u.file, u.start.row, u.end.row, this.history),
          });
        const p = this.project,
          q = lessonRequest(jobs, p);
        await this.store.event({ type: 'call', for: 'lesson', ids: us.map((u) => u.id) });
        this.prep.calls++;
        const r = await askClaude(q.prompt, q.schema, {
          model: this.config.model,
          maxUsd: 0.2 + 0.15 * us.length,
          timeoutMs: 120_000 + 45_000 * us.length,
        });
        await this.store.event({ type: 'reply', ms: r.ms, cost: r.cost });
        const items = new Map(((r.data as any)?.items ?? []).map((x: any) => [x?.id, x])),
          bad: string[] = [];
        for (const { u, source } of jobs)
          try {
            await this.save(u, checkLesson(items.get(u.id), u, p, source, parseInt(sha(u.id + u.body).slice(0, 6), 16)));
          } catch (e) {
            bad.push(u.id);
            this.log(`${u.id}: ${(e as Error).message}`);
          }
        if (bad.length < us.length) this.prep.done += us.length - bad.length;
        return bad;
      } finally {
        this.prep.busy = [];
        if (!this.closed) this.notify('lessons');
      }
    };
    const r = this.working.then(run, run);
    this.working = r.catch(() => {});
    return r;
  }
  async save(u: c.Unit, l: Lesson) {
    const k = this.lessonKey(u);
    await this.store.writeCache(k, l);
    this.keep(k, l);
  }
  async lesson(id: string) {
    const u = this.unit(id);
    if (!this.ready(u)) {
      if (this.prep.link !== 'ok' && (await this.checkClaude()) !== 'ok')
        throw new Error(
          this.prep.link === 'missing'
            ? 'Claude Code לא מותקן במחשב. אפשר לחבר אותו מלמטה.'
            : 'Claude Code לא מחובר לחשבון. אפשר לחבר אותו מלמטה.',
        );
      if ((await this.explain([u])).length) throw new Error('ההסבר לא עבר את הבדיקה. אפשר לנסות שוב.');
    }
    return this.forScreen(u);
  }

  /** מה ללמוד עכשיו: קודם מה שנבנה או השתנה, ואחר כך החלקים החשובים ביותר שעוד לא הבנת */
  private importance = (u: c.Unit) =>
    (this.project.weights.get(u.id) ?? 0) * (1 + Math.log2(1 + (this.project.graph.usedBy.get(u.id)?.size ?? 0)));
  /** ה-commit האחרון ששינה את הפונקציה. שינוי שעוד אין לו commit הוא "עכשיו" */
  private touched(u: c.Unit) {
    const g = this.growth!,
      l = g.last[u.id];
    return !l || l[0] !== u.body ? g.days.length : l[1];
  }
  private since(days: number) {
    const g = this.growth!,
      from = c.localDay(new Date(Date.now() - days * 864e5)),
      i = g.days.findIndex((d) => d >= from);
    return i < 0 ? g.days.length : i;
  }
  private unpaid() {
    const no = new Set(this.state.waived ?? []);
    return c.unitsOf(this.project).filter((u) => !isFile(u) && !no.has(u.id) && this.level(u) < 2);
  }
  /** לחוב יש ריבית: קוד שמשתנה הרבה יעלה לך שוב ושוב עד שתבין אותו */
  private interest = (u: c.Unit) => this.importance(u) * (1 + Math.log2(1 + (this.growth!.turns[u.id] ?? 1)));
  private order(): c.Unit[] {
    const since = this.since(2),
      q = this.unpaid(),
      t = (u: c.Unit) => this.touched(u),
      w = this.interest;
    const fresh = q.filter((u) => t(u) >= since).sort((a, b) => t(b) - t(a) || w(b) - w(a)),
      rest = q.filter((u) => t(u) < since).sort((a, b) => w(b) - w(a));
    return [...fresh, ...rest];
  }
  next() {
    const all = this.order(),
      fresh = new Set(this.sync.last?.ids ?? []),
      ready = all.filter((u) => this.ready(u)),
      news = ready.filter((u) => fresh.has(u.id)),
      again = c.unitsOf(this.project).filter((u) => this.due(u));
    // קודם חזרה קצרה, ואחר כך חומר חדש. ביחד לא יותר מחמישה
    const back = again.sort((a, b) => this.importance(b) - this.importance(a)).slice(0, 3),
      pick = [...back, ...(news.length ? news : ready).slice(0, 5 - back.length)];
    return {
      q: news.length ? 'מה נבנה עכשיו' : 'מה ללמוד עכשיו',
      ids: pick.map((u) => u.id),
      review: back.map((u) => u.id),
      waiting: all.length - ready.length,
    };
  }
  /** החוב: כמה נבנה השבוע, כמה ממנו הבנת, ומה הכי יקר להשאיר פתוח */
  debt() {
    const week = this.since(7),
      from = Date.now() - 7 * 864e5,
      no = new Set(this.state.waived ?? []),
      fns = c.unitsOf(this.project).filter((u) => !isFile(u)),
      built = this.growth!.days.length ? fns.filter((u) => this.touched(u) >= week && !no.has(u.id)) : [];
    return {
      built: built.length,
      paid: built.filter((u) => this.level(u) >= 2).length,
      learned: fns.filter((u) => this.level(u) >= 2 && +new Date(this.state.nodes[u.id].levelAt) >= from).length,
      today: fns.filter((u) => this.level(u) >= 2 && c.localDay(new Date(this.state.nodes[u.id].levelAt)) === c.localDay())
        .length,
      waived: fns.filter((u) => no.has(u.id)).length,
      top: this.unpaid()
        .sort((a, b) => this.interest(b) - this.interest(a))
        .slice(0, 15)
        .map((u) => ({
          id: u.id,
          turns: this.growth!.turns[u.id] ?? 0,
          users: this.project.graph.usedBy.get(u.id)?.size ?? 0,
          fresh: this.touched(u) >= week,
        })),
    };
  }
  async setAuto(on: boolean) {
    this.prep.auto = on;
    await this.store.writeCache('prep.json', { auto: on });
    this.notify('status');
    if (on) this.ahead();
  }

  /** מכינים רק קצת מראש. הסבר לקוד שעוד ישתנה, או שלא תגיע אליו השבוע, הוא מכסה מבוזבזת */
  private ahead() {
    if (!this.prep.auto || this.prep.link !== 'ok' || this.closed || this.prep.busy.length) return;
    const all = this.order(),
      have = all.filter((u) => this.ready(u)).length,
      touched = new Set(this.sync.last?.ids ?? []),
      todo = all.filter((u) => !this.ready(u)),
      hot = todo.filter((u) => touched.has(u.id));
    const first = hot[0] ?? (have < AHEAD ? todo[0] : undefined);
    if (!first || this.prep.calls >= this.config.dailyCalls) return;
    const pool = hot.length ? hot : todo.slice(0, 40),
      batch: c.Unit[] = [];
    let size = 0;
    for (const u of [first, ...pool.filter((x) => x.file === first.file && x !== first)]) {
      if (batch.length === BATCH || (batch.length && size + u.tokens > 2600)) break;
      batch.push(u);
      size += u.tokens;
    }
    void this.explain(batch)
      .then((bad) => {
        if (bad.length === batch.length) throw new Error('ההסברים לא עברו את הבדיקה.');
        this.ahead();
      })
      .catch((e) => {
        this.prep.error = e.message;
        this.log(`הכנה: ${e.message}`);
        if (!this.closed) this.notify('status');
      });
  }

  /** מאזין לקבצים. כל שינוי מחכה לרגע שקט, ואז נסרק רק מה שהשתנה */
  /** בזמן בנייה הקוד משתנה שוב ושוב. מחכים לדקה וחצי של שקט לפני שמבקשים הסבר */
  private quiet?: NodeJS.Timeout;
  private calm() {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => this.ahead(), 90_000);
  }
  start() {
    void this.checkClaude().then(() => this.ahead());
    let t: NodeJS.Timeout | undefined;
    const soon = (ms: number) => {
      clearTimeout(t);
      t = setTimeout(
        () =>
          this.refresh().then(
            (ch) => {
              if (ch && !this.closed) this.notify('code');
            },
            (e) => this.log(`סריקה נכשלה: ${e.message}`),
          ),
        ms,
      );
    };
    try {
      this.watcher = watch(this.root, { recursive: true }, (_, f) => {
        const p = String(f ?? '').replaceAll('\\', '/');
        if (/(^|\/)(node_modules|\.between-the-lines|\.next|dist|__pycache__|\.venv)(\/|$)/.test(p)) return;
        if (p.startsWith('.git/') && !/^\.git\/(HEAD|refs\/heads\/.*|packed-refs)$/.test(p)) return;
        soon(400);
      });
      this.watcher.on('error', (e) => {
        this.sync.watching = false;
        this.log(`ההאזנה לקבצים נעצרה: ${e.message}`);
        this.notify('status');
      });
      this.sync.watching = true;
    } catch (e) {
      this.log(`אי אפשר להאזין לקבצים: ${(e as Error).message}`);
    }
    this.timers.push(setInterval(() => soon(0), 60_000)); // רשת ביטחון, אם מערכת ההפעלה פספסה אירוע
    const far = () =>
      this.checkRemote().then((ch) => {
        if (ch && !this.closed) this.notify('status');
      });
    void far();
    this.timers.push(setInterval(far, 300_000));
  }
  /** עוצר מיד. מה שמוחזר מסתיים כשגם git סיים, ורק אז Windows מרשה למחוק או להזיז את התיקייה */
  async stop() {
    this.closed = true;
    clearTimeout(this.quiet);
    clearTimeout(this.phoneTimer);
    this.watcher?.close();
    this.timers.forEach(clearInterval);
    await this.busy;
    await this.catching;
    await this.phoning;
  }

  private phoneTimer?: NodeJS.Timeout;
  private phoning: Promise<void> = Promise.resolve();
  /** האם כבר בחרו כאן אם הטלפון דולק או כבוי */
  phoneChosen = async () => typeof (await this.store.readCache('phone.json'))?.on === 'boolean';
  async setPhone(on: boolean) {
    await this.store.writeCache('phone.json', { ...(await this.store.readCache('phone.json')), on });
    this.sync.phone = { on, at: '', error: '' };
    this.notify('status');
    await this.syncPhone();
  }
  /** ענית במחשב? הטלפון יידע בעוד חצי דקה, ולא אחרי כל לחיצה */
  private phoneSoon() {
    if (!this.sync.phone.on || this.closed) return;
    clearTimeout(this.phoneTimer);
    this.phoneTimer = setTimeout(() => void this.syncPhone(), 30_000);
  }
  syncPhone(): Promise<void> {
    return (this.phoning = this.phoning.then(() => this.phoneRound()));
  }
  /** קודם קולטים תשובות מהטלפון, ורק אז כותבים לו מצב חדש. אחרת המצב היה מוחק לו תשובה שעוד לא נספרה */
  private async phoneRound() {
    const lib = this.library;
    if (!this.sync.phone.on || !lib || lib.state === 'none' || this.closed) return;
    try {
      const memo = (await this.store.readCache('phone.json')) ?? {},
        seen: string[] = Array.isArray(memo.seen) ? memo.seen : [],
        { tip, text } = await lib.phoneRead();
      let took = 0;
      for (const x of parseAnswers(text)) {
        if (seen.includes(x.e)) continue;
        const u = this.project.graph.units.get(x.id);
        /* הקוד השתנה מאז שהטלפון ראה אותו? התשובה הייתה על משהו אחר, ולא נספרת */
        if (u?.measured && x.b === mark(u)) {
          await this.answer(x.id, x.kind, x.ok, new Date(Math.min(+new Date(x.t), Date.now())), 'phone');
          took++;
        }
        seen.push(x.e);
        await this.store.writeCache('phone.json', { ...memo, on: true, seen });
      }
      const keep = seen.slice(-400),
        body = { ...(await this.brain()), seen: keep },
        hash = sha(JSON.stringify(body));
      if (hash !== memo.hash || !tip) await lib.phoneWrite(tip, text, JSON.stringify({ ...body, at: new Date().toISOString() }));
      if (!this.sync.phone.on) return;
      await this.store.writeCache('phone.json', { on: true, seen: keep, hash });
      this.sync.phone = { on: true, at: new Date().toISOString(), error: '' };
      if (took && !this.closed) this.notify('code');
    } catch (e) {
      this.sync.phone = { ...this.sync.phone, error: 'הסנכרון נכשל. ננסה שוב בעוד 5 דקות' };
      this.log(`טלפון: ${(e as Error).message}`);
    }
    if (!this.closed) this.notify('status');
  }
  /** כל מה שהטלפון צריך: המוח, ההסברים והמסלולים. הקוד עצמו לא נשלח, רק השורות המוסברות וקטע קצר לחידון */
  private async brain() {
    const s = await this.snapshot(),
      layout = s.layout as Record<string, number[]>,
      tours = (await this.library!.tours()) as { q: string; p?: string[] }[];
    /* מתי החלק השתנה, רק אם זה היה לאחרונה. הטלפון מחשב בעצמו מה זה "השבוע" */
    const since = c.localDay(new Date(Date.now() - 14 * 864e5)),
      fresh = (n: any) =>
        !n.t && s.days[n.m] >= since && s.days.length > 1 ? { c: s.days[n.m], ...(n.b === n.m ? { nw: 1 } : {}) } : {};
    const parts = await Promise.all(
      s.nodes.map(async (n: any) => {
        const pos = layout[n.id]?.map((v) => +v.toFixed(3)),
          base = {
            id: n.id,
            a: n.a,
            w: n.w,
            v: n.v,
            ...(n.due ? { due: n.due } : {}),
            ...(n.miss ? { miss: n.miss } : {}),
            ...(n.no ? { no: 1 } : {}),
            /* רמה מהשיטה הישנה, בלי תאריך. בלי הסימן הזה הטלפון היה נותן רמה גבוהה מדי */
            ...(this.state.nodes[n.id]?.level >= 2 && !this.state.nodes[n.id].due ? { old: 1 } : {}),
            ...(n.t ? { table: 1 } : {}),
            ...(n.h ? { h: n.h } : {}),
            ...fresh(n),
            ...(pos ? { p: pos } : {}),
          },
          x = n.x;
        if (!x || x.old) return base;
        const code = String(n.k).split('\n');
        return {
          ...base,
          b: mark(this.project.graph.units.get(n.id)!),
          x: {
            ...{ t: x.t, idea: x.idea, ex: x.ex, why: x.why, whyKnown: x.whyKnown, alt: x.alt },
            ...{ q: x.q, o: x.o, a: x.a, because: x.because, again: x.again },
            lines: Object.entries(x.lines ?? {})
              .map(([i, t]) => [code[+i]?.trim() ?? '', t])
              .filter(([k]) => k),
            r: shortReview(await this.review(n.id).catch(() => null)),
          },
        };
      }),
    );
    return {
      v: 1,
      project: s.name,
      title: s.title,
      code: { repo: await this.github(), head: this.head },
      lib: await this.library!.head(),
      areas: s.areas.map((a: any) => ({ name: a.name, color: a.color, text: a.text })),
      parts,
      decisions: s.decisions.map((d: any) => ({
        id: d.id,
        t: d.title,
        idea: d.answer,
        why: d.why,
        known: d.why_known,
        price: d.price,
        alt: d.alternative,
        parts: d.parts,
      })),
      edges: s.edges.map((e: any) => [e[0], e[1]]),
      routes: s.tours.map((t) => ({ q: t.q, s: t.s, r: t.r, p: tours.find((y) => y.q === t.q)?.p ?? [] })),
    };
  }
  private async github() {
    const url = (await git(this.root, 'remote', 'get-url', 'origin').catch(() => '')).trim();
    return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url)?.[1] ?? '';
  }

  /** git fetch לא נוגע בקבצים של המשתמש. רק ככה יודעים שסוכן בענן דחף קוד */
  async checkRemote(): Promise<boolean> {
    const was = `${this.sync.remote}${this.sync.behind}${this.sync.library}`;
    if (!(await git(this.root, 'remote').catch(() => '')).trim()) this.sync.remote = 'none';
    else
      try {
        await git(this.root, 'fetch', '--quiet');
        this.sync.behind = +(await git(this.root, 'rev-list', '--count', 'HEAD..@{u}')).trim();
        this.sync.remote = 'ok';
      } catch (e) {
        this.sync.remote = 'error';
        this.log(`GitHub: ${(e as Error).message}`);
      }
    if (
      this.ownCopy &&
      this.sync.behind &&
      !(await git(this.root, 'status', '--porcelain', '--untracked-files=no').catch(() => 'x')).trim()
    )
      await this.pull().then(
        () => this.notify('code'),
        (e) => this.log(`משיכה אוטומטית: ${e.message}`),
      );
    if (this.library && this.library.state !== 'none') {
      const news = await this.library.pull().catch((e) => (this.log(`הסברים: ${e.message}`), false));
      this.sync.library = this.library.state;
      if (news) {
        if (await this.configure()) await this.refresh(true);
        await this.importLibrary();
        if (!this.closed) this.notify('code');
      }
    }
    await this.syncPhone();
    return was !== `${this.sync.remote}${this.sync.behind}${this.sync.library}`;
  }
  /** רק התקדמות ישרה. אם יש שינויים מקומיים שמתנגשים, git עוצר ושום דבר לא נדרס */
  async pull() {
    try {
      await git(this.root, 'merge', '--ff-only', '@{u}');
    } catch {
      throw new Error('יש אצלך שינויים שמתנגשים עם מה שב-GitHub. צריך למשוך את העדכונים ידנית.');
    }
    this.sync.behind = 0;
    await this.refresh();
    await this.importLibrary(); // קוד חדש, וההסברים שכבר הגיעו אליו
  }
}
export { initParsers } from '../core/parse';
export { checkLesson } from './lesson';
export { Library } from './library';
