/**
 * השאלה שנפתחת אצל Claude, עם כל ההקשר שיש לנו. אותו נוסח במחשב ובטלפון.
 * שום דבר לא נשלח לבד: המשתמש רואה את הטקסט ב-Claude, משלים את השאלה שלו ולוחץ שם.
 */
export function askText({ project, repo, title, table, file, fn, x, lines = [], near = [], q, ask }) {
  return [
    `אני לומד את הקוד של הפרויקט ${project}${repo ? ` (github.com/${repo})` : ''}, שנכתב בעזרת AI. תסביר לי בעברית פשוטה ובמשפטים קצרים. אם חסר לך מידע, תגיד את זה ואל תנחש.`,
    title && `${table ? 'הטבלה' : 'החלק'}: ${title}`,
    file && `הקובץ: ${file}${fn ? `, הפונקציה: ${fn}` : ''}`,
    x && `מה הוא עושה: ${x}`,
    lines.length && `שורות מהקוד:\n${lines.slice(0, 4).join('\n')}`,
    near.length && `${ask ? 'חלקים שאולי קשורים' : 'מחובר אל'}: ${near.slice(0, 8).join(', ')}`,
    q && `השאלה שניסיתי: ${q.text}${q.right ? `\nהתשובה הנכונה: ${q.right}` : ''}\nההסבר שקיבלתי: ${q.because}`,
    q ? 'מה שלא הבנתי: ' : `השאלה שלי: ${ask ?? ''}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
