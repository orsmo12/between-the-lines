import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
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
  private git(quiet: boolean, cwd: string | undefined, ...args: string[]) {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(quiet ? { GCM_INTERACTIVE: 'never' } : {}) };
    return new Promise<string>((ok, no) =>
      execFile('git', args, { cwd, env, windowsHide: true, timeout: quiet ? 60_000 : 300_000 }, (e, out, err) =>
        e ? no(new Error(String(err || e.message).trim())) : ok(out.trim()),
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
  async decisions(): Promise<Decision[]> {
    const d = await readFile(join(this.dir, this.project, 'decisions.json'), 'utf8').then(JSON.parse, () => []);
    return (Array.isArray(d) ? d : []).filter((x) => x?.id && x.title && x.answer && x.question?.wrong?.length >= 2);
  }
  async tours(): Promise<unknown[]> {
    const t = await readFile(join(this.dir, this.project, 'tours.json'), 'utf8').then(JSON.parse, () => []);
    return Array.isArray(t) ? t : [];
  }
}
