import type { Unit } from './types';

/** פונקציה, או קטע ממנה, עם טעות אחת שנשתלה. row נספר מתחילת הקטע */
export interface Bug {
  code: string[];
  row: number;
  /** כמה שורות מתחילת הפונקציה דילגנו. בפונקציה ארוכה מוצג רק קטע */
  from: number;
  cut: boolean;
  was: string;
  now: string;
}

/**
 * רק שינויים שהופכים את המשמעות, כמו "וגם" ל"או". שינוי גבול (>= ל->) לא הוגן:
 * גם מי שמבין את הפונקציה לא יכול לדעת מה היה שם.
 */
type Rule = [find: RegExp, from: string, to: string];
const PY: Rule[] = [
  [/\bnot in\b/, 'not in', 'in'],
  [/\bis not None\b/, 'is not', 'is'],
  [/\bis None\b/, 'is', 'is not'],
  [/ == /, '==', '!='],
  [/ != /, '!=', '=='],
  [/ and /, 'and', 'or'],
  [/ or (?![\0{[(\d]|None\b)/, 'or', 'and'],
  [/\bif not /, 'not ', ''],
  [/\bcontinue$/, 'continue', 'break'],
  [/\bmin\(/, 'min', 'max'],
  [/\bmax\(/, 'max', 'min'],
  [/ \+= /, '+=', '-='],
  [/\breturn True\b/, 'True', 'False'],
  [/\breturn False\b/, 'False', 'True'],
];
const JS: Rule[] = [
  [/===/, '===', '!=='],
  [/!==/, '!==', '==='],
  [/&&/, '&&', '||'],
  [/\bif ?\(!(?!=)/, '!', ''],
  [/\bMath\.min\(/, 'min', 'max'],
  [/\bMath\.max\(/, 'max', 'min'],
  [/\+= ?1\b/, '+=', '-='],
  [/\breturn true\b/, 'true', 'false'],
  [/\breturn false\b/, 'false', 'true'],
];
/** שורה שמחליטה משהו. טעות בה משנה את ההתנהגות, ולא רק פרט */
/* מעל 70 שורות מציגים רק קטע. אף אחד לא קורא 110 שורות כדי למצוא טעות אחת */
const LONG = 70,
  PART = 40;
const DECIDES = /^\s*(if|elif|else if|while|return|for)\b|\bif ?\(|\bif\b|\.filter\(|continue$/;

/** מחרוזות והערות מוחלפות בתו שלא תואם לשום דפוס, באותו אורך. לא שותלים טעות בטקסט */
function mask(lines: string[], py: boolean): string[] {
  let open = '';
  return lines.map((l) => {
    let out = '';
    for (let i = 0; i < l.length; i++) {
      const three = l.slice(i, i + 3);
      if (open) {
        const end = l.startsWith(open, i);
        out += '\0'.repeat(end ? open.length : l[i] === '\\' ? 2 : 1);
        if (end) {
          i += open.length - 1;
          open = '';
        } else if (l[i] === '\\') i++;
      } else if (py && (three === '"""' || three === "'''")) {
        open = three;
        out += '\0\0\0';
        i += 2;
      } else if (l[i] === '"' || l[i] === "'" || (!py && l[i] === '`')) {
        open = l[i];
        out += '\0';
      } else if (py ? l[i] === '#' : l.startsWith('//', i)) {
        out += '\0'.repeat(l.length - i);
        break;
      } else if (!py && l.startsWith('/*', i)) {
        open = '*/';
        out += '\0\0';
        i++;
      } else out += l[i];
    }
    if (open === '"' || open === "'") open = ''; // מחרוזת רגילה לא עוברת שורה
    return out.slice(0, l.length);
  });
}

/** seed אחר נותן טעות אחרת, כך שחזרה על אותו תא היא לא אותה שאלה. null אם אין טעות הוגנת */
export function plant(u: Unit, source: string, seed: number): Bug | null {
  const code = source.split(/\r?\n/).slice(u.start.row, u.end.row + 1),
    py = u.file.endsWith('.py');
  if ((u.kind !== 'function' && u.kind !== 'method') || code.length < 4) return null;
  const seen = mask(code, py),
    all: Omit<Bug, 'code' | 'from' | 'cut'>[] = [];
  seen.forEach((m, row) => {
    if (!row || code[row].length > 170) return;
    for (const [find, from, to] of py ? PY : JS) {
      const hit = find.exec(m);
      if (!hit) continue;
      const at = hit.index + hit[0].indexOf(from); // מחליפים רק את האופרטור. הרווחים נשארים, כדי שלא יסגירו
      all.push({ row, was: code[row], now: code[row].slice(0, at) + to + code[row].slice(at + from.length) });
    }
  });
  if (!all.length) return null;
  const main = all.filter((b) => DECIDES.test(seen[b.row])),
    from = main.length ? main : all,
    b = from[seed % from.length];
  // פונקציה ארוכה: קטע שהטעות נמצאת במקום אחר בו בכל פעם, כדי שהמקום לא יסגיר
  const cut = code.length > LONG,
    start = cut ? Math.max(0, Math.min(b.row - 6 - (seed % 22), code.length - PART)) : 0,
    part = cut ? code.slice(start, start + PART) : code;
  return { ...b, row: b.row - start, from: start, cut, code: part.map((l, i) => (i === b.row - start ? b.now : l)) };
}
