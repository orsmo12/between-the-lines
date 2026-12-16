// מפת השורות. כל קובץ הוא שורה, כל פונקציה היא מילה בשורה. שטח = משקל, שטח צבוע = הבנה
const vs = acquireVsCodeApi(), $ = s => document.querySelector(s), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const sheet = $('#sheet'), side = $('#side'), crumb = $('#crumb'), calm = matchMedia('(prefers-reduced-motion:reduce)');
const st = vs.getState() ?? {}; let D, view = st.view ?? null, sel = st.sel ?? null, byId = new Map(), nodes = new Map(), order = [];
const pct = n => (n > 0 && n < 1 ? Math.max(.1, n).toFixed(1) : Math.round(n)) + '%', base = p => p.split('/').pop();
const keep = () => vs.setState({ view, sel });
const code = t => { const b = el('bdi'); b.dir = 'ltr'; b.append(el('code', '', t)); return b; };
const glyph = (l, o = {}) => { const t = document.createElement('template'); t.innerHTML = D.glyphs[`${l}${o.self ? 's' : ''}${o.changed ? 'c' : ''}`]; return t.content.firstChild; };
const fileOf = p => D.files.find(f => f.path === p), weight = us => us.reduce((a, u) => a + u.w, 0), known = us => { const w = weight(us); return w ? 100 * us.reduce((a, u) => a + u.w * u.level / 4, 0) / w : 0; };

/** שורות לתצוגה הנוכחית: כל הפרויקט, או קובץ אחד שכל פונקציה בו היא שורה */
function sections() {
  if (view) { const f = fileOf(view); return [{ name: '', rows: f.units.map(u => ({ key: 'u:' + u.id, label: u.label, target: u.id, units: [u], w: u.w })) }]; }
  return D.tiers.map(t => ({ name: t.name, rows: D.files.filter(f => f.tier === t.id).sort((a, b) => weight(b.units) - weight(a.units)).map(f => ({ key: 'f:' + f.path, label: base(f.path), file: f.path, units: f.units, w: weight(f.units) })) })).filter(s => s.rows.length);
}
/** שני טורים באותו קנה מידה, כדי ששטח יהיה שווה למשקל בכל המפה */
function columns(secs, wide) {
  if (!wide) return [secs];
  if (secs.length > 1) return [[secs[0]], secs.slice(1)];
  const rows = secs[0].rows, total = rows.reduce((a, r) => a + r.w, 0); let a = 0, i = 0;
  while (i < rows.length - 1 && a + rows[i].w / 2 < total / 2) a += rows[i++].w;
  return rows.length < 4 ? [secs] : [[{ name: secs[0].name, rows: rows.slice(0, i) }], [{ name: '', rows: rows.slice(i) }]];
}
function place(k, make, css) {
  let e = nodes.get(k), fresh = !e;
  if (fresh) { e = make(); nodes.set(k, e); sheet.append(e); }
  if (fresh) { e.classList.add('fresh'); requestAnimationFrame(() => requestAnimationFrame(() => e.classList.remove('fresh'))); }
  for (const p in css) e.style[p] = css[p] + 'px';
  e._live = true; return e;
}
function draw() {
  const W = sheet.clientWidth, H = sheet.clientHeight, wide = W >= 620, secs = sections(), cols = columns(secs, wide), gap = 36, gut = Math.min(8 + 6.8 * Math.max(...secs.flatMap(s => s.rows.map(r => r.label.length))), W * .3, 190), HEAD = 30, PAD = 2;
  const cw = (W - gap * (cols.length - 1)) / cols.length, bw = cw - gut - 10;
  const fixed = c => c.reduce((a, s) => a + (s.name ? HEAD : 0) + s.rows.length * PAD + 14, 0), sum = c => c.reduce((a, s) => a + s.rows.reduce((x, r) => x + r.w, 0), 0);
  let k = Math.min(...cols.map(c => (H - fixed(c)) / sum(c))); // פיקסלים לכל אחוז
  const min = (wide ? 460 : 620) / Math.max(...cols.map(sum)); if (k < min) k = min;
  for (const e of nodes.values()) e._live = false;
  order = []; let deep = 0;
  cols.forEach((c, ci) => {
    const x0 = ci * (cw + gap); let y = 0;
    for (const s of c) {
      if (s.name) { const h = place('h:' + s.name, () => el('h2', 'tier', s.name), { left: x0, top: y, width: cw }); h.dir = 'rtl'; y += HEAD; }
      for (const r of s.rows) {
        const h = r.w * k, show = h >= 11;
        const lab = place('l:' + r.key, () => { const b = el('button', 'lab'); b.tabIndex = -1; b.append(el('code', '', r.label)); b.onclick = () => r.file ? select('file:' + r.file) : select(r.target); b.ondblclick = () => r.file ? enter(r.file) : act('open', r.target); return b; }, { left: x0, top: y + h / 2 - 8, width: gut });
        lab.classList.toggle('tiny', !show); lab.title = r.file ?? r.label; lab._units = r.units;
        let x = x0 + gut + 10; const rw = weight(r.units) || 1;
        for (const u of r.units) {
          const w = bw * u.w / rw;
          const b = place('b:' + u.id, () => { const b = el('div', 'blk'); b.append(el('i'), el('s')); b.setAttribute('role', 'button'); b.tabIndex = -1; b.onclick = () => select(u.id); b.ondblclick = () => view ? act('open', u.id) : enter(byId.get(u.id).file); b.onmouseenter = () => hover(u.id); b.onmouseleave = () => hover(null); return b; }, { left: x, top: y, width: Math.max(.6, w - (w > 3 ? 1 : .3)), height: Math.max(1, h) });
          b.className = 'blk' + (h >= 13 ? ' ruled' : '') + (u.level ? ' on' : '') + (u.self && u.level ? ' self' : '') + (u.changed ? ' changed' : '') + (b.classList.contains('fresh') ? ' fresh' : '');
          b.firstChild.style.height = u.level * 25 + '%'; b._id = u.id;
          b.setAttribute('aria-label', `${u.label}, ${base(u.file)}, ${D.levels[u.level]}${u.changed ? ', השתנה' : ''}`);
          order.push(b); x += w;
        }
        y += h + PAD;
      }
      y += 14;
    }
    deep = Math.max(deep, y);
  });
  for (const [key, e] of nodes) if (!e._live) { nodes.delete(key); e.remove(); }
  $('#tall').style.height = deep - 14 + 'px';
  const now = order.find(b => b._id === sel) ?? order[0]; if (now) now.tabIndex = 0;
  relate(sel); header(); panel();
}
function related(id) { const u = byId.get(id); return u ? new Set([id, ...u.uses, ...u.usedBy]) : null; }
function relate(id) {
  const set = id?.startsWith('file:') ? new Set(fileOf(id.slice(5))?.units.map(u => u.id)) : id ? related(id) : null;
  sheet.classList.toggle('focus', !!set);
  for (const b of order) { b.classList.toggle('rel', !!set?.has(b._id)); b.classList.toggle('sel', b._id === sel); }
  for (const e of nodes.values()) if (e._units) e.classList.toggle('rel', !!set && e._units.some(u => set.has(u.id)));
}
let wait; const tip = $('#tip');
function hover(id) {
  clearTimeout(wait); wait = setTimeout(() => relate(id ?? sel), id ? 60 : 120);
  const u = byId.get(id), b = nodes.get('b:' + id); tip.hidden = !u; if (!u) return;
  tip.replaceChildren(el('code', '', u.label), el('span', '', base(u.file)));
  const r = b.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; tip.style.top = (r.bottom + 34 > innerHeight ? r.top - 32 : r.bottom + 6) + 'px';
}
const act = (a, id) => vs.postMessage({ a, id });
function select(id) { sel = id; keep(); relate(id); panel(); const b = nodes.get('b:' + id); if (b) { order.forEach(o => o.tabIndex = -1); b.tabIndex = 0; b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); } }
function enter(p) { view = p; if (!byId.get(sel) || byId.get(sel).file !== p) sel = null; tip.hidden = true; keep(); draw(); sheet.parentElement.scrollTop = 0; }
function up() { if (sel) { sel = null; keep(); relate(null); panel(); } else if (view) { sel = 'file:' + view; view = null; keep(); draw(); } }

function header() {
  crumb.replaceChildren();
  if (view) { const b = el('button', 'link', 'כל הפרויקט'); b.onclick = () => { sel = null; view = null; keep(); draw(); }; crumb.append(b, code(view)); }
  else crumb.append(el('span', '', 'כל שורה היא קובץ, וכל מילה בה היא פונקציה. גדול יותר = חשוב יותר.'));
}
function list(title, ids) {
  const out = []; if (!ids.length) return out;
  const ul = el('ul'); for (const i of ids.slice(0, 7)) { const u = byId.get(i); if (!u) continue; const li = el('li'), b = el('button', 'link'); b.append(code(u.label)); b.title = u.file; b.onclick = () => { if (view && u.file !== view) { view = null; keep(); } sel = i; keep(); draw(); }; li.append(b); ul.append(li); }
  if (ids.length > 7) ul.append(el('li', 'soft', `ועוד ${ids.length - 7}`));
  if (ul.children.length) out.push(el('h3', '', title), ul); return out;
}
function button(t, f, main) { const b = el('button', 'btn' + (main ? ' main' : ''), t); b.onclick = f; return b; }
function panel() {
  const u = byId.get(sel), f = sel?.startsWith('file:') ? fileOf(sel.slice(5)) : view && !u ? fileOf(view) : null, out = [];
  if (u) {
    const n = el('p', 'name'); n.append(code(u.label)); const w = el('p', 'soft'); w.append(code(u.file));
    out.push(glyph(u.level, u), n, w, el('p', 'lvl', D.levels[u.level] + (u.self && u.level ? ', לפי סימון שלך' : '')));
    if (u.changed) { const c = el('p'); c.append(el('span', 'edit', 'השתנה מאז שלמדת אותו')); out.push(c); }
    if (u.doc) { const d = el('p', 'doc', u.doc); d.dir = 'auto'; out.push(d); }
    const row = el('div', 'row'); row.append(button(u.level >= 2 && !u.changed ? 'להסביר למה' : 'ללמוד את זה', () => act('study', u.id), true), button('לקוד', () => act('open', u.id))); out.push(row);
    out.push(...list('משתמשים בו', u.usedBy), ...list('נעזר ב', u.uses));
  } else if (f) {
    const n = el('p', 'name'); n.append(code(f.path)); out.push(n, el('p', 'lvl', `הבנת ${pct(known(f.units))} ממנו`), el('p', 'soft', `${pct(weight(f.units))} מהמשקל של הפרויקט`));
    if (!view) { const row = el('div', 'row'); row.append(button('להיכנס לקובץ', () => enter(f.path), true)); out.push(row); }
  } else {
    const t = el('p', 'big'); t.append('הבנת ', el('span', 'hl', pct(known(D.files.flatMap(f => f.units)))), ' מהפרויקט'); out.push(t, el('p', 'soft', 'זה בדיוק החלק הצבוע במפה.'));
    const k = el('ul', 'key'); D.levels.forEach((l, i) => { const li = el('li'); li.append(glyph(i), el('span', '', l)); k.append(li); }); out.push(k);
    if (D.files.some(f => f.units.some(u => u.changed))) { const li = el('li'); li.append(glyph(2, { changed: true }), el('span', '', 'השתנה מאז שלמדת')); k.append(li); }
  }
  side.replaceChildren(...out);
}
addEventListener('keydown', e => {
  if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); return up(); }
  const b = document.activeElement; if (!b?.classList.contains('blk')) return;
  if (e.key === 'Enter') { e.preventDefault(); return view ? act('open', b._id) : enter(byId.get(b._id).file); }
  if (e.key === ' ') { e.preventDefault(); return select(b._id); }
  const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
  e.preventDefault(); let best, score = Infinity; // השכן הקרוב בכיוון החץ
  for (const o of order) { if (o === b) continue; const q = o.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy, along = dx * d[0] + dy * d[1], off = Math.abs(dx * d[1]) + Math.abs(dy * d[0]); if (along > .4 && along + off * 4 < score) { score = along + off * 4; best = o; } }
  if (best) select(best._id);
});
addEventListener('message', e => {
  if (e.data.data) { D = e.data.data; byId = new Map(D.files.flatMap(f => f.units.map(u => [u.id, Object.assign(u, { file: f.path })]))); if (view && !fileOf(view)) view = null; if (sel && !byId.has(sel) && !(sel.startsWith('file:') && fileOf(sel.slice(5)))) sel = null; }
  if (e.data.enter && fileOf(e.data.enter)) { view = e.data.enter; sel = null; keep(); }
  if (D) draw();
});
new ResizeObserver(() => { if (D) { sheet.classList.add('still'); draw(); requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.remove('still'))); } }).observe(sheet.parentElement);
if (calm.matches) document.body.classList.add('calm');
vs.postMessage({ a: 'ready' });
