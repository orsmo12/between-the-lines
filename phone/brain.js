import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
    this.ctl = new OrbitControls(this.cam, canvas);
    Object.assign(this.ctl, {
      enableDamping: true,
      dampingFactor: 0.08,
      enablePan: false,
      minDistance: 0.25,
      maxDistance: 9,
      rotateSpeed: 0.7,
      autoRotateSpeed: 0.5,
    });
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
    };
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    /* 0 = מלא, 1 = פחות חד, 2 = בלי זוהר. יורד לבד כשהטלפון לא עומד בקצב */
    this.quality = quality.get();
    this.saveQuality = quality.set;
    this.labels = [];
    this.free = { top: 0, bottom: 0 };
    this.mode = { k: 'home', area: null };
    this.flash = [];
    this.on = false;
    this.slow = [];
    let down = null;
    canvas.addEventListener('pointerdown', (e) => {
      down = [e.clientX, e.clientY];
      this.touched = performance.now();
      this.ctl.autoRotate = false;
      if (this.ctl.enabled) this.fly = null;
    });
    canvas.addEventListener('pointermove', () => down && (this.touched = performance.now()));
    canvas.addEventListener('pointercancel', () => (down = null));
    canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const [dx, dy] = [e.clientX - down[0], e.clientY - down[1]];
      down = null;
      if (Math.hypot(dx, dy) < 9) return this.onpick?.(this.pick(e.clientX, e.clientY));
      if (!this.ctl.enabled && Math.abs(dy) > 45 && Math.abs(dy) > Math.abs(dx)) this.onswipe?.(dy < 0 ? 1 : -1);
    });
    addEventListener('resize', () => this.on && this.size());
    document.addEventListener('visibilitychange', () => this.on && this.start());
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
    this.U.st.value?.dispose();
    const n = parts.length,
      tint = areas.map((a) => new THREE.Color(a.color));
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
      r = ids?.length ? Math.max(0.45, ...ids.map((i) => this.pos[i].distanceTo(c))) : 1.2;
    this.aim(c, r, ids?.length ? c.clone().normalize() : V(0.86, 0.2, 0.5));
    this.ctl.autoRotate = !this.calm.matches && area === null;
    this.light();
  }
  /** תא אחד וכל מי שמחובר אליו */
  cell(i) {
    this.drop();
    this.mode = { k: 'cell', i };
    const near = [...new Set([...this.N[i].up, ...this.N[i].down])]
      .map((k) => this.pos[k].distanceTo(this.pos[i]))
      .sort((a, b) => a - b);
    this.aim(this.pos[i], Math.min(0.55, Math.max(0.28, near[3] ?? 0.3)), this.pos[i].clone().normalize());
    this.ctl.autoRotate = false;
    this.light();
  }
  /** תחנה במסלול והדרך לתחנה הבאה. הנוכחית תמיד למעלה והבאה מתחתיה, כך שההתקדמות היא למטה */
  leg(s, real, k) {
    const key = s.join(),
      sig = [key, k, ...Object.values(this.room())].join();
    /* רענון ברקע לא מזיז את המצלמה */
    if (this.mode.sig === sig && this.path) return this.light();
    if (this.mode.k !== 'leg' || this.mode.key !== key || !this.path) {
      this.drop();
      this.path = new THREE.Group();
      wire(this.path, this.U, this.N, this.pos, s, real?.length ? real : null);
      this.scene.add(this.path);
    }
    const a = s[k],
      b = s[k + 1] ?? s[k - 1],
      on = new Set([a, s[k + 1] ?? a]);
    this.path.children.forEach((t) => {
      const mine = t.userData.k === k;
      t.material.uniforms.on.value = mine ? 1 : t.userData.k < k ? 0.3 : 0.1;
      if (mine) t.userData.ends.forEach((i) => on.add(i));
    });
    this.mode = { k: 'leg', key, sig, on, cur: a };
    this.ctl.enabled = false;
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
    const { k, area, i: me, on, cur } = this.mode,
      near = k === 'cell' ? new Set([...this.N[me].up, ...this.N[me].down]) : null;
    this.N.forEach((x, i) => {
      const own = k === 'leg' ? on.has(i) : k === 'cell' ? i === me : area === null || x.a === area,
        lit = x.t ? 0.5 : x.v / 4;
      this.goal[i * 4] = k === 'home' && area !== null && own ? Math.max(0.75, lit) : lit;
      this.goal[i * 4 + 1] = own ? 1 : k === 'home' ? 0 : near?.has(i) ? 0.8 : near ? 0.04 : 0.07;
      this.goal[i * 4 + 3] = i === (k === 'leg' ? cur : me) ? 1 : near?.has(i) ? 0.4 : 0;
    });
  }
  spark(i) {
    this.flash.push({ i, t: -0.5 }, ...[...this.N[i].up, ...this.N[i].down].map((j) => ({ i: j, t: -0.85, k: 0.45 })));
  }
  pick(x, y) {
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
        this.ctl.target.copy(this.look);
        this.ctl.enabled = this.mode.k !== 'leg';
        this.swayAt = this.U.time.value;
      }
    }
    if (!this.fly && this.ctl.enabled) {
      this.ctl.update();
      this.look.copy(this.ctl.target);
    } else {
      /* במסלול המצלמה נושמת קצת, כדי שהעומק יורגש */
      if (!this.fly && this.side && !still)
        cam.position.copy(this.rest).addScaledVector(this.side, Math.sin((this.U.time.value - this.swayAt) * 0.5));
      cam.lookAt(this.look);
    }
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
    for (const l of this.labels) {
      const [x, y, z] = this.xy(Array.isArray(l.at) ? this.mid(l.at) : this.pos[l.at]);
      l.put(x, y, z < 1 && !(this.fly && this.fly.t < 0.55));
    }
  }
}
