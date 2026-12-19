/**
 * חיפוש בתוך ההסברים, בלי AI ובלי רשת. אותו מנוע במחשב ובטלפון.
 * עברית: "המשרות", "משרה" ו"במשרות" הן אותה מילה. יש מילים נרדפות, וטעות הקלדה אחת נסלחת.
 */
const END = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
const flat = (s) =>
  String(s ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[\u0591-\u05c7'׳"״]/g, '')
    .replace(/[ךםןףץ]/g, (c) => END[c]);
const WORD = /[a-z0-9]+|[א-ת]+/g;
const words = (s) => flat(s).match(WORD) ?? [];
/* מילים של שאלה, שלא אומרות על מה שואלים */
const SKIP = new Set(
  words(
    'איך מה למה מי איפה מתי כמה האם איזה איזו קורה קורים עושה עושים זה זו של את עם על אם או לא כן יש אין הוא היא הם אני אתה שלי שלך לי לך כש כשה שה ה ב ל ו מ כאשר בזמן אחרי לפני גם רק כל כמו אז the a an is are of to in on how what why when does do it',
  ),
);
/** הצורות של מילה: בלי אותיות שימוש בהתחלה ובלי סיומת רבים או נקבה */
const memo = new Map();
export function forms(w) {
  if (memo.has(w)) return memo.get(w);
  const out = new Set([w]);
  if (/^[א-ת]/.test(w)) {
    for (const m of [/^[והבלמכש]/, /^(?:וה|שה|מה|כש|וב|ול|ומ|וש|כשה|לכ|בה)/])
      if (m.test(w) && w.replace(m, '').length >= 3) out.add(w.replace(m, ''));
    for (const x of [...out])
      for (const m of [/(?:יות|ימ|ות|ית)$/, /[התי]$/]) if (m.test(x) && x.replace(m, '').length >= 3) out.add(x.replace(m, ''));
  } else if (w.length > 4) for (const m of [/ing$/, /ed$/, /es$/, /s$/]) if (m.test(w)) out.add(w.replace(m, ''));
  memo.set(w, out);
  return out;
}
const SAME = [
  'מכסה מגבלה הגבלה limit quota budget טוקנים',
  'כפילות כפול פעמיים duplicate dedupe',
  'ענן supabase מסד cloud database db',
  'מכתב letter פנייה',
  'cv resume קורות',
  'משרה job עבודה',
  'ציון דירוג מדרג fit rate score',
  'סינון מסנן פילטר filter יורד',
  'שגיאה תקלה נכשל נופל כישלון error fail באג',
  'מפתח key token סיסמה',
  'התראה push notification הודעה',
  'שמירה נשמר שומר save',
  'ראיון interview prep',
  'מסך screen page עמוד',
  'סוכן agent',
  'טעם העדפות אוהב taste',
  'לחכות ממתין מחכה wait',
  'המצאה מומצא שקר ground unsupported',
  'אינטרנט רשת offline נתק',
  'מודל ai בינה llm',
  'בכיר senior ניסיון',
  'סנכרון sync',
  'יומן log',
  'שאלון profile פרופיל',
].map((g) => new Set(words(g).flatMap((w) => [...forms(w)])));

/** טעות הקלדה אחת: אות שהוחלפה, נוספה, נשמטה או התחלפה עם השכנה שלה */
export function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return (
    x.slice(1) === y.slice(1) ||
    x === y.slice(1) ||
    x.slice(1) === y ||
    (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  );
}

const WEIGHT = { title: 6, name: 5, file: 2.5, idea: 3, ex: 1.6, why: 2, alt: 1.2, lines: 1.4, q: 1.2, code: 1.2 };
export const FIELD = {
  idea: 'מה קורה',
  ex: 'דוגמה',
  why: 'למה ככה',
  alt: 'מה היה אפשר אחרת',
  lines: 'בקוד',
  q: 'מתוך השאלה',
};
/** docs = [{ id, boost, title, name, file, idea, ex, why, alt, lines, q }]. כל השדות טקסט, וכולם רשות */
export function index(docs) {
  const post = new Map();
  docs.forEach((d, i) => {
    for (const f in WEIGHT)
      for (const w of d[f] ? words(d[f]) : [])
        for (const x of forms(w)) {
          if (!post.has(x)) post.set(x, new Map());
          const m = post.get(x),
            v = WEIGHT[f] * (x === w ? 1 : 0.85);
          if ((m.get(i) ?? 0) < v) m.set(i, v);
        }
  });
  return { docs, post, all: [...post.keys()] };
}
/** לכל מילה בחיפוש: אילו מילים מהאינדקס מתאימות לה, וכמה */
function reach(ix, w, last) {
  const out = new Map(),
    put = (x, v) => ix.post.has(x) && (out.get(x) ?? 0) < v && out.set(x, v);
  for (const x of forms(w)) put(x, x === w ? 1 : 0.85);
  for (const g of SAME) if ([...forms(w)].some((x) => g.has(x))) g.forEach((x) => put(x, 0.5));
  /* מילה שעוד מקלידים אותה */
  if (last && w.length > 1) for (const x of ix.all) if (x.startsWith(w)) put(x, 0.7);
  if (!out.size && w.length > 3) for (const x of ix.all) if (x.length > 3 && near(w, x)) put(x, 0.55);
  return out;
}
export function search(ix, text, limit = 30) {
  const raw = words(text),
    asked = raw.filter((w) => !SKIP.has(w)),
    qs = [...new Set(asked.length ? asked : raw)];
  if (!qs.length) return [];
  const score = new Map(),
    n = ix.docs.length,
    /* 1 = המילה עצמה, פחות מזה = מילה נרדפת */
    hit = new Map();
  qs.forEach((w, k) => {
    const got = new Map();
    for (const [x, v] of reach(ix, w, k === qs.length - 1 && !/\s$/.test(text))) {
      hit.set(x, Math.max(hit.get(x) ?? 0, v > 0.5 ? 1 : 0.4));
      const m = ix.post.get(x),
        idf = Math.log(1 + n / m.size);
      for (const [i, f] of m) got.set(i, Math.max(got.get(i) ?? 0, f * v * idf));
    }
    for (const [i, v] of got) {
      const s = score.get(i) ?? { v: 0, n: 0 };
      score.set(i, { v: s.v + v, n: s.n + 1 });
    }
  });
  /* מי שעונה על כל מילות השאלה קודם למי שעונה רק על חלק מהן */
  const out = [...score]
    .map(([i, s]) => ({ i, s: s.v * (s.n / qs.length) ** 1.5 * (ix.docs[i].boost ?? 1) }))
    .sort((a, b) => b.s - a.s);
  /* מי שהכותרת שלו מתחילה בדיוק במה שהוקלד הוא ראשון. כך ההשלמה והתוצאה הראשונה תמיד מסכימות */
  const t = flat(text).trim(),
    first = (o) => t.length > 1 && flat(ix.docs[o.i].title).startsWith(t);
  out.sort((a, b) => first(b) - first(a) || b.s - a.s);
  const top = Math.max(0, ...out.map((o) => o.s));
  return out
    .filter((o) => o.s > top * 0.12 || first(o))
    .slice(0, limit)
    .map((o) => ({ id: ix.docs[o.i].id, s: o.s, ...quote(ix.docs[o.i], hit) }));
}
/**
 * השלמה תוך כדי הקלדה: מה להוסיף אחרי מה שכבר כתבת. קודם כותרת שמתחילה כך, ואז המילה שעוד מקלידים.
 * titles לפי חשיבות, ולכן הראשונה שמתאימה היא הנכונה.
 */
export function complete(titles, text) {
  const t = text.toLowerCase().replace(/^\s+/, '');
  if (t.trim().length < 2) return '';
  const whole = titles.find((x) => x.toLowerCase().startsWith(t) && x.length > t.length);
  if (whole) return whole.slice(t.length);
  const w = /[^\s]+$/.exec(t)?.[0] ?? '';
  if (w.length < 2) return '';
  const n = new Map();
  for (const x of titles)
    for (const y of x.match(/[A-Za-z0-9א-ת'׳"״-]+/g) ?? [])
      if (y.length > w.length && y.toLowerCase().startsWith(w)) n.set(y, (n.get(y) ?? 0) + 1);
  const best = [...n].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0].slice(w.length) : '';
}
const matches = (w, hit) => Math.max(0, ...[...forms(flat(w))].map((x) => hit.get(x) ?? 0));
/** המשפט שהכי עונה על השאלה, מחולק לקטעים: [טקסט, מודגש]. מילה נרדפת מודגשת רק כשהמילה עצמה לא במשפט */
function quote(d, hit) {
  let best = null;
  for (const f in FIELD)
    for (const s of d[f] ? String(d[f]).split(/(?<=[.?!])\s+|\n/) : []) {
      const each = new Map();
      for (const w of words(s)) if (!SKIP.has(w)) each.set([...forms(w)].at(-1), matches(w, hit));
      const n = [...each.values()].reduce((a, b) => a + b, 0),
        v = n * WEIGHT[f] ** 0.4;
      if (n && (!best || v > best.v)) best = { v, f, s, top: Math.max(...each.values()) };
    }
  const said = best?.s ?? (d.idea ? String(d.idea).split(/(?<=[.?!])\s+/)[0] : '');
  return {
    field: best?.f ?? 'idea',
    bits: said
      .split(/([A-Za-z0-9א-ת'׳"״]+)/)
      .flatMap((t, k) =>
        t ? [[t, k % 2 === 1 && !!best && words(t).some((w) => !SKIP.has(w) && matches(w, hit) >= best.top)]] : [],
      ),
  };
}
