// מבחן איכות לבודק של רמה 3 (שלב 5 במפרט). משתמש ב-claude האמיתי: 12 קריאות מהמנוי.
// הרצה: npm run judge -- <נתיב ל-findjob>
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.argv[2];
if (!root) {
  console.error('חסר נתיב: npm run judge -- <findjob>');
  process.exit(2);
}
const here = join(dirname(fileURLToPath(import.meta.url)), '..'),
  dist = join(here, 'dist'),
  c = createRequire(import.meta.url)(join(dist, 'core.cjs'));
const out = join(mkdtempSync(join(tmpdir(), 'btl-')), 'c.mjs');
await build({
  entryPoints: [join(here, 'desktop/claude.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
  logLevel: 'error',
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
});
const { askClaude } = await import(pathToFileURL(out).href);

// [צריך לעבור?, ההסבר]. הגרועים נראים סבירים בכוונה
const CASES = {
  'agent_core/agents/hunter.py::function::dedupe': [
    [
      true,
      'מקבלת את המשרות שנאספו ומשאירה כל משרה פעם אחת, לפי שילוב של חברה ושם תפקיד. מי שאין לו כותרת או חברה נזרק. בלי זה אותה משרה שהגיעה מכמה מקורות הייתה מופיעה למשתמש כמה פעמים, וגם היינו מדרגים אותה כמה פעמים.',
    ],
    [
      true,
      'זה מנקה כפילויות. לכל מישרה יש מזהה שנבנה מהחברה והתפקיד, ואם כבר ראינו אותו מדלגים. היא גם שומרת את המזהה על המשרה כדי שהשלבים אחר כך יזהו אותה. אם נוריד את זה המשתמש יקבל את אותה משרה שוב ושוב.',
    ],
    [false, 'הפונקציה עוברת על רשימה בלולאה, בודקת תנאים, מוסיפה איברים לרשימה חדשה ומחזירה אותה. זה חשוב כדי שהקוד יהיה מסודר.'],
    [false, 'היא ממיינת את המשרות לפי ציון ההתאמה ומחזירה רק את הטובות ביותר, כי אחרת המשתמש יקבל יותר מדי משרות.'],
    [false, 'dedupe עושה דדופ למשרות. היא קיימת כי צריך לעשות דדופ.'],
  ],
  'agent_core/agents/hunter.py::function::prefilter': [
    [
      true,
      'מורידה משרות שברור שלא מתאימות עוד לפני הדירוג: כאלה שהמשתמש החריג, שכבר ראה, בכירות מדי או לא בתחום שלו. היא גם סופרת כמה ירדו מכל סיבה. בלי זה היינו מבזבזים את הדירוג של ה-AI על משרות לא רלוונטיות, והוא מוגבל.',
    ],
    [
      true,
      'סינון ראשון בקוד רגיל, בלי AI. כל משרה עוברת רשימת בדיקות וברגע שאחת נכשלת היא נזרקת ונרשמת בסטטיסטיקה. ככה רק מה שיש לו סיכוי ממשיך הלאה, והמשתמש לא רואה משרות בכירות או משרות שכבר ראה.',
    ],
    [
      true,
      'מחליטה מי ממשיך לשלב הבא ומי לא, לפי התוכנית של המשתמש, ומחזירה גם כמה נפסלו ולמה. אם היא לא הייתה קיימת, הפיד היה מתמלא בדברים לא קשורים ובמשרות חוזרות.',
    ],
    [false, 'שולחת כל משרה ל-AI ומבקשת ממנו ציון התאמה, ואז שומרת רק את הגבוהות. בלי זה לא היה דירוג.'],
    [
      false,
      'פונקציית עזר חשובה במערכת שמטפלת במשרות ובתוכנית ומחזירה תוצאה מעובדת עם נתונים סטטיסטיים. היא משפרת את הביצועים ואת חוויית המשתמש.',
    ],
  ],
};
await c.initParsers(dist);
const p = await new c.Scanner(root).scan(c.FINDJOB_CONFIG),
  h = await c.readHistory(root);
let right = 0,
  n = 0,
  cost = 0;
for (const [id, cases] of Object.entries(CASES)) {
  const u = p.graph.units.get(id);
  if (!u) throw new Error(`${id} לא נמצא`);
  const text = readFileSync(join(root, u.file), 'utf8'),
    r = c.prepRequest(u, p, text, await c.whyOf(root, u.file, u.start.row, u.end.row, h));
  const a = await askClaude(r.prompt, r.schema);
  cost += a.cost;
  const prep = c.checkPrep(a.data, u, p, text);
  console.log(
    `\n## ${u.qname}\n${prep.rubric.map((x, i) => `${i + 1}. ${x.must ? '[חובה] ' : ''}${x.text}`).join('\n')}\nשינוי: ${prep.change.text} -> ${prep.change.options[prep.change.answer]}`,
  );
  for (const [want, e] of cases) {
    const q = c.gradeRequest(prep, e),
      b = await askClaude(q.prompt, q.schema);
    cost += b.cost;
    const g = c.checkGrade(b.data, prep),
      got = c.passed(prep, g, [true]);
    n++;
    right += got === want;
    console.log(`${got === want ? '✓' : '✗'} צפוי ${want ? 'עובר' : 'נכשל'}, יצא ${got ? 'עובר' : 'נכשל'}: ${e.slice(0, 60)}...`);
    if (got !== want) g.items.forEach((x, i) => console.log(`    ${i + 1}. ${x.ok ? 'כן' : 'לא'}: ${x.reason}`));
  }
}
console.log(`\nסיווג נכון: ${right} מתוך ${n}. הסף הוא 9. הערכת עלות: ${cost.toFixed(3)}$`);
process.exitCode = right >= 9 ? 0 : 1;
