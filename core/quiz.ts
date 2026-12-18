import type { Graph } from './graph';
import type { History } from './git';
import type { Unit } from './types';

export type Template =
  'callers' | 'callees' | 'condition' | 'impact' | 'together' | 'importers' | 'depends' | 'defines' | 'change';
export interface Question {
  template: Template;
  text: string;
  options: string[];
  answer: number;
  why: string;
}

const rng = (seed: string) => {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
};
const shuffle = <T>(a: T[], r: () => number) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const isFn = (u: Unit) => u.kind === 'function' || u.kind === 'method';
const ext = (f: string) => f.split('.').pop()!;
const bare = (u: Unit) => u.name.split('.').pop()!;

/**
 * שאלות שהתשובה להן ידועה מהקוד. הכלל: תשובה נכונה רק מהפניה ודאית,
 * ותשובה שגויה רק אם גם הטקסט הגולמי לא רומז שהיא נכונה. כשאין מספיק, אין שאלה.
 */
export class Quizzer {
  private fns: Unit[];
  private twice = new Set<string>();
  constructor(
    private g: Graph,
    private h: History,
    private files: string[],
  ) {
    this.fns = [...g.units.values()].filter(isFn);
    const seen = new Set<string>(); // אותו שם פעמיים באותו קובץ: לא משמש כתשובה שגויה
    for (const u of this.fns) {
      const l = this.label(u);
      if (seen.has(l)) this.twice.add(l);
      seen.add(l);
    }
  }
  /** שם שקיים בכמה קבצים (main) מוצג עם הקובץ */
  private label = (u: Unit) =>
    !isFn(u) ? u.file : this.fns.some((x) => x.qname === u.qname && x.file !== u.file) ? `${u.qname} (${u.file})` : u.qname;
  private at = (u: Unit) => {
    const l = this.label(u);
    return l.endsWith(')') ? l : `${l} (${u.file})`;
  };
  private near = (u: Unit, r: () => number) =>
    shuffle(
      this.fns.filter((x) => x.id !== u.id && !this.twice.has(this.label(x)) && ext(x.file) === ext(u.file)),
      r,
    ).sort((a, b) => +(b.file === u.file) - +(a.file === u.file));

  /** כל מי שאולי תלוי בצומת, לפי טקסט בלבד. רחב בכוונה */
  private maybeDependents(u: Unit): Set<string> {
    const seen = new Set([u.id]),
      todo = [u],
      all = [...this.g.units.values()];
    while (todo.length) {
      const n = bare(todo.pop()!);
      for (const x of all)
        if (!seen.has(x.id) && x.words.has(n)) {
          seen.add(x.id);
          if (isFn(x)) todo.push(x);
        }
    }
    return seen;
  }
  private make(
    template: Template,
    text: string,
    right: string,
    wrong: string[],
    why: string,
    r: () => number,
  ): Question | undefined {
    const w = [...new Set(wrong)].filter((x) => x !== right).slice(0, 3);
    if (w.length < 3) return;
    // אם רק לאחת התשובות יש שם קובץ, היא בולטת ומסגירה את עצמה. אז לכולן או לאף אחת
    const raw = [right, ...w],
      tagged = raw.some((x) => / \(.+\)$/.test(x) && this.files.some((f) => x.endsWith(`(${f})`)));
    const full = (x: string) => {
      const u = tagged ? this.fns.find((f) => this.label(f) === x) : undefined;
      return u ? this.at(u) : x;
    };
    const options = shuffle(raw, r).map(full);
    right = full(right);
    return { template, text, options, answer: options.indexOf(right), why };
  }

  ask(u: Unit, t: Template, r: () => number): Question | undefined {
    const by = [...(this.g.usedBy.get(u.id) ?? [])].map((i) => this.g.units.get(i)!),
      out = [...(this.g.uses.get(u.id) ?? [])].map((i) => this.g.units.get(i)!).filter(isFn);
    const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
    if (isFn(u)) {
      if (t === 'callers') {
        const fnBy = by.filter((x) => isFn(x) && this.label(x) !== this.label(u));
        if (!fnBy.length) return;
        const c = pick(fnBy),
          names = new Set(fnBy.map(this.label));
        return this.make(
          t,
          `מי משתמש ב-${u.qname}?`,
          this.label(c),
          this.near(u, r)
            .filter((x) => !x.words.has(bare(u)) && !names.has(this.label(x)))
            .map(this.label),
          `${this.at(c)} משתמש ב-${u.qname}`,
          r,
        );
      }
      if (t === 'callees') {
        const o = out.filter((x) => this.label(x) !== this.label(u));
        if (!o.length) return;
        const c = pick(o);
        return this.make(
          t,
          `באיזו מהפונקציות האלה ${u.qname} נעזרת?`,
          this.label(c),
          this.near(u, r)
            .filter((x) => !u.words.has(bare(x)))
            .map(this.label),
          `${u.qname} קוראת ל-${this.at(c)}`,
          r,
        );
      }
      if (t === 'condition') {
        const norm = (s: string) => s.replace(/\s+/g, ''),
          mine = new Set(u.conditions.map(norm));
        if (!mine.size) return;
        const c = pick(u.conditions),
          used = new Set<string>();
        const wrong = this.near(u, r)
          .flatMap((x) => x.conditions)
          .filter((x) => {
            const k = norm(x);
            if (used.has(k) || u.flat.includes(k) || [...mine].some((m) => k.includes(m))) return false;
            used.add(k);
            return true;
          })
          .slice(0, 40)
          .sort((a, b) => Math.abs(a.length - c.length) - Math.abs(b.length - c.length)); // אורך דומה, כדי שהאורך לא יסגיר
        return this.make(t, `איזה תנאי נבדק בתוך ${u.qname}?`, c, wrong, `התנאי ${c} נמצא בתוך ${u.qname}`, r);
      }
      if (t === 'impact') {
        const direct = new Set(by.map((x) => x.id)),
          calls = [...(this.g.calledBy.get(u.id) ?? [])].map((i) => this.g.units.get(i)!),
          far: [Unit, Unit][] = [];
        for (const b of calls)
          for (const i of this.g.calledBy.get(b.id) ?? []) {
            const x = this.g.units.get(i)!;
            if (isFn(x) && isFn(b) && i !== u.id && !direct.has(i)) far.push([x, b]);
          }
        if (!far.length) return;
        const [c, via] = pick(far),
          maybe = this.maybeDependents(u);
        return this.make(
          t,
          `אם ${u.qname} תיכשל, מי עלול להיפגע למרות שהוא לא קורא לה ישירות?`,
          this.label(c),
          this.near(u, r)
            .filter((x) => !maybe.has(x.id))
            .map(this.label),
          `${this.label(c)} קוראת ל-${this.label(via)}, שקוראת ל-${u.qname}`,
          r,
        );
      }
      return;
    }
    if (t === 'importers') {
      const users = [...(this.g.fileUsedBy.get(u.file) ?? [])];
      if (!users.length) return;
      const c = pick(users),
        stem = u.file
          .split('/')
          .pop()!
          .replace(/\.\w+$/, ''),
        names = this.fns.filter((x) => x.file === u.file).map(bare);
      const mentions = (f: string) =>
        [...this.g.units.values()].some((x) => x.file === f && (x.words.has(stem) || names.some((n) => x.words.has(n))));
      return this.make(
        t,
        `איזה קובץ נשען על ${u.file}?`,
        c,
        shuffle(
          this.files.filter((f) => ext(f) === ext(u.file) && f !== u.file && !users.includes(f) && !mentions(f)),
          r,
        ),
        `${c} משתמש בקוד מתוך ${u.file}`,
        r,
      );
    }
    if (t === 'depends') {
      const deps = this.files.filter((f) => this.g.fileUsedBy.get(f)?.has(u.file));
      if (!deps.length) return;
      const c = pick(deps),
        words = new Set([...this.g.units.values()].filter((x) => x.file === u.file).flatMap((x) => [...x.words]));
      const free = (f: string) =>
        !words.has(
          f
            .split('/')
            .pop()!
            .replace(/\.\w+$/, ''),
        ) && !this.fns.some((x) => x.file === f && words.has(bare(x)));
      return this.make(
        t,
        `על איזה קובץ ${u.file} נשען?`,
        c,
        shuffle(
          this.files.filter((f) => ext(f) === ext(u.file) && f !== u.file && !deps.includes(f) && free(f)),
          r,
        ),
        `${u.file} משתמש בקוד מתוך ${c}`,
        r,
      );
    }
    if (t === 'defines') {
      const mine = this.fns.filter((x) => x.file === u.file && !x.qname.includes('module.'));
      if (!mine.length) return;
      const c = [...mine].sort((a, b) => (this.g.usedBy.get(b.id)?.size ?? 0) - (this.g.usedBy.get(a.id)?.size ?? 0))[
        Math.floor(r() * Math.min(5, mine.length))
      ];
      const names = new Set(mine.map(this.label)),
        dir = u.file.slice(0, u.file.lastIndexOf('/') + 1);
      const others = shuffle(
        this.fns.filter((x) => x.file !== u.file && !names.has(this.label(x)) && ext(x.file) === ext(u.file)),
        r,
      );
      return this.make(
        t,
        `איזו מהפונקציות האלה נמצאת ב-${u.file}?`,
        this.label(c),
        others.sort((a, b) => +b.file.startsWith(dir) - +a.file.startsWith(dir)).map(this.label),
        `${this.label(c)} מוגדרת ב-${u.file}`,
        r,
      );
    }
    if (t === 'together') {
      const m = this.h.together.get(u.file),
        n = this.h.churn.get(u.file) ?? 0;
      if (!m) return;
      const known = new Set(this.files),
        cand = [...m]
          .filter(([f, k]) => known.has(f) && k >= 4 && k / Math.min(n, this.h.churn.get(f)!) >= 0.35)
          .sort((a, b) => b[1] - a[1]);
      if (!cand.length) return;
      const [c, k] = cand[0];
      return this.make(
        t,
        `כשמשנים את ${u.file}, איזה קובץ בדרך כלל צריך להשתנות איתו?`,
        c,
        shuffle(
          this.files.filter((f) => f !== u.file && (m.get(f) ?? 0) <= k / 3),
          r,
        ),
        `הם השתנו יחד ב-${k} commits`,
        r,
      );
    }
  }

  /** שתי שאלות מתבניות שונות. ניסיון חדש מקבל תבניות או אפשרויות אחרות */
  pair(u: Unit, attempt: number): Question[] {
    const order: Template[] = isFn(u)
      ? ['impact', 'callers', 'condition', 'callees']
      : ['together', 'importers', 'depends', 'defines'];
    const r = rng(`${u.id}|${u.body}|${attempt}`),
      k = attempt % order.length,
      out: Question[] = [];
    for (const t of [...order.slice(k), ...order.slice(0, k)]) {
      const q = this.ask(u, t, r);
      if (q) out.push(q);
      if (out.length === 2) break;
    }
    return out;
  }
}
