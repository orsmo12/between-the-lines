import { Brain } from './brain.js';
import { Sync } from './sync.js';
import { tomorrow, turn } from '../core/level';
import { askText } from '../look/ask.js';

const $ = (s) => document.querySelector(s),
  esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
  app = $('#app'),
  sheet = $('#sheet');
const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* העדפה שלא נשמרה לא עוצרת כלום */
    }
  },
};
const sync = new Sync();
/* טלפון בלי תלת־ממד: הכול עובד, רק בלי התמונה */
let brain = null;
try {
  brain = new Brain($('#gl'), { get: () => +(store.get('btl.q') ?? 0), set: (v) => store.set('btl.q', v) });
} catch (e) {
  console.warn(e);
  document.body.classList.add('flat');
}
globalThis.brain = brain;
let parts = [],
  at = {
    s: 'route',
    route: +(store.get('btl.route') ?? 0) || 0,
    stop: null,
    area: null,
    cell: null,
    id: null,
    pool: 'route',
    play: null,
  };
const B = () => sync.brain,
  color = (p) => B().areas[p.a].color,
  name = (p) => esc(p.x?.t ?? p.id.split('::').at(-1) ?? ''),
  byId = (id) => parts.find((p) => p.id === id),
  file = (p) => p.id.split('::')[0],
  last = (p) => p.id.split('::').at(-1),
  /* לתא בלי הסבר מוצג השם שלו בקוד. לקובץ יש לפעמים שם בעברית */
  label = (p) =>
    p.x
      ? esc(p.x.t)
      : p.h
        ? esc(p.h)
        : `<bdi dir="ltr">${esc(p.table || p.id.split('::').length > 2 ? last(p) : file(p).split('/').at(-1))}</bdi>`;

/* ---- איפה כל חלק עומד. אותם סימנים כמו במחשב, ועוד "דילגת", שנשמר רק בטלפון הזה עד מחר ---- */
let skips = {};
try {
  skips = JSON.parse(store.get('btl.skip') ?? '{}');
} catch {
  /* רשימה פגומה: מתחילים ריקה */
}
const MARK = {
  new: 'חדש',
  read: 'קראת, עוד לא ענית',
  skip: 'דילגת, נחזור לזה בסוף',
  miss: 'טעית, שווה לנסות שוב',
  done: 'הבנת',
  due: 'הגיע הזמן לחזור',
  none: 'עוד אין הסבר',
};
const isDue = (p) => p.v >= 2 && !!p.due && +new Date(p.due) <= Date.now() && !!p.x?.r,
  skipped = (p) => !!skips[p.id] && +new Date(tomorrow(new Date(skips[p.id]))) > Date.now(),
  which = (p) => turn(p.miss, !!p.x?.again),
  open4 = (p) => !!p.x && !p.no && p.v < 2 && !!which(p),
  mark = (p) =>
    isDue(p) ? 'due' : p.v >= 2 ? 'done' : !p.x ? 'none' : skipped(p) ? 'skip' : p.miss ? 'miss' : p.v ? 'read' : 'new',
  chip = (p) => `<span class="mark ${mark(p)}">${MARK[mark(p)]}</span>`,
  when = (d) => {
    const n = Math.ceil((+new Date(d) - Date.now()) / 864e5);
    return n <= 1 ? 'מחר' : n === 2 ? 'בעוד יומיים' : `בעוד ${n} ימים`;
  };
function skip(p) {
  skips = {
    ...Object.fromEntries(Object.entries(skips).filter(([id]) => byId(id) && skipped({ id }))),
    [p.id]: new Date().toISOString(),
  };
  store.set('btl.skip', JSON.stringify(skips));
  moved = true;
}
const dues = () => parts.filter(isDue).sort((a, b) => b.w - a.w),
  stops = () => (B().routes[at.route]?.s ?? []).map((i) => parts[i]);
/** מה הדבר הבא. קודם באותו מקום, אחר כך מה שדילגת עליו, ואז שאר הפרויקט. לא נתקעים במסלול שנגמר */
function nextOf(id) {
  const ok = (p) => p.id !== id && (isDue(p) || open4(p)),
    here =
      at.pool === 'due'
        ? dues()
        : at.pool === 'area'
          ? parts.filter((p) => p.a === byId(id)?.a).sort((a, b) => b.w - a.w)
          : stops(),
    rest = [...dues(), ...stops(), ...parts.filter((p) => p.x).sort((a, b) => b.w - a.w)];
  return here.find((p) => ok(p) && !skipped(p)) ?? here.find(ok) ?? rest.find((p) => ok(p) && !skipped(p)) ?? null;
}

function setup(err = '') {
  const h = new URLSearchParams(location.hash.slice(1));
  app.className = 'page';
  app.innerHTML = `<h1>לחבר את הטלפון</h1>
    <p class="lead">ההסברים וההתקדמות שלך שמורים במאגר פרטי ב-GitHub. כדי לקרוא אותם כאן צריך מפתח שמתאים רק למאגר הזה.</p>
    <form id="f" novalidate>
      <label for="repo">המאגר</label><input id="repo" dir="ltr" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="owner/repository" value="${esc(sync.where?.repo ?? h.get('r') ?? '')}" />
      <label for="proj">הפרויקט</label><input id="proj" dir="ltr" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(sync.where?.project ?? h.get('p') ?? '')}" />
      <label for="tok">המפתח</label><input id="tok" type="password" dir="ltr" autocomplete="off" placeholder="github_pat_" />
      <p id="err" role="alert">${esc(err)}</p>
      <button class="go">לחבר</button>
    </form>
    <p class="soft">המפתח נשמר רק בטלפון הזה, ונשלח רק ל-GitHub. אפשר לבטל אותו שם בכל רגע.</p>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const repo = $('#repo')
        .value.trim()
        .replace(/^https:\/\/github\.com\//, '')
        .replace(/(\.git)?\/?$/, ''),
      proj = $('#proj').value.trim(),
      tok = $('#tok').value.trim(),
      b = $('#f button');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return ($('#err').textContent = 'המאגר צריך להיראות כך: owner/repository');
    if (!/^[\w.-]+$/.test(proj)) return ($('#err').textContent = 'חסר שם הפרויקט, למשל findjob');
    if (!tok) return ($('#err').textContent = 'חסר מפתח.');
    b.disabled = true;
    b.textContent = 'בודק...';
    try {
      await sync.connect(repo, proj, tok);
      history.replaceState(null, '', location.pathname);
      load();
      go({ s: 'route' });
      void refresh();
    } catch (x) {
      $('#err').textContent = x.message;
      b.disabled = false;
      b.textContent = 'לחבר';
    }
  };
}
function load() {
  parts = sync.parts();
  brain?.data(parts, B().edges, B().areas);
  if (at.route >= B().routes.length) at.route = 0;
}
async function refresh() {
  await sync.run();
  synced();
}
/* לא מחליפים מסך למי שבאמצע קריאה או שאלה. רק הנתונים ושורת הסנכרון מתעדכנים */
function synced() {
  if (!sync.ready) return;
  load();
  dot();
  saved();
  if (main() && sheet.hidden) render(true);
}
const main = () => at.s === 'route' || at.s === 'map';
function dot() {
  const s = sync.status(),
    b = $('#sync');
  b.hidden = !sync.ready || !main();
  b.className = s.k;
  b.textContent = s.s;
}
function saved() {
  const e = $('#saved');
  if (!e) return;
  const s = sync.saved();
  e.className = s.k;
  e.textContent = s.s;
}
const clock = (d) => {
  const x = new Date(d),
    t = x.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  return x.toDateString() === new Date().toDateString()
    ? `היום ב-${t}`
    : `${x.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })} ב-${t}`;
};

/* ---- תנועה. כל מסך הוא צעד אמיתי בהיסטוריה, ולכן "חזרה" של הטלפון ושל האפליקציה עושות אותו דבר ---- */
const snap = () => ({ ...at }),
  depth = () => history.state?.d ?? 0;
/** מסך ראשי מחליף את הקודם. הסבר ושאלה נוספים מעליו */
function go(next) {
  Object.assign(at, next);
  if (main()) history.replaceState({ at: snap(), d: 0 }, '');
  else history.pushState({ at: snap(), d: depth() + 1 }, '');
  render();
  app.focus({ preventScroll: true });
}
/* התקדמת? כשחוזרים למסלול הוא עובר לתחנה הבאה. אחרי טעות נשארים, כדי לראות את הסימן */
let moved = false;
const home = () => (depth() ? history.go(-depth()) : go({ s: 'route' }));
/** למסך ראשי מכל עומק, בלי להשאיר צעדים ישנים מאחור */
function root(next) {
  if (!depth()) return go(next);
  after = () => go(next);
  history.go(-depth());
}
/** תא נפתח מעל המסך שממנו באת, ולכן "חזרה" מחזירה לשם */
function visit(i) {
  Object.assign(at, { cell: i, play: null });
  history.pushState({ at: snap(), d: depth() + 1 }, '');
  render();
}
let back = null,
  after = null;
function open(html) {
  back = document.activeElement;
  sheet.innerHTML = `<div class="in">${html}<button class="alt" data-x>לסגור</button></div>`;
  if (sheet.hidden) history.pushState({ ...history.state, d: depth() + 1, sheet: true }, '');
  sheet.hidden = false;
  sheet.querySelector('button').focus();
}
/** then רץ אחרי שהמסך הקודם חזר, כדי שההיסטוריה לא תתבלבל */
const shut = (then) => {
  after = then ?? null;
  history.back();
};
addEventListener('popstate', (e) => {
  if (!sync.ready) return;
  const open = !sheet.hidden;
  if (!e.state?.sheet) sheet.hidden = true;
  if (e.state?.at) {
    const same = open && e.state.at.s === at.s;
    at = { ...e.state.at, play: null };
    if (main() && moved) at.stop = null;
    if (main()) moved = false;
    if (!same || !open) render();
  }
  if (open) back?.focus?.();
  const f = after;
  after = null;
  f?.();
});
$('#sync').onclick = () => syncSheet();
function syncSheet() {
  const s = sync.status();
  open(`<h2>${esc(s.s)}</h2><p>${esc(s.l)}</p>
    <dl><dt>הטלפון בדק</dt><dd>${sync.fresh.at ? clock(sync.fresh.at) : 'עוד לא'}</dd><dt>המחשב שלח</dt><dd>${clock(B().at)}</dd></dl>
    <button class="go" data-now>לבדוק עכשיו</button><button class="alt" data-forget>לנתק את הטלפון</button>`);
}
sheet.onclick = async (e) => {
  const b = e.target.closest('button');
  if (e.target === sheet || (b && 'x' in b.dataset)) return shut();
  if (!b) return;
  if ('now' in b.dataset) {
    b.disabled = true;
    b.textContent = 'בודק...';
    await refresh();
    return sheet.hidden ? undefined : syncSheet();
  }
  if ('forget' in b.dataset) {
    const lost = sync.mine.filter((x) => !x.sent).length;
    if (b.dataset.forget || !lost) return sync.forget();
    b.dataset.forget = '1';
    b.textContent = `${lost === 1 ? 'תשובה אחת לא נשלחה ותימחק' : `${lost} תשובות לא נשלחו ויימחקו`}. לנתק בכל זאת`;
  }
  if (b.dataset.r) {
    store.set('btl.route', b.dataset.r);
    shut(() => root({ s: 'route', route: +b.dataset.r, stop: null, cell: null, play: null }));
  }
  if (b.dataset.k) shut(() => root({ s: 'route', stop: +b.dataset.k, cell: null, play: null }));
  if (b.dataset.p) shut(() => start(byId(b.dataset.p), 'area'));
};
addEventListener('keydown', (e) => e.key === 'Escape' && !sheet.hidden && shut());

let reading = 0;
function render(keep) {
  clearTimeout(reading);
  const m = main();
  $('#nav').hidden = !m;
  document.querySelectorAll('#nav button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.go === at.s));
  $('#gl').hidden = !m;
  $('#tags').hidden = $('#names').hidden = !m;
  dot();
  ({ route, map, lesson, test })[at.s](keep);
  if (!m) brain?.stop();
  else if (!brain?.on) brain?.start();
}
$('#nav').onclick = (e) => {
  const s = e.target.closest('button')?.dataset.go;
  if (s) root({ s, area: null, cell: null, stop: null, play: null });
};
/** כמה מהמסך תפוס למעלה ולמטה. המוח מתמקם במה שנשאר */
function frame() {
  if (!brain) return;
  const head = app.querySelector('header')?.getBoundingClientRect(),
    card = app.querySelector('.card')?.getBoundingClientRect();
  brain.free = { top: head?.bottom ?? 0, bottom: innerHeight - (card?.top ?? innerHeight - 80) };
}
/** שמות על המוח עצמו, צמודים לתאים */
/* "ה-AI" לא נשבר לשתי שורות */
const whole = (html) => html.replace(/[^\s<>]+-[^\s<>]+/g, '<span class="nb">$&</span>');
const namesBox = $('#names');
/** שמות שמופיעים כשמתקרבים. must = תאים שתמיד מקבלים שם, close = גם כל מה שקרוב למצלמה, num = מספרי תחנות */
function names(must, close, num = new Map()) {
  if (!brain) return;
  namesBox.replaceChildren();
  brain.names = [];
  brain.named = 0;
  brain.say = {
    must,
    close,
    draw(now, ids) {
      const want = new Set(ids);
      for (const n of now) if (!want.has(n.i)) n.e.remove();
      const keep = new Map(now.filter((n) => want.has(n.i)).map((n) => [n.i, n]));
      brain.names = ids.map((i) => {
        if (keep.has(i)) return keep.get(i);
        const p = parts[i],
          e = document.createElement('div');
        e.className = `nm ${mark(p)}${p.x || p.h ? '' : ' raw'}`;
        e.style.setProperty('--c', color(p));
        e.innerHTML = `${num.has(i) ? `<i>${num.get(i)}</i>` : ''}<span>${p.x || p.h ? whole(label(p)) : label(p)}</span>`;
        namesBox.append(e);
        return { i, e, num: num.has(i), gap: num.has(i) ? -13 : 9 };
      });
    },
  };
}
function tags(list) {
  const box = $('#tags');
  box.replaceChildren();
  if (!brain) return;
  brain.labels = list.map(({ at, html, cls, side, grow = 0.5, tint, area }) => {
    const e = document.createElement('div');
    e.className = `tag ${cls}`;
    if (tint) e.style.setProperty('--c', tint);
    e.innerHTML = whole(html);
    box.append(e);
    return {
      at,
      area,
      put(x, y, on) {
        if (area !== undefined) {
          const [a, b] = [(this.w ??= e.offsetWidth) / 2 + 6, 15];
          on &&=
            brain.far() &&
            !brain.labels.some(
              (l) => l.area < area && l.box && x - a < l.box[2] && x + a > l.box[0] && y - b < l.box[3] && y + b > l.box[1],
            );
        }
        const w = innerWidth,
          h = (this.h ??= e.offsetHeight);
        e.classList.toggle('vis', on && y > brain.free.top - 20 && y < innerHeight - brain.free.bottom + 30);
        if (side) {
          /* השם בצד שיש בו יותר מקום */
          const left = x > w / 2,
            room = Math.max(120, (left ? x : w - x) - 58);
          e.style.width = `${room}px`;
          e.style.textAlign = left ? 'right' : 'left';
          const X = left ? Math.max(12, x - 42 - room) : Math.min(w - 12 - room, x + 42),
            Y = y - 14 - (h - 28) * grow;
          e.style.transform = `translate(${X}px,${Y}px)`;
          this.box = [X, Y, X + room, Y + h];
        } else {
          const ew = (this.w ??= e.offsetWidth);
          const X = Math.max(10, Math.min(w - ew - 10, x - ew / 2));
          e.style.transform = `translate(${X}px,${y - h / 2}px)`;
          this.box = e.classList.contains('vis') ? [X, y - h / 2, X + ew, y + h / 2] : null;
        }
      },
    };
  });
}

/* ---- המסלול: בתוך המוח עצמו. התחנה הנוכחית למעלה, הבאה מתחתיה, ועל הדרך כתוב מה עובר ביניהן ---- */
function current() {
  const s = stops(),
    i = s.findIndex((p) => (isDue(p) || open4(p)) && !skipped(p));
  if (i >= 0) return i;
  const j = s.findIndex((p) => isDue(p) || open4(p));
  return j >= 0
    ? j
    : Math.max(
        0,
        s.findIndex((p) => p.v < 2),
      );
}
function route() {
  const R = B().routes[at.route];
  if (R && at.cell !== null) return cell(parts[at.cell], R);
  app.className = 'route';
  if (!R) {
    app.innerHTML =
      '<header><h1>ללמוד</h1></header><section class="card"><p>עוד אין מסלולים בפרויקט הזה. אפשר ללמוד מהמפה.</p></section>';
    tags([]);
    frame();
    return brain?.home();
  }
  if (at.play) return play(R);
  const s = stops(),
    k = Math.min(at.stop ?? current(), s.length - 1),
    p = s[k],
    n = dues().length,
    left = s.filter((x) => x.v < 2).length,
    act = isDue(p)
      ? p.x.r.code
        ? 'מצא את הבאג'
        : 'חזרה קצרה'
      : p.v >= 2
        ? 'לקרוא שוב'
        : p.x
          ? p.miss
            ? 'לנסות שוב'
            : 'ללמוד את זה'
          : '';
  app.innerHTML = `<header><button class="pick" id="pick" aria-haspopup="dialog"><h1>${esc(R.q)}</h1><span aria-hidden="true"></span></button>
      ${n ? `<button class="due" id="due">${n === 1 ? 'חזרה אחת מחכה' : `${n} חזרות מחכות`} להיום</button>` : ''}</header>
    <section class="card" aria-live="polite">
      <div class="steps" aria-hidden="true">${s.map((x, i) => `<i class="${mark(x)}${i === k ? ' on' : ''}"></i>`).join('')}</div>
      <p class="line"><span>תחנה ${k + 1} מתוך ${s.length}</span>${chip(p)}</p>
      <h2 class="name">${name(p)}</h2>
      ${R.p?.length ? `<dl><dt>מקבל</dt><dd>${esc(R.p[k])}</dd>${s[k + 1] && brain && innerHeight > 700 ? '' : `<dt>מעביר</dt><dd>${esc(R.p[k + 1])}</dd>`}</dl>` : ''}
      ${left ? '' : '<p>סיימת את המסלול. כל התחנות דולקות.</p>'}
      ${act ? `<button class="go" id="act">${act}</button>` : '<p class="soft">עוד אין הסבר לתחנה הזו.</p>'}
      <div class="two"><button id="prev"${k ? '' : ' disabled'}>הקודמת</button><button id="whole">כל הדרך</button><button id="next"${k < s.length - 1 ? '' : ' disabled'}>הבאה</button></div></section>`;
  app.style.setProperty('--hue', color(p));
  const step = (d) => s[k + d] && go({ s: 'route', stop: k + d, play: null });
  $('#act')?.addEventListener('click', () => start(p, 'route'));
  $('#due')?.addEventListener('click', () => start(dues()[0], 'due'));
  $('#prev').onclick = () => step(-1);
  $('#next').onclick = () => step(1);
  $('#pick').onclick = routes;
  $('#whole').onclick = () => go({ play: 'all', stop: k });
  /* במסך נמוך אין מקום לתווית שעל הדרך, ולכן "מעביר" נשאר בכרטיס */
  tags([
    { at: R.s[k], cls: `ring here ${mark(p)}`, html: '' },
    ...(s[k + 1] ? [{ at: R.s[k + 1], cls: `ring ${mark(s[k + 1])}`, html: '' }] : []),
    { at: R.s[k], cls: 'cur', side: true, grow: s[k + 1] ? 1 : 0.5, html: `<b>${name(p)}</b>` },
    ...(s[k + 1]
      ? [
          { at: R.s[k + 1], cls: 'nxt', side: true, grow: 0, html: `<span>${name(s[k + 1])}</span>` },
          ...(R.p?.[k + 1] && innerHeight > 700 ? [{ at: [R.s[k], R.s[k + 1]], cls: 'pass', html: esc(R.p[k + 1]) }] : []),
        ]
      : []),
  ]);
  frame();
  if (brain) {
    brain.leg(R.s, R.r, k);
    names([], false);
    /* נגעת במוח? הכרטיס מתכווץ, והמסלול כולו פתוח לשיטוט */
    brain.onplay = () => go({ play: 'free', stop: k });
    brain.onpick = (i) => (i === R.s[k + 1] ? step(1) : i >= 0 && i !== R.s[k] && visit(i));
  }
}
/** משחקים במוח: מסובבים, מתקרבים, ונוגעים בכל תא. התחנות ממוספרות, וגם תאים שהדרך עוברת בהם מקבלים שם */
function play(R) {
  const s = stops(),
    k = Math.min(at.stop ?? current(), s.length - 1);
  app.style.setProperty('--hue', color(s[k]));
  app.innerHTML = `<header><button class="pick" id="pick" aria-haspopup="dialog"><h1>${esc(R.q)}</h1><span aria-hidden="true"></span></button></header>
    <section class="card small"><p class="line"><span>לחץ על תא כדי לפתוח אותו</span>${at.play === 'all' ? '' : '<button id="whole">כל הדרך</button>'}</p>
      <button class="go" id="focus">חזרה לתחנה ${k + 1}</button></section>`;
  $('#pick').onclick = routes;
  $('#focus').onclick = () => go({ play: null, stop: k });
  $('#whole')?.addEventListener('click', () => go({ play: 'all' }));
  tags([]);
  frame();
  if (!brain) return;
  brain.lay(R.s, R.r);
  if (at.play === 'all' && brain.mode.k !== 'all') brain.all(R.s, R.r);
  if (at.play === 'free') brain.roam(R.s);
  const here = R.s.slice(k, k + 2);
  names([...new Set([...here, ...R.s, ...brain.via])], true, new Map(R.s.map((i, n) => [i, n + 1])));
  brain.onplay = () => at.play !== 'free' && go({ play: 'free' });
  brain.onpick = (i) => {
    if (i < 0) return;
    const n = R.s.indexOf(i);
    n >= 0 ? go({ play: null, stop: n }) : visit(i);
  };
}
/** תא אחד, מהמסלול או מהמפה. מכאן אפשר ללכת לשכנים שלו */
function cell(c, R) {
  const i = at.cell,
    count = (n, one, more) => (n === 1 ? one : `${n} ${more}`),
    into = B().edges.filter((e) => e[1] === i).length,
    out = B().edges.filter((e) => e[0] === i).length,
    rel = c.table
      ? count(into + out, 'חלק אחד קורא או כותב כאן', 'חלקים קוראים או כותבים כאן')
      : [into && count(into, 'חלק אחד משתמש בו', 'חלקים משתמשים בו'), out && count(out, 'הוא נעזר בחלק אחד', 'חלקים עוזרים לו')]
          .filter(Boolean)
          .join(', ') || 'לא מחובר לשום חלק אחר',
    inFile = !c.x && !c.table && c.id.split('::').length > 2;
  app.className = 'map';
  app.style.setProperty('--hue', color(c));
  app.innerHTML = `<section class="card"><p class="line"><span>${esc(B().areas[c.a].name)}</span>${chip(c)}</p><h2>${c.table ? 'הטבלה ' : ''}${label(c)}</h2>
    <p class="soft">${rel}.${inFile ? ` נמצא בקובץ <bdi dir="ltr">${esc(file(c).split('/').at(-1))}</bdi>.` : ''}</p>
    ${c.x ? `<button class="go" id="act">${isDue(c) ? 'לחזור על זה' : c.v >= 2 ? 'לקרוא שוב' : 'ללמוד את זה'}</button>` : '<button class="go" id="askc">לשאול את Claude על זה</button>'}
    <button class="alt" id="all">${R ? 'חזרה למסלול' : 'חזרה למפה'}</button></section>`;
  $('#act')?.addEventListener('click', () => start(c, 'area'));
  $('#askc')?.addEventListener('click', () => askClaude(c));
  $('#all').onclick = () => (depth() ? home() : go({ cell: null }));
  tags([{ at: i, cls: `ring here ${mark(c)}`, html: '' }]);
  frame();
  if (!brain) return;
  const key = `${i}|${innerWidth}`;
  if (R) brain.lay(R.s, R.r);
  if (brain.mode.k !== 'cell' || brain.seen !== key) brain.cell(i, !!R);
  brain.seen = key;
  names([i, ...new Set([...brain.N[i].up, ...brain.N[i].down])], true, R ? new Map(R.s.map((x, n) => [x, n + 1])) : undefined);
  brain.onplay = null;
  brain.onpick = (j) => j >= 0 && j !== i && visit(j);
}
function routes() {
  const R = B().routes,
    s = stops();
  open(
    `<h2>${esc(R[at.route].q)}</h2><ul>${s.map((p, i) => `<li><button data-k="${i}"><b>${i + 1}. ${name(p)}</b>${chip(p)}</button></li>`).join('')}</ul>${
      R.length > 1
        ? `<h2>מסלולים אחרים</h2><ul>${R.map((x, i) => {
            const n = x.s.filter((j) => parts[j].v >= 2).length;
            return i === at.route
              ? ''
              : `<li><button data-r="${i}"><b>${esc(x.q)}</b><small>${n === x.s.length ? 'הושלם' : n ? `הבנת ${n === 1 ? 'תחנה אחת' : `${n} תחנות`} מתוך ${x.s.length}` : `${x.s.length} תחנות, עוד לא התחלת`}</small></button></li>`;
          }).join('')}</ul>`
        : ''
    }`,
  );
}

/* ---- המפה: המוח עצמו. צבע בפס מדליק תחום, ולחיצה על תא פותחת אותו ---- */
function map() {
  if (at.cell !== null) return cell(parts[at.cell]);
  const A = B().areas.map((a, i) => {
      const xs = parts.filter((p) => p.a === i && !p.table),
        w = xs.reduce((z, p) => z + p.w, 0);
      return { ...a, i, xs, w, s: w ? (100 * xs.reduce((z, p) => z + (p.w * p.v) / 4, 0)) / w : 0 };
    }),
    list = A.filter((a) => a.w > 0).sort((a, b) => b.w - a.w),
    n = parts.filter((p) => !p.table && p.v >= 2).length,
    a = at.area === null ? null : A[at.area],
    told = a ? a.xs.filter((p) => p.x).sort((x, y) => y.w - x.w) : [],
    next = told.find(isDue) ?? told.find((p) => open4(p) && !skipped(p)) ?? told.find(open4),
    card = a
      ? `<section class="card"><p>${esc(a.text)}</p>${next ? `<p class="soft">הבא: ${name(next)}</p><button class="go" id="act">${isDue(next) ? 'לחזור על זה' : a.s ? 'להמשיך כאן' : 'להתחיל כאן'}</button>` : '<p class="soft">אין כאן כרגע הסבר חדש.</p>'}${told.length ? `<button class="alt" id="list">${told.length === 1 ? 'ההסבר שיש כאן' : `כל ${told.length} ההסברים כאן`}</button>` : ''}</section>`
      : '<p class="hint">לחץ על צבע בפס, או על תא במוח</p>';
  app.className = 'map';
  app.innerHTML = `<header><h1>${a ? esc(a.name) : n ? `הבנת כבר ${n === 1 ? 'חלק אחד' : `${n} חלקים`}` : 'המוח של הפרויקט'}</h1>
    <div class="bar">${list.map((x) => `<button data-a="${x.i}" aria-label="${esc(x.name)}" aria-pressed="${at.area === x.i}"><i><b></b></i></button>`).join('')}</div></header>${card}`;
  app.querySelectorAll('.bar button').forEach((e, k) => {
    const x = list[k];
    e.style.flexGrow = x.w;
    e.style.setProperty('--c', x.color);
    e.querySelector('b').style.width = x.s ? `max(4px,${x.s}%)` : '0';
    e.classList.toggle('off', a && x.i !== a.i);
    e.onclick = () => {
      go({ s: 'map', cell: null, area: at.area === x.i ? null : x.i });
      app.querySelector(`[data-a="${x.i}"]`)?.focus();
    };
  });
  app.style.setProperty('--hue', a?.color ?? '#eef1f6');
  $('#act')?.addEventListener('click', () => start(next, 'area'));
  $('#list')?.addEventListener('click', () =>
    open(
      `<h2>${esc(a.name)}</h2><ul>${told.map((p) => `<li><button data-p="${esc(p.id)}"><b>${name(p)}</b>${chip(p)}</button></li>`).join('')}</ul>`,
    ),
  );
  frame();
  if (!brain) return;
  const key = `${at.area}|${innerWidth}`;
  /* רענון ברקע לא מזיז את המצלמה */
  if (brain.mode.k !== 'home' || brain.seen !== key || !brain.on) brain.home(at.area);
  brain.seen = key;
  /* מרחוק רואים שמות של תחומים. כשמתקרבים הם מתחלפים בשמות של תאים */
  tags(
    a
      ? []
      : list.map((x) => ({
          at: brain.mid(parts.flatMap((p, i) => (p.a === x.i ? [i] : []))).multiplyScalar(1.25),
          cls: 'area',
          tint: x.color,
          area: x.i,
          html: `<i></i>${esc(x.name)}`,
        })),
  );
  names(
    told.slice(0, 8).map((p) => parts.indexOf(p)),
    true,
  );
  brain.onplay = null;
  brain.onpick = (i, x, y) => {
    const t = brain.labels.find((l) => l.box && x > l.box[0] - 8 && x < l.box[2] + 8 && y > l.box[1] - 8 && y < l.box[3] + 8);
    if (t) return go({ s: 'map', area: t.area });
    if (i < 0) return;
    /* מרחוק קודם תחום, ואז תא. תא עם הסבר, או כשכבר התקרבת, נפתח ישר */
    !a && !parts[i].x && brain.far() ? go({ s: 'map', area: parts[i].a }) : visit(i);
  };
}

/* ---- לשאול את Claude: פותח את Claude עם השאלה וההקשר כבר כתובים. שום דבר לא נשלח עד שלוחצים שם "שלח" ---- */
function askClaude(p, q) {
  const x = p.x,
    called = (y) => y.x?.t ?? y.h ?? (last(y) === 'file' ? file(y) : last(y)),
    text = askText({
      project: B().project,
      repo: B().code?.repo,
      title: called(p),
      table: p.table,
      file: p.table ? '' : file(p),
      fn: p.id.split('::').length > 2 && !p.table ? last(p) : '',
      x: x?.idea,
      lines: x?.lines?.map(([c]) => c),
      near: B()
        .edges.flatMap(([a, b]) => (parts[a] === p ? [parts[b]] : parts[b] === p ? [parts[a]] : []))
        .map(called),
      q: q && { text: q.q ?? 'מצא את הבאג', right: q.o?.[q.a], because: q.because ?? `השורה המקורית היא ${q.was}` },
    });
  window.open(`https://claude.ai/new?q=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

/* ---- לימוד: הסבר, ואז שאלה אחת ---- */
function start(p, pool) {
  go({ ...(isDue(p) ? { s: 'test', kind: 'review', key: crypto.randomUUID() } : { s: 'lesson' }), id: p.id, pool, peek: false });
}
function onward(p) {
  p ? start(p, at.pool) : home();
}
const here = () => byId(at.id);
function keepRead(p) {
  if (!p.v) sync.answer(p, 'read', true);
  load();
}
const bar = (to = 'חזרה') =>
    `<div class="top"><button id="back">${to}</button><button id="home">${depth() > 1 ? 'לצאת' : ''}</button></div>`,
  wire = () => {
    $('#back').onclick = () => history.back();
    $('#home').onclick = home;
    $('#home').hidden = depth() < 2;
  };
function lesson() {
  const p = here(),
    x = p.x,
    q = which(p);
  app.className = 'page';
  app.style.setProperty('--hue', color(p));
  app.innerHTML = `${bar()}<p class="line"><span class="eyebrow">${esc(B().areas[p.a].name)}</span>${chip(p)}</p><h1>${esc(x.t)}</h1>
    <p class="lead">${esc(x.idea)}</p>${x.ex ? `<div class="ex"><h2>לדוגמה</h2><p>${esc(x.ex)}</p></div>` : ''}
    <details><summary>${x.whyKnown === false ? 'מה היה נשבר בלי זה' : 'למה ככה'}</summary><p>${esc(x.why)}</p></details>
    <details><summary>מה היה אפשר אחרת</summary><p>${esc(x.alt)}</p></details>
    ${x.lines?.length ? `<details><summary>השורות החשובות בקוד</summary>${x.lines.map(([c, t]) => `<pre dir="ltr">${esc(c)}</pre><p>${esc(t)}</p>`).join('')}</details>` : ''}
    <button class="askc" id="askc">לשאול את Claude על זה</button>
    <footer>${
      at.peek
        ? '<button class="go" id="ret">חזרה לשאלה</button>'
        : p.v >= 2
          ? '<button class="go" id="on">סיימתי לקרוא</button>'
          : q
            ? `<button class="go" id="ask">${q === 'second' ? 'לנסות שאלה אחרת' : 'הבנתי, לבדוק אותי'}</button><button class="alt" id="skip">לדלג</button>`
            : '<p class="soft">כבר ראית את התשובה, ולכן השאלה תחזור מחר.</p><button class="go" id="on">להמשיך הלאה</button>'
    }</footer>`;
  scrollTo(0, 0);
  wire();
  $('#askc').onclick = () => askClaude(p);
  /* כמה שניות על המסך הן קריאה. כניסה ויציאה מיד לא נספרות */
  if (!p.v) reading = setTimeout(() => keepRead(p), 8000);
  $('#ret')?.addEventListener('click', () => history.back());
  $('#on')?.addEventListener('click', () => (p.v >= 2 ? history.back() : onward(nextOf(p.id))));
  $('#skip')?.addEventListener('click', () => {
    skip(p);
    onward(nextOf(p.id));
  });
  $('#ask')?.addEventListener('click', () => {
    keepRead(p);
    go({ s: 'test', kind: q, key: crypto.randomUUID() });
  });
}
/* מה כבר ענית בסיבוב הזה. כשחוזרים אחורה רואים את השאלה עם התשובה, ולא עונים עליה שוב */
const answered = new Map();
function test() {
  const p = here(),
    x = p.x,
    q = at.kind === 'review' ? x.r : at.kind === 'second' && x.again ? x.again : x,
    was = answered.get(at.key);
  app.className = 'page';
  app.style.setProperty('--hue', color(p));
  app.innerHTML = `${bar()}<p class="eyebrow">${esc(x.t)}</p>${
    q.code
      ? `<h1>מצא את הבאג</h1><p>שינינו שורה אחת בקוד. לחץ עליה. יש לך שני ניסיונות.</p><p class="soft">תזכורת: ${esc(x.idea)}</p><div class="code" dir="ltr">${q.code.map((l, i) => (l.trim() ? `<button data-i="${i}">${esc(l)}</button>` : '<s></s>')).join('')}</div>`
      : `<h1 class="q">${esc(q.q)}</h1><div class="opts">${q.o.map((o, i) => `<button data-i="${i}">${esc(o)}</button>`).join('')}</div>`
  }<div id="say" role="status"></div><div class="two" id="help"><button id="peek">לקרוא את ההסבר</button><button id="skip">לדלג</button></div>`;
  scrollTo(0, 0);
  wire();
  $('#peek').onclick = () => go({ s: 'lesson', peek: true });
  $('#skip').onclick = () => {
    skip(p);
    onward(nextOf(p.id));
  };
  const right = q.code ? q.row : q.a,
    picks = was?.picks ?? [];
  const paint = () =>
    app.querySelectorAll('[data-i]').forEach((e) => {
      const i = +e.dataset.i,
        over = picks.includes(right) || picks.length >= (q.code ? 2 : 1);
      if (picks.includes(i) && i !== right) e.classList.add('no');
      if (over && i === right) e.classList.add('yes');
      e.disabled = over || picks.includes(i);
    });
  if (was) {
    paint();
    return finish(p, was.ok, q, was);
  }
  app.querySelectorAll('[data-i]').forEach(
    (b) =>
      (b.onclick = () => {
        picks.push(+b.dataset.i);
        paint();
        const ok = picks.at(-1) === right;
        if (!ok && q.code && picks.length < 2) return void ($('#say').innerHTML = '<p>לא השורה הזו. עוד ניסיון אחד.</p>');
        const r = { picks, ok };
        answered.set(at.key, r);
        delete skips[p.id];
        store.set('btl.skip', JSON.stringify(skips));
        sync.answer(p, at.kind === 'review' ? 'review' : 'question', ok);
        load();
        moved = ok;
        const now = here();
        if (ok && now.v > p.v) brain?.spark(parts.indexOf(now));
        Object.assign(r, { v: now.v, due: now.due, more: which(now) === 'second' });
        finish(now, ok, q, r);
        $('#say').scrollIntoView({
          block: 'end',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }),
  );
}
function finish(p, ok, q, r) {
  const review = at.kind === 'review',
    next = nextOf(p.id),
    again = !ok && !review && r.more && which(p) === 'second';
  $('#help').hidden = true;
  $('#say').innerHTML = `<h2>${ok ? (review ? 'זה נשאר אצלך' : 'נכון, התא נדלק') : 'עוד לא'}</h2>
    <p>${q.code ? `השורה המקורית:</p><pre dir="ltr">${esc(q.was)}</pre><p>` : esc(q.because)}</p>
    <p class="soft">${
      ok
        ? `נשאל שוב ${when(r.due)}, כדי לוודא שזה נשאר.`
        : review
          ? 'נשאל על זה שוב מחר.'
          : again
            ? 'אפשר לקרוא שוב, ולענות על שאלה אחרת.'
            : 'השאלה תחזור מחר.'
    }</p><p id="saved"></p>
    ${again ? '<button class="go" id="retry">לקרוא שוב ולנסות</button>' : next ? '<button class="go" id="more">עוד אחד</button>' : ''}
    <div class="two">${again ? (next ? '<button id="more">להמשיך הלאה</button>' : '') : '<button id="see">לקרוא את ההסבר</button>'}<button id="end">מספיק להיום</button></div><button class="askc" id="askc">עוד לא ברור? לשאול את Claude</button>`;
  saved();
  $('#retry')?.addEventListener('click', () => go({ s: 'lesson', peek: false }));
  $('#see')?.addEventListener('click', () => go({ s: 'lesson', peek: true }));
  $('#more')?.addEventListener('click', () => onward(next));
  $('#end').onclick = home;
  $('#askc').onclick = () => askClaude(p, q);
}

addEventListener('synced', synced);
addEventListener('online', refresh);
let seen = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !sync.ready || Date.now() - seen < 60_000) return;
  seen = Date.now();
  void refresh();
});
setInterval(() => !document.hidden && sync.ready && refresh(), 300_000);
let w0 = innerWidth;
addEventListener('resize', () => {
  if (innerWidth !== w0 && main() && sync.ready) render(true);
  w0 = innerWidth;
});
/* הגופן נטען אחרי הציור הראשון, והגבהים משתנים */
document.fonts?.addEventListener('loadingdone', () => sync.ready && main() && sheet.hidden && render(true));
if (sync.ready) {
  load();
  go({});
  seen = Date.now();
  void refresh();
} else setup();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
