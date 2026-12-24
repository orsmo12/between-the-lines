import { Brain } from './brain.js';
import { stage } from './scene.js';
import { Sync } from './sync.js';
import { tomorrow, turn } from '../core/level';
import { askText } from '../look/ask.js';
import { complete, FIELD, index, search } from '../look/search.js';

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
    /* due = הקלף של החזרות נבחר במסך המסלולים */
    due: false,
    q: '',
    scope: '',
    fresh: false,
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
  at.route = +(store.get(mineKey('route')) ?? -1);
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
  due: 'הגיע הזמן לרענן',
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
  learned = null;
}
const dues = () => parts.filter(isDue).sort((a, b) => b.w - a.w),
  /** מה השתנה בקוד בשבוע האחרון ויש עליו הסבר. החדש קודם, ועד 6 */
  weeks = () =>
    parts
      .filter((p) => p.x && !p.table && p.c && Date.now() - +new Date(p.c) < WEEK)
      .sort((a, b) => +new Date(b.c) - +new Date(a.c) || b.w - a.w)
      .slice(0, 6),
  stops = () => (B().routes[at.route]?.s ?? []).map((i) => parts[i]);
/** מה הדבר הבא. קודם באותו מקום, אחר כך מה שדילגת עליו, ואז שאר הפרויקט. לא נתקעים במסלול שנגמר */
function nextOf(id) {
  const ok = (p) => p.id !== id && (isDue(p) || open4(p)),
    here =
      at.pool === 'due'
        ? dues()
        : at.pool === 'week'
          ? weeks()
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
const main = () => at.s === 'route' || at.s === 'map',
  /* החיפוש במפה קורה מעל המוח. החיפוש בלימוד הוא רשימה לקריאה */
  shown = () => at.s !== 'find' || at.scope === 'map',
  /* הסבר, שאלה והחלטה: המוח למעלה והטקסט מתחתיו */
  learning = () => !main() && at.s !== 'find';
/** שני המסכים הראשיים. רק בהם רואים את שם הפרויקט ואת הניווט למטה. בכל מסך אחר יש "חזרה" למעלה */
const base = () => main() && at.cell === null && (at.s === 'map' ? !at.hits : !at.open);
function dot() {
  const s = sync.status(),
    b = $('#sync');
  b.hidden = !sync.ready || !base();
  b.className = s.k;
  b.textContent = s.s;
  const w = $('#which');
  w.hidden = !sync.ready || !base();
  w.className = s.k;
  if (!w.hidden) w.querySelector('b').textContent = B().title ?? B().project;
}
/** כל הפרויקטים, וכמה כבר הבנת בכל אחד */
function projects() {
  const P = sync.projects();
  const st = sync.status();
  open(
    `<h2>פרויקטים</h2><ul class="projects">${P.map(({ name, title, parts: ps, here }) => {
      const told = ps.filter((p) => p.x),
        got = told.filter((p) => p.v >= 2).length,
        due = ps.filter(isDue).length,
        on = name === sync.where.project;
      return `<li><button data-proj="${esc(name)}"${on ? ' aria-current="true"' : ''}><b>${esc(title)}</b>
        <small>${here ? (got ? `הבנת ${got} מתוך ${told.length}` : `${told.length} הסברים, עוד לא התחלת`) + (due ? `. ${due === 1 ? 'אחד לרענן היום' : `${due} לרענן היום`}` : '') : 'עוד לא ירד לטלפון'}</small>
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
    )}</ul><p class="soft" id="perr" role="status">${P.length > 1 ? '' : 'פרויקט נוסף יופיע כאן אחרי שייכתבו עליו הסברים.'}</p><button class="sync ${st.k}" data-sync><i></i>${esc(st.s)}${sync.fresh.at ? `. נבדק ${clock(sync.fresh.at)}` : ''}</button>`,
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
      s: at.s === 'map' ? 'map' : 'route',
      due: false,
      open: false,
      stop: null,
      area: null,
      cell: null,
      play: null,
      q: '',
      from: '',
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
  Object.assign(at, next, next.s === 'lesson' ? { step: 0 } : null);
  if (main()) history.replaceState({ at: snap(), d: 0, over: history.state?.over }, '');
  else history.pushState({ at: snap(), d: depth() + 1 }, '');
  render();
  app.focus({ preventScroll: true });
}
/* התקדמת? כשחוזרים למסלול הוא עובר לתחנה הבאה. אחרי טעות נשארים, כדי לראות את הסימן */
let moved = false,
  /** החלק שענית עליו נכון. החזרה למסלול ממשיכה מהתחנה שאחריו, ולא מתחילת המסלול */
  learned = null;
/** התחנה הבאה אחרי החלק שהבנת שעוד צריכה עבודה. אם אין כזו, null, ואז current() מחליט */
function nextStop(s) {
  const k = learned ? s.findIndex((p) => p.id === learned) : -1;
  if (k < 0) return null;
  const rest = s.map((p, i) => [p, i]).slice(k + 1);
  const hit = rest.find(([p]) => (isDue(p) || open4(p)) && !skipped(p)) ?? rest.find(([p]) => p.v < 2);
  return hit ? hit[1] : null;
}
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
    if (main() && moved) at.stop = at.s === 'route' && at.open ? nextStop(stops()) : null;
    if (main()) learned = null;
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
  if ('sync' in b.dataset) syncSheet();
};
addEventListener('keydown', (e) => e.key === 'Escape' && !sheet.hidden && shut());

let reading = 0;
function render(keep) {
  clearTimeout(reading);
  $('#nav').hidden = !base();
  document.body.toggleAttribute('data-base', base());
  document.querySelectorAll('#nav button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.go === at.s));
  $('#gl').hidden = $('#tags').hidden = $('#names').hidden = !shown();
  document.body.dataset.at = at.s;
  delete document.body.dataset.play;
  document.body.removeAttribute('data-scrolled');
  dot();
  ({ route, map, find, lesson, test, decision })[at.s](keep);
  if (!shown()) brain?.stop();
  else if (!brain?.on) brain?.start();
}
$('#nav').onclick = (e) => {
  const s = e.target.closest('button')?.dataset.go;
  if (s) root({ s, open: false, due: false, from: '', area: null, cell: null, stop: null, play: null, hits: null });
};
/** כמה מהמסך תפוס למעלה ולמטה. המוח מתמקם במה שנשאר */
function frame() {
  if (!brain) return;
  const top = (app.querySelector('header') ?? app.querySelector('.top'))?.getBoundingClientRect(),
    card = document.querySelector('.card, .deck, .seek #hits')?.getBoundingClientRect();
  brain.free = { top: top?.bottom ?? 50, bottom: innerHeight - (card?.top ?? innerHeight - 80) };
}
/** שמות על המוח עצמו, צמודים לתאים */
/* "ה-AI" לא נשבר לשתי שורות */
const whole = (html) => html.replace(/[^\s<>]+-[^\s<>]+/g, '<span class="nb">$&</span>');
const namesBox = $('#names');
/** שמות שמופיעים כשמתקרבים. must = תאים שתמיד מקבלים שם, close = גם כל מה שקרוב למצלמה, או המרחק שממנו זה מתחיל, num = מספרי תחנות */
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
    left = s.filter((x) => x.v < 2).length,
    act = isDue(p)
      ? p.x.r.code
        ? 'מצא את הבאג'
        : 'לרענן את הזיכרון'
      : p.v >= 2
        ? 'לקרוא שוב'
        : p.x
          ? p.miss
            ? 'לנסות שוב'
            : 'ללמוד את זה'
          : '';
  app.innerHTML = `${bar(false)}${head(R)}
    <section class="card" aria-live="polite">
      ${line(s, k)}
      <p class="line"><span>תחנה ${k + 1} מתוך ${s.length}</span>${chip(p)}</p>
      <h2 class="name">${name(p)}</h2>
      ${R.p?.length && !(s[k + 1] && brain && innerHeight > 700) ? `<dl><dt>מעביר הלאה</dt><dd>${esc(R.p[k + 1])}</dd></dl>` : ''}
      ${left ? '' : '<p>סיימת את המסלול. כל התחנות דולקות.</p>'}
      ${act ? `<button class="go" id="act">${act}</button>` : '<p class="soft">עוד אין הסבר לתחנה הזו.</p>'}
      <div class="two"><button id="prev"${k ? '' : ' disabled'}>הקודמת</button><button id="whole">כל הדרך</button><button id="next"${k < s.length - 1 ? '' : ' disabled'}>הבאה</button></div></section>`;
  wire();
  app.style.setProperty('--hue', color(p));
  const step = (d) => s[k + d] && go({ s: 'route', stop: k + d, play: null });
  $('#act')?.addEventListener('click', () => start(p, 'route'));
  $('#prev').onclick = () => step(-1);
  $('#next').onclick = () => step(1);
  $('#pick').onclick = routes;
  $('#whole').onclick = () => roam('all', k);
  /* במסך נמוך אין מקום לתווית שעל הדרך, ולכן היא עוברת לכרטיס */
  tags([
    { at: R.s[k], cls: `ring here ${mark(p)}`, html: '' },
    ...(s[k + 1] ? [{ at: R.s[k + 1], cls: `ring ${mark(s[k + 1])}`, html: '' }] : []),
    { at: R.s[k], cls: 'cur', side: true, grow: s[k + 1] ? 1 : 0.5, html: `<b>${name(p)}</b>` },
    ...(s[k + 1]
      ? [
          { at: R.s[k + 1], cls: 'nxt', side: true, grow: 0, html: `<span>${name(s[k + 1])}</span>` },
          ...(R.p?.[k + 1] && innerHeight > 700
            ? [{ at: [R.s[k], R.s[k + 1]], cls: 'pass', html: `<small>מעביר הלאה</small>${esc(R.p[k + 1])}` }]
            : []),
        ]
      : []),
  ]);
  frame();
  if (brain) {
    brain.leg(R.s, R.r, k);
    names([], false);
    /* נגעת במוח? הכרטיס מתכווץ, והמסלול כולו פתוח לשיטוט */
    brain.onplay = () => roam('free', k);
    brain.onpick = (i) => (i === R.s[k + 1] ? step(1) : i >= 0 && i !== R.s[k] && visit(i));
  }
}
/** השאלה של המסלול. לחיצה פותחת את רשימת התחנות והמסלולים */
const head = (R) =>
  `<header><button class="pick" id="pick" aria-haspopup="dialog"><h1>${esc(R.q)}</h1><span aria-hidden="true"></span></button></header>`;
/** התחנות כקו. אותו ציור במסך הראשי, במסלול ובזמן הלימוד */
const line = (s, k) =>
  `<div class="long" aria-hidden="true"><span class="stops">${s.map((x, i) => `<i class="${mark(x)}${i === k ? ' on' : ''}" data-c="${color(x)}"></i>`).join('')}</span></div>`;
/** שיטוט במוח הוא צעד משלו, ולכן "חזרה" מחזירה לתחנה */
function roam(play, stop) {
  at.stop = stop;
  history.replaceState({ ...history.state, at: snap() }, '');
  at.play = play;
  history.pushState({ at: snap(), d: 0, over: true }, '');
  render();
}
/** נפתח מעל רשימת המסלולים: "חזרה" מחזירה אליה, ושאלה שנסגרת מחזירה למסלול עצמו (ולכן d נשאר 0) */
function openRoute(i, stop = null) {
  store.set(mineKey('route'), i);
  Object.assign(at, { s: 'route', route: i, open: true, due: false, hits: null, stop, cell: null, play: null });
  history.pushState({ at: snap(), d: 0, over: true }, '');
  render();
  app.focus({ preventScroll: true });
}
const GLASS =
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="5.6"/><path d="M13.2 13.2 17 17"/></svg>',
  ON =
    '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>',
  calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  center = (e, behavior) => e?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm() ? 'instant' : behavior });
/** מדיניות האבטחה חוסמת style בתוך HTML, ולכן הצבעים נקבעים מכאן */
const paint = (box) => box.querySelectorAll('[data-c]').forEach((e) => e.style.setProperty('--c', e.dataset.c));
/** שורה שמחליקים הצידה. rest מקבל את מה שנעצר הכי קרוב לאמצע */
function rail(box, rest) {
  let wait = 0;
  box.onscroll = () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      if (!box.isConnected) return;
      const off = (c) => {
        const b = c.getBoundingClientRect();
        return Math.abs(b.left + b.width / 2 - innerWidth / 2);
      };
      rest([...box.children].reduce((a, c) => (off(c) < off(a) ? c : a)));
    }, 90);
  };
}
/** המסך הראשי של "ללמוד": שורה של מסלולים, כל אחד כקו תחנות. זה שבאמצע דולק במוח */
function hub() {
  const due = dues(),
    week = weeks(),
    /* שני פריטים מיוחדים לפני המסלולים: מה לרענן, ומה השתנה בקוד */
    sp = { due, week },
    all = B().routes.map((r, i) => {
      const s = r.s.map((j) => parts[j]),
        got = s.filter((p) => p.v >= 2).length;
      return { ...r, i, st: s, got, k: got === s.length ? 'done' : s.some((p) => p.v || p.miss) ? 'mid' : 'new' };
    }),
    /* קודם מה שבאמצע, אחר כך מה שעוד לא התחלת, ובסוף מה שכבר למדת */
    order = [...all].sort((a, b) => 'mid new done'.indexOf(a.k) - 'mid new done'.indexOf(b.k)),
    say = (r) =>
      r.k === 'done' ? 'למדת את כל המסלול' : r.k === 'mid' ? `הבנת ${r.got} מתוך ${r.st.length} תחנות` : 'עוד לא התחלת';
  if (at.due && !sp[at.due === true ? 'due' : at.due].length) at.due = false;
  if (at.due === true) at.due = 'due';
  if (!all[at.route]) at.route = order[0]?.i ?? 0;
  app.className = 'route';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `<header><h1 class="sr">ללמוד</h1><button class="ask" id="ask">מה תרצה להבין?${GLASS}</button></header>
    <section class="deck">${
      all.length
        ? `<div class="rail">${[
            ['due', due, due.length === 1 ? 'אחד לרענן היום' : `${due.length} לרענן היום`],
            ['week', week, 'מה השתנה בקוד השבוע'],
          ]
            .filter(([, xs]) => xs.length)
            .map(
              ([k, xs, t]) =>
                `<button class="tile" data-due="${k}"><span class="stops" aria-hidden="true">${xs
                  .slice(0, 4)
                  .map((p) => `<i class="${k === 'due' ? 'done' : mark(p)}" data-c="${color(p)}"></i>`)
                  .join('')}</span><b>${t}</b></button>`,
            )
            .join('')}${order
            .map(
              (r) =>
                `<button class="tile long ${r.k}" data-route="${r.i}"><span class="stops" aria-hidden="true">${r.st.map((p) => `<i class="${mark(p)}" data-c="${color(p)}"></i>`).join('')}</span><b>${whole(esc(r.q))}</b><span class="sr">${say(r)}</span></button>`,
            )
            .join('')}</div><button class="next" id="act"></button>`
        : '<p class="none">עוד אין מסלולים בפרויקט הזה. אפשר לחפש למעלה, או ללמוד מהמפה.</p>'
    }</section>`;
  paint(app);
  $('#ask').onclick = () => look4('learn');
  const tiles = [...app.querySelectorAll('.tile')],
    mine = (t) => ('due' in t.dataset ? at.due === t.dataset.due : !at.due && +t.dataset.route === at.route),
    /* ברשימה המיוחדת: הראשון שעוד לא הבנת, ואם הבנת הכול, הראשון */
    first = (k) => sp[k].find((p) => k === 'due' || p.v < 2) ?? sp[k][0];
  tags([]);
  names([], true); // מתקרבים? מופיעים שמות, כמו במפה
  /** מה שנבחר: נדלק במוח, והכפתור למטה ממשיך בדיוק ממנו */
  const pick = () => {
    const r = all[at.route],
      p = at.due ? first(at.due) : r.st[current(r.st)];
    history.replaceState({ ...history.state, at: snap() }, '');
    tiles.forEach((t) => t.setAttribute('aria-pressed', mine(t)));
    const b = $('#act');
    b.style.setProperty('--c', color(p));
    b.innerHTML = `<span><small>${at.due === 'due' ? 'לרענן את' : at.due ? 'השתנה השבוע:' : r.k === 'done' ? 'לקרוא שוב' : r.k === 'mid' ? 'להמשיך עם' : 'להתחיל עם'}</small><b>${whole(name(p))}</b></span><i>${ON}</i>`;
    b.hidden = !p.x;
    b.onclick = () => start(p, at.due || 'route');
    if (!brain) return;
    const fresh = brain.mode.k !== 'many' || brain.wide !== innerWidth || !brain.on;
    brain.wide = innerWidth;
    if (at.due) {
      if (fresh) brain.many([], 0, true);
      brain.lit(sp[at.due].map((x) => parts.indexOf(x)));
    } else if (fresh || brain.seen !== r.i) brain.many([r], 0.95, fresh);
    brain.seen = at.due ? null : r.i;
  };
  frame();
  if (brain) {
    brain.onplay = null;
    brain.onpick = (i) => {
      const k = at.due ? -1 : all[at.route].s.indexOf(i);
      if (k >= 0) openRoute(at.route, k);
      else if (i >= 0) visit(i);
    };
  }
  if (!all.length) return brain?.home();
  tiles.forEach(
    (t) =>
      (t.onclick = () => {
        if (!mine(t)) return center(t, 'smooth');
        at.due ? start(first(at.due), at.due) : openRoute(at.route);
      }),
  );
  rail(app.querySelector('.rail'), (t) => {
    if (mine(t)) return;
    if ('due' in t.dataset) at.due = t.dataset.due;
    else Object.assign(at, { due: false, route: +t.dataset.route });
    pick();
  });
  center(tiles.find(mine), 'instant');
  pick();
}
/** משחקים במוח: מסובבים, מתקרבים, ונוגעים בכל תא. התחנות ממוספרות, וגם תאים שהדרך עוברת בהם מקבלים שם */
function play(R) {
  const s = stops(),
    k = Math.min(at.stop ?? current(), s.length - 1);
  app.style.setProperty('--hue', color(s[k]));
  app.innerHTML = `${bar(false)}${head(R)}
    <section class="card small"><p class="line"><span>לחץ על תא כדי לפתוח אותו</span>${at.play === 'all' ? '' : '<button id="whole">כל הדרך</button>'}</p></section>`;
  wire();
  $('#pick').onclick = routes;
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
  app.innerHTML = `${bar(false)}<section class="card"><p class="line"><span>${esc(B().areas[c.a].name)}</span>${chip(c)}</p><h2>${c.table ? 'הטבלה ' : ''}${label(c)}</h2>
    <p class="soft">${rel}.${inFile ? ` נמצא בקובץ <bdi dir="ltr">${esc(file(c).split('/').at(-1))}</bdi>.` : ''}</p>
    ${c.x ? `<button class="go" id="act">${isDue(c) ? 'לרענן את הזיכרון' : c.v >= 2 ? 'לקרוא שוב' : 'ללמוד את זה'}</button>` : '<button class="go" id="askc">לשאול את Claude על זה</button>'}</section>`;
  wire();
  $('#act')?.addEventListener('click', () => start(c, 'area'));
  $('#askc')?.addEventListener('click', () => askClaude(c));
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
/** מה כדאי לראות במפה. מוצג בחיפוש כל עוד לא הקלדת. מבט שאין בו כלום לא מופיע */
function looks() {
  const cells = parts.filter((p) => !p.table).sort((a, b) => b.w - a.w),
    n = (xs, one, more) => (xs.length === 1 ? one : more(xs.length)),
    week = cells.filter((p) => p.c && Date.now() - +new Date(p.c) < WEEK),
    wait = cells.filter(isDue),
    wrong = cells.filter((p) => p.miss && p.v < 2),
    big = cells.filter((p) => p.x && p.v < 2 && !p.no).slice(0, 8),
    got = cells.filter((p) => p.v >= 2);
  return [
    { k: 'due', xs: wait, t: n(wait, 'אחד לרענן היום', (c) => `${c} לרענן היום`), head: 'מה לרענן היום' },
    { k: 'miss', xs: wrong, t: n(wrong, 'טעית בחלק אחד', (c) => `טעית ב-${c} חלקים`), head: 'איפה טעית' },
    { k: 'week', xs: week, t: n(week, 'חלק אחד השתנה השבוע', (c) => `${c} חלקים השתנו השבוע`), head: 'מה השתנה השבוע' },
    { k: 'big', xs: big, t: 'הכי חשוב שעוד לא הבנת', head: 'הכי חשוב שעוד לא הבנת' },
    { k: 'done', xs: got, t: n(got, 'החלק שכבר הבנת', (c) => `${c} חלקים שכבר הבנת`), head: 'מה שכבר הבנת' },
  ].filter((l) => l.xs.length);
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
    .sort((a, b) => b.w - a.w);
  if (!A.some((x) => x.i === at.area)) at.area = null;
  app.className = 'map';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `<h1 class="sr">המפה של ${esc(B().title ?? B().project)}</h1><button class="glass" id="ask" aria-label="חיפוש במפה">${GLASS}</button>
    <section class="deck"><div id="about" aria-live="polite"></div>
      <div class="areas"><button data-a="">הכול</button>${A.map((x) => `<button data-a="${x.i}" data-c="${x.color}">${esc(x.name)}</button>`).join('')}</div></section>`;
  paint(app);
  $('#ask').onclick = () => look4('map');
  const tabs = [...app.querySelectorAll('.areas button')],
    num = (e) => (e.dataset.a === '' ? null : +e.dataset.a);
  /** תחום אחד דולק, או הכול. השורה עצמה לא מצוירת מחדש, כדי שלא תקפוץ */
  const pick = (area, behavior = 'smooth') => {
    at.area = area;
    history.replaceState({ ...history.state, at: snap() }, '');
    const a = A.find((x) => x.i === area);
    tabs.forEach((e) => {
      e.setAttribute('aria-pressed', num(e) === area);
      if (num(e) === area) center(e, behavior);
    });
    $('#about').innerHTML = a
      ? `<p>${esc(a.text)}</p>${a.told.length ? `<button id="told">${a.got ? `הבנת ${a.got} מתוך ${a.told.length} הסברים` : a.told.length === 1 ? 'הסבר אחד' : `${a.told.length} הסברים`}</button>` : '<p class="soft">עוד אין כאן הסברים.</p>'}`
      : '';
    $('#told')?.addEventListener('click', () => list(a.name, a.told));
    frame();
    if (!brain) return;
    const key = `${area}|${innerWidth}`;
    /* רענון ברקע לא מזיז את המצלמה */
    if (brain.mode.k !== 'home' || brain.seen !== key || !brain.on) brain.home(area);
    brain.seen = key;
    /* מרחוק רואים שמות של תחומים. כשמתקרבים הם מתחלפים בשמות של תאים */
    tags(
      a
        ? []
        : A.map((x) => ({
            at: brain.mid(parts.flatMap((p, i) => (p.a === x.i ? [i] : []))).multiplyScalar(1.25),
            cls: 'area',
            tint: x.color,
            area: x.i,
            html: `<i></i>${esc(x.name)}`,
          })),
    );
    names(
      (a?.told ?? []).slice(0, 8).map((p) => parts.indexOf(p)),
      true,
    );
  };
  tabs.forEach((e) => (e.onclick = () => pick(num(e) === at.area ? null : num(e))));
  pick(at.area, 'instant');
  if (!brain) return;
  brain.onplay = null;
  brain.onpick = (i, x, y) => {
    const t = brain.labels.find((l) => l.box && x > l.box[0] - 8 && x < l.box[2] + 8 && y > l.box[1] - 8 && y < l.box[3] + 8);
    if (t) return pick(t.area);
    if (i < 0) return;
    /* מרחוק קודם תחום, ואז תא. תא עם הסבר, או כשכבר התקרבת, נפתח ישר */
    at.area === null && !parts[i].x && brain.far() ? pick(parts[i].a) : visit(i);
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
/** כל מה שאפשר להשלים אליו, החשוב קודם */
let heads = null;
function titles(scope) {
  if (heads?.of !== ixOf || heads.scope !== scope)
    heads = {
      of: ixOf,
      scope,
      all: [
        ...B().routes.map((r) => r.q),
        ...parts
          .filter((p) => p.x)
          .sort((a, b) => b.w - a.w)
          .map((p) => p.x.t),
        ...decisions().map((d) => d.t),
        ...(scope === 'map' ? [...B().areas.map((a) => a.name), ...parts.flatMap((p) => p.h ?? [])] : []),
      ],
    };
  return heads.all;
}
/** נפתח מעל המסך שממנו באת. בלימוד מחפשים מה להבין, ובמפה איפה זה נמצא */
const look4 = (scope) => over({ s: 'find', scope, q: '', fresh: true, cell: null, hits: null });
/* המקלדת של הטלפון מכסה את המסך בלי לשנות את הגובה שלו, ולכן הגובה הפנוי נמדד לבד */
const room = () => document.documentElement.style.setProperty('--vh', `${visualViewport?.height ?? innerHeight}px`);
room();
visualViewport?.addEventListener('resize', () => {
  room();
  if (at.s === 'find' && at.scope === 'map' && brain) {
    frame();
    brain.home(null);
    found();
  }
});
function find() {
  const map = at.scope === 'map';
  app.className = map ? 'find seek' : 'find';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `<header><h1 class="sr">${map ? 'חיפוש במפה' : 'מה תרצה להבין?'}</h1>
      <div class="box"><input id="q" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${map ? 'חלק, קובץ או מילה' : 'מה תרצה להבין?'}" aria-label="חיפוש" value="${esc(at.q)}" /><span class="ghost"><span aria-hidden="true"></span><button tabindex="-1" aria-label="להשלים"></button></span></div>
      <button id="x" aria-label="לסגור את החיפוש"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m2 2 12 12M14 2 2 14"/></svg></button></header>
    <div id="hits" role="region" aria-label="תוצאות"></div>`;
  const q = $('#q'),
    [typed, more] = app.querySelector('.ghost').children;
  let wait = 0;
  const ghost = () => {
    book();
    typed.textContent = q.value;
    /* בלי השלמה כשהסמן באמצע, או כשאין לה מקום */
    more.textContent = q.selectionEnd === q.value.length ? complete(titles(at.scope), q.value) : '';
    if (typed.parentElement.scrollWidth > typed.parentElement.clientWidth + 1) more.textContent = '';
  };
  const typing = () => {
    ghost();
    clearTimeout(wait);
    wait = setTimeout(() => {
      at.q = q.value;
      remember();
      found();
    }, 90);
  };
  const take = () => {
    q.value += more.textContent;
    typing();
    q.focus();
  };
  q.oninput = typing;
  more.onpointerdown = (e) => e.preventDefault(); // המקלדת נשארת פתוחה
  more.onclick = take;
  /* "חיפוש" במקלדת: קודם משלים, ואם אין מה להשלים סוגר אותה כדי לראות את התוצאות */
  q.onkeydown = (e) => {
    if (e.isComposing) return;
    if ((e.key === 'Enter' || e.key === 'Tab') && more.textContent) {
      e.preventDefault();
      take();
    } else if (e.key === 'Enter') q.blur();
  };
  $('#x').onclick = () => history.back();
  if (map) {
    tags([]);
    names([], true); // מתקרבים? מופיעים שמות, כמו במפה
    frame();
    if (brain) {
      brain.home(null);
      brain.seen = null;
      brain.onplay = null;
      brain.onpick = (i) => i >= 0 && openHit(parts[i].id);
    }
  } else scrollTo(0, 0);
  ghost();
  found();
  if (at.fresh) {
    at.fresh = false;
    remember();
    q.focus();
  }
}
/** "חזרה" מהסבר מחזירה לאותן תוצאות */
const remember = () => history.replaceState({ ...history.state, at: snap() }, '');
function found() {
  const box = $('#hits');
  if (!box) return;
  const map = at.scope === 'map',
    asked = at.q.trim(),
    /* בלימוד רק מה שיש מה לקרוא עליו. במפה גם קבצים ופונקציות */
    rs = asked
      ? search(book(), asked, 60)
          .filter((r) => map || !byId(r.id) || byId(r.id).x)
          .slice(0, map ? 20 : 12)
      : [],
    lit = (bits) => bits.map(([t, on]) => (on ? `<mark>${esc(t)}</mark>` : esc(t))).join(''),
    row = (attr, head, side, said = '') =>
      `<li><button ${attr}><span><b>${whole(head)}</b>${side}</span>${said ? `<span class="said">${said}</span>` : ''}</button></li>`,
    hit = (r, i) => {
      const at0 = `data-hit="${esc(r.id)}"`;
      if (r.id.startsWith('route:')) {
        const x = B().routes[r.id.slice(6)];
        return row(at0, esc(x.q), `<small>מסלול, ${x.s.length} תחנות</small>`);
      }
      if (r.id.startsWith('dec:'))
        return row(at0, esc(decisions().find((x) => x.id === r.id.slice(4)).t), '<small>החלטה</small>');
      const p = byId(r.id);
      return row(
        at0,
        p.table ? `הטבלה ${label(p)}` : label(p),
        `<small class="spot" data-c="${color(p)}">${esc(B().areas[p.a].name)}</small>`,
        /* המשפט שעונה על השאלה, רק לתוצאות הראשונות. אחר כך הכותרות מספיקות */
        !map && i < 3 && p.x ? lit(r.bits) : '',
      );
    };
  box.innerHTML = rs.length
    ? `<ul>${rs.map(hit).join('')}</ul><button class="askc" id="askq">לא מצאת? לשאול את Claude</button>`
    : asked
      ? '<p>לא מצאתי משהו שמתאים. נסה מילה אחרת, או שם של פונקציה או קובץ.</p><button class="askc" id="askq">לשאול את Claude</button>'
      : `<ul>${
          map
            ? looks()
                .map((l) => row(`data-look="${l.k}"`, l.t, ''))
                .join('')
            : [
                ...B().routes.map((x, i) => row(`data-hit="route:${i}"`, esc(x.q), `<small>מסלול, ${x.s.length} תחנות</small>`)),
                ...decisions().map((d) => row(`data-hit="dec:${esc(d.id)}"`, esc(d.t), '<small>החלטה</small>')),
              ]
                .slice(0, 7)
                .join('')
        }</ul>`;
  paint(box);
  box.scrollTop = 0;
  box.querySelectorAll('[data-hit]').forEach((b) => (b.onclick = () => openHit(b.dataset.hit)));
  box.querySelectorAll('[data-look]').forEach((b) => (b.onclick = () => look(b.dataset.look)));
  const cells = rs.filter((r) => byId(r.id)).map((r) => r.id);
  /* במפה התאים נדלקים תוך כדי הקלדה */
  if (map && brain) {
    const on = cells.slice(0, 12).map((id) => parts.findIndex((p) => p.id === id));
    if (on.length) brain.lit(on);
    else if (brain.mode.k === 'hits') {
      brain.mode = { k: 'home', area: null };
      brain.light();
    }
  }
  $('#askq')?.addEventListener('click', () => {
    const text = askText({
      project: B().project,
      repo: B().code?.repo,
      ask: asked,
      near: cells.slice(0, 6).map((id) => byId(id).x?.t ?? last(byId(id))),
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
    /* המסלול נפתח מעל המסך הראשי, ולא מעל החיפוש */
    return void ((after = () => openRoute(+id.slice(6))), history.go(-depth()));
  if (id.startsWith('dec:')) return go({ s: 'decision', id: id.slice(4) });
  const p = byId(id);
  /* מהחיפוש באים לקרוא, ולכן נפתח ההסבר ולא השאלה, גם כשמחכה חזרה */
  p.x ? go({ s: 'lesson', id, pool: 'area', peek: false }) : over({ s: 'map', cell: parts.indexOf(p), hits: null, from: 'find' });
}
/** חלקים שדולקים יחד במוח, עם שמות: תוצאות חיפוש, החלטה, או מבט מהמפה */
function inBrain() {
  const ids = at.hits.map((id) => parts.findIndex((p) => p.id === id)).filter((i) => i >= 0),
    xs = ids.map((i) => parts[i]),
    first = at.from === 'map' && xs.find((p) => isDue(p) || open4(p));
  app.className = 'map lens';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `${bar(false)}<header><h1>${esc(at.head)}</h1></header>
    <section class="card small"><p class="line"><span>לחץ על תא דולק כדי לפתוח אותו</span></p>
      ${first ? `<button class="go" id="first"><small>להתחיל עם</small><span>${name(first)}</span></button>` : ''}
      <button class="alt" id="list">לראות כרשימה</button></section>`;
  wire();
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
  app.className = 'page learn';
  app.style.setProperty('--hue', '#eef1f6');
  app.innerHTML = `${bar()}<p class="eyebrow">החלטה בפרויקט</p><h1>${esc(d.t)}</h1><p class="lead">${esc(d.idea)}</p>
    <h2>${d.known === false ? 'מה כנראה הוביל לזה' : 'הסיבה'}</h2><p>${esc(d.why)}</p><h2>המחיר</h2><p>${esc(d.price)}</p><h2>מה היה אפשר אחרת</h2><p>${esc(d.alt)}</p>
    ${d.parts?.some((id) => byId(id)) ? '<button class="alt" id="where">לראות את זה במוח המלא</button>' : ''}`;
  scrollTo(0, 0);
  wire();
  above(
    0.36,
    d.parts?.filter(byId).map((id) => parts.indexOf(byId(id))),
  );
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
/** באיזו תחנה במסלול נמצאים עכשיו. -1 = ההסבר לא נפתח מתוך מסלול */
const station = () => (at.pool === 'route' && at.s !== 'decision' ? stops().findIndex((p) => p.id === at.id) : -1);
/** השורה העליונה בכל מסך שאינו ראשי: "חזרה" צעד אחד, "לצאת" עד המסך הראשי, ובאמצע התחנות */
const bar = (learn = true) => {
    const k = learn ? station() : -1,
      s = stops();
    return `<div class="top"><button id="back">חזרה</button>${
      k < 0
        ? ''
        : `<span class="stops" role="img" aria-label="תחנה ${k + 1} מתוך ${s.length}">${s.map((p, i) => `<i class="${mark(p)}${i === k ? ' on' : ''}" data-c="${color(p)}"></i>`).join('')}</span>`
    }<button id="home">${depth() > 1 ? 'לצאת' : ''}</button></div>${learn ? '<div class="scene" aria-hidden="true"></div><button id="refocus" hidden>להחזיר את המוח למקום</button>' : ''}`;
  },
  wire = () => {
    /* מסלול שלא נפתח מתוך הרשימה: אין לאן לחזור בהיסטוריה, ולכן עוברים אליה */
    $('#back').onclick = () =>
      depth() || history.state?.over ? history.back() : go({ open: false, cell: null, hits: null, play: null });
    $('#home').onclick = home;
    $('#home').hidden = depth() < 2;
    paint(app);
  };
/**
 * המוח שמעל הטקסט. size = איזה חלק מהמסך הוא מקבל, ids = התאים שמדובר עליהם, talk = יש סצנה ולכן צריך לה מקום.
 * אותם כללים כמו במפה: מסובבים, מתקרבים ומקבלים שמות, ונגיעה בתא אחר פותחת אותו.
 */
function above(size, ids = [], talk = false) {
  const H = Math.round(brain ? innerHeight * size : talk ? 170 : 60),
    i = ids[0],
    k = station(),
    R = B().routes[at.route];
  app.style.setProperty('--stage', `${H}px`);
  app.classList.toggle('talk', talk);
  if (!brain) return;
  const space = (on) => (brain.free = { top: 52, bottom: innerHeight - H + on }),
    /* אחרי גלילה הטקסט מכסה את המוח, ואין טעם לצייר אותו */
    covered = () => learning() && (scrollY > H - 30 ? brain.on && brain.stop() : brain.on || brain.start());
  onscroll = () => {
    document.body.toggleAttribute('data-scrolled', learning() && scrollY > 24);
    covered();
  };
  const near = ids.length && at.s !== 'decision' ? [...new Set([...brain.N[i].up, ...brain.N[i].down])] : [],
    num = k >= 0 ? new Map(R.s.map((x, n) => [x, n + 1])) : undefined,
    side = k >= 0 ? [R.s[k + 1], R.s[k - 1]].filter((x) => x !== undefined) : near.filter((j) => parts[j].x).slice(0, 3),
    /* בזמן קריאה רק מה ששייך להסבר: התחנות שלפני ואחרי, או שכנים שיש עליהם הסבר. נגעת במוח? מופיעים כל השמות */
    rest = () => (at.s === 'decision' ? names(ids, false) : names([i, ...side], false, num)),
    all = () => (at.s === 'decision' ? names(ids, 2.6) : names([...new Set([i, ...side, ...near])], 2.6, num));
  const aim = () => {
    space(talk ? 104 : 18);
    $('#refocus').hidden = true;
    delete document.body.dataset.play;
    if (at.s === 'decision') {
      brain.hits(ids);
      rest();
    } else {
      if (k >= 0) brain.lay(R.s, R.r);
      brain.cell(i, k >= 0, 2.1);
      if (k >= 0) brain.path.children.forEach((t) => (t.material.uniforms.on.value = t.userData.k === k ? 1 : 0.25));
      rest();
    }
    brain.seen = null;
  };
  tags(ids.slice(0, 1).map((at0) => ({ at: at0, cls: at.s === 'decision' ? '' : `ring here ${mark(parts[at0])}`, html: '' })));
  if (!ids.length) return brain.home(null);
  aim();
  $('#refocus').onclick = aim;
  /* משחקים במוח? הסצנה זזה הצידה עד שחוזרים */
  brain.onplay = () => {
    if (document.body.dataset.play) return;
    document.body.dataset.play = '1';
    $('#refocus').hidden = false;
    space(56); // מקום לכפתור שמחזיר את המוח
    all();
  };
  brain.onpick = (j) => (j < 0 || j === i ? aim() : over({ s: 'map', cell: j, hits: null, from: at.s }));
  return aim;
}
/** הסצנה של שאלה נמצאת לפי הנוסח שלה. שאלה שנוסחה מחדש לא מקבלת סצנה ישנה */
const sceneOf = (p) => sync.scenes[p.id];
function lesson() {
  const p = here(),
    x = p.x,
    q = which(p);
  const tale = sceneOf(p)?.steps ?? [],
    /* מה הכפתור הראשי עושה בסוף ההסבר */
    [id, said] = at.peek
      ? ['ret', 'חזרה לשאלה']
      : p.v >= 2
        ? ['on', 'סיימתי לקרוא']
        : q
          ? ['ask', q === 'second' ? 'לנסות שאלה אחרת' : 'לבדוק אותי']
          : ['on', 'להמשיך הלאה'],
    end = `<button class="go" id="${id}">${said}</button>`,
    skips = id === 'ask' ? '<button class="alt" id="skip">לדלג</button>' : '',
    wait = !at.peek && p.v < 2 && !q ? '<p class="soft">כבר ראית את התשובה, ולכן השאלה תחזור מחר.</p>' : '',
    full = `<p>${esc(x.idea)}</p>${x.ex ? `<p class="ex">למשל: ${esc(x.ex)}</p>` : ''}`;
  app.className = 'page learn';
  app.style.setProperty('--hue', color(p));
  app.innerHTML = `${bar()}<h1>${whole(esc(x.t))}</h1>
    ${tale.length ? '<p class="lead say" aria-live="polite"></p>' : `<div class="lead">${full}</div>`}
    <div class="more">${tale.length ? `<details><summary>כל ההסבר בכתב</summary>${full}</details>` : ''}
    <details><summary>למה ככה</summary><p>${x.whyKnown === false ? 'הסיבה לא נרשמה. זה מה שהיה נשבר בלי החלק הזה: ' : ''}${esc(x.why)}</p>${x.alt ? `<h3>מה היה אפשר אחרת</h3><p>${esc(x.alt)}</p>` : ''}</details>
    ${x.lines?.length ? `<details><summary>השורות החשובות בקוד</summary>${x.lines.map(([c, t]) => `<pre dir="ltr">${esc(c)}</pre><p>${esc(t)}</p>`).join('')}</details>` : ''}
    <button class="askc" id="askc">לשאול את Claude על זה</button>${tale.length ? skips : ''}</div>
    ${wait}<footer>${
      tale.length
        ? `<div class="walk"><button id="prev">אחורה</button><span class="count"></span><button id="next" aria-label="הלאה">${ON}</button>${end}</div>`
        : end + skips
    }</footer>`;
  scrollTo(0, 0);
  wire();
  const i = parts.indexOf(p),
    aim = above(tale.length ? 0.44 : 0.36, [i], tale.length > 0);
  if (tale.length) {
    const draw = stage(app.querySelector('.scene'), calm),
      step = (n, first) => {
        at.step = n;
        history.replaceState({ ...history.state, at: snap() }, '');
        const last = n === tale.length - 1;
        if (document.body.dataset.play) aim?.();
        app.querySelector('.say').textContent = tale[n].say;
        app.querySelector('.count').textContent = `צעד ${n + 1} מתוך ${tale.length}`;
        $('#prev').disabled = !n;
        $('#next').hidden = last;
        $(`.walk #${id}`).hidden = !last;
        draw(tale[n]);
        if (!first) brain?.spark(i);
      };
    $('#prev').onclick = () => step(at.step - 1);
    $('#next').onclick = () => step(at.step + 1);
    step(Math.min(at.step ?? 0, tale.length - 1), true);
  }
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
  const tale = q.code ? null : sceneOf(p)?.ask?.[q.q];
  app.className = 'page learn';
  app.style.setProperty('--hue', color(p));
  app.innerHTML = `${bar()}${
    q.code
      ? `<h1>מצא את הבאג</h1><p>שינינו שורה אחת בקוד. לחץ עליה. יש לך שני ניסיונות.</p><p class="soft">תזכורת: ${esc(x.idea)}</p><div class="code" dir="ltr">${q.code.map((l, i) => (l.trim() ? `<button data-i="${i}">${esc(l)}</button>` : '<s></s>')).join('')}</div>`
      : `<h1 class="q">${esc(q.q)}</h1><div class="opts">${q.o.map((o, i) => `<button data-i="${i}">${esc(o)}</button>`).join('')}</div>`
  }<div id="say" role="status"></div><div class="two" id="help"><button id="peek">לקרוא את ההסבר</button><button id="skip">לדלג</button></div>`;
  scrollTo(0, 0);
  wire();
  const aim = above(q.code ? 0.24 : tale ? 0.38 : 0.3, [parts.indexOf(p)], !!tale),
    draw = tale && stage(app.querySelector('.scene'), calm);
  draw?.(tale.before);
  /* אחרי התשובה רואים מה באמת קורה, גם למי שטעה */
  const reveal = () => {
    if (document.body.dataset.play) aim?.();
    draw?.(tale.after);
  };
  $('#peek').onclick = () => go({ s: 'lesson', peek: true });
  $('#skip').onclick = () => {
    skip(p);
    onward(nextOf(p.id));
  };
  const right = q.code ? q.row : q.a,
    picks = was?.picks ?? [];
  const show = () =>
    app.querySelectorAll('[data-i]').forEach((e) => {
      const i = +e.dataset.i,
        over = picks.includes(right) || picks.length >= (q.code ? 2 : 1);
      if (picks.includes(i) && i !== right) e.classList.add('no');
      if (over && i === right) e.classList.add('yes');
      if (over && !q.code && i !== right && !picks.includes(i)) e.hidden = true;
      e.disabled = over || picks.includes(i);
    });
  if (was) {
    show();
    reveal();
    return finish(p, was.ok, q, was);
  }
  app.querySelectorAll('[data-i]').forEach(
    (b) =>
      (b.onclick = () => {
        picks.push(+b.dataset.i);
        show();
        const ok = picks.at(-1) === right;
        if (!ok && q.code && picks.length < 2) return void ($('#say').innerHTML = '<p>לא השורה הזו. עוד ניסיון אחד.</p>');
        const r = { picks, ok };
        answered.set(at.key, r);
        delete skips[p.id];
        store.set(mineKey('skip'), JSON.stringify(skips));
        sync.answer(p, at.kind === 'review' ? 'review' : 'question', ok);
        load();
        moved = ok;
        learned = ok ? p.id : null;
        const now = here();
        if (ok && now.v > p.v) brain?.spark(parts.indexOf(now));
        Object.assign(r, { v: now.v, due: now.due, more: which(now) === 'second' });
        finish(now, ok, q, r);
        reveal();
        if (q.code) $('#say').scrollIntoView({ block: 'end', behavior: calm() ? 'instant' : 'smooth' });
      }),
  );
}
function finish(p, ok, q, r) {
  const review = at.kind === 'review',
    next = nextOf(p.id),
    again = !ok && !review && r.more && which(p) === 'second';
  $('#help').hidden = true;
  app.querySelector('.stops .on')?.setAttribute('class', `${mark(p)} on`);
  $('#say').innerHTML = `<h2>${ok ? (review ? 'זה נשאר אצלך' : 'נכון, התא נדלק') : 'עוד לא'}</h2>
    <p>${q.code ? `השורה המקורית:</p><pre dir="ltr">${esc(q.was)}</pre><p>` : esc(q.because)}</p>
    <p class="soft"><span id="saved"></span>. ${
      ok
        ? `נשאל שוב ${when(r.due)}, כדי לוודא שזה נשאר.`
        : review
          ? 'נשאל על זה שוב מחר.'
          : again
            ? 'אפשר לקרוא שוב, ולענות על שאלה אחרת.'
            : 'השאלה תחזור מחר.'
    }</p>
    ${again ? '<button class="go" id="retry">לקרוא שוב ולנסות</button>' : next ? '<button class="go" id="more">עוד אחד</button>' : '<button class="go" id="end">לסיים</button>'}
    ${again ? (next ? '<button class="alt" id="more">להמשיך הלאה</button>' : '') : '<button class="alt" id="see">לקרוא את ההסבר</button>'}
    <button class="askc" id="askc">עוד לא ברור? לשאול את Claude</button>`;
  saved();
  $('#retry')?.addEventListener('click', () => go({ s: 'lesson', peek: false }));
  $('#see')?.addEventListener('click', () => go({ s: 'lesson', peek: true }));
  $('#more')?.addEventListener('click', () => onward(next));
  $('#end')?.addEventListener('click', home);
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
document.fonts?.addEventListener('loadingdone', () => sync.ready && shown() && !learning() && sheet.hidden && render(true));
if (sync.ready) {
  prefs();
  load();
  go({});
  seen = Date.now();
  void refresh();
} else setup();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
