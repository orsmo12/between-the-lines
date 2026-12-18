/* המוח על קנבס רגיל, כדי שירוץ חלק גם בטלפון פשוט. אותם מקומות כמו במחשב, ואותם קשרים */
const rnd = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
export class Brain {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.area = null;
    this.turn = 0.6;
    this.tilt = 0.15;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.on = false;
    let last = null;
    canvas.onpointerdown = (e) => {
      last = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!last) return;
      this.turn += (e.clientX - last[0]) * 0.008;
      this.tilt = Math.max(-0.9, Math.min(0.9, this.tilt + (e.clientY - last[1]) * 0.006));
      last = [e.clientX, e.clientY];
      if (this.calm.matches) this.draw();
    };
    canvas.onpointerup = canvas.onpointercancel = () => (last = null);
    this.held = () => !!last;
    addEventListener('resize', () => this.on && this.size());
    document.addEventListener('visibilitychange', () => this.on && this.start());
  }
  data(parts, edges, areas) {
    const r = rnd(7);
    this.colors = areas.map((a) => a.color);
    this.pts = parts.map((p) => {
      if (p.p?.length === 3) return p.p;
      const a = (p.a / areas.length) * Math.PI * 2;
      return [Math.cos(a) * 0.6 + r() * 0.5 - 0.25, r() - 0.5, Math.sin(a) * 0.6 + r() * 0.5 - 0.25];
    });
    this.parts = parts;
    this.edges = edges;
  }
  start() {
    this.on = true;
    this.size();
    cancelAnimationFrame(this.raf);
    let was = performance.now();
    const tick = (t) => {
      if (!this.on || document.hidden) return;
      if (!this.held()) this.turn += Math.min(50, t - was) * 0.00012;
      was = t;
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    if (this.calm.matches) this.draw();
    else this.raf = requestAnimationFrame(tick);
  }
  stop() {
    this.on = false;
    cancelAnimationFrame(this.raf);
  }
  size() {
    const d = Math.min(2, devicePixelRatio || 1);
    this.w = this.c.clientWidth;
    this.h = this.c.clientHeight;
    this.c.width = this.w * d;
    this.c.height = this.h * d;
    this.g.setTransform(d, 0, 0, d, 0, 0);
    this.draw();
  }
  draw() {
    const { g, w, h, pts } = this;
    if (!pts || !w) return;
    const k = Math.min(w * 0.35, h * 0.42),
      [s, c, u, v] = [Math.sin(this.turn), Math.cos(this.turn), Math.sin(this.tilt), Math.cos(this.tilt)],
      at = pts.map(([x, y, z]) => {
        const X = x * c + z * s,
          Z = z * c - x * s,
          Y = y * v - Z * u,
          d = 1 / (1 - (Z * v + y * u) * 0.22);
        return [w / 2 + X * k * d, h / 2 - Y * k * d, d];
      });
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    g.lineWidth = 0.7;
    const groups = new Map();
    for (const [a, b] of this.edges) {
      const i = this.parts[a].a === this.parts[b].a ? this.parts[a].a : -1,
        key = i >= 0 && (this.area === null || this.area === i) ? i : -1;
      if (!groups.has(key)) groups.set(key, new Path2D());
      const p = groups.get(key);
      p.moveTo(at[a][0], at[a][1]);
      p.lineTo(at[b][0], at[b][1]);
    }
    for (const [i, p] of groups) {
      g.strokeStyle = i < 0 ? '#8b96a8' : this.colors[i];
      g.globalAlpha = i < 0 ? (this.area === null ? 0.1 : 0.04) : this.area === null ? 0.2 : 0.5;
      g.stroke(p);
    }
    this.parts.forEach((x, i) => {
      const hot = this.area === x.a,
        lit = x.v >= 2,
        r = (lit ? 2.6 : hot ? 1.9 : 1.1) * at[i][2];
      g.fillStyle = lit || hot || this.area === null ? this.colors[x.a] : '#8b96a8';
      g.globalAlpha = this.area !== null && !hot ? 0.12 : lit ? 1 : hot ? 0.85 : 0.5;
      g.beginPath();
      g.arc(at[i][0], at[i][1], r, 0, 7);
      g.fill();
      if (!lit || (this.area !== null && !hot)) return;
      g.globalAlpha = 0.16;
      g.beginPath();
      g.arc(at[i][0], at[i][1], r * 4.5, 0, 7);
      g.fill();
    });
    g.globalAlpha = 1;
  }
}
