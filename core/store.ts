import { appendFile, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FPV } from './parse';
import type { LearnState, Level, NodeRecord, Unit } from './types';

export const DIR = '.between-the-lines';
export const emptyState = (): LearnState => ({ schema: 1, fpv: FPV, nodes: {}, gone: {} });
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';

export class Store {
  readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    root: string,
    private backupDir?: string,
  ) {
    this.dir = join(root, DIR);
  }

  async init(configText: string) {
    await mkdir(join(this.dir, 'notes'), { recursive: true });
    await mkdir(join(this.dir, 'cache'), { recursive: true });
    await writeFile(join(this.dir, '.gitignore'), '*\n');
    await writeFile(join(this.dir, 'config.json'), configText, { flag: 'wx' }).catch((e) => {
      if (e.code !== 'EEXIST') throw e;
    });
  }
  readConfig = () =>
    readFile(join(this.dir, 'config.json'), 'utf8').catch((e) => {
      if (missing(e)) return undefined;
      throw e;
    });

  /** קובץ פגום זורק שגיאה. אף פעם לא מתחילים מאפס מעליו */
  async load(): Promise<LearnState> {
    let t: string;
    try {
      t = await readFile(join(this.dir, 'learntree.json'), 'utf8');
    } catch (e) {
      if (missing(e)) return emptyState();
      throw e;
    }
    const s = JSON.parse(t);
    if (s.schema !== 1 || typeof s.nodes !== 'object' || !s.nodes || typeof s.gone !== 'object' || !s.gone)
      throw new Error('learntree.json: מבנה לא מוכר');
    return s;
  }
  save(s: LearnState): Promise<void> {
    const text = JSON.stringify(s, null, 2) + '\n';
    const run = async () => {
      const p = join(this.dir, 'learntree.json');
      await writeFile(p + '.tmp', text);
      await rename(p + '.tmp', p);
      if (this.backupDir) {
        await mkdir(this.backupDir, { recursive: true });
        await copyFile(p, join(this.backupDir, `learntree-${text.length ? localDay() : ''}.json`));
        for (const f of (await this.backups()).slice(7)) await rm(join(this.backupDir, f));
      }
    };
    const r = this.queue.then(run, run);
    this.queue = r.catch(() => {});
    return r;
  }
  /** מהחדש לישן */
  backups = async () =>
    this.backupDir
      ? (await readdir(this.backupDir).catch(() => [] as string[]))
          .filter((f) => /^learntree-.*\.json$/.test(f))
          .sort()
          .reverse()
      : [];
  async restore(name: string) {
    const p = join(this.dir, 'learntree.json');
    await copyFile(p, `${p}.broken-${Date.now()}`).catch(() => {});
    await copyFile(join(this.backupDir!, name), p);
  }
  event = (e: Record<string, unknown>) =>
    appendFile(join(this.dir, 'events.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...e }) + '\n');

  /** כמה פעמים קראנו ל-Claude היום. נספר לפני הקריאה, כך שגם כישלון נספר */
  async callsToday(): Promise<number> {
    const t = await readFile(join(this.dir, 'events.jsonl'), 'utf8').catch(() => ''),
      today = localDay();
    return t
      .split('\n')
      .filter((l) => l.includes('"type":"call"'))
      .filter((l) => {
        try {
          return localDay(new Date(JSON.parse(l).t)) === today;
        } catch {
          return false;
        }
      }).length;
  }
  readCache = async (name: string): Promise<any> => {
    try {
      return JSON.parse(await readFile(join(this.dir, 'cache', name), 'utf8'));
    } catch {
      return undefined;
    }
  };
  async writeCache(name: string, v: unknown) {
    await mkdir(join(this.dir, 'cache'), { recursive: true });
    const p = join(this.dir, 'cache', name);
    await writeFile(p + '.tmp', JSON.stringify(v));
    await rename(p + '.tmp', p);
  }

  noteName = (u: Unit) => `${u.file.replace(/[\\/]/g, '.')}${u.qname ? '.' + u.qname.replace(/[^\w.$-]/g, '_') : ''}`;
  async note(u: Unit, links: Unit[], section: string, text: string): Promise<string> {
    const rel = `notes/${this.noteName(u)}.md`,
      p = join(this.dir, rel);
    const head = `# ${u.qname || u.file}\n\n\`${u.id}\`\n\n${links.length ? 'קשור: ' + links.map((l) => `[[${this.noteName(l)}]]`).join(' · ') + '\n' : ''}`;
    await writeFile(p, head, { flag: 'wx' }).catch((e) => {
      if (e.code !== 'EEXIST') throw e;
    });
    await appendFile(p, `\n## ${section} (${localDay()})\n${text.trim()}\n`);
    return rel;
  }
}
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** "מחר" מתחיל ב-04:00, כדי שלילה מאוחר לא ייחשב יום חדש */
export const tomorrow = (now = new Date()) => {
  const d = new Date(now);
  if (d.getHours() >= 4) d.setDate(d.getDate() + 1);
  d.setHours(4, 0, 0, 0);
  return d.toISOString();
};

export const changed = (r: NodeRecord, u: Unit) => r.body !== u.body || r.sig !== u.sig;

export function setLevel(s: LearnState, u: Unit, level: Level, via: NodeRecord['via'], now = new Date()): NodeRecord {
  const t = now.toISOString(),
    old = s.nodes[u.id];
  return (s.nodes[u.id] = {
    ...old,
    level,
    via,
    sig: u.sig,
    body: u.body,
    firstSeen: old?.firstSeen ?? t,
    levelAt: t,
    retryAfter: null,
    attempts: old?.attempts ?? 0,
  });
}

/** מתאים את מה שנלמד לקוד הנוכחי. הרמה אף פעם לא יורדת כאן */
export function reconcile(
  s: LearnState,
  units: Map<string, Unit>,
): { moved: [string, string][]; gone: string[]; back: string[]; dirty: boolean } {
  const res = { moved: [] as [string, string][], gone: [] as string[], back: [] as string[], dirty: false };
  if (s.fpv !== FPV) {
    // הנרמול השתנה, לא הקוד
    for (const [id, r] of Object.entries(s.nodes)) {
      const u = units.get(id);
      if (u) {
        r.sig = u.sig;
        r.body = u.body;
      }
    }
    s.fpv = FPV;
    res.dirty = true;
  }
  const measured = (id: string) => units.get(id)?.measured;
  for (const id of Object.keys(s.gone))
    if (measured(id) && !s.nodes[id]) {
      s.nodes[id] = s.gone[id];
      delete s.gone[id];
      res.back.push(id);
    }
  const lost = Object.keys(s.nodes).filter((id) => !measured(id));
  if (lost.length) {
    const free = new Map<string, Unit[]>();
    for (const u of units.values()) if (u.measured && !s.nodes[u.id]) free.set(u.body, [...(free.get(u.body) ?? []), u]);
    for (const id of lost) {
      const r = s.nodes[id],
        c = free.get(r.body) ?? [];
      delete s.nodes[id];
      if (c.length === 1) {
        s.nodes[c[0].id] = { ...r, sig: c[0].sig };
        free.delete(r.body);
        res.moved.push([id, c[0].id]);
      } // רק כשאין ספק
      else {
        s.gone[id] = r;
        res.gone.push(id);
      }
    }
  }
  res.dirty ||= !!(res.moved.length || res.gone.length || res.back.length);
  return res;
}
