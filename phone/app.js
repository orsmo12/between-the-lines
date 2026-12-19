import { Brain } from './brain.js';
import { Sync } from './sync.js';
import { tomorrow, turn } from '../core/level';
import { askText } from '../look/ask.js';
import { FIELD, index, search } from '../look/search.js';

const $ = (s) => document.querySelector(s),
  esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
  app = $('#app'),
  sheet = $('#sheet');
/* העדפות קטנות של הטלפון. מסלול ודילוגים שייכים לפרויקט אחד */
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
    route: 0,
    open: false,
    stop: null,
    area: null,
    cell: null,
    id: null,
    pool: 'route',
    play: null,
    q: '',
    only: '',
    hits: null,
    head: '',
    from: '',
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
const mineKey = (k) => `btl.${k}:${sync.where.project}`;
function prefs() {
  at.route = +(store.get(mineKey('route')) ?? 0) || 0;
  try {
    skips = JSON.parse(store.get(mineKey('skip')) ?? '{}');
  } catch {
    skips = {}; // רשימה פגומה: מתחילים ריקה
  }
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
  store.set(mineKey('skip'), JSON.stringify(skips));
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
      proj = sync.where?.project ?? h.get('p') ?? '',
      tok = $('#tok').value.trim(),
      b = $('#f button');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return ($('#err').textContent = 'המאגר צריך להיראות כך: owner/repository');
    if (!tok) return ($('#err').textContent = 'חסר מפתח.');
    b.disabled = true;
    b.textContent = 'בודק...';
    try {
      await sync.connect(repo, proj, tok);
      history.replaceState(null, '', location.pathname);
      prefs();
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
  if (at.s === 'find') found();
  else if (main() && sheet.hidden) render(true);
}
const shown = () => at.s === 'route' || at.s === 'map',
  main = () => shown() || at.s === 'find';
function dot() {
  const s = sync.status(),
    b = $('#sync');
  b.hidden = !sync.ready || !main();
  b.className = s.k;
  b.textContent = s.s;
  const w = $('#which');
  w.hidden = b.hidden;
  if (!w.hidden) w.firstElementChild.textContent = B().title ?? B().project;
}
/** כל הפרויקטים, וכמה כבר הבנת בכל אחד */
function projects() {
  const P = sync.projects();
  open(
    `<h2>פרויקטים</h2><ul class="projects">${P.map(({ name, title, parts: ps, here }) => {
      const told = ps.filter((p) => p.x),
        got = told.filter((p) => p.v >= 2).length,
        due = ps.filter(isDue).length,
        on = name === sync.where.project;
      return `<li><button data-proj="${esc(name)}"${on ? ' aria-current="true"' : ''}><b>${esc(title)}</b>
        <small>${here ? (got ? `הבנת ${got} מתוך ${told.length}` : `${told.length} הסברים, עוד לא התחלת`) + (due ? `. ${due === 1 ? 'חזרה אחת מחכה' : `${due} חזרות מחכות`}` : '') : 'עוד לא ירד לטלפון'}</small>
        ${
          told.length
            ? `<span class="steps" aria-hidden="true">${told
                .sort((a, b) => b.v - a.v || a.a - b.a)
                .map((p) => `<i class="${p.v >= 2 ? 'done' : ''}"></i>`)
                .join('')}</span>`
            : ''
        }</button></li>`;
    }).join(
      '',
    )}</ul><p class="soft" id="perr" role="status">${P.length > 1 ? '' : 'פרויקט נוסף יופיע כאן אחרי שייכתבו עליו הסברים.'}</p>`,
  );
}
async function swap(b) {
  const to = b.dataset.proj;
  if (to === sync.where.project) return shut();
  b.disabled = true;
  try {
    await sync.use(to);
  } catch (e) {
    b.disabled = false;
    return ($('#perr').textContent = e.offline
      ? 'אין רשת, והפרויקט הזה עוד לא ירד לטלפון.'
      : 'הפרויקט לא נפתח. נסה שוב בעוד רגע.');
  }
  shut(() => {
    moved = false;
    prefs();
    load();
    root({
      s: at.base === 'map' ? 'map' : 'route',
      open: false,
      stop: null,
      area: null,
      cell: null,
      play: null,
      q: '',
      only: '',
      hits: null,
    });
    void refresh();
  });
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
  if (main()) at.base = at.s;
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
$('#which').onclick = () => projects();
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
    store.set(mineKey('route'), b.dataset.r);
    shut(() => root({ s: 'route', open: true, route: +b.dataset.r, stop: null, cell: null, play: null }));
  }
  if (b.dataset.k) shut(() => root({ s: 'route', open: true, stop: +b.dataset.k, cell: null, play: null }));
  if (b.dataset.p) shut(() => start(byId(b.dataset.p), 'area'));
  if (b.dataset.c) shut(() => visit(parts.indexOf(byId(b.dataset.c))));
  if (b.dataset.proj) void swap(b);
};
addEventListener('keydown', (e) => e.key === 'Escape' && !sheet.hidden && shut());

let reading = 0;
function render(keep) {
  clearTimeout(reading);
  const m = main();
  $('#nav').hidden = !m;
  document.querySelectorAll('#nav button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.go === at.s));
  $('#gl').hidden = $('#tags').hidden = $('#names').hidden = !shown();
  dot();
  ({ route, map, find, lesson, test, decision })[at.s](keep);
  if (!shown()) brain?.stop();
  else if (!brain?.on) brain?.start();
}
$('#nav').onclick = (e) => {
  const s = e.target.closest('button')?.dataset.go;
  if (s) root({ s, open: false, area: null, cell: null, stop: null, play: null, hits: null });
};
/** כמה מהמסך תפוס למעלה ולמטה. המוח מתמקם במה שנשאר */
function frame() {
  if (!brain) return;
  const head = app.querySelector('header')?.getBoundingClientRect(),
    card = app.querySelector('.card, .deck')?.getBoundingClientRect();
  brain.free = { top: head?.bottom ?? 50, bottom: innerHeight - (card?.top ?? innerHeight - 80) };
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
function current(s = stops()) {
  const i = s.findIndex((p) => (isDue(p) || open4(p)) && !skipped(p));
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
  if (at.cell !== null) return cell(parts[at.cell], at.open ? R : undefined);
  app.className = 'route';
  if (!R || !at.open) return hub();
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
/** נפתח מעל רשימת המסלולים: "חזרה" מחזירה אליה, ושאלה שנסגרת מחזירה למסלול עצמו (ולכן d נשאר 0) */
function openRoute(i, stop = null) {
  store.set(mineKey('route'), i);
  Object.assign(at, { s: 'route', route: i, open: true, stop, cell: null, play: null });
  history.pushState({ at: snap(), d: 0 }, '');
  render();
  app.focus({ preventScroll: true });
}
/** המסך הראשי של "ללמוד": כל המסלולים. מה שכבר ראית או למדת מצויר במוח ומודגש ברשימה */
function hub() {
  const n = dues().length,
    all = B().routes.map((r, i) => {
      const s = r.s.map((j) => parts[j]),
        got = s.filter((p) => p.v >= 2).length;
      return { ...r, i, st: s, got, k: got === s.length ? 'done' : s.some((p) => p.v || p.miss) ? 'mid' : 'new' };
    }),
    seen = all.filter((r) => r.k !== 'new'),
    last = +(store.get(mineKey('route')) ?? -1),
    /* קודם מה שבאמצע, והאחרון שפתחת ראשון */
    order = [...all].sort((a, b) => 'mid done new'.indexOf(a.k) - 'mid done new'.indexOf(b.k) || (b.i === last) - (a.i === last)),
    say = (r) =>
      r.k === 'done'
        ? 'למדת את כל המסלול'
        : r.k === 'mid'
          ? `${r.got ? `הבנת ${r.got} מתוך ${r.st.length}` : 'קראת, עוד לא ענית'}. הבא: ${name(r.st[current(r.st)])}`
          : `${r.st.length} תחנות`;
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `${n ? `<header><button class="due" id="due">${n === 1 ? 'חזרה אחת מחכה' : `${n} חזרות מחכות`} להיום</button></header>` : ''}
    <section class="deck hub"><h1 class="sr">המסלולים</h1>${
      all.length
        ? `<ul>${order.map((r) => `<li><button data-route="${r.i}" class="${r.k}"><b>${esc(r.q)}</b><small>${say(r)}</small><span class="steps" aria-hidden="true">${r.st.map((p) => `<i class="${mark(p)}" data-c="${color(p)}"></i>`).join('')}</span></button></li>`).join('')}</ul>`
        : '<p>עוד אין מסלולים בפרויקט הזה. אפשר ללמוד מהמפה.</p>'
    }</section>`;
  app.querySelectorAll('[data-c]').forEach((e) => e.style.setProperty('--hue', e.dataset.c));
  app.querySelectorAll('[data-route]').forEach((b) => (b.onclick = () => openRoute(+b.dataset.route)));
  $('#due')?.addEventListener('click', () => start(dues()[0], 'due'));
  tags([]);
  frame();
  if (!brain) return;
  const lit = seen.length ? seen : all,
    key = `${lit.map((r) => r.i)}|${innerWidth}`;
  if (!all.length) brain.home();
  else if (brain.mode.k !== 'many' || brain.seen !== key || !brain.on) brain.many(lit, seen.length ? 0.85 : 0.3);
  brain.seen = key;
  names([...new Set(seen.flatMap((r) => r.s.filter((i) => parts[i].v >= 2)))], true);
  brain.onplay = null;
  brain.onpick = (i) => {
    if (i < 0) return;
    const r = lit.find((x) => x.s.includes(i));
    r ? openRoute(r.i, r.s.indexOf(i)) : visit(i);
  };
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
    <button class="alt" id="all">${R ? 'חזרה למסלול' : at.hits ? 'חזרה' : at.base === 'find' ? 'חזרה לחיפוש' : at.s === 'route' ? 'חזרה למסלולים' : 'חזרה למפה'}</button></section>`;
  $('#act')?.addEventListener('click', () => start(c, 'area'));
  $('#askc')?.addEventListener('click', () => askClaude(c));
  $('#all').onclick = () => (at.hits ? history.back() : depth() ? home() : go({ cell: null }));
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

/* ---- המפה: המוח למעלה, ומתחתיו כרטיסים שמחליקים ביניהם. הכרטיס שבאמצע הוא מה שדולק במוח ---- */
const WEEK = 7 * 864e5;
/** שאלות שרק המפה עונה עליהן. מבט שאין בו כלום לא מוצג */
function looks() {
  const cells = parts.filter((p) => !p.table).sort((a, b) => b.w - a.w),
    n = (xs, one, more) => (xs.length === 1 ? one : more(xs.length)),
    week = cells.filter((p) => p.c && Date.now() - +new Date(p.c) < WEEK),
    wait = cells.filter(isDue),
    wrong = cells.filter((p) => p.miss && p.v < 2),
    big = cells.filter((p) => p.x && p.v < 2 && !p.no).slice(0, 8);
  return [
    { k: 'due', xs: wait, t: n(wait, 'חזרה אחת מחכה', (c) => `${c} חזרות מחכות`), head: 'מה מחכה לחזרה' },
    { k: 'miss', xs: wrong, t: n(wrong, 'טעית בחלק אחד', (c) => `טעית ב-${c} חלקים`), head: 'איפה טעית' },
    { k: 'week', xs: week, t: n(week, 'חלק אחד השתנה השבוע', (c) => `${c} חלקים השתנו השבוע`), head: 'מה השתנה השבוע' },
    { k: 'big', xs: big, t: 'הכי חשוב שעוד לא הבנת', head: 'הכי חשוב שעוד לא הבנת' },
  ]
    .filter((l) => l.xs.length)
    .slice(0, 3);
}
function map() {
  if (at.cell !== null) return cell(parts[at.cell]);
  if (at.hits) return inBrain();
  const A = B()
      .areas.map((a, i) => {
        const xs = parts.filter((p) => p.a === i && !p.table),
          told = xs.filter((p) => p.x).sort((x, y) => y.w - x.w);
        return { ...a, i, told, w: xs.reduce((z, p) => z + p.w, 0), got: told.filter((p) => p.v >= 2).length };
      })
      .filter((a) => a.w > 0)
      .sort((a, b) => b.w - a.w),
    L = looks(),
    next = (a) => a.told.find(isDue) ?? a.told.find((p) => open4(p) && !skipped(p)) ?? a.told.find(open4),
    all = (a) => (a.told.length === 1 ? 'ההסבר שיש כאן' : `כל ${a.told.length} ההסברים`);
  app.className = 'map';
  app.innerHTML = `<h1 class="sr">המפה של ${esc(B().title ?? B().project)}</h1><div class="deck">
    <div class="bar"><button class="whole" data-a="" aria-label="כל הפרויקט"><i></i></button>${A.map((x) => `<button data-a="${x.i}" aria-label="${esc(x.name)}"><i><b></b></i></button>`).join('')}</div>
    <div class="cards">
      <section data-card="" aria-label="כל הפרויקט"><h2>${L.length ? 'מה כדאי לראות' : 'כל הפרויקט'}</h2>${
        L.length
          ? `<div class="looks">${L.map((l) => `<button data-look="${l.k}" class="${l.k}">${l.t}</button>`).join('')}</div>${L.length < 3 ? '<p class="soft">החלק הצידה כדי לעבור בין התחומים.</p>' : ''}`
          : '<p class="soft">כל צבע הוא תחום אחר בקוד. החלק הצידה כדי לעבור ביניהם.</p>'
      }</section>
      ${A.map((a) => {
        const p = next(a);
        return `<section data-card="${a.i}" aria-label="${esc(a.name)}"><h2>${esc(a.name)}</h2><p class="say">${esc(a.text)}</p>
          ${a.told.length ? `<div class="steps" role="img" aria-label="הבנת ${a.got} מתוך ${a.told.length}">${a.told.map((x) => `<i class="${mark(x)}"></i>`).join('')}</div>` : ''}
          ${p ? `<button class="go" data-act="${esc(p.id)}"><small>${isDue(p) ? 'לחזור על' : a.got ? 'להמשיך עם' : 'להתחיל עם'}</small><span>${name(p)}</span></button>` : ''}
          ${a.told.length ? `<button class="more" data-list="${a.i}">${all(a)}</button>` : '<p class="soft">עוד אין כאן הסברים.</p>'}</section>`;
      }).join('')}
    </div></div>`;
  const deck = app.querySelector('.cards'),
    cards = [...deck.children],
    bars = [...app.querySelectorAll('.bar button')],
    hue = (i) => (i === null ? '#eef1f6' : B().areas[i].color),
    num = (v) => (v === '' ? null : +v);
  cards.forEach((c) => c.style.setProperty('--hue', hue(num(c.dataset.card))));
  bars.forEach((e, k) => {
    const x = A[k - 1];
    if (x) {
      e.style.flexGrow = x.w;
      e.style.setProperty('--c', x.color);
      e.querySelector('b').style.width = x.told.length ? `${(100 * x.got) / x.told.length}%` : '0';
    }
    e.onclick = () => to(num(e.dataset.a));
  });
  /** מדליק את התחום במוח, בלי לצייר את המסך מחדש: הוא קורה באמצע החלקה */
  const lit = (area) => {
    at.area = area;
    history.replaceState({ ...history.state, at: snap() }, '');
    bars.forEach((e) => e.setAttribute('aria-pressed', num(e.dataset.a) === area));
    cards.forEach((c) => (c.inert = num(c.dataset.card) !== area));
    if (!brain) return;
    const key = `${area}|${innerWidth}`;
    /* רענון ברקע לא מזיז את המצלמה */
    if (brain.mode.k !== 'home' || brain.seen !== key || !brain.on) brain.home(area);
    brain.seen = key;
    /* מרחוק רואים שמות של תחומים. כשמתקרבים הם מתחלפים בשמות של תאים */
    tags(
      area === null
        ? A.map((x) => ({
            at: brain.mid(parts.flatMap((p, i) => (p.a === x.i ? [i] : []))).multiplyScalar(1.25),
            cls: 'area',
            tint: x.color,
            area: x.i,
            html: `<i></i>${esc(x.name)}`,
          }))
        : [],
    );
    names(
      (A.find((x) => x.i === area)?.told ?? []).slice(0, 8).map((p) => parts.indexOf(p)),
      true,
    );
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches,
    to = (area, behavior = calm ? 'auto' : 'smooth') =>
      cards.find((c) => num(c.dataset.card) === area)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior });
  /** הכרטיס שהכי קרוב לאמצע, אחרי שההחלקה נעצרה */
  let rest = 0;
  deck.onscroll = () => {
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (!deck.isConnected) return;
      const mid = innerWidth / 2,
        off = (c) => Math.abs(c.getBoundingClientRect().left + c.offsetWidth / 2 - mid),
        best = cards.reduce((a, c) => (off(c) < off(a) ? c : a)),
        area = num(best.dataset.card);
      if (area !== at.area) lit(area);
    }, 90);
  };
  cards.forEach(
    (c) =>
      (c.onclick = (e) => {
        const b = e.target.closest('button')?.dataset;
        if (!b) return;
        if (b.act) start(byId(b.act), 'area');
        if (b.look) look(b.look);
        if (b.list) {
          const a = A.find((x) => x.i === +b.list);
          list(a.name, a.told);
        }
      }),
  );
  frame();
  if (at.area !== null && !A.some((x) => x.i === at.area)) at.area = null;
  to(at.area, 'instant');
  lit(at.area);
  if (!brain) return;
  brain.onplay = null;
  brain.onpick = (i, x, y) => {
    const t = brain.labels.find((l) => l.box && x > l.box[0] - 8 && x < l.box[2] + 8 && y > l.box[1] - 8 && y < l.box[3] + 8);
    if (t) return to(t.area);
    if (i < 0) return;
    /* מרחוק קודם תחום, ואז תא. תא עם הסבר, או כשכבר התקרבת, נפתח ישר */
    at.area === null && !parts[i].x && brain.far() ? to(parts[i].a) : visit(i);
  };
}
const list = (head, xs) =>
  open(
    `<h2>${esc(head)}</h2><ul>${xs.map((p) => `<li><button data-${p.x ? 'p' : 'c'}="${esc(p.id)}"><b>${label(p)}</b>${chip(p)}</button></li>`).join('')}</ul>`,
  );
function look(k) {
  const l = looks().find((x) => x.k === k);
  over({ s: 'map', head: l.head, from: 'map', hits: l.xs.slice(0, 12).map((p) => p.id), cell: null });
}

/* ---- חיפוש: עובד בתוך הטלפון, גם בלי רשת. שואלים במילים רגילות, והתשובה היא המשפט מתוך ההסבר ---- */
let ix = null,
  ixOf = null;
const decisions = () => B().decisions ?? [];
function book() {
  if (ixOf === sync.brain) return ix;
  ixOf = sync.brain;
  return (ix = index([
    ...parts.map((p) => {
      const x = p.x,
        [f, , n] = p.id.split('::');
      return {
        id: p.id,
        /* חלק בלי הסבר נמצא לפי השם שלו, אבל לא עוקף חלק שיש מה לקרוא עליו */
        boost: x ? 1 : 0.55,
        title: x?.t ?? p.h,
        name: p.table ? last(p) : n,
        file: p.table ? '' : f,
        idea: x?.idea,
        ex: x?.ex,
        why: x?.why,
        alt: x?.alt,
        lines: x?.lines?.map((l) => l[1]).join('\n'),
        code: x?.lines?.map((l) => l[0]).join('\n'),
        q: x?.q,
      };
    }),
    ...B().routes.map((r, i) => ({ id: `route:${i}`, boost: 1.1, title: r.q })),
    ...decisions().map((d) => ({ id: `dec:${d.id}`, title: d.t, idea: d.idea, why: d.why, alt: `${d.alt} ${d.price}` })),
  ]));
}
const ONLY = { '': 'הכול', new: 'עוד לא הבנתי', miss: 'טעיתי', due: 'לחזרה', done: 'הבנתי' };
const fits = (id) => {
  if (!at.only) return true;
  const p = byId(id),
    m = p && mark(p);
  return !!p && (at.only === 'new' ? !!p.x && p.v < 2 : at.only === 'done' ? p.v >= 2 : m === at.only);
};
/** בלי מילים ועם סינון: כל החלקים במצב הזה, החשובים קודם */
function results() {
  if (at.q.trim())
    return search(book(), at.q, 60)
      .filter((r) => fits(r.id))
      .slice(0, 30);
  if (!at.only) return [];
  return parts
    .filter((p) => p.x && fits(p.id))
    .sort((a, b) => b.w - a.w)
    .slice(0, 30)
    .map((p) => ({ id: p.id, field: 'idea', bits: [[p.x.idea.split(/(?<=[.?!])\s/)[0], false]] }));
}
function find() {
  app.className = 'find';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `<header><h1 class="sr">חיפוש</h1>
      <div class="box"><input id="q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="מה תרצה להבין?" aria-label="חיפוש בפרויקט" value="${esc(at.q)}" /></div>
      <div class="only" role="group" aria-label="סינון">${Object.entries(ONLY)
        .map(([k, t]) => `<button data-only="${k}" aria-pressed="${at.only === k}">${t}</button>`)
        .join('')}</div></header>
    <div id="hits" role="region" aria-label="תוצאות"></div>`;
  const q = $('#q');
  let wait = 0;
  q.oninput = () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      at.q = q.value;
      remember();
      found();
    }, 90);
  };
  /* "חיפוש" במקלדת סוגר אותה, כדי לראות את התוצאות */
  q.onkeydown = (e) => e.key === 'Enter' && !e.isComposing && q.blur();
  app.querySelectorAll('[data-only]').forEach(
    (b) =>
      (b.onclick = () => {
        at.only = b.dataset.only;
        app.querySelectorAll('[data-only]').forEach((x) => x.setAttribute('aria-pressed', x === b));
        remember();
        found();
      }),
  );
  found();
}
/** "חזרה" מהסבר מחזירה לאותן תוצאות */
const remember = () => history.replaceState({ ...history.state, at: snap() }, '');
function found() {
  const box = $('#hits');
  if (!box) return;
  const rs = results(),
    asked = at.q.trim(),
    lit = (bits) => bits.map(([t, on]) => (on ? `<mark>${esc(t)}</mark>` : esc(t))).join(''),
    row = (r, first) => {
      const [kind, rest] = r.id.startsWith('route:')
          ? ['מסלול', r.id.slice(6)]
          : r.id.startsWith('dec:')
            ? ['החלטה', r.id.slice(4)]
            : ['', ''],
        p = kind ? null : byId(r.id),
        d = kind === 'החלטה' && decisions().find((x) => x.id === rest),
        head = p ? (p.table ? `הטבלה ${label(p)}` : label(p)) : esc(d ? d.t : B().routes[rest].q),
        where = p ? `<span data-c="${color(p)}" class="spot">${esc(B().areas[p.a].name)}</span>` : `<span>${kind}</span>`,
        said = p && !p.x ? `<bdi dir="ltr">${esc(p.table ? '' : file(p))}</bdi>` : lit(r.bits);
      return `<li><button data-hit="${esc(r.id)}"${first ? ' class="first"' : ''}><span class="line">${where}${p ? chip(p) : d ? '' : `<span>${B().routes[rest].s.length} תחנות</span>`}</span><b>${head}</b>${said ? `<span class="said">${r.field !== 'idea' && said && p?.x ? `<em>${FIELD[r.field]}:</em> ` : ''}${said}</span>` : ''}</button></li>`;
    },
    inParts = rs.filter((r) => byId(r.id));
  box.innerHTML = rs.length
    ? `${inParts.length > 1 ? `<button class="show" id="light">להדליק במוח ${inParts.length > 12 ? 'את 12 הראשונות' : `את ${inParts.length} התוצאות`}</button>` : ''}<ul>${rs.map((r, i) => row(r, !i && asked)).join('')}</ul>${asked ? '<button class="askc" id="askq">לא מצאת? לשאול את Claude</button>' : ''}`
    : asked || at.only
      ? `<p class="lead">${asked ? 'לא מצאתי משהו שמתאים.' : ({ miss: 'אין כרגע חלקים שטעית בהם.', due: 'אין חזרות שמחכות.', done: 'עוד לא הבנת חלקים. מתחילים במסלול.' }[at.only] ?? 'אין כאן כלום.')}</p>${asked ? `<p class="soft">${at.only ? 'אולי זה מוסתר על ידי הסינון למעלה.' : 'נסה מילה אחרת, או שם של פונקציה או קובץ.'}</p><button class="go" id="askq">לשאול את Claude</button>` : ''}`
      : `<p class="soft">שואלים במילים רגילות, או כותבים שם של פונקציה. למשל:</p><ul>${[
          ...B().routes.map((x) => x.q),
          ...decisions().map((d) => d.t),
        ]
          .slice(0, 8)
          .map((t) => `<li><button data-try="${esc(t)}"><b>${esc(t)}</b></button></li>`)
          .join('')}</ul>`;
  /* מדיניות האבטחה חוסמת style בתוך HTML */
  box.querySelectorAll('[data-c]').forEach((e) => e.style.setProperty('--c', e.dataset.c));
  box.querySelectorAll('[data-try]').forEach(
    (b) =>
      (b.onclick = () => {
        at.q = $('#q').value = b.dataset.try;
        remember();
        found();
        scrollTo(0, 0);
      }),
  );
  box.querySelectorAll('[data-hit]').forEach((b) => (b.onclick = () => openHit(b.dataset.hit)));
  $('#light')?.addEventListener('click', () =>
    over({ s: 'map', head: at.q.trim() || ONLY[at.only], from: 'find', hits: inParts.slice(0, 12).map((r) => r.id), cell: null }),
  );
  $('#askq')?.addEventListener('click', () => {
    const text = askText({
      project: B().project,
      repo: B().code?.repo,
      ask: asked,
      near: inParts.slice(0, 6).map((r) => byId(r.id).x?.t ?? last(byId(r.id))),
    });
    window.open(`https://claude.ai/new?q=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });
}
/** מסך נוסף מעל הנוכחי, גם אם הוא מהמסכים הראשיים */
function over(next) {
  Object.assign(at, next);
  history.pushState({ at: snap(), d: depth() + 1 }, '');
  render();
}
function openHit(id) {
  if (id.startsWith('route:'))
    return root({ s: 'route', open: true, route: +id.slice(6), stop: null, cell: null, play: null, hits: null });
  if (id.startsWith('dec:')) return go({ s: 'decision', id: id.slice(4) });
  const p = byId(id);
  /* מהחיפוש באים לקרוא, ולכן נפתח ההסבר ולא השאלה, גם כשמחכה חזרה */
  p.x ? go({ s: 'lesson', id, pool: 'area', peek: false }) : over({ s: 'map', cell: parts.indexOf(p), hits: null });
}
/** חלקים שדולקים יחד במוח, עם שמות: תוצאות חיפוש, החלטה, או מבט מהמפה */
function inBrain() {
  const ids = at.hits.map((id) => parts.findIndex((p) => p.id === id)).filter((i) => i >= 0),
    xs = ids.map((i) => parts[i]),
    first = at.from === 'map' && xs.find((p) => isDue(p) || open4(p));
  app.className = 'map lens';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `<header><h1>${esc(at.head)}</h1></header>
    <section class="card small"><p class="line"><span>לחץ על תא דולק כדי לפתוח אותו</span></p>
      ${first ? `<button class="go" id="first"><small>להתחיל עם</small><span>${name(first)}</span></button>` : ''}
      <div class="two"><button id="res">${at.from === 'find' ? 'חזרה לתוצאות' : 'חזרה'}</button><button id="list">כרשימה</button></div></section>`;
  $('#res').onclick = () => history.back();
  $('#list').onclick = () => list(at.head, xs);
  $('#first')?.addEventListener('click', () => start(first, 'area'));
  tags([]);
  frame();
  if (!brain) return;
  const key = ids.join();
  if (brain.mode.k !== 'hits' || brain.seen !== key) brain.hits(ids);
  brain.seen = key;
  names(ids, true);
  brain.onplay = null;
  brain.onpick = (i) => i >= 0 && visit(i);
}
/** למה הפרויקט בנוי ככה. קודם היה רק במחשב */
function decision() {
  const d = decisions().find((x) => x.id === at.id);
  if (!d) return history.back();
  app.className = 'page';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `${bar()}<p class="eyebrow">החלטה בפרויקט</p><h1>${esc(d.t)}</h1><p class="lead">${esc(d.idea)}</p>
    <h2>${d.known === false ? 'מה כנראה הוביל לזה' : 'הסיבה'}</h2><p>${esc(d.why)}</p><h2>המחיר</h2><p>${esc(d.price)}</p><h2>מה היה אפשר אחרת</h2><p>${esc(d.alt)}</p>
    ${d.parts?.some((id) => byId(id)) ? '<button class="alt" id="where">לראות במוח איפה זה בקוד</button>' : ''}`;
  scrollTo(0, 0);
  wire();
  $('#where')?.addEventListener('click', () =>
    over({ s: 'map', head: d.t, from: 'decision', hits: d.parts.filter(byId), cell: null }),
  );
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
        store.set(mineKey('skip'), JSON.stringify(skips));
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
  if (innerWidth !== w0 && shown() && sync.ready) render(true);
  w0 = innerWidth;
});
/* הגופן נטען אחרי הציור הראשון, והגבהים משתנים */
document.fonts?.addEventListener('loadingdone', () => sync.ready && shown() && sheet.hidden && render(true));
if (sync.ready) {
  prefs();
  load();
  go({});
  seen = Date.now();
  void refresh();
} else setup();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
