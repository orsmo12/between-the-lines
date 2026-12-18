// Claude מדומה לבדיקות. מתנהג לפי FAKE: good (ברירת מחדל), bad-lines, harsh, fail
let s = '';
process.stdin
  .setEncoding('utf8')
  .on('data', (d) => (s += d))
  .on('end', () => {
    const tag = (t) => s.split(`<${t}>\n`)[1]?.split(`\n</${t}>`)[0] ?? '',
      mode = process.env.FAKE ?? 'good',
      out = (o) => console.log(JSON.stringify({ structured_output: o, total_cost_usd: 0.01 }));
    if (mode === 'fail') {
      console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }));
      process.exit(1);
    }
    if (tag('rubric')) {
      const e = tag('explanation'),
        ok = mode !== 'harsh' && e.length > 25;
      return out({
        items: tag('rubric')
          .split('\n')
          .map((_, i) => ({ ok: ok || i === 3, reason: ok ? 'כתבת את זה במילים שלך.' : 'לא הסברת למה זה נחוץ.' })),
      });
    }
    const ids = tag('candidates')
        .split('\n')
        .map((l) => l.split('  //')[0]),
      n = +tag('code').split('|')[0],
      L = { from: mode === 'bad-lines' ? 99999 : n, to: mode === 'bad-lines' ? 99999 : n };
    out({
      summary: [
        { text: 'משאירה כל משרה פעם אחת, לפי חברה ותפקיד.', ...L },
        { text: 'שומרת על המשרה את המזהה שלה, כדי שהשלבים הבאים יזהו אותה.', ...L },
      ],
      why_known: false,
      rubric: [
        ['כל משרה נשארת פעם אחת', true],
        ['בלי זה אותה משרה מוצגת ומדורגת כמה פעמים', true],
        ['משרה בלי כותרת או חברה נזרקת', false],
        ['המזהה נשמר על המשרה', false],
      ].map(([text, must]) => ({ text, must, ...L })),
      change: {
        request: 'רוצים להסתיר משרות שפורסמו לפני יותר מחודש.',
        answer: ids[0],
        wrong: ids.slice(1, 4),
        why: 'כאן כבר מחליטים מה יורד.',
      },
    });
  });
