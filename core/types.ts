export type Lang = 'python' | 'javascript' | 'typescript';
export type Tier = 'core' | 'infra' | 'extension';
export type Kind = 'function' | 'method' | 'class' | 'file' | 'opaque';
export type Level = 0 | 1 | 2 | 3 | 4;

/** שורה ועמודה מתחילות מ-0, והעמודה ביחידות UTF-16 (כמו ב-VS Code) */
export interface Pos { row: number; col: number }

/** שימוש בשם אחר, לפני שיודעים לאיזה צומת הוא מצביע */
export interface RawRef { name: string; owner?: string;
  /** call = קריאה ממש, pass = הועבר כפרמטר, string = מוזכר ב-onclick בתוך מחרוזת */
  via: 'call' | 'pass' | 'string' }

export interface Unit {
  id: string; file: string; kind: Kind;
  /** שם מלא בתוך הקובץ, למשל SearchPlan.queries */
  qname: string; name: string;
  start: Pos; end: Pos;
  tokens: number; sig: string; body: string;
  signature: string; doc: string;
  refs: RawRef[]; conditions: string[];
  /** כל המילים בטקסט, כולל בתוך מחרוזות. משמש לפסילת תשובות שגויות לא הוגנות */
  words: Set<string>;
  /** הטקסט בלי רווחים, לאותה מטרה */
  flat: string;
  measured: boolean;
}

export interface ImportRef { alias: string; module: string; name?: string }
export interface FileFacts { path: string; lang?: Lang; units: Unit[]; imports: ImportRef[]; lines: number; parseErrors: number }

export interface Config {
  exclude: string[];
  tiers: Record<Tier, string[]>;
  sharedScope: string[][];
  focus: string[];
  overrides: Record<string, number>;
  dailyCalls: number;
  /** המודל לרמה 3, כמו שכותבים אחרי claude --model */
  model: string;
}

export interface NodeRecord {
  level: Level; via: 'open' | 'self' | 'check';
  sig: string; body: string;
  firstSeen: string; levelAt: string;
  retryAfter: string | null; attempts: number;
  note?: string;
}
export interface LearnState { schema: 1; fpv: number; nodes: Record<string, NodeRecord>; gone: Record<string, NodeRecord> }
