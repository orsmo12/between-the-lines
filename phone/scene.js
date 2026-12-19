/*
 * הסצנה: מי משתתף, כמה יש לכל אחד, ומה עובר ביניהם. מצוירת מעל המוח.
 * תמונה אחת: { say, show: [[שם, ערך, 'good' | 'bad' | 'off']], go: [[ממי, למי, מה עובר]] }
 */
const FLY = 850;
export function stage(box, calm) {
  let was = new Map(),
    waits = [];
  const later = (f, ms) => waits.push(setTimeout(f, ms)),
    put = (e, [x, y]) => {
      e.style.left = `${x}%`;
      e.style.top = `${y}px`;
    },
    value = (a, v = '', tone = '') => {
      a.b.textContent = v;
      a.b.className = tone;
      a.b.hidden = v === '';
    };
  return function draw({ show = [], go = [] }) {
    waits.forEach(clearTimeout);
    waits = [];
    box.querySelectorAll('.fly, .gone').forEach((e) => e.remove());
    box.classList.toggle('many', show.length > 3);
    const now = new Map(),
      moving = go.length > 0 && !calm() && was.size > 0;
    show.forEach(([name, v, tone], i) => {
      const at = [100 - ((i + 0.5) * 100) / show.length, 0];
      let a = was.get(name);
      if (!a) {
        const e = document.createElement('div'),
          s = document.createElement('span'),
          b = document.createElement('b');
        e.className = 'who new';
        s.textContent = name;
        e.append(s, b);
        box.append(e);
        a = { e, b, at };
        put(e, at);
        value(a, moving ? '' : v, tone);
        later(() => e.classList.remove('new'), moving ? FLY * 0.6 : 20);
      }
      a.at = at;
      put(a.e, at);
      a.e.style.width = `${100 / show.length}%`;
      /* המספר משתנה רק כשמה שעובר מגיע */
      moving ? later(() => value(a, v, tone), FLY) : value(a, v, tone);
      now.set(name, a);
    });
    for (const [name, a] of was)
      if (!now.has(name)) {
        a.e.classList.add('gone');
        later(() => a.e.remove(), 500);
      }
    if (moving)
      go.forEach(([from, to, what]) => {
        const a = was.get(from) ?? now.get(from),
          b = now.get(to);
        if (!a || !b) return;
        const e = document.createElement('i');
        e.className = 'fly';
        e.textContent = what;
        box.append(e);
        const w = box.clientWidth / 100,
          spot = ([x, y], up) => `translate(${x * w}px, ${y + up}px) translate(-50%, 0)`;
        e.animate(
          [
            { transform: spot(a.at, 30), opacity: 0 },
            { transform: spot(a.at, 4), opacity: 1, offset: 0.2 },
            { transform: spot([(a.at[0] + b.at[0]) / 2, 0], -34), opacity: 1, offset: 0.55 },
            { transform: spot(b.at, 30), opacity: 0.2 },
          ],
          { duration: FLY, easing: 'ease-in-out', fill: 'both' },
        );
        later(() => e.remove(), FLY);
      });
    was = now;
  };
}
