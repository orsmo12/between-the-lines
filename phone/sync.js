import { missed, nextDue, nextLevel } from '../core/level';

/* הכול נשמר רק במכשיר הזה. המפתח נשלח רק ל-api.github.com */
const KEY = { token: 'btl.token', where: 'btl.where', list: 'btl.list' };
/* לכל פרויקט מצב, תשובות ובדיקה משלו */
const OWN = ['brain', 'mine', 'fresh', 'scenes'],
  own = (k, project) => `btl.${k}:${project}`;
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
  /** כל הפרויקטים שהמחשב שלח: שם, כותרת, ו-sha שמשתנה רק כשיש שם משהו חדש */
  list = read(KEY.list, []);
  #boxes = {};
  error = '';
  busy = null;

  constructor() {
    /* עד גרסה 0.16 היה פרויקט אחד, בלי שם במפתח */
    for (const k of OWN) {
      const old = localStorage.getItem(`btl.${k}`);
      if (old === null) continue;
      if (this.where && localStorage.getItem(own(k, this.where.project)) === null)
        localStorage.setItem(own(k, this.where.project), old);
      localStorage.removeItem(`btl.${k}`);
    }
  }
  /**
   * brain = מה שהמחשב שלח. mine = התשובות שנענו כאן והמחשב עוד לא ספר (sent = כבר ב-GitHub).
   * fresh.at = הפעם האחרונה שבדקנו מול GitHub, ו-lib, code = מה שיש שם עכשיו
   */
  #box(n = this.where?.project) {
    return (this.#boxes[n] ??= {
      brain: read(own('brain', n)),
      mine: read(own('mine', n), []),
      fresh: read(own('fresh', n), { at: '', lib: '', code: '' }),
      scenes: read(own('scenes', n), { lib: '', all: {} }),
    });
  }
  #keep(k, n = this.where.project) {
    write(own(k, n), this.#box(n)[k]);
  }
  get brain() {
    return this.where ? this.#box().brain : null;
  }
  get mine() {
    return this.where ? this.#box().mine : [];
  }
  get fresh() {
    return this.#box().fresh;
  }
  /** סיפורים בצעדים, לפי מזהה של חלק. מגיעים ישר מההסברים, בלי לעבור דרך המחשב */
  get scenes() {
    return this.#box().scenes.all;
  }
  /** כל מה שעוד לא נשלח, מכל הפרויקטים */
  get waiting() {
    return this.#names().flatMap((n) => this.#box(n).mine.filter((x) => !x.sent)).length;
  }
  #names() {
    return [...new Set([this.where?.project, ...this.list.map((x) => x.name)].filter(Boolean))];
  }
  /** הפרויקטים למתג, עם מה שכבר ידוע על כל אחד */
  projects() {
    return this.#names().map((name) => {
      const b = this.#box(name).brain,
        parts = b ? this.parts(name) : [];
      return { name, title: b?.title ?? this.list.find((x) => x.name === name)?.title ?? name, parts, here: !!b };
    });
  }
  /** מחליף פרויקט. אם הוא כבר בטלפון זה מיידי, וגם בלי רשת */
  async use(name) {
    if (!this.#box(name).brain) await this.#pull(name);
    this.where = { ...this.where, project: name };
    write(KEY.where, this.where);
    this.last = null;
  }

  get ready() {
    return !!(this.token && this.where && this.brain);
  }
  forget() {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('btl.'))
      .forEach((k) => localStorage.removeItem(k));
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
      await this.#look();
      if (!this.list.some((x) => x.name === project)) this.where.project = this.list[0]?.name;
      if (!this.where.project) throw Object.assign(new Error(''), { status: 404 });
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
  #file = (f, n) => `${this.where.repo}/contents/${encodeURIComponent(n)}/${f}`;
  /** אילו פרויקטים יש, ומה השתנה. בקשה קטנה אחת */
  async #look() {
    const dirs = await (await this.#get(`${this.where.repo}/contents/?ref=${BRANCH}`)).json();
    const now = dirs.filter((d) => d.type === 'dir').map((d) => ({ name: d.name, sha: d.sha }));
    const was = new Map(this.list.map((x) => [x.name, x]));
    this.list = now.map((d) => ({ ...d, got: was.get(d.name)?.got }));
    write(KEY.list, this.list);
  }
  /** מביא רק פרויקטים שהשתנו, והפרויקט הפתוח קודם */
  async #pullAll() {
    const first = this.where.project;
    for (const x of [...this.list].sort((a, b) => (b.name === first) - (a.name === first))) {
      if (x.got === x.sha && this.#box(x.name).brain) continue;
      try {
        await this.#pull(x.name);
        x.got = x.sha;
      } catch (e) {
        if (x.name === first || e.offline) throw e; // תקלה בפרויקט אחר לא עוצרת את זה שפתוח
      }
    }
    write(KEY.list, this.list);
  }
  async #pull(name = this.where.project) {
    const r = await this.#get(`${this.#file('brain.json', name)}?ref=${BRANCH}`, {
        headers: { Accept: 'application/vnd.github.raw+json' },
      }),
      b = await r.json();
    if (b?.v !== 1 || !Array.isArray(b.parts)) throw new Error('הקובץ מהמחשב לא מוכר. כדאי לעדכן את האפליקציה.');
    const box = this.#box(name),
      seen = new Set(b.seen ?? []);
    box.brain = b;
    box.mine = box.mine.filter((x) => !seen.has(x.e));
    this.#keep('brain', name);
    this.#keep('mine', name);
  }
  /** הקובץ בענן הוא כל התשובות שהמחשב עוד לא ספר. אם מישהו כתב בינתיים, GitHub מסרב וקוראים שוב */
  async #push(name, again = true) {
    const box = this.#box(name);
    if (!box.mine.some((x) => !x.sent)) return;
    const f = this.#file('answers.jsonl', name);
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
    const seen = new Set(box.brain?.seen ?? []),
      id = (l) => {
        try {
          return JSON.parse(l).e;
        } catch {
          return null;
        }
      },
      have = new Set(there.map(id)),
      out = box.mine.filter((x) => !x.sent),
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
      if (again && (e.status === 409 || e.status === 422)) return this.#push(name, false);
      throw e;
    }
    out.forEach((x) => (x.sent = 1));
    this.#keep('mine', name);
  }
  async #heads(name = this.where.project) {
    const head = async (repo, open) =>
      (
        await (await this.#get(`${repo}/commits/HEAD`, { open, headers: { Accept: 'application/vnd.github.sha' } })).text()
      ).trim();
    const lib = await head(this.where.repo).catch(() => ''),
      repo = this.#box(name).brain?.code?.repo,
      code = repo ? await head(repo, true).catch(() => '') : '';
    this.#box(name).fresh = { at: new Date().toISOString(), lib, code };
    this.#keep('fresh', name);
    await this.#tales(name, lib);
  }
  /** רק כשמשהו השתנה במאגר ההסברים. תקלה כאן לא עוצרת את הסנכרון: ההסברים עובדים גם בלי סיפור */
  async #tales(name, lib) {
    const box = this.#box(name);
    if (!lib || box.scenes.lib === lib) return;
    try {
      const all = await (
        await this.#get(this.#file('scenes.json', name), { headers: { Accept: 'application/vnd.github.raw+json' } })
      ).json();
      box.scenes = { lib, all };
    } catch (e) {
      if (e.status !== 404) return;
      box.scenes = { lib, all: {} };
    }
    this.#keep('scenes', name);
  }
  run() {
    return (this.busy ??= (async () => {
      try {
        for (const n of this.#names()) await this.#push(n);
        await this.#look();
        await this.#pullAll();
        await this.#heads();
        this.error = '';
      } catch (e) {
        this.error = e.offline ? 'offline' : e.status === 401 ? 'token' : 'fail';
      }
      this.busy = null;
      /* ענית בזמן שהסבב רץ? עוד סבב אחד */
      if (!this.error && this.waiting) return this.run();
    })());
  }
  /** מה המשתמש צריך לדעת. קודם מה שדורש ממנו פעולה */
  status() {
    const wait = this.waiting,
      sent = this.mine.filter((x) => x.sent).length,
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
    if (sent) return { k: 'ok', s: 'נשמר', l: `${n(sent)} שמורות ב-GitHub. המחשב יספור אותן כשהפרויקט הזה יהיה פתוח בתוכנה.` };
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
  parts(name = this.where.project) {
    const { brain, mine } = this.#box(name),
      out = brain.parts.map((p) => ({ ...p })),
      at = new Map(out.map((p) => [p.id, p]));
    for (const x of mine) {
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
    this.#keep('mine');
    this.last = this.mine.at(-1);
    void this.run().then(() => dispatchEvent(new Event('synced')));
  }
}
