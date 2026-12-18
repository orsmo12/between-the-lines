import { Sync } from './sync.js';
import { Brain } from './brain.js';

const $ = (q) => document.querySelector(q),
  app = $('#app'),
  sheet = $('#sheet'),
  esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  store = {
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
        /* רק נוחות. בלי זה פותחים תמיד את המסלול הראשון */
      }
    },
  };
const sync = new Sync(),
  brain = new Brain($('#gl'));
let parts = [],
  at = { s: 'route', route: +(store.get('btl.route') ?? 0) || 0, stop: null, area: null, id: null };
/* אחרי טעות ראית כבר את התשובה, ולכן החלק הזה מחכה למחר */
const missed = new Map(),
  today = () => new Date().toDateString();
const B = () => sync.brain,
  color = (p) => B().areas[p.a].color,
  isDue = (p) => p.v >= 2 && !!p.due && +new Date(p.due) <= Date.now() && !!p.x?.r,
  canLearn = (p) => p.x && p.v < 2 && missed.get(p.id) !== today(),
  name = (p) => esc(p.x?.t ?? p.id.split('::').at(-1));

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
  brain.data(parts, B().edges, B().areas);
  if (at.route >= B().routes.length) at.route = 0;
}
async function refresh() {
  await sync.run();
  synced();
}
/* לא מחליפים מסך למי שבאמצע קריאה או שאלה. רק הנתונים והשורה למעלה מתעדכנים */
function synced() {
  if (!sync.ready) return;
  load();
  dot();
  if (at.s === 'route' || at.s === 'map') render(true);
}
function dot() {
  const s = sync.status(),
    b = $('#sync');
  b.hidden = !sync.ready || !['route', 'map'].includes(at.s);
  b.className = s.k;
  b.textContent = s.s;
}
const clock = (d) => {
  const x = new Date(d),
    t = x.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  return x.toDateString() === today()
    ? `היום ב-${t}`
    : `${x.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })} ב-${t}`;
};
let back = null;
function open(html) {
  back = document.activeElement;
  sheet.innerHTML = `<div class="in">${html}<button class="alt" data-x>לסגור</button></div>`;
  sheet.hidden = false;
  sheet.querySelector('button').focus();
}
const shut = () => {
  sheet.hidden = true;
  back?.focus?.();
};
$('#sync').onclick = () => {
  const s = sync.status();
  open(`<h2>${esc(s.s)}</h2><p>${esc(s.l)}</p>
    <dl><dt>הטלפון בדק</dt><dd>${sync.fresh.at ? clock(sync.fresh.at) : 'עוד לא'}</dd><dt>המחשב שלח</dt><dd>${clock(B().at)}</dd></dl>
    <button class="go" data-now>לבדוק עכשיו</button><button class="alt" data-forget>לנתק את הטלפון</button>`);
};
sheet.onclick = async (e) => {
  const b = e.target.closest('button');
  if (e.target === sheet || (b && 'x' in b.dataset)) return shut();
  if (!b) return;
  if ('now' in b.dataset) {
    b.disabled = true;
    b.textContent = 'בודק...';
    await refresh();
    shut();
    $('#sync').click();
  }
  if ('forget' in b.dataset) {
    const lost = sync.mine.filter((x) => !x.sent).length;
    if (b.dataset.forget || !lost) return sync.forget();
    b.dataset.forget = '1';
    b.textContent = `${lost === 1 ? 'תשובה אחת לא נשלחה ותימחק' : `${lost} תשובות לא נשלחו ויימחקו`}. לנתק בכל זאת`;
  }
  if (b.dataset.r) {
    shut();
    store.set('btl.route', b.dataset.r);
    go({ s: 'route', route: +b.dataset.r, stop: null });
  }
};
addEventListener('keydown', (e) => e.key === 'Escape' && !sheet.hidden && shut());

function go(next) {
  Object.assign(at, next);
  render();
  if (!['route', 'map'].includes(at.s) || !history.state) {
    if (['route', 'map'].includes(at.s)) history.replaceState({ s: at.s }, '');
    else history.pushState({ s: at.s }, '');
  }
  app.focus({ preventScroll: true });
}
/* כפתור החזרה של הטלפון יוצא מהשאלה אל המסלול, ולא סוגר את האפליקציה */
let home = 'route';
addEventListener('popstate', () => {
  if (!sync.ready) return;
  if (!sheet.hidden) shut();
  at.s = home;
  render();
});
function render(keep) {
  const main = at.s === 'route' || at.s === 'map';
  if (main) home = at.s;
  $('#nav').hidden = !main;
  document.querySelectorAll('#nav button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.go === at.s));
  $('#gl').hidden = !main;
  $('#gl').classList.toggle('far', at.s === 'route');
  if (at.s === 'map') brain.start();
  else {
    brain.stop();
    if (main) {
      brain.area = null;
      brain.size();
    }
  }
  dot();
  ({ route, map, lesson, test })[at.s](keep);
}
$('#nav').onclick = (e) => {
  const s = e.target.closest('button')?.dataset.go;
  if (s) go({ s, area: null, stop: null });
};

/* ---- המסלול: כל תחנה היא תא, ועל כל חיבור כתוב מה עובר ממנה לבאה ---- */
const GAP = 158,
  TOP = 190;
const jitter = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
function nerve(x, y, n, len, c, o, w, r) {
  let out = '';
  const arm = (x, y, a, l, w, deep) => {
    const k = Math.max(2, Math.round(l / 11));
    let d = `M${x.toFixed(0)} ${y.toFixed(0)}`;
    for (let i = 0; i < k; i++) {
      a += (r() - 0.5) * 0.84;
      x += (Math.cos(a) * l) / k;
      y += (Math.sin(a) * l) / k;
      d += `L${x.toFixed(0)} ${y.toFixed(0)}`;
      if (!deep && i === k >> 1) arm(x, y, a + (r() < 0.5 ? -0.8 : 0.8), l / 2, w * 0.7, true);
    }
    out += `<path d="${d}" stroke="${c}" stroke-opacity="${o}" stroke-width="${w}"/><circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${1.2 + w / 2}" fill="${c}" fill-opacity="${o}"/>`;
  };
  for (let i = 0; i < n; i++) arm(x, y, (i * 2 * Math.PI) / n + (r() - 0.5) * 0.5, len * (0.7 + r() * 0.6), w, false);
  return out;
}
function route(keep) {
  const R = B().routes[at.route];
  app.className = 'route';
  if (!R) return void (app.innerHTML = '<p class="lead pad">עוד אין מסלולים בפרויקט הזה. אפשר ללמוד מהמפה.</p>');
  const s = R.s.map((i) => parts[i]),
    next = s.findIndex((p) => isDue(p) || p.v < 2),
    cur = next < 0 ? s.length - 1 : next,
    sel = at.stop ?? cur,
    W = Math.min(560, innerWidth),
    X = s.map((_, k) => (k % 2 ? W * (0.27 + 0.025 * (k % 3)) : W * (0.72 + 0.015 * (k % 3)))),
    Y = s.map((_, k) => TOP + k * GAP),
    H = TOP + (s.length - 1) * GAP + 330,
    r = jitter(11 + at.route),
    done = (k) => s[k].v >= 2;
  let axon = '',
    defs = '',
    halo = '',
    cells = '';
  for (let k = 0; k < s.length - 1; k++) {
    const m = (Y[k] + Y[k + 1]) / 2,
      lit = done(k),
      line = (d) => `M${X[k]} ${Y[k]}C${X[k] + d * 2} ${m + d} ${X[k + 1] - d * 2} ${m - d} ${X[k + 1]} ${Y[k + 1]}`;
    defs += `<linearGradient id="g${k}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${color(s[k])}"/><stop offset="1" stop-color="${color(s[k + 1])}"/></linearGradient>`;
    for (const d of [-7, 0, 6])
      axon += `<path d="${line(d)}" stroke="${lit ? `url(#g${k})` : '#4a5468'}" stroke-opacity="${d ? 0.4 : lit ? 0.95 : 0.75}" stroke-width="${d ? 1.2 : 3}"/>`;
    if (lit)
      axon += `<path class="run" d="${line(0)}" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray="14 190"/>`;
  }
  s.forEach((p, k) => {
    const c = color(p),
      hot = k === sel,
      on = done(k) || k === cur;
    if (on) {
      defs += `<radialGradient id="h${k}"><stop stop-color="${c}" stop-opacity=".75"/><stop offset=".35" stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
      halo += `<circle cx="${X[k]}" cy="${Y[k]}" r="${k === cur ? 86 : 52}" fill="url(#h${k})"/>`;
    }
    cells += nerve(X[k], Y[k], k === cur ? 11 : 8, k === cur ? 44 : 32, on ? c : '#8b96a8', on ? 0.85 : 0.32, on ? 1.6 : 1.2, r);
    const R0 = k === cur ? 17 : 11;
    cells += `<circle cx="${X[k]}" cy="${Y[k]}" r="${R0}" fill="${k === cur && !done(k) ? '#fff' : done(k) ? c : '#0b0e16'}" stroke="${on ? c : '#8b96a8'}" stroke-width="3"/>${hot ? `<circle cx="${X[k]}" cy="${Y[k]}" r="${R0 + 7}" stroke="#eef1f6" stroke-width="2"/>` : ''}`;
  });
  const top = keep ? (app.querySelector('.scroll')?.scrollTop ?? null) : null,
    p = s[sel],
    act = isDue(p) ? (p.x.r.code ? 'מצא את הבאג' : 'חזרה קצרה') : p.v >= 2 ? 'לקרוא שוב' : p.x ? 'ללמוד את זה' : '';
  app.innerHTML = `<header><button class="pick" id="pick" aria-haspopup="dialog"><h1>${esc(R.q)}</h1>${B().routes.length > 1 ? '<span aria-hidden="true"></span>' : ''}</button></header>
    <div class="scroll"><div class="path" id="path">
      <svg aria-hidden="true" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none"><defs>${defs}</defs>${halo}${axon}${cells}</svg>
      ${s
        .slice(0, -1)
        .map((_, k) =>
          R.p[k + 1]
            ? `<span class="pass${done(k) ? ' lit' : ''}" data-y="${(Y[k] + Y[k + 1]) / 2}" data-c="${color(s[k])}">${esc(R.p[k + 1])}</span>`
            : '',
        )
        .join('')}
      ${s.map((p, k) => `<button class="cell${k === cur ? ' cur' : ''}${done(k) || k === cur ? ' lit' : ''}" data-k="${k}" data-x="${X[k]}" data-y="${Y[k]}" aria-pressed="${k === sel}"><span>${name(p)}</span></button>`).join('')}
    </div></div>
    <section class="card" aria-live="polite"><h2>${name(p)}</h2>${R.p.length ? `<dl><dt>מקבל</dt><dd>${esc(R.p[sel])}</dd><dt>מעביר</dt><dd>${esc(R.p[sel + 1])}</dd></dl>` : ''}
      ${next < 0 && at.stop === null ? '<p>סיימת את המסלול. כל התחנות דולקות.</p>' : ''}
      ${act ? `<button class="go" id="act">${act}</button>` : '<p class="soft">עוד אין הסבר לתחנה הזו.</p>'}</section>`;
  /* מדיניות האבטחה חוסמת style בתוך HTML, ולכן המיקום נקבע מכאן */
  $('#path').style.cssText = `width:${W}px;height:${H}px`;
  app.querySelectorAll('.pass').forEach((e) => {
    e.style.top = `${e.dataset.y - 16}px`;
    e.style.setProperty('--c', e.dataset.c);
  });
  app.querySelectorAll('.cell').forEach((e) => {
    const x = +e.dataset.x,
      right = x > W / 2,
      span = e.firstElementChild.style;
    e.style.top = `${e.dataset.y - 42}px`;
    span.left = `${right ? 18 : x + 56}px`;
    span.width = `${right ? x - 74 : W - x - 72}px`;
    e.onclick = () => {
      at.stop = +e.dataset.k;
      route(true);
      app.querySelector(`[data-k="${at.stop}"]`)?.focus({ preventScroll: true });
    };
  });
  const box = app.querySelector('.scroll');
  box.scrollTop = top ?? Math.max(0, Y[sel] - 250);
  $('#act')?.addEventListener('click', () => start(p));
  $('#pick').onclick = () =>
    B().routes.length > 1 &&
    open(
      `<h2>המסלולים</h2><ul>${B()
        .routes.map((x, i) => {
          const n = x.s.filter((j) => parts[j].v >= 2).length;
          return `<li><button data-r="${i}"${i === at.route ? ' aria-current="true"' : ''}><b>${esc(x.q)}</b><small>${n === x.s.length ? 'הושלם' : n ? `הבנת ${n === 1 ? 'תחנה אחת' : `${n} תחנות`}` : 'עוד לא התחלת'}</small></button></li>`;
        })
        .join('')}</ul>`,
    );
}

/* ---- המפה: המוח עצמו, והפס שמדליק תחום ---- */
function map(keep) {
  const A = B().areas.map((a, i) => {
      const xs = parts.filter((p) => p.a === i && !p.table),
        w = xs.reduce((z, p) => z + p.w, 0);
      return { ...a, i, xs, w, s: w ? (100 * xs.reduce((z, p) => z + (p.w * p.v) / 4, 0)) / w : 0 };
    }),
    list = A.filter((a) => a.w > 0).sort((a, b) => b.w - a.w),
    n = parts.filter((p) => !p.table && p.v >= 2).length,
    a = at.area === null ? null : A[at.area],
    next = a && [...a.xs].sort((x, y) => isDue(y) - isDue(x) || y.w - x.w).find((p) => isDue(p) || canLearn(p));
  if (keep && a && app.querySelector('.card h2')?.textContent === a.name) return;
  app.className = 'map';
  app.innerHTML = `<header><h1>${a ? esc(a.name) : n ? `הבנת כבר ${n === 1 ? 'חלק אחד' : `${n} חלקים`}` : 'המוח של הפרויקט'}</h1>
    <div class="bar">${list.map((x) => `<button data-a="${x.i}" aria-label="${esc(x.name)}" aria-pressed="${at.area === x.i}"><i><b></b></i></button>`).join('')}</div></header>
    ${a ? `<section class="card"><h2 class="sr">${esc(a.name)}</h2><p>${esc(a.text)}</p>${next ? `<p class="soft">הבא: ${name(next)}</p><button class="go" id="act">${isDue(next) ? 'לחזור על זה' : a.s ? 'להמשיך כאן' : 'להתחיל כאן'}</button>` : '<p class="soft">אין כאן כרגע הסבר חדש.</p>'}</section>` : '<p class="hint">לחץ על צבע בפס, והתחום יידלק</p>'}`;
  app.querySelectorAll('.bar button').forEach((e, k) => {
    const x = list[k];
    e.style.flexGrow = x.w;
    e.style.setProperty('--c', x.color);
    e.querySelector('b').style.width = x.s ? `max(4px,${x.s}%)` : '0';
    e.classList.toggle('off', a && x.i !== a.i);
    e.onclick = () => {
      at.area = at.area === x.i ? null : x.i;
      map();
      app.querySelector(`[data-a="${x.i}"]`)?.focus();
    };
  });
  app.style.setProperty('--hue', a?.color ?? '#eef1f6');
  brain.area = at.area;
  if (brain.calm.matches) brain.draw();
  $('#act')?.addEventListener('click', () => start(next));
}

/* ---- לימוד: הסבר, ואז שאלה אחת ---- */
function start(p) {
  go(isDue(p) ? { s: 'test', id: p.id, kind: 'review' } : { s: 'lesson', id: p.id });
}
const here = () => parts.find((p) => p.id === at.id);
function lesson() {
  const p = here(),
    x = p.x;
  app.className = 'page';
  app.style.setProperty('--hue', color(p));
  app.innerHTML = `<button class="back" id="back">חזרה</button><p class="eyebrow">${esc(B().areas[p.a].name)}</p><h1>${esc(x.t)}</h1>
    <p class="lead">${esc(x.idea)}</p>${x.ex ? `<div class="ex"><h2>לדוגמה</h2><p>${esc(x.ex)}</p></div>` : ''}
    <details><summary>${x.whyKnown === false ? 'מה היה נשבר בלי זה' : 'למה ככה'}</summary><p>${esc(x.why)}</p></details>
    <details><summary>מה היה אפשר אחרת</summary><p>${esc(x.alt)}</p></details>
    ${x.lines?.length ? `<details><summary>השורות החשובות בקוד</summary>${x.lines.map(([c, t]) => `<pre dir="ltr">${esc(c)}</pre><p>${esc(t)}</p>`).join('')}</details>` : ''}
    <footer>${p.v >= 2 ? '<button class="go" id="ok">סיימתי לקרוא</button>' : missed.get(p.id) === today() ? '<p class="soft">השאלה תחזור מחר.</p>' : '<button class="go" id="ask">הבנתי, לבדוק אותי</button>'}</footer>`;
  scrollTo(0, 0);
  $('#back').onclick = () => history.back();
  $('#ok')?.addEventListener('click', () => history.back());
  $('#ask')?.addEventListener('click', () => {
    Object.assign(at, { s: 'test', kind: 'question' });
    history.replaceState({ s: 'test' }, '');
    render();
  });
}
function test() {
  const p = here(),
    q = at.kind === 'review' ? p.x.r : { q: p.x.q, o: p.x.o, a: p.x.a, because: p.x.because };
  app.className = 'page';
  app.style.setProperty('--hue', color(p));
  app.innerHTML = `<button class="back" id="back">חזרה</button><p class="eyebrow">${esc(p.x.t)}</p>${
    q.code
      ? `<h1>מצא את הבאג</h1><p>שינינו שורה אחת בקוד. לחץ עליה. יש לך שני ניסיונות.</p><div class="code" dir="ltr">${q.code.map((l, i) => `<button data-i="${i}">${esc(l) || '&nbsp;'}</button>`).join('')}</div>`
      : `<h1 class="q">${esc(q.q)}</h1><div class="opts">${q.o.map((o, i) => `<button data-i="${i}">${esc(o)}</button>`).join('')}</div>`
  }<div id="say" role="status"></div>`;
  scrollTo(0, 0);
  $('#back').onclick = () => history.back();
  let left = q.code ? 2 : 1;
  const right = q.code ? q.row : q.a;
  app.querySelectorAll('[data-i]').forEach(
    (b) =>
      (b.onclick = () => {
        const ok = +b.dataset.i === right;
        if (!ok) {
          b.classList.add('no');
          b.disabled = true;
          if (--left) return void ($('#say').innerHTML = '<p>לא השורה הזו. עוד ניסיון אחד.</p>');
        }
        app.querySelectorAll('[data-i]').forEach((e) => {
          e.disabled = true;
          if (+e.dataset.i === right) e.classList.add('yes');
        });
        finish(p, ok, q);
      }),
  );
}
function finish(p, ok, q) {
  const kind = at.kind;
  if (!ok && kind === 'question') missed.set(p.id, today());
  sync.answer(p, kind, ok);
  parts = sync.parts();
  brain.data(parts, B().edges, B().areas);
  const R = B().routes[at.route],
    pool = home === 'map' ? parts.filter((x) => x.a === p.a) : (R?.s.map((i) => parts[i]) ?? []),
    next = pool.find((x) => x.id !== p.id && (isDue(x) || canLearn(x)));
  $('#say').innerHTML = `<h2>${ok ? (kind === 'review' ? 'זה נשאר אצלך' : 'התא נדלק') : 'זה קורה'}</h2>
    <p>${q.code ? `השורה המקורית:</p><pre dir="ltr">${esc(q.was)}</pre><p>` : esc(q.because)}</p>
    <p class="soft">${!ok || kind === 'question' ? 'נחזור לזה מחר, כדי לוודא שזה נשאר.' : 'נחזור לזה רק בעוד זמן, כדי לוודא שזה נשאר.'}</p>
    ${next ? '<button class="go" id="more">עוד אחד</button>' : ''}<button class="alt" id="end">מספיק להיום</button>`;
  $('#say').scrollIntoView({ block: 'end', behavior: brain.calm.matches ? 'auto' : 'smooth' });
  at.stop = null;
  $('#more')?.addEventListener('click', () => {
    Object.assign(at, isDue(next) ? { s: 'test', kind: 'review', id: next.id } : { s: 'lesson', id: next.id });
    history.replaceState({ s: at.s }, '');
    render();
  });
  $('#end').onclick = () => history.back();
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
  if (innerWidth !== w0 && at.s === 'route' && sync.ready) route(true);
  w0 = innerWidth;
});
if (sync.ready) {
  load();
  go({});
  seen = Date.now();
  void refresh();
} else setup();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
