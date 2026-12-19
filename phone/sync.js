import { missed, nextDue, nextLevel } from '../core/level';

/* הכול נשמר רק במכשיר הזה. המפתח נשלח רק ל-api.github.com */
const KEY = { token: 'btl.token', where: 'btl.where', brain: 'btl.brain', mine: 'btl.mine', fresh: 'btl.fresh' };
const read = (k, d = null) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const API = 'https://api.github.com/repos/';
const BRANCH = 'phone';

export class Sync {
  token = read(KEY.token, '');
  where = read(KEY.where);
  brain = read(KEY.brain);
  /** התשובות שנענו כאן והמחשב עוד לא ספר. sent = כבר ב-GitHub */
  mine = read(KEY.mine, []);
  /** at = הפעם האחרונה שבדקנו מול GitHub. lib, code = מה שיש שם עכשיו */
  fresh = read(KEY.fresh, { at: '', lib: '', code: '' });
  error = '';
  busy = null;

  get ready() {
    return !!(this.token && this.where && this.brain);
  }
  forget() {
    Object.values(KEY).forEach((k) => localStorage.removeItem(k));
    location.reload();
  }
  async #get(path, opt = {}) {
    let r;
    try {
      r = await fetch(API + path, {
        cache: 'no-store',
        ...opt,
        headers: {
          Accept: 'application/vnd.github+json',
          ...(opt.open ? {} : { Authorization: `Bearer ${this.token}` }),
          ...opt.headers,
        },
      });
    } catch {
      throw Object.assign(new Error('אין רשת'), { offline: true });
    }
    if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status}`), { status: r.status });
    return r;
  }
  /** בודק את המפתח לפני ששומר אותו, ואומר בדיוק מה לא בסדר */
  async connect(repo, project, token) {
    this.token = token;
    this.where = { repo, project };
    try {
      await this.#get(repo);
    } catch (e) {
      this.token = '';
      throw new Error(
        e.offline
          ? 'אין רשת. נסה שוב.'
          : e.status === 401
            ? 'המפתח לא תקין, או שפג תוקפו.'
            : 'המפתח לא מגיע למאגר הזה. בדוק שבחרת אותו ביצירת המפתח.',
      );
    }
    try {
      await this.#pull();
    } catch (e) {
      this.token = '';
      throw new Error(
        e.offline
          ? 'אין רשת. נסה שוב.'
          : e.status === 404
            ? 'המפתח תקין, אבל המחשב עוד לא שלח כלום. בתוכנה במחשב: חיבורים, הטלפון, להדליק.'
            : e.status === 403
              ? 'למפתח חסרה הרשאה לתוכן המאגר (Contents).'
              : e.message,
      );
    }
    write(KEY.token, token);
    write(KEY.where, this.where);
  }
  #file = (n) => `${this.where.repo}/contents/${encodeURIComponent(this.where.project)}/${n}`;
  async #pull() {
    const r = await this.#get(`${this.#file('brain.json')}?ref=${BRANCH}`, {
        headers: { Accept: 'application/vnd.github.raw+json' },
      }),
      b = await r.json();
    if (b?.v !== 1 || !Array.isArray(b.parts)) throw new Error('הקובץ מהמחשב לא מוכר. כדאי לעדכן את האפליקציה.');
    this.brain = b;
    const seen = new Set(b.seen ?? []);
    this.mine = this.mine.filter((x) => !seen.has(x.e));
    write(KEY.brain, b);
    write(KEY.mine, this.mine);
  }
  /** הקובץ בענן הוא כל התשובות שהמחשב עוד לא ספר. אם מישהו כתב בינתיים, GitHub מסרב וקוראים שוב */
  async #push(again = true) {
    if (!this.mine.some((x) => !x.sent)) return;
    const f = this.#file('answers.jsonl');
    let sha,
      there = [];
    try {
      const j = await (await this.#get(`${f}?ref=${BRANCH}`)).json();
      sha = j.sha;
      there = new TextDecoder()
        .decode(Uint8Array.from(atob(j.content ?? ''), (c) => c.charCodeAt(0)))
        .split('\n')
        .filter(Boolean);
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const seen = new Set(this.brain.seen ?? []),
      id = (l) => {
        try {
          return JSON.parse(l).e;
        } catch {
          return null;
        }
      },
      have = new Set(there.map(id)),
      out = this.mine.filter((x) => !x.sent),
      lines = [
        ...there.filter((l) => id(l) && !seen.has(id(l))),
        ...out.filter((x) => !have.has(x.e)).map((x) => JSON.stringify(x)),
      ],
      bytes = new TextEncoder().encode(lines.join('\n') + '\n');
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    try {
      await this.#get(f, {
        method: 'PUT',
        body: JSON.stringify({ message: 'Phone answers', branch: BRANCH, content: btoa(bin), sha }),
      });
    } catch (e) {
      if (again && (e.status === 409 || e.status === 422)) return this.#push(false);
      throw e;
    }
    out.forEach((x) => (x.sent = 1));
    write(KEY.mine, this.mine);
  }
  async #heads() {
    const head = async (repo, open) =>
      (
        await (await this.#get(`${repo}/commits/HEAD`, { open, headers: { Accept: 'application/vnd.github.sha' } })).text()
      ).trim();
    const lib = await head(this.where.repo).catch(() => ''),
      code = this.brain.code?.repo ? await head(this.brain.code.repo, true).catch(() => '') : '';
    this.fresh = { at: new Date().toISOString(), lib, code };
    write(KEY.fresh, this.fresh);
  }
  run() {
    return (this.busy ??= (async () => {
      try {
        await this.#push();
        await this.#pull();
        await this.#heads();
        this.error = '';
      } catch (e) {
        this.error = e.offline ? 'offline' : e.status === 401 ? 'token' : 'fail';
      }
      this.busy = null;
      /* ענית בזמן שהסבב רץ? עוד סבב אחד */
      if (!this.error && this.mine.some((x) => !x.sent)) return this.run();
    })());
  }
  /** מה המשתמש צריך לדעת. קודם מה שדורש ממנו פעולה */
  status() {
    const wait = this.mine.filter((x) => !x.sent).length,
      sent = this.mine.length - wait,
      b = this.brain,
      behind =
        (this.fresh.lib && b.lib && this.fresh.lib !== b.lib) ||
        (this.fresh.code && b.code?.head && this.fresh.code !== b.code.head),
      n = (k) => (k === 1 ? 'תשובה אחת' : `${k} תשובות`);
    if (this.error === 'token')
      return { k: 'bad', s: 'המפתח פג. צריך חדש', l: 'המפתח של GitHub לא עובד יותר. צריך ליצור חדש ולהדביק אותו.' };
    if (this.error === 'offline')
      return {
        k: 'warn',
        s: 'בלי רשת',
        l: `אפשר להמשיך ללמוד, אבל אי אפשר לדעת אם יש חדש.${wait ? ` ${n(wait)} יישלחו כשתחזור הרשת.` : ''}`,
      };
    if (this.error)
      return {
        k: 'warn',
        s: 'הסנכרון נכשל',
        l: `GitHub לא ענה, ולכן אי אפשר לדעת אם יש חדש.${wait ? ` ${n(wait)} שמורות כאן ועוד לא נשלחו.` : ''} ננסה שוב בעוד כמה דקות.`,
      };
    if (behind)
      return {
        k: 'warn',
        s: 'יש חדש שלא כאן',
        l: 'יש ב-GitHub קוד או הסברים שהמחשב עוד לא עבר עליהם. פתח את התוכנה במחשב לכמה דקות.',
      };
    if (wait) return { k: 'warn', s: `${n(wait)} לא נשלחו`, l: 'ננסה לשלוח שוב בעוד רגע.' };
    /* בלי תשובה מ-GitHub לא אומרים "מעודכן" */
    if (!this.fresh.lib || (b.code?.repo && !this.fresh.code))
      return { k: 'warn', s: 'לא בטוח שמעודכן', l: 'לא הצלחנו לבדוק אם יש ב-GitHub משהו חדש. ננסה שוב בעוד כמה דקות.' };
    if (sent) return { k: 'ok', s: 'נשמר', l: `${n(sent)} שמורות ב-GitHub. המחשב יספור אותן כשהתוכנה תהיה פתוחה.` };
    return { k: 'ok', s: 'מעודכן', l: 'הטלפון והמחשב רואים אותו דבר.' };
  }
  /** מה קרה לתשובה האחרונה. מוצג מתחתיה, כדי שלא תצטרך לנחש אם היא נשמרה */
  saved() {
    const x = this.last;
    if (!x || x.sent || !this.mine.includes(x)) return { k: 'ok', s: 'נשמר' };
    if (this.error === 'offline') return { k: 'wait', s: 'נשמר בטלפון. יישלח כשתחזור הרשת' };
    if (this.error) return { k: 'wait', s: 'נשמר בטלפון. השליחה נכשלה, וננסה שוב' };
    return { k: 'wait', s: 'נשמר בטלפון, נשלח...' };
  }
  /** המצב שמוצג: מה שהמחשב שלח, ועליו התשובות שנענו כאן מאז */
  parts() {
    const out = this.brain.parts.map((p) => ({ ...p })),
      at = new Map(out.map((p) => [p.id, p]));
    for (const x of this.mine) {
      const p = at.get(x.id);
      if (!p || p.b !== x.b) continue;
      const t = new Date(x.t),
        due = p.v >= 2 && !!p.due && +new Date(p.due) <= +t,
        was = p.v;
      /* קריאה חוזרת לא משנה חלק שכבר הבנת */
      if (x.kind === 'read') {
        p.v = Math.max(1, was);
        continue;
      }
      if (x.kind === 'question' && !x.ok) {
        p.miss = missed(p.miss, t);
        continue;
      }
      delete p.miss;
      p.v = nextLevel(was, x.kind, x.ok, due, !!p.old);
      if (p.v >= 2 && (x.kind === 'review' || x.ok) && (p.v !== was || due || !p.due)) {
        p.due = nextDue(p.v, t);
        delete p.old;
      }
    }
    return out;
  }
  answer(p, kind, ok) {
    this.mine.push({ e: crypto.randomUUID(), t: new Date().toISOString(), id: p.id, kind, ok, b: p.b });
    write(KEY.mine, this.mine);
    this.last = this.mine.at(-1);
    void this.run().then(() => dispatchEvent(new Event('synced')));
  }
}
