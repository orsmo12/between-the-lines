import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { cells, wire } from '../look/cells.js';

/* אותו מוח כמו במחשב (look/cells.js). כאן רק מה ששונה בטלפון: מצלמה לגובה, מגע, וסוללה */
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  UP = V(0, 1, 0),
  TAN = Math.tan((19 * Math.PI) / 180);
export class Brain {
  /** זורק שגיאה אם אין תלת־ממד. אז האפליקציה עובדת בלי התמונה */
  constructor(canvas, quality) {
    this.c = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#07090f');
    this.cam = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
    this.cam.position.set(3.4, 1, 2.4);
    this.look = V(0, 0, 0);
    this.comp = new EffectComposer(this.r);
    this.comp.addPass(new RenderPass(this.scene, this.cam));
    this.comp.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.42, 0.18));
    this.comp.addPass(new OutputPass());
    this.U = {
      st: { value: null },
      time: { value: 0 },
      day: { value: 20 },
      px: { value: 1 },
      N: { value: 1 },
      dim: { value: 1 },
      thin: { value: 1 },
    };
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    /* 0 = מלא, 1 = פחות חד, 2 = בלי זוהר. יורד לבד כשהטלפון לא עומד בקצב */
    this.quality = quality.get();
    this.saveQuality = quality.set;
    this.labels = [];
    this.names = [];
    this.free = { top: 0, bottom: 0 };
    this.mode = { k: 'home', area: null };
    this.flash = [];
    this.on = false;
    this.slow = [];
    /* סביב מה מסתובבים. בבית זה "למעלה" של העולם, ובמסלול הכיוון של הדרך */
    this.axis = UP.clone();
    this.spin = 0;
    this.drift = [0, 0];
    this.hands(canvas);
    addEventListener('resize', () => this.on && this.size());
    document.addEventListener('visibilitychange', () => this.on && this.start());
  }
  /** אצבע אחת מסובבת. שתי אצבעות מקרבות אל מה שביניהן ומזיזות. נגיעה קצרה בוחרת */
  hands(canvas) {
    const on = new Map();
    let start = null,
      moved = false,
      pinch = null;
    const two = () => {
      const [a, b] = [...on.values()];
      return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      on.set(e.pointerId, [e.clientX, e.clientY]);
      this.touched = performance.now();
      this.drift = [0, 0];
      if (on.size === 1) [start, moved] = [[e.clientX, e.clientY], false];
      pinch = on.size === 2 ? two() : null;
    });
    canvas.addEventListener('pointermove', (e) => {
      const was = on.get(e.pointerId);
      if (!was || !this.S) return;
      this.touched = performance.now();
      const [dx, dy] = [e.clientX - was[0], e.clientY - was[1]];
      if (!moved && on.size === 1 && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 9) return;
      on.set(e.pointerId, [e.clientX, e.clientY]);
      if (!moved) {
        moved = true;
        this.take();
        this.onplay?.();
      }
      if (on.size === 1) {
        this.turn(dx, dy);
        this.drift = [dx, dy];
      } else if (on.size === 2 && pinch) {
        const now = two();
        this.slide(now.x - pinch.x, now.y - pinch.y);
        this.zoom(pinch.d / Math.max(20, now.d), now.x, now.y);
        pinch = now;
      }
    });
    const up = (e) => {
      if (!on.delete(e.pointerId)) return;
      pinch = null;
      if (on.size || e.type === 'pointercancel') return void (moved = true);
      if (!moved) this.onpick?.(this.pick(e.clientX, e.clientY), e.clientX, e.clientY);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.touched = performance.now();
        this.take();
        this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.005), e.clientX, e.clientY);
        this.onplay?.();
      },
      { passive: false },
    );
  }
  /** המשתמש לקח את ההגה: עוצרים טיסה ותנועה עצמית, מהמקום שבו המצלמה נמצאת */
  take() {
    if (this.fly) this.axis.copy(this.cam.up);
    this.fly = null;
    this.spin = 0;
    this.side = null;
  }
  turn(dx, dy) {
    const v = this.cam.position
        .clone()
        .sub(this.look)
        .applyAxisAngle(this.axis, -dx * 0.0065),
      right = this.axis.clone().cross(v).normalize(),
      phi = v.angleTo(this.axis),
      to = Math.max(0.3, Math.min(Math.PI - 0.3, phi - dy * 0.0065));
    v.applyAxisAngle(right, to - phi);
    this.cam.position.copy(this.look).add(v);
    this.cam.up.copy(this.axis);
  }
  /** כמה מרחק במוח שווה פיקסל אחד, במישור שמסתכלים עליו */
  far = () => this.cam.position.distanceTo(this.look) > 1.5;
  unit = () => (2 * TAN * this.cam.position.distanceTo(this.look)) / this.h;
  sides() {
    const f = this.look.clone().sub(this.cam.position).normalize(),
      right = f.clone().cross(this.cam.up).normalize();
    return [right, right.clone().cross(f)];
  }
  slide(dx, dy) {
    const u = this.unit(),
      [right, up] = this.sides(),
      d = right.multiplyScalar(-dx * u).addScaledVector(up, dy * u);
    /* לא מאבדים את המוח מחוץ למסך */
    if (this.look.clone().add(d).length() > 1.5) return;
    this.look.add(d);
    this.cam.position.add(d);
  }
  /** מתקרבים אל מה שמתחת לאצבעות, ולא אל מרכז המסך */
  zoom(k, x, y) {
    const v = this.cam.position.clone().sub(this.look),
      f = Math.max(0.28, Math.min(8, v.length() * k)) / v.length(),
      u = this.unit(),
      [right, up] = this.sides(),
      cy = this.h / 2 - (this.shift ?? 0),
      d = right.multiplyScalar((x - this.w / 2) * u).addScaledVector(up, (cy - y) * u);
    if (f < 1 || this.look.length() < 1.5) this.look.addScaledVector(d, 1 - f);
    if (this.look.length() > 1.5) this.look.setLength(1.5);
    this.cam.position.copy(this.look).addScaledVector(v, f);
  }
  data(parts, edges, areas) {
    this.parts = parts;
    const key = JSON.stringify([parts.map((p) => [p.id, p.a, p.p]), edges.length, areas.map((a) => a.color)]);
    if (key !== this.key) {
      this.key = key;
      this.build(parts, edges, areas);
    }
    this.N.forEach((x, i) => (x.v = parts[i].v));
    this.light();
  }
  build(parts, edges, areas) {
    this.world?.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.scene.remove(this.world);
    this.drop();
    /* מוח אחר: שום דבר מהציור הקודם לא תקף, ולכן המסך מצייר הכול מחדש */
    this.mode = { k: 'home', area: null };
    this.seen = null;
    this.laid = null;
    this.U.st.value?.dispose();
    const n = parts.length,
      tint = areas.map((a) => new THREE.Color(a.color));
    this.rgb = (i) => tint[this.N[i].a];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    this.N = parts.map((p, i) => ({ i, b: 0, t: p.table, w: p.w, a: p.a, v: p.v, up: [], down: [] }));
    this.pos = parts.map((p) => {
      if (p.p?.length === 3) return V(...p.p);
      const a = (p.a / areas.length) * Math.PI * 2;
      return V(Math.cos(a) * 0.6 + rnd() * 0.5, rnd(), Math.sin(a) * 0.6 + rnd() * 0.5);
    });
    for (const [a, b] of edges) {
      this.N[a].down.push(b);
      this.N[b].up.push(a);
    }
    this.S = new Float32Array(n * 4);
    this.goal = new Float32Array(n * 4);
    this.U.st.value = new THREE.DataTexture(this.S, n, 1, THREE.RGBAFormat, THREE.FloatType);
    this.U.N.value = n;
    this.world = new THREE.Group();
    this.world.add(...cells(this.U, this.N, edges, this.pos, (i) => tint[parts[i].a]));
    this.scene.add(this.world);
  }
  drop() {
    this.path?.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    if (this.path) this.scene.remove(this.path);
    this.path = null;
  }
  /** כל המוח, או תחום אחד דולק */
  home(area = null) {
    this.drop();
    this.mode = { k: 'home', area };
    const ids = area === null ? null : this.N.filter((x) => x.a === area).map((x) => x.i),
      c = ids?.length ? this.mid(ids) : V(0, 0.04, 0),
      /* תא בודד רחוק לא מקטין את כל התחום */
      far = (ids ?? []).map((i) => this.pos[i].distanceTo(c)).sort((x, y) => x - y),
      r = ids?.length ? Math.max(0.4, far[Math.floor(far.length * 0.9)]) : this.whole(c);
    this.aim(c, r, ids?.length ? c.clone().normalize() : V(0.86, 0.2, 0.5));
    this.spin = !this.calm.matches && area === null ? 0.05 : 0;
    this.light();
  }
  /** כמה רחוק התא הכי רחוק מהמרכז. ככה כל המוח נכנס למסך, גם בפרויקט גדול */
  whole(c) {
    return Math.max(1.1, ...this.pos.map((v) => v.distanceTo(c))) * 1.04;
  }
  /** תא אחד וכל מי שמחובר אליו. most = הכי רחוק שהמצלמה עומדת, למקום קטן שבו כל השכנים לא נכנסים */
  cell(i, keep = false, most = Infinity) {
    if (!keep) this.drop();
    this.mode = { k: 'cell', i, at: performance.now() };
    this.spin = 0;
    const near = [...new Set([...this.N[i].up, ...this.N[i].down])]
      .map((k) => this.pos[k].distanceTo(this.pos[i]))
      .sort((a, b) => a - b);
    const { w, h, gap } = this.room();
    this.aim(
      this.pos[i],
      Math.min(0.8, Math.max(0.28, near[Math.min(3, near.length - 1)] ?? 0.3), (most * TAN * Math.min(w, gap)) / h / 1.06),
      this.pos[i].clone().normalize(),
    );
    this.light();
  }
  /** כל המסלול בבת אחת */
  all(s, real) {
    this.lay(s, real);
    this.path.children.forEach((t) => (t.material.uniforms.on.value = 0.6));
    this.mode = { k: 'all', on: new Set([...s, ...this.via]) };
    this.spin = 0;
    this.side = null;
    this.spread(s);
    this.light();
  }
  /** רק מה שנמצא בחיפוש דולק */
  hits(s) {
    this.drop();
    this.mode = { k: 'hits', on: new Set(s) };
    this.spin = 0;
    this.side = null;
    this.spread(s);
    this.light();
  }
  /** מדליק תאים בלי להזיז את המצלמה: תוך כדי הקלדה בחיפוש, או חזרות במסך הלימוד */
  lit(s) {
    this.drop();
    this.mode = { k: this.mode.k === 'many' ? 'many' : 'hits', on: new Set(s) };
    if (this.mode.k === 'many') this.mode.up = true;
    this.light();
  }
  spread(s) {
    /* מסתכלים מהצד שבו התחנות הכי רחוקות זו מזו על המסך, כדי שהשמות לא יעלו זה על זה */
    const c = this.mid(s),
      { w, h, gap } = this.room();
    let best = null;
    for (let k = 0; k < 48; k++) {
      const a = (k * 2 * Math.PI) / 16,
        y = [-0.35, 0.15, 0.6][k >> 4],
        dir = V(Math.cos(a), y, Math.sin(a)).normalize(),
        right = dir.clone().negate().cross(UP).normalize(),
        up = right.clone().cross(dir.clone().negate()),
        p = s.map((i) => this.pos[i].clone().sub(c)).map((q) => [q.dot(right), q.dot(up)]),
        [x0, x1, z0, z1] = [0, 1].flatMap((m) => [Math.min(...p.map((q) => q[m])), Math.max(...p.map((q) => q[m]))]),
        dist = Math.max(0.5, (x1 - x0) / 2 / (TAN * ((w * 0.62) / h)), (z1 - z0) / 2 / (TAN * ((gap * 0.72) / h))),
        to = c
          .clone()
          .addScaledVector(right, (x0 + x1) / 2)
          .addScaledVector(up, (z0 + z1) / 2);
      let near = 9;
      p.forEach(([x, z], m) =>
        p.slice(m + 1).forEach(([u, t]) => (near = Math.min(near, Math.hypot((x - u) * 0.6, z - t) / dist))),
      );
      if (!best || near > best.near) best = { near, dir, dist, to };
    }
    this.to(best.to.clone().addScaledVector(best.dir, best.dist), best.to, UP.clone());
  }
  /** שיטוט: כל המסלול נשאר דולק, והמצלמה נשארת איפה שהמשתמש שם אותה */
  /** כמה מסלולים יחד: אלה שכבר ראית */
  many(routes, power, fresh) {
    this.drop();
    this.path = new THREE.Group();
    this.laid = null;
    const on = new Set();
    for (const r of routes) {
      const via = wire(this.path, this.U, this.N, this.pos, r.s, r.r?.length ? r.r : null, this.rgb);
      [...r.s, ...via].forEach((i) => on.add(i));
    }
    this.path.children.forEach((t) => (t.material.uniforms.on.value = power));
    this.scene.add(this.path);
    const was = this.mode.k === 'many' ? this.mode.key : null,
      key = routes.map((r) => r.s.join()).join('|');
    this.mode = { k: 'many', on, key };
    /* המסלול באמצע, ושלם, גם כשהוא בקצה המוח. בלי מסלול רואים את כל המוח */
    if (fresh || was !== key) {
      const ids = [...on],
        c = ids.length ? this.mid(ids) : V(0, 0.04, 0),
        r = ids.length ? Math.max(0.75, ...ids.map((i) => this.pos[i].distanceTo(c))) * 1.15 : 1.1;
      this.aim(c, r, fresh ? V(0.86, 0.2, 0.5) : this.cam.position.clone().sub(this.look));
      this.spin = this.calm.matches ? 0 : 0.05;
    }
    this.light();
  }
  roam(s) {
    this.path.children.forEach((t) => (t.material.uniforms.on.value = Math.max(0.5, t.material.uniforms.on.value)));
    this.mode = { k: 'roam', on: new Set([...s, ...this.via]) };
    this.light();
  }
  lay(s, real) {
    const key = s.join();
    if (this.laid === key && this.path) return;
    this.drop();
    this.path = new THREE.Group();
    this.via = wire(this.path, this.U, this.N, this.pos, s, real?.length ? real : null, this.rgb);
    this.laid = key;
    this.scene.add(this.path);
  }
  /** תחנה במסלול והדרך לתחנה הבאה. הנוכחית תמיד למעלה והבאה מתחתיה, כך שההתקדמות היא למטה */
  leg(s, real, k) {
    const key = s.join(),
      sig = [key, k, ...Object.values(this.room())].join();
    /* רענון ברקע לא מזיז את המצלמה */
    if (this.mode.sig === sig && this.path) return this.light();
    this.lay(s, real);
    const a = s[k],
      b = s[k + 1] ?? s[k - 1],
      on = new Set([a, s[k + 1] ?? a]);
    this.path.children.forEach((t) => {
      const mine = t.userData.k === k;
      t.material.uniforms.on.value = mine ? 1 : t.userData.k < k ? 0.3 : 0.1;
      if (mine) t.userData.ends.forEach((i) => on.add(i));
    });
    this.mode = { k: 'leg', key, sig, on, cur: a };
    this.spin = 0;
    /* בתחנה האחרונה אין "הבאה", ולכן היא עומדת במרכז */
    const last = s[k + 1] === undefined,
      c = last ? this.pos[a].clone() : this.mid([a, b]),
      d = this.pos[a].clone().sub(this.pos[b]).normalize(),
      out = c.clone().normalize();
    let f = out.addScaledVector(d, -out.dot(d));
    if (f.length() < 0.15) f = V(0.4, 0.3, 1).addScaledVector(d, -V(0.4, 0.3, 1).dot(d));
    f.normalize();
    const right = f.clone().negate().cross(d),
      t = (k % 2 ? -1 : 1) * 0.5,
      up = d.clone().multiplyScalar(Math.cos(t)).addScaledVector(right, Math.sin(t)),
      side = f.clone().negate().cross(up);
    /* שתי התחנות תמיד באותו מרחק על המסך. הדרך ביניהן יכולה לצאת לרגע מהתמונה ולחזור */
    const { h, gap } = this.room(),
      reach = last ? 0.13 : (this.pos[a].distanceTo(this.pos[b]) / 2) * Math.cos(t),
      dist = Math.max(0.2, reach / (TAN * ((gap * 0.58) / h)));
    this.to(c.clone().addScaledVector(f, dist), c, up);
    this.side = side.multiplyScalar(dist * 0.05);
    this.light();
  }
  mid = (ids) => ids.reduce((s, i) => s.add(this.pos[i]), V(0, 0, 0)).divideScalar(ids.length);
  room() {
    const w = this.c.clientWidth || innerWidth,
      h = this.c.clientHeight || innerHeight;
    return { w, h, gap: Math.max(120, h - this.free.top - this.free.bottom) };
  }
  aim(c, r, out) {
    const { w, h, gap } = this.room(),
      dir =
        this.mode.k === 'home' && this.mode.area === null
          ? out.normalize()
          : this.cam.position.clone().sub(this.look).normalize().lerp(out, 0.6).normalize();
    /* מבט ישר מלמעלה או מלמטה הופך את המצלמה */
    dir.y = Math.max(-0.75, Math.min(0.75, dir.y));
    dir.normalize();
    this.side = null;
    this.to(c.clone().addScaledVector(dir, (r * 1.06) / (TAN * (Math.min(w, gap) / h))), c.clone(), UP.clone());
  }
  to(p, c, up) {
    this.fly = {
      t: this.calm.matches ? 1 : 0,
      p0: this.cam.position.clone(),
      c0: this.look.clone(),
      u0: this.cam.up.clone(),
      p1: p,
      c1: c,
      u1: up,
    };
    /* היפוך מלא עובר דרך אפס. דוחפים קצת הצידה */
    if (this.fly.u0.dot(up) < -0.95) this.fly.u0.add(V(0.2, 0, 0.2)).normalize();
  }
  light() {
    if (!this.N) return;
    const { k, area, i: me, on, cur, up } = this.mode,
      near = k === 'cell' ? new Set([...this.N[me].up, ...this.N[me].down]) : null;
    this.N.forEach((x, i) => {
      const own = on ? on.has(i) : k === 'cell' ? i === me : area === null || x.a === area,
        lit = x.t ? 0.5 : x.v / 4;
      this.goal[i * 4] = (k === 'hits' || up || (k === 'home' && area !== null)) && own ? Math.max(0.75, lit) : lit;
      this.goal[i * 4 + 1] = own ? 1 : k === 'home' ? 0 : near?.has(i) ? 0.8 : near ? 0.04 : 0.07;
      this.goal[i * 4 + 3] = i === (k === 'leg' ? cur : me) ? 1 : near?.has(i) ? 0.4 : 0;
    });
  }
  spark(i) {
    this.flash.push({ i, t: -0.5 }, ...[...this.N[i].up, ...this.N[i].down].map((j) => ({ i: j, t: -0.85, k: 0.45 })));
  }
  pick(x, y) {
    /* נגיעה בשם שווה לנגיעה בתא */
    const hit = this.names.find((n) => n.box && x > n.box[0] - 6 && x < n.box[2] + 6 && y > n.box[1] - 6 && y < n.box[3] + 6);
    if (hit) return hit.i;
    let best = -1,
      d = 30;
    this.N.forEach((n, i) => {
      if (this.mode.k === 'home' && this.mode.area !== null && n.a !== this.mode.area) return;
      const [a, b, z] = this.xy(this.pos[i]);
      if (z > 1) return;
      /* תא עם הסבר קל יותר לתפוס באצבע */
      const r = Math.hypot(a - x, b - y) + this.cam.position.distanceTo(this.pos[i]) * 2 - (this.parts[i].x ? 9 : 0);
      if (r < d) [best, d] = [i, r];
    });
    return best;
  }
  xy(p) {
    const v = p.clone().project(this.cam);
    return [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h, v.z];
  }
  size() {
    this.w = this.c.clientWidth;
    this.h = this.c.clientHeight;
    if (!this.w) return;
    const dpr = Math.min(devicePixelRatio || 1, this.quality ? 1.25 : 1.75);
    this.r.setPixelRatio(dpr);
    this.r.setSize(this.w, this.h, false);
    this.comp.setPixelRatio(dpr);
    this.comp.setSize(this.w, this.h);
    this.cam.aspect = this.w / this.h;
    this.U.px.value = this.h * dpr * 1.15;
  }
  start() {
    cancelAnimationFrame(this.raf);
    this.on = true;
    this.size();
    let last = performance.now();
    const tick = (ms) => {
      if (!this.on || document.hidden) return;
      this.raf = requestAnimationFrame(tick);
      const busy = this.fly || ms - (this.touched ?? -1e9) < 1500;
      /* כשאף אחד לא נוגע, חצי מהתמונות מספיקות, והסוללה נשמרת */
      if (!busy && ms - last < 30) return;
      const dt = ms - last;
      last = ms;
      if (busy) this.watch(dt);
      this.frame(Math.min(0.06, dt / 1000));
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() {
    this.on = false;
    cancelAnimationFrame(this.raf);
  }
  watch(dt) {
    if (this.quality > 1 || dt > 400) return;
    this.slow.push(dt);
    if (this.slow.length < 45) return;
    const mid = this.slow.sort((a, b) => a - b)[22];
    this.slow = [];
    if (mid < 30) return;
    this.saveQuality(++this.quality);
    this.size();
  }
  frame(dt) {
    const still = this.calm.matches,
      e = (k) => (still ? 1 : 1 - Math.exp(-dt * k)),
      { cam, S, goal, fly } = this;
    if (!S) return;
    if (!still) this.U.time.value += dt;
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / 1.1);
      const k = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (2 - 2 * fly.t) ** 3 / 2;
      cam.position.lerpVectors(fly.p0, fly.p1, k);
      this.look.lerpVectors(fly.c0, fly.c1, k);
      cam.up.lerpVectors(fly.u0, fly.u1, k).normalize();
      if (fly.t === 1) {
        this.fly = null;
        this.rest = cam.position.clone();
        this.axis.copy(fly.u1);
        this.swayAt = this.U.time.value;
      }
    }
    if (!this.fly) {
      const [dx, dy] = this.drift,
        idle = performance.now() - (this.touched ?? -1e9) > 60;
      if (idle && Math.hypot(dx, dy) > 0.2) {
        this.turn(dx, dy);
        this.drift = [dx * Math.exp(-dt * 4), dy * Math.exp(-dt * 4)];
        this.touched = performance.now() - 100;
      } else if (this.spin) this.turn((-this.spin * dt) / 0.0065, 0);
      /* במסלול המצלמה נושמת קצת, כדי שהעומק יורגש */ else if (this.side && !still)
        cam.position.copy(this.rest).addScaledVector(this.side, Math.sin((this.U.time.value - this.swayAt) * 0.5));
    }
    cam.lookAt(this.look);
    this.U.thin.value = Math.max(0.1, Math.min(1, cam.position.distanceTo(this.look) / 0.9));
    const shift = (this.free.bottom - this.free.top) / 2;
    this.shift = (this.shift ?? shift) + (shift - (this.shift ?? shift)) * e(6);
    cam.setViewOffset(this.w, this.h, 0, this.shift, this.w, this.h);
    for (let i = 0; i < S.length; i++) S[i] = i % 4 === 2 ? 0 : S[i] + (goal[i] - S[i]) * e(5);
    this.U.dim.value += ((this.mode.k === 'home' && this.mode.area !== null ? 0.22 : 1) - this.U.dim.value) * e(7);
    this.flash = this.flash.filter((f) => (f.t += dt) < 1.6);
    for (const f of this.flash) if (f.t > 0) S[f.i * 4 + 2] = Math.max(S[f.i * 4 + 2], (f.k ?? 1) * Math.exp(-f.t * 2.6));
    this.U.st.value.needsUpdate = true;
    cam.updateMatrixWorld();
    this.place();
    if (this.quality > 1) this.r.render(this.scene, cam);
    else this.comp.render();
  }
  /** תוויות: at = תא, או שני תאים ואז התווית באמצע הדרך ביניהם */
  place() {
    const show = !(this.fly && this.fly.t < 0.55);
    for (const l of this.labels) {
      const [x, y, z] = this.xy(l.at?.isVector3 ? l.at : Array.isArray(l.at) ? this.mid(l.at) : this.pos[l.at]);
      l.put(x, y, z < 1 && show);
    }
    this.near(show);
  }
  /**
   * שמות שמופיעים כשמתקרבים. must = תאים שתמיד מקבלים שם אם יש מקום (תחנות, שכנים).
   * מחושב כמה פעמים בשנייה, והמיקום מתעדכן בכל תמונה.
   */
  near(show) {
    const { say } = this;
    if (!say) return;
    const now = performance.now();
    if (now - (this.named ?? 0) > 180 || !show) {
      this.named = now;
      const had = new Set(this.names.map((n) => n.i)),
        must = new Map((say.must ?? []).map((i, k) => [i, k])),
        far = this.cam.position.distanceTo(this.look),
        out = [],
        spare = [];
      if (show)
        for (let i = 0; i < this.N.length; i++) {
          if (!must.has(i) && (!say.close || far > (say.close === true ? 2.5 : say.close))) continue;
          const d = this.cam.position.distanceTo(this.pos[i]);
          /* שם של אות אחת או שתיים (M, db) לא אומר כלום */
          if (!must.has(i) && !this.parts[i].x && !this.parts[i].h && this.parts[i].id.split('::').at(-1).length < 3) continue;
          const [x, y, z] = this.xy(this.pos[i]);
          if (z > 1 || x < 14 || x > this.w - 14 || y < this.free.top + 4 || y > this.h - this.free.bottom - 24) continue;
          /* רחוק מדי? נשמר בצד: אם המצלמה צמודה לחלל ריק, השמות הקרובים ביותר בכל זאת יופיעו */
          if (!must.has(i) && d > far + (say.close === true ? 0.45 : 0.9)) {
            spare.push({ i, d });
            continue;
          }
          const mid = Math.hypot(x / this.w - 0.5, (y - this.h / 2 + (this.shift ?? 0)) / this.h);
          out.push({
            i,
            s: must.has(i) ? must.get(i) * 0.01 - 9 : d + mid * 0.5 - (this.parts[i].x ? 0.15 : 0) - (had.has(i) ? 0.08 : 0),
          });
        }
      if (show && say.close && out.length < 5 && far <= (say.close === true ? 2.5 : say.close))
        out.push(
          ...spare
            .sort((a, b) => a.d - b.d)
            .slice(0, 6 - out.length)
            .map(({ i, d }) => ({ i, s: d })),
        );
      say.draw(
        this.names,
        out
          .sort((a, b) => a.s - b.s)
          .slice(0, 26)
          .map((o) => o.i),
      );
    }
    const used = this.labels.map((l) => l.box).filter(Boolean),
      clash = (b) => used.some((u) => b[0] < u[2] + 5 && b[2] + 5 > u[0] && b[1] < u[3] + 2 && b[3] + 2 > u[1]),
      spots = this.names.map((n) => {
        const [x, y, z] = this.xy(this.pos[n.i]);
        return { n, x, y, on: show && z < 1 && x > 0 && x < this.w && y > this.free.top && y < this.h - this.free.bottom - 8 };
      });
    /* מספר של תחנה תמיד מופיע, גם כשאין מקום לשם שלה */
    for (const { n, x, y, on } of spots) if (n.num && on) used.push([x - 13, y - 13, x + 13, y + 13]);
    let left = 11;
    for (const { n, x, y, on } of spots) {
      const w = (n.w ??= n.e.offsetWidth),
        h = (n.h ??= n.e.offsetHeight),
        X = n.num ? x - w / 2 : Math.max(8, Math.min(this.w - w - 8, x - w / 2)),
        Y = y + n.gap,
        /* בתחנה בודקים רק את השם שמתחת למספר */
        box = [X, n.num ? y + 16 : Y, X + w, Y + h],
        fits = on && left > 0 && box[3] < this.h - this.free.bottom && box[0] > 2 && box[2] < this.w - 2 && !clash(box);
      n.e.classList.toggle('vis', on && (fits || n.num));
      n.e.classList.toggle('quiet', !fits);
      n.e.style.transform = `translate(${X}px,${Y}px)`;
      n.box = fits ? [box[0], Y, box[2], box[3]] : on && n.num ? [x - 13, y - 13, x + 13, y + 13] : null;
      if (fits) {
        used.push(box);
        left--;
      }
    }
  }
}
