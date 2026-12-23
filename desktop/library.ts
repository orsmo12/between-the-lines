import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** הסבר כפי ש-Claude הבונה כתב אותו. השורות מזוהות לפי הקוד עצמו, כי מספרי שורות זזים */
export interface Part {
  blob?: string;
  title: string;
  idea: string;
  example?: string;
  why: string;
  why_known: boolean;
  alternative: string;
  lines: { code: string; text: string }[];
  question: { text: string; answer: string; wrong: string[]; because: string };
}
export interface SourceFile {
  file: string;
  /** שם קצר בשפה פשוטה, עד 5 מילים */
  name?: string;
  /** משפט על הקובץ כולו */
  about?: string;
  parts: Record<string, Part>;
}
/** החלטה גדולה בפרויקט, עם ציטוט שמוכיח אותה. why_known=false: הסיבה שוחזרה מההיסטוריה ולא נכתבה במפורש */
export interface Decision {
  id: string;
  title: string;
  answer: string;
  why: string;
  why_known: boolean;
  price: string;
  alternative: string;
  parts: string[];
  sources: { file?: string; commit?: string; quote: string }[];
  question: { text: string; answer: string; wrong: string[]; because: string };
}
export type LibraryState = 'none' | 'ok' | 'error';

/** ריפו פרטי אחד עם ההסברים של כל הפרויקטים: תיקייה לכל פרויקט, וקובץ לכל קובץ קוד */
export class Library {
  state: LibraryState = 'none';
  constructor(
    readonly dir: string,
    readonly url: string,
    readonly project: string,
  ) {
    if (existsSync(join(dir, '.git'))) this.state = 'ok';
  }
  private git(quiet: boolean, cwd: string | undefined, ...rest: (string | Record<string, string>)[]) {
    const args = rest.filter((x): x is string => typeof x === 'string'),
      more = rest.find((x): x is Record<string, string> => typeof x === 'object');
    const env = { ...process.env, ...more, GIT_TERMINAL_PROMPT: '0', ...(quiet ? { GCM_INTERACTIVE: 'never' } : {}) };
    return new Promise<string>((ok, no) =>
      execFile(
        'git',
        args,
        { cwd, env, windowsHide: true, maxBuffer: 64 << 20, timeout: quiet ? 60_000 : 300_000 },
        (e, out, err) => (e ? no(new Error(String(err || e.message).trim())) : ok(out.trim())),
      ),
    );
  }
  /** הפעם היחידה שבה נפתח חלון התחברות. ההתחברות היא של git ו-GitHub, והתוכנה לא רואה אותה */
  async connect() {
    if (this.state === 'none') await this.git(false, undefined, 'clone', '--quiet', this.url, this.dir);
    else await this.git(false, this.dir, 'pull', '--ff-only', '--quiet');
    this.state = 'ok';
  }
  /** מחזיר true אם הגיעו הסברים חדשים */
  async pull(): Promise<boolean> {
    if (this.state === 'none') return false;
    const head = () => this.git(true, this.dir, 'rev-parse', 'HEAD').catch(() => ''),
      was = await head();
    try {
      await this.git(true, this.dir, 'pull', '--ff-only', '--quiet');
      this.state = 'ok';
    } catch (e) {
      this.state = 'error';
      throw e;
    }
    return (await head()) !== was;
  }
  head = () => this.git(true, this.dir, 'rev-parse', 'HEAD').catch(() => '');
  /* הטלפון והמחשב נפגשים בענף נפרד, phone. main נשאר רק להסברים, ומי שכותב שם לא מתנגש איתם */
  private file = (n: string) => `${this.project}/${n}`;
  async phoneRead(): Promise<{ tip: string; text: string }> {
    const has = await this.git(true, this.dir, 'ls-remote', '--heads', 'origin', 'phone');
    if (!has) return { tip: '', text: '' };
    await this.git(true, this.dir, 'fetch', '--quiet', 'origin', '+refs/heads/phone:refs/remotes/origin/phone');
    const tip = await this.git(true, this.dir, 'rev-parse', 'refs/remotes/origin/phone'),
      text = await this.git(true, this.dir, 'show', `${tip}:${this.file('answers.jsonl')}`).catch(() => '');
    return { tip, text };
  }
  /** commit אחד בלי היסטוריה, שמחליף את הקודם. אם הטלפון כתב בינתיים, git מסרב ומנסים שוב בסיבוב הבא */
  async phoneWrite(tip: string, answers: string, brain: string) {
    const tmp = await mkdtemp(join(tmpdir(), 'btl-')),
      env = { GIT_INDEX_FILE: join(tmp, 'index') };
    try {
      if (tip) await this.git(true, this.dir, 'read-tree', tip, env);
      for (const [n, body] of [
        ['brain.json', brain],
        ['answers.jsonl', answers && answers + '\n'],
      ]) {
        const f = join(tmp, n);
        await writeFile(f, body);
        const blob = await this.git(true, this.dir, 'hash-object', '-w', '--no-filters', f);
        await this.git(true, this.dir, 'update-index', '--add', '--cacheinfo', `100644,${blob},${this.file(n)}`, env);
      }
      const tree = await this.git(true, this.dir, 'write-tree', env),
        [name, mail] = (await this.git(true, this.dir, 'log', '-1', '--format=%an%n%ae')).split('\n'),
        made = await this.git(true, this.dir, 'commit-tree', tree, '-m', 'Phone sync', {
          GIT_AUTHOR_NAME: name,
          GIT_AUTHOR_EMAIL: mail,
          GIT_COMMITTER_NAME: name,
          GIT_COMMITTER_EMAIL: mail,
        });
      await this.git(
        true,
        this.dir,
        'push',
        '--quiet',
        `--force-with-lease=refs/heads/phone:${tip}`,
        'origin',
        `${made}:refs/heads/phone`,
      );
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
  async read(log: (m: string) => void): Promise<SourceFile[]> {
    const root = join(this.dir, this.project, 'parts'),
      out: SourceFile[] = [];
    for (const f of await readdir(root, { recursive: true }).catch(() => [] as string[])) {
      if (!f.endsWith('.json')) continue;
      try {
        const d = JSON.parse(await readFile(join(root, f), 'utf8'));
        if (typeof d?.file === 'string' && d.parts && typeof d.parts === 'object') out.push(d);
      } catch (e) {
        log(`הסברים, ${f}: ${(e as Error).message}`);
      }
    }
    return out;
  }
  /** השם בעברית וההגדרות של הפרויקט. כך פרויקט חדש לא צריך גרסה חדשה של התוכנה */
  async about(): Promise<{ title?: string; config?: Record<string, unknown> }> {
    const d = await readFile(join(this.dir, this.project, 'project.json'), 'utf8')
      .then(JSON.parse)
      .catch(() => null);
    return d && typeof d === 'object' ? d : {};
  }
  /** כל הפרויקטים שיש עליהם הסברים במאגר הזה */
  static async projects(dir: string): Promise<{ name: string; title: string; repo: string }[]> {
    const out = [];
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!/^[\w][\w.-]*$/.test(name)) continue;
      const d = await readFile(join(dir, name, 'project.json'), 'utf8')
        .then(JSON.parse)
        .catch(() => null);
      if (d && typeof d.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(d.repo))
        out.push({ name, title: String(d.title ?? name), repo: d.repo });
    }
    return out;
  }
  async decisions(): Promise<Decision[]> {
    const d = await readFile(join(this.dir, this.project, 'decisions.json'), 'utf8').then(JSON.parse, () => []);
    return (Array.isArray(d) ? d : []).filter((x) => x?.id && x.title && x.answer && x.question?.wrong?.length >= 2);
  }
  /** סיפורים בצעדים לפי מזהה של חלק. אין קובץ? אין סיפורים, וההסברים עובדים כרגיל */
  async scenes(): Promise<Record<string, unknown>> {
    return readFile(join(this.dir, this.project, 'scenes.json'), 'utf8').then(JSON.parse, () => ({}));
  }
  async tours(): Promise<unknown[]> {
    const t = await readFile(join(this.dir, this.project, 'tours.json'), 'utf8').then(JSON.parse, () => []);
    return Array.isArray(t) ? t : [];
  }
}
