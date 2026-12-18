import { execFile } from 'node:child_process';

const git = (cwd: string, args: string[], input?: string) =>
  new Promise<string>((ok, no) => {
    const p = execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      { cwd, maxBuffer: 256 << 20, encoding: 'utf8', windowsHide: true },
      (e, so) => (e ? no(e) : ok(so)),
    );
    if (input !== undefined) p.stdin!.end(input);
  });

export async function listFiles(root: string): Promise<string[]> {
  const all = [
    ...new Set((await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])).split('\0').filter(Boolean)),
  ];
  if (!all.length) return all;
  const attr = (await git(root, ['check-attr', '-z', '--stdin', 'linguist-generated'], all.join('\0') + '\0')).split('\0');
  const generated = new Set<string>();
  for (let i = 0; i + 2 < attr.length; i += 3) if (attr[i + 2] === 'true' || attr[i + 2] === 'set') generated.add(attr[i]);
  return all.filter((f) => !generated.has(f));
}

export interface Commit {
  hash: string;
  at: string;
  subject: string;
  claude: boolean;
  files: string[];
}
export interface History {
  commits: Commit[];
  churn: Map<string, number>;
  together: Map<string, Map<string, number>>;
}

export async function readHistory(root: string): Promise<History> {
  let raw = '';
  try {
    raw = await git(root, [
      'log',
      '--no-merges',
      '-n',
      '1500',
      '--relative',
      '--name-only',
      '--format=%x01%h%x02%aI%x02%an%x02%s%x02%b%x03',
    ]);
  } catch {
    /* ריפו בלי commits */
  }
  return indexHistory(
    raw
      .split('\x01')
      .slice(1)
      .map((c) => {
        const [head, files = ''] = c.split('\x03'),
          [hash, at, an, subject, body = ''] = head.split('\x02');
        return {
          hash,
          at,
          subject,
          claude: an === 'Claude' || /Co-Authored-By:\s*Claude|Generated with \[?Claude/i.test(body),
          files: files.split('\n').filter(Boolean),
        };
      }),
  );
}

export function indexHistory(commits: Commit[]): History {
  const churn = new Map<string, number>(),
    together = new Map<string, Map<string, number>>();
  for (const c of commits) {
    for (const f of c.files) churn.set(f, (churn.get(f) ?? 0) + 1);
    if (c.files.length > 12) continue; // commit ענק לא מעיד על קשר
    for (const a of c.files)
      for (const b of c.files)
        if (a !== b) {
          let m = together.get(a);
          if (!m) together.set(a, (m = new Map()));
          m.set(b, (m.get(b) ?? 0) + 1);
        }
  }
  return { commits, churn, together };
}

/** ה-commits שהשורות הנוכחיות של הצומת הגיעו מהם, מהחדש לישן. זה ה"למה" שכבר קיים בלי hook */
export async function whyOf(root: string, file: string, startRow: number, endRow: number, h: History): Promise<Commit[]> {
  try {
    const out = await git(root, ['blame', '-s', '--abbrev=40', '-L', `${startRow + 1},${endRow + 1}`, '--', file]);
    const seen = new Set(
      out
        .split('\n')
        .map((l) => l.split(' ')[0].replace('^', ''))
        .filter(Boolean),
    );
    return h.commits.filter((c) => [...seen].some((s) => s.startsWith(c.hash)));
  } catch {
    return [];
  }
}
