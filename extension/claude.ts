import { spawn } from 'cross-spawn';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Reply { data: unknown; cost: number; ms: number }

/**
 * המקום היחיד שמפעיל את claude. לא נוגע בהתחברות: משתמש במה שכבר מחובר במחשב.
 * רץ בתיקייה ריקה ובלי כלים, ולכן לא קורא ולא משנה כלום בפרויקט. הקוד נשלח ב-stdin.
 */
export async function askClaude(prompt: string, schema: object, opt: { model?: string; maxUsd?: number; timeoutMs?: number } = {}): Promise<Reply> {
  const cwd = await mkdtemp(join(tmpdir(), 'btl-')), t0 = Date.now();
  try {
    const args = ['-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json',
      '--max-budget-usd', String(opt.maxUsd ?? 0.25), '--model', opt.model ?? 'sonnet', '--json-schema', JSON.stringify(schema)];
    const out = await new Promise<string>((ok, no) => {
      const p = spawn('claude', args, { cwd, env: { ...process.env, BTL_INTERNAL: '1' }, windowsHide: true, stdio: 'pipe' });
      let so = '', se = ''; const timer = setTimeout(() => { p.kill(); no(new Error('Claude לא ענה בזמן')); }, opt.timeoutMs ?? 120_000);
      p.stdout!.setEncoding('utf8').on('data', d => so += d); p.stderr!.setEncoding('utf8').on('data', d => se += d);
      p.on('error', e => { clearTimeout(timer); no((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('הפקודה claude לא נמצאה במחשב') : e); });
      p.on('close', c => { clearTimeout(timer); c === 0 ? ok(so) : no(new Error(`claude נכשל (${c}): ${(se || so).slice(0, 400)}`)); });
      p.stdin!.on('error', () => {}); p.stdin!.end(prompt);
    });
    const r = JSON.parse(out);
    if (r.structured_output === undefined) throw new Error('Claude לא החזיר תשובה במבנה המבוקש');
    return { data: r.structured_output, cost: r.total_cost_usd ?? 0, ms: Date.now() - t0 };
  } finally { await rm(cwd, { recursive: true, force: true }).catch(() => {}); }
}
