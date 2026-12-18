import { spawn } from 'cross-spawn';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** ב-Windows עוצרים את כל העץ, אחרת claude ממשיך לרוץ מאחורי claude.cmd */
const stop = (pid: number | undefined, kill: () => void) =>
  process.platform === 'win32' && pid ? void execFile('taskkill', ['/pid', String(pid), '/t', '/f'], () => {}) : kill();

/** עם --output-format json גם השגיאה מגיעה כ-JSON, והטקסט הקריא נמצא ב-result */
const reason = (so: string, se: string) => {
  try {
    const r = JSON.parse(so);
    if (typeof r.result === 'string' && r.result) return r.result.slice(0, 300);
    if (r.subtype) return String(r.subtype);
  } catch {
    /* לא JSON */
  }
  return (se || so).trim().slice(0, 300) || 'בלי הודעה';
};

/** המנוי בלבד: מפתח API שנשאר בסביבה היה מחייב כסף בלי לשאול */
const env = () => {
  const { ANTHROPIC_API_KEY: _, ...e } = process.env;
  return { ...e, BTL_INTERNAL: '1' };
};
export type Link = 'missing' | 'out' | 'ok';
/** האם הפקודה claude קיימת ומחוברת. שואלים אותה, ולא נוגעים בקבצי ההתחברות */
export const claudeLink = () =>
  new Promise<Link>((ok) => {
    const p = spawn('claude', ['auth', 'status'], { env: env(), windowsHide: true, stdio: 'ignore' }),
      t = setTimeout(() => {
        stop(p.pid, () => p.kill());
        ok('out');
      }, 20_000);
    p.on('error', () => {
      clearTimeout(t);
      ok('missing');
    });
    p.on('close', (c) => {
      clearTimeout(t);
      ok(c === 0 ? 'ok' : c === 9009 || c === 127 ? 'missing' : 'out');
    });
  });

export interface Reply {
  data: unknown;
  cost: number;
  ms: number;
}

/**
 * המקום היחיד שמפעיל את claude. לא נוגע בהתחברות: משתמש במה שכבר מחובר במחשב.
 * רץ בתיקייה ריקה ובלי כלים, ולכן לא קורא ולא משנה כלום בפרויקט. הקוד נשלח ב-stdin.
 */
export async function askClaude(
  prompt: string,
  schema: object,
  opt: { model?: string; maxUsd?: number; timeoutMs?: number } = {},
): Promise<Reply> {
  const cwd = await mkdtemp(join(tmpdir(), 'btl-')),
    t0 = Date.now();
  try {
    const args = [
      '-p',
      '--safe-mode',
      '--tools',
      '',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--output-format',
      'json',
      '--max-budget-usd',
      String(opt.maxUsd ?? 0.25),
      '--model',
      opt.model ?? 'sonnet',
      '--json-schema',
      JSON.stringify(schema),
    ];
    const out = await new Promise<string>((ok, no) => {
      const p = spawn('claude', args, { cwd, env: env(), windowsHide: true, stdio: 'pipe' });
      let so = '',
        se = '';
      const timer = setTimeout(() => {
        stop(p.pid, () => p.kill());
        no(new Error('Claude לא ענה בזמן'));
      }, opt.timeoutMs ?? 120_000);
      p.stdout!.setEncoding('utf8').on('data', (d) => (so += d));
      p.stderr!.setEncoding('utf8').on('data', (d) => (se += d));
      p.on('error', (e) => {
        clearTimeout(timer);
        no((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('הפקודה claude לא נמצאה במחשב') : e);
      });
      p.on('close', (c) => {
        clearTimeout(timer);
        c === 0 ? ok(so) : no(new Error(`Claude לא הצליח לענות: ${reason(so, se)}`));
      });
      p.stdin!.on('error', () => {});
      p.stdin!.end(prompt);
    });
    const r = JSON.parse(out);
    if (r.structured_output === undefined) throw new Error('Claude לא החזיר תשובה במבנה המבוקש');
    return { data: r.structured_output, cost: r.total_cost_usd ?? 0, ms: Date.now() - t0 };
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
