import type { Level } from './types';

/** "מחר" מתחיל ב-04:00, כדי שלילה מאוחר לא ייחשב יום חדש */
export const tomorrow = (now = new Date()) => {
  const d = new Date(now);
  if (d.getHours() >= 4) d.setDate(d.getDate() + 1);
  d.setHours(4, 0, 0, 0);
  return d.toISOString();
};
export type Kind3 = 'read' | 'question' | 'review';
/**
 * קראתי = 1. תשובה נכונה = 2. אחרי יום לפחות, "מצא את הבאג" = 3. ואחרי עוד שבוע = 4.
 * ביום שבו קראת את הקוד אתה זוכר אותו, לא בהכרח מבין אותו. לכן רמה 3 לא נפתחת באותו יום.
 * כלל אחד למחשב ולטלפון, כדי שאותה תשובה תמיד תיתן אותה רמה.
 */
export function nextLevel(was: number, kind: Kind3, ok: boolean, due: boolean, old = false): Level {
  if (kind === 'read') return Math.max(1, was) as Level;
  if (kind === 'question') return (ok ? Math.max(2, was) : was) as Level;
  if (!due) return was as Level;
  return (ok ? Math.min(4, (old ? 2 : was) + 1) : 2) as Level;
}
/** מתי לבדוק שוב: מחר, בעוד שבוע, או בעוד 45 יום */
export const nextDue = (level: number, now = new Date()) =>
  level === 2 ? tomorrow(now) : new Date(+now + (level === 3 ? 7 : 45) * 864e5).toISOString();

/** טעות בשאלה. at = מתי, n = כמה פעמים מאז התשובה הנכונה האחרונה */
export interface Miss {
  at: string;
  n: number;
}
export const missed = (m: Miss | undefined, now = new Date()): Miss => ({ at: now.toISOString(), n: (m?.n ?? 0) + 1 });
/**
 * איזו שאלה מגיעה עכשיו. אחרי טעות כבר ראית את התשובה, ולכן באותו יום מגיעה רק השאלה השנייה, אם נכתבה כזו.
 * null = מחכים למחר.
 */
export function turn(m: Miss | undefined, second: boolean, now = new Date()): 'first' | 'second' | null {
  if (!m) return 'first';
  const other = m.n % 2 === 1 && second;
  if (+new Date(tomorrow(new Date(m.at))) <= +now) return other ? 'second' : 'first';
  return other ? 'second' : null;
}
