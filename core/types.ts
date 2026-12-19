export type Lang = 'python' | 'javascript' | 'typescript' | 'tsx';
export type Tier = 'core' | 'infra' | 'extension';
export type Kind = 'function' | 'method' | 'class' | 'file' | 'opaque';
export type Level = 0 | 1 | 2 | 3 | 4;

/** שורה ועמודה מתחילות מ-0, והעמודה ביחידות UTF-16 (כמו ב-VS Code) */
export interface Pos {
  row: number;
  col: number;
}

/** שימוש בשם אחר, לפני שיודעים לאיזה צומת הוא מצביע */
export interface RawRef {
  name: string;
  owner?: string;
  /** call = קריאה ממש, pass = הועבר כפרמטר, string = מוזכר ב-onclick בתוך מחרוזת */
  via: 'call' | 'pass' | 'value' | 'string';
  row: number;
}

/** נקודת מפגש בין חלקים שלא קוראים זה לזה: טבלה בענן או כתובת API */
export interface MeetRef {
  kind: 'table' | 'api';
  name: string;
  write: boolean;
  row: number;
}

export interface Unit {
  id: string;
  file: string;
  kind: Kind;
  /** שם מלא בתוך הקובץ, למשל SearchPlan.queries */
  qname: string;
  name: string;
  start: Pos;
  end: Pos;
  tokens: number;
  sig: string;
  body: string;
  signature: string;
  doc: string;
  refs: RawRef[];
  meets: MeetRef[];
  conditions: string[];
  /** כל המילים בטקסט, כולל בתוך מחרוזות. משמש לפסילת תשובות שגויות לא הוגנות */
  words: Set<string>;
  /** הטקסט בלי רווחים, לאותה מטרה */
  flat: string;
  measured: boolean;
}

export interface ImportRef {
  alias: string;
  module: string;
  name?: string;
}
export interface FileFacts {
  path: string;
  lang?: Lang;
  units: Unit[];
  imports: ImportRef[];
  /** השם שיוצא ב-export default, אם יש כזה */
  main?: string;
  lines: number;
  parseErrors: number;
}

export interface Config {
  exclude: string[];
  tiers: Record<Tier, string[]>;
  sharedScope: string[][];
  /** שמות הפונקציות שמקבלות שם של טבלה, למשל from או _url */
  tables: string[];
  /** התחומים שמופיעים במוח. ריק = לפי תיקיות */
  areas: { name: string; text: string; color: string; files: string[] }[];
  focus: string[];
  overrides: Record<string, number>;
  dailyCalls: number;
  /** המודל לרמה 3, כמו שכותבים אחרי claude --model */
  model: string;
}

export interface NodeRecord {
  level: Level;
  via: 'open' | 'self' | 'check';
  sig: string;
  body: string;
  firstSeen: string;
  levelAt: string;
  retryAfter: string | null;
  attempts: number;
  /** מתי לבדוק שוב. הבנה שלא בודקים אותה נשחקת */
  due?: string;
  /** טעית בשאלה, ועוד לא ענית עליה נכון */
  miss?: { at: string; n: number };
  note?: string;
}
export interface LearnState {
  schema: 1;
  fpv: number;
  nodes: Record<string, NodeRecord>;
  gone: Record<string, NodeRecord>;
  /** חלקים שהמשתמש החליט לא ללמוד. לא נחשבים מובנים, ולא נספרים כחוב */
  waived?: string[];
  /** החלטות שענית עליהן נכון, ומתי. לא נכנסות לאחוז, כי הן לא קוד */
  decisions?: Record<string, string>;
}
