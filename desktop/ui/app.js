import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (s) => document.querySelector(s),
  esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
  ltr = (s) => `<bdi dir="ltr"><code>${esc(s)}</code></bdi>`;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const msg = (x) => String(x?.message ?? x).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/* אותו מסך משמש את התוכנה ואת ההדגמה. בתוכנה הנתונים מגיעים מהמנוע, ובהדגמה מקובץ */
const B = window.btl,
  live = !!B;
let D = live
  ? await B.load()
  : await fetch('./brain.json')
      .then((r) => r.json())
      .catch(() => null);
if (!D && live)
  D = await new Promise((ok) => {
    $('#load').innerHTML =
      '<div><h1>איזה פרויקט נלמד?</h1><p class="soft">בוחרים תיקייה של פרויקט עם git. הקוד נשאר במחשב שלך.</p></div>';
    const b = document.createElement('button');
    b.className = 'go';
    b.textContent = 'לבחור תיקייה';
    const e = document.createElement('p');
    e.setAttribute('role', 'alert');
    b.onclick = async () => {
      b.disabled = true;
      e.textContent = 'סורק את הקוד...';
      try {
        const d = await B.pick();
        if (d) return ok(d);
        e.textContent = '';
      } catch (x) {
        e.textContent = msg(x);
      }
      b.disabled = false;
    };
    $('#load').firstChild.append(b, e);
  });
if (!D) {
  $('#load').textContent = 'הנתונים לא נטענו. רענן את הדף.';
  throw new Error('brain.json');
}
$('#load').textContent = 'טוען את המוח...';
const base = (p) => p.split('/').pop();
/* שם הקובץ בשפה פשוטה, אם נכתב לו כזה */
const fname = (f) => {
  const h = N.find((x) => x.f === f && !x.n)?.h;
  return h ? esc(h) : ltr(base(f));
};
let A, N, E, days, week, T, n;
let seed = 7;
const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function data(next) {
  D = next;
  ({ areas: A, nodes: N, edges: E, days, week, tours: T } = D);
  n = N.length;
  N.forEach((x, i) => {
    x.i = i;
    x.up = [];
    x.down = [];
    x.ev = new Map();
  });
  E.forEach(([a, b, via, at, code]) => {
    N[a].down.push(b);
    N[b].up.push(a);
    N[a].ev.set(b, [via, at, code]);
  });
  if (live) return;
  /* רק בהדגמה: רמות הבנה מומצאות */
  const bias = [0.42, 0.5, 0.16, 0.3, 0.12, 0.26, 0.2, 0.05],
    fb = {};
  N.forEach((x) => {
    fb[x.f] ??= R() * 0.9 + 0.35;
    const r = R() / (bias[x.a] * fb[x.f] * 1.9);
    x.v = x.t || x.x ? 0 : r < 0.28 ? 3 : r < 0.62 ? 2 : r < 1 ? 1 : 0;
  });
}
data(D);
const title = (x) => (x.t ? `הטבלה ${x.n}` : (x.x?.t ?? (x.n || base(x.f)))),
  sub = (x) => (x.d ? x.d.replace(/^[\w./]+\.\w+\s*[—-]\s*/, '') : '');
const score = (xs, t = days.length) => {
  let w = 0,
    m = 0;
  for (const x of xs)
    if (x.b <= t) {
      w += x.w;
      m += (x.w * x.v) / 4;
    }
  return w ? (100 * m) / w : 0;
};
const nm = (x) => (x.t ? `הטבלה ${ltr(x.n)}` : x.x ? esc(x.x.t) : ltr(x.n || base(x.f)));
/* כמה מהפרויקט זה. המשקל נקבע לפי גודל, לפי כמה חלקים נשענים עליו ולפי התפקיד של הקובץ, והסכום של הכול הוא 100 */
const share = (xs) => {
  let w = 0,
    all = 0;
  for (const x of N) all += x.w;
  for (const x of xs) w += x.w;
  const v = all ? (100 * w) / all : 0;
  return v > 0 && v < 0.01 ? 'פחות מ-0.01%' : `${v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : Math.round(v)}%`;
};
const pct = (v) => (!v ? '0' : v < 10 ? v.toFixed(1) : Math.round(v));

/* מקום במוח: כל אזור נושאי יושב באזור שמתאים לו, ומקבל נפח לפי מספר החלקים שבו */
const spot = [
  V(0.42, 0.62, 0.25),
  V(-0.5, 0.2, 1),
  V(-0.45, 0.78, -0.15),
  V(0.4, 0.22, -1.02),
  V(0.86, -0.25, 0.28),
  V(-0.5, -0.12, -0.1),
  V(0.02, 0.02, 0.25),
  V(0, -0.62, -0.82),
];
function inside(p) {
  // שתי המיספרות עם חריץ, אונות רקה, ומוחון מאחור
  const c = V(p.x / 0.6, (p.y + 0.62) / 0.3, (p.z + 0.8) / 0.4).length();
  if (c < 1) return c > 0.35;
  const gap = 0.035 + 0.1 * Math.max(0, p.y);
  if (Math.abs(p.x) < gap && p.y > -0.1) return false;
  const e = V(p.x / 0.98, (p.y - 0.16) / (p.y < 0.16 ? 0.58 : 0.86), p.z / 1.32).length(),
    t = V((Math.abs(p.x) - 0.62) / 0.36, (p.y + 0.3) / 0.27, (p.z - 0.22) / 0.68).length();
  const fold = 0.035 * Math.sin(p.x * 13 + Math.sin(p.z * 9) * 2) * Math.sin(p.y * 12 + p.z * 7);
  return (e + fold < 1 && (e > 0.62 || (e < 0.55 && Math.abs(p.x) < 0.5))) || t < 1;
}
let pos = [];
const take = (pts, pool, groups) => {
  // חלוקה מאוזנת: כל קבוצה מקבלת את הנקודות הקרובות אליה, לפי הגודל שלה
  const pairs = [];
  pool.forEach((p, i) => groups.forEach((g, j) => pairs.push([pts[p].distanceTo(g.c), i, j])));
  pairs.sort((a, b) => a[0] - b[0]);
  const used = new Set(),
    out = groups.map(() => []);
  for (const [, i, j] of pairs)
    if (!used.has(i) && out[j].length < groups[j].size) {
      used.add(i);
      out[j].push(pool[i]);
    }
  return out;
};
function layoutAll() {
  const pts = [];
  while (pts.length < n) {
    let best,
      far = -1;
    for (let k = 0; k < 9; k++) {
      let p;
      do p = V(R() * 2.2 - 1.1, R() * 2.1 - 1, R() * 2.8 - 1.4);
      while (!inside(p));
      let d = 9;
      for (const q of pts) d = Math.min(d, p.distanceToSquared(q));
      if (d > far) {
        far = d;
        best = p;
      }
    }
    pts.push(best);
  }
  pos = new Array(n);
  take(
    pts,
    [...pts.keys()],
    A.map((_, a) => ({ c: spot[a], size: N.filter((x) => x.a === a).length })),
  ).forEach((pool, a) => {
    if (!pool.length) return;
    const files = [...new Set(N.filter((x) => x.a === a).map((x) => x.f))].sort(
        (p, q) => N.filter((x) => x.f === q).length - N.filter((x) => x.f === p).length,
      ),
      cs = [];
    files.forEach(() => {
      let b = pool[0],
        far = -1;
      for (const p of pool) {
        const d = cs.length ? Math.min(...cs.map((c) => c.distanceTo(pts[p]))) : -pts[p].distanceTo(spot[a]) + 9;
        if (d > far) {
          far = d;
          b = p;
        }
      }
      cs.push(pts[b]);
    });
    take(
      pts,
      pool,
      files.map((f, i) => ({ c: cs[i], size: N.filter((x) => x.f === f && x.a === a).length })),
    ).forEach((ps, i) =>
      N.filter((x) => x.f === files[i] && x.a === a).forEach((x, k) => {
        pos[x.i] = pts[ps[k]].clone();
      }),
    );
  });
}
/* תא שכבר יש לו מקום לא זז אף פעם. תא חדש נכנס למקום הפנוי הקרוב לקובץ שלו */
function place(saved) {
  const old = N.filter((x) => saved[x.id]);
  if (old.length < n * 0.5) layoutAll();
  else {
    pos = N.map((x) => (saved[x.id] ? V(...saved[x.id]) : null));
    const at = (xs) => {
      const ps = xs.map((x) => pos[x.i]).filter(Boolean);
      return ps.length ? ps.reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(ps.length) : null;
    };
    N.forEach((x) => {
      if (pos[x.i]) return;
      const c = at(N.filter((y) => y.f === x.f && y.a === x.a)) ?? at(N.filter((y) => y.a === x.a)) ?? spot[x.a],
        full = pos.filter(Boolean);
      let best,
        top = -1e9;
      for (let k = 0; k < 120; k++) {
        const p = c.clone().add(V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(0.2 + k * 0.006));
        if (!inside(p)) continue;
        const s = Math.min(0.07, ...full.map((q) => q.distanceTo(p))) * 4 - p.distanceTo(c);
        if (s > top) {
          top = s;
          best = p;
        }
      }
      pos[x.i] = best ?? c.clone();
    });
  }
  if (live) B.saveLayout(Object.fromEntries(N.map((x) => [x.id, pos[x.i].toArray().map((v) => +v.toFixed(4))])));
}
const mid = (ids) => ids.reduce((s, i) => s.add(pos[i]), V(0, 0, 0)).divideScalar(ids.length);
const regions = () =>
  A.forEach((a, i) => {
    a.ids = N.filter((x) => x.a === i).map((x) => x.i);
    a.c = a.ids.length ? mid(a.ids) : spot[i].clone();
    a.rgb = new THREE.Color(a.color);
  });
place(D.layout ?? {});
regions();

/* תלת־ממד */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true, powerPreference: 'high-performance' });
} catch {
  $('#load').textContent = 'הדפדפן הזה לא תומך בתלת־ממד.';
  throw new Error('webgl');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
const scene = new THREE.Scene(),
  cam = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
scene.background = new THREE.Color('#07090f');
const ctl = new OrbitControls(cam, $('#gl'));
Object.assign(ctl, {
  enableDamping: true,
  dampingFactor: 0.07,
  enablePan: false,
  minDistance: 0.25,
  maxDistance: 8,
  autoRotate: !calm,
  autoRotateSpeed: 0.35,
});
/* טבלה קטנה ב-GPU: לכל תא כמה הוא דולק, כמה הוא במוקד והבזק. שינוי מצב לא בונה כלום מחדש */
let S, tex, goal;
const U = {
  st: { value: null },
  time: { value: 0 },
  day: { value: days.length },
  px: { value: 1 },
  N: { value: n },
  dim: { value: 1 },
};
const GL = `uniform sampler2D st;uniform float time,day,px,N,dim;vec4 S(float i){return texture2D(st,vec2((i+.5)/N,.5));}`;
const mat = (v, f) =>
  new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: GL + v,
    fragmentShader: f,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
const geo = (o) => {
  const g = new THREE.BufferGeometry();
  for (const k in o) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(o[k][0]), o[k][1]));
  return g;
};
const rgb = (i) => A[N[i].a].rgb,
  flat = (xs) => xs.flatMap((v) => [v.x, v.y, v.z]);

/* כל מה שמצויר נבנה מהקוד: תא = פונקציה, קובץ או טבלה. קו = קשר אחד שיש לו שורה בקוד */
const arc = (a, b) => {
  const d = a.distanceTo(b);
  let h = Math.sin(a.x * 91.7 + b.y * 47.3 + a.z * 13.1) * 43758.5;
  const r = () => {
    h = Math.abs(Math.sin(h * 1.3 + 2.1) * 43758.5) % 1;
    return h - 0.5;
  };
  return new THREE.QuadraticBezierCurve3(
    a,
    a
      .clone()
      .lerp(b, 0.5)
      .lerp(V(0, 0.02, 0), Math.min(0.45, d * 0.22))
      .add(V(r(), r(), r()).multiplyScalar(d * 0.18)),
    b,
  );
};
let world = null;
function build() {
  if (world) {
    scene.remove(world);
    world.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    tex.dispose();
  }
  world = new THREE.Group();
  scene.add(world);
  S = new Float32Array(n * 4);
  goal = new Float32Array(n * 4);
  tex = new THREE.DataTexture(S, n, 1, THREE.RGBAFormat, THREE.FloatType);
  U.st.value = tex;
  U.N.value = n;
  world.add(
    new THREE.Points(
      geo({
        position: [flat(pos), 3],
        color: [N.flatMap((x, i) => rgb(i).toArray()), 3],
        inf: [N.flatMap((x) => [x.i, x.b, x.t ? 2.1 : 0.55 + Math.sqrt(x.w) * 1.25, 0]), 4],
      }),
      mat(
        `
attribute vec3 color;attribute vec4 inf;varying vec3 c;varying float a,l;
void main(){vec4 s=S(inf.x);l=s.x;float born=smoothstep(0.,6.,day-inf.y+1.);float tw=.88+.12*sin(time*1.7+inf.x*2.4);
 float me=smoothstep(.75,1.,s.w);c=mix(vec3(.24,.28,.35)+color*.26,color*1.25,max(smoothstep(0.,.35,l),me*.55))+vec3(1.)*s.z*.9+color*s.z;a=born*mix(.13*dim,1.,s.y)*mix(.5,1.,max(l,me))*tw;
 vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=clamp(px*inf.z*(.020+.012*l+.03*s.z+.05*me)*born/-m.z,1.5,150.);}`,
        `varying vec3 c;varying float a,l;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float core=smoothstep(.42,.28,r),halo=pow(1.-r,2.6);gl_FragColor=vec4(c*(core+halo*(.25+.6*l)),a*(core+halo*.7));}`,
      ),
    ),
  );
  /* הסעיפים של התא הם תחילת הקשרים שלו, אחד לכל קשר. תא בלי קשרים נשאר נקודה */
  {
    const P = [],
      C = [],
      I = [];
    for (const [a, b] of E)
      for (const [i, q] of [
        [a, arc(pos[a], pos[b])],
        [b, arc(pos[a], pos[b])],
      ]) {
        const len = q.getLength(),
          reach = Math.min(0.5, (0.075 + 0.05 * Math.sqrt(N[i].w)) / len),
          m = 7,
          c = rgb(i),
          side = V(0, 0, 0)
            .copy(q.getTangent(0.5))
            .cross(V(0.3, 1, 0.2))
            .normalize(),
          amp = Math.min(0.009, len * 0.03);
        const pt = (s) => {
          const u = (reach * s) / m,
            p = q.getPoint(i === a ? u : 1 - u);
          return p.addScaledVector(side, amp * Math.sin(s * 1.9 + a) * Math.sin((Math.PI * s) / m));
        };
        for (let s = 0; s < m; s++) {
          P.push(...pt(s), ...pt(s + 1));
          C.push(...c, ...c);
          const w = Math.max(N[a].b, N[b].b),
            z = Math.min(1, Math.sqrt(7 / (N[i].up.length + N[i].down.length)));
          I.push(i, w, z * (1 - (s / m) * 0.85), i, w, z * (1 - ((s + 1) / m) * 0.85));
        }
      }
    world.add(
      new THREE.LineSegments(
        geo({ position: [P, 3], color: [C, 3], inf: [I, 3] }),
        mat(
          `attribute vec3 color,inf;varying vec4 c;void main(){vec4 s=S(inf.x);float me=smoothstep(.75,1.,s.w);float born=smoothstep(0.,6.,day-inf.y+1.);c=vec4(mix(vec3(.26,.31,.4)+color*.3,color,max(smoothstep(0.,.35,s.x),me*.7))+s.z*.6,born*inf.z*mix(.07*dim,1.,s.y)*mix(.26,.85,max(s.x,me)));gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          `varying vec4 c;void main(){gl_FragColor=c;}`,
        ),
      ),
    );
  }
  {
    const P = [],
      C = [],
      I = [],
      J = [],
      K = 14;
    for (const [a, b] of E) {
      const q = arc(pos[a], pos[b]).getPoints(K),
        r = (a * 7.31 + b * 3.17) % 9;
      for (let s = 0; s < K; s++)
        for (const t of [s, s + 1]) {
          P.push(...q[t]);
          C.push(
            ...rgb(a)
              .clone()
              .lerp(rgb(b), t / K),
          );
          I.push(a, b, t / K, r);
          J.push(Math.max(N[a].b, N[b].b));
        }
    }
    world.add(
      new THREE.LineSegments(
        geo({ position: [P, 3], color: [C, 3], inf: [I, 4], b: [J, 1] }),
        mat(
          `attribute vec3 color;attribute vec4 inf;attribute float b;varying vec3 c;varying float a,t,on;void main(){vec4 p=S(inf.x),q=S(inf.y);float f=min(p.y,q.y),l=min(p.x,q.x),w=min(p.w,q.w)*max(step(.9,p.w),step(.9,q.w));float born=smoothstep(0.,6.,day-b+1.);on=max(step(.2,l)*.5*f,w)*step(.99,born);t=inf.z*1.3-fract(time*.16+inf.w)*1.6+.15;c=mix(vec3(.34,.4,.5),color,max(smoothstep(0.,.3,l),w));a=born*max(mix(.008*dim,.028+.11*l,f*f),w*.55);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          `varying vec3 c;varying float a,t,on;void main(){float s=exp(-t*t*900.)*on;gl_FragColor=vec4(c+s,a+s*.9);}`,
        ),
      ),
    );
  }
}
build();
const comp = new EffectComposer(renderer),
  bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.42, 0.18);
comp.addPass(new RenderPass(scene, cam));
comp.addPass(bloom);
comp.addPass(new OutputPass());

/* ניווט: כל המוח, אזור, קובץ, פונקציה */
const at = { a: null, f: null, n: null, tour: null, stop: 0, news: false, dec: null, hits: null };
let now = days.length,
  fly = null,
  shown = 0,
  flash = [],
  path3 = null;
const idsOf = () =>
  at.n !== null ? [at.n] : at.f ? N.filter((x) => x.f === at.f).map((x) => x.i) : at.a !== null ? A[at.a].ids : null;
function light() {
  const ids = idsOf(),
    set = at.hits
      ? new Set(at.hits)
      : at.tour !== null
        ? new Set([...T[at.tour].s, ...via])
        : at.news
          ? new Set(
              (live
                ? D.debt.top.map((t) => N.findIndex((x) => x.id === t.id))
                : N.filter((x) => !x.t && x.m >= week).map((x) => x.i)
              ).filter((i) => i >= 0),
            )
          : ids && new Set(ids),
    /* תחום או קובץ פתוח נצבע כמו במעבר עכבר. בלי זה תחום שעוד לא התחלת היה נשאר חשוך גם כשבחרת בו */
    shown = focus !== null || (at.a !== null && at.n === null && at.tour === null && !at.hits),
    near = at.n !== null && at.tour === null ? new Set([...N[at.n].up, ...N[at.n].down]) : null;
  N.forEach((x, i) => {
    const on = !set || set.has(i);
    goal[i * 4] = x.t ? 0.5 : shown && on ? Math.max(0.75, x.v / 4) : at.news && on ? Math.max(0.5, x.v / 4) : x.v / 4;
    goal[i * 4 + 1] = on ? 1 : shown ? 0 : near?.has(i) ? 0.8 : near ? 0.04 : 0.07;
    /* 0.89: הקו אל החלק שנבחר בעץ נדלק, בלי להדליק את שאר הקווים שלו */
    goal[i * 4 + 3] = near ? (i === at.n ? 1 : near.has(i) ? (tab === 'links' && x.id === link ? 0.89 : 0.4) : 0) : 0;
  });
}
const near = (i) =>
  [...new Set([...N[i].up, ...N[i].down])].sort((a, b) => pos[a].distanceTo(pos[i]) - pos[b].distanceTo(pos[i]));
function view(ids, tight) {
  const c = ids ? mid(ids) : V(0, 0.04, 0),
    r = tight
      ? at.tour !== null && !at.deep
        ? 0.62
        : Math.min(
            0.6,
            Math.max(
              0.3,
              ...near(ids[0])
                .slice(0, 4)
                .map((i) => pos[i].distanceTo(c)),
            ),
          )
      : ids
        ? Math.max(0.3, ...ids.map((i) => pos[i].distanceTo(c))) * (at.tour !== null && !at.deep ? 1.12 : 1)
        : 1.17,
    out = ids && c.length() > 0.1 ? c.clone().normalize() : V(0.82, 0.22, 0.62);
  const dir = ids ? cam.position.clone().sub(ctl.target).normalize().lerp(out, 0.6).normalize() : V(0.86, 0.2, 0.5).normalize(),
    slim = innerWidth < 860;
  const free = slim
    ? Math.min(1, innerWidth / (innerHeight * (side.hidden ? 1 : 0.46)))
    : Math.min(1, (innerWidth - (side.hidden ? 0 : 560)) / innerHeight);
  fly = {
    t: 0,
    p0: cam.position.clone(),
    c0: ctl.target.clone(),
    c1: c,
    p1: c.clone().addScaledVector(dir, ((r * 3.15) / Math.max(0.42, free)) * (slim && !side.hidden ? 1.7 : 1)),
  };
  if (calm) fly.t = 1;
}
const side = $('#side');
function go(next, keep, open = 'why') {
  Object.assign(at, { a: null, f: null, n: null, hits: null, news: false, dec: null }, keep ? {} : { tour: null }, next);
  if (at.n !== null) {
    at.f = N[at.n].f || null;
    at.a = N[at.n].a;
  } else if (at.f) at.a = N.find((x) => x.f === at.f).a;
  ctl.autoRotate = !calm && at.a === null && at.tour === null;
  if (at.dec) at.hits = decHits();
  quiz = null;
  tab = open;
  link = null;
  wide = {};
  allFiles = false;
  if (open !== 'links') trail = [];
  panel();
  crumbs();
  drawTour();
  mapBox();
  light();
  frameIt();
  labels();
  learnBtn();
  $('#new').setAttribute('aria-pressed', at.news);
  $('#why2').setAttribute('aria-pressed', !!at.dec);
}
const frameIt = () =>
  at.tour !== null && !at.deep ? view(leg()) : view(at.dec && at.hits?.length ? at.hits : idsOf(), at.n !== null);
function crumbs() {
  const p = $('#path');
  p.replaceChildren();
  if (at.a === null) return;
  const add = (t, f) => {
    if (p.children.length) p.append('/');
    const b = document.createElement(f ? 'button' : 'span');
    b.textContent = t;
    if (f) b.onclick = f;
    p.append(b);
  };
  add('כל המוח', () => go({}));
  add(A[at.a].name, at.f && (() => go({ a: at.a })));
  if (at.f) add(N.find((x) => x.f === at.f && !x.n)?.h ?? base(at.f), at.n !== null && (() => go({ f: at.f })));
  else if (at.n !== null) add(N[at.n].n);
}

/* פס התחומים: כל הפס הוא 100%. אורך הקטע הוא חלקו של התחום, והחלק הבהיר שבו הוא מה שהבנת. הרשימה לידו היא המקרא */
/* focus = התחום שהעכבר עליו, ברשימה, בטבעת או במוח עצמו. הוא נצבע, וכל השאר נעשה כמעט שקוף */
let mapKey = '',
  focus = null,
  tellMap = () => {};
const small = () => innerWidth < 1060 || innerHeight < 590;
let folded = (() => {
  try {
    return localStorage.getItem('map') === 'closed';
  } catch {
    return false;
  }
})();
const byArea = () =>
  A.map((a, i) => ({ a, i, xs: N.filter((x) => x.a === i && !x.t) }))
    .map((r) => ({ ...r, w: r.xs.reduce((z, x) => z + x.w, 0), s: score(r.xs, now), p: share(r.xs) }))
    .filter((r) => r.w > 0)
    .sort((a, b) => b.w - a.w);
/* הפינה: כמה חלקים הבנת, ופס התחומים. האחוז קטן, כי בהתחלה הוא כמעט לא זז. בתוך תחום היא מדברת רק עליו */
let cornerKey = '';
function corner() {
  const a = focus ?? (at.tour === null ? at.a : null),
    rows = byArea(),
    r = rows.find((z) => z.i === a),
    c = N.filter((x) => !x.t && x.b <= now && x.v >= 2).length,
    all = rows.reduce((z, x) => z + x.w, 0),
    built =
      live && D.debt && now >= days.length
        ? ` ${D.debt.built ? `השבוע נבנו ${parts(D.debt.built)}.` : 'השבוע לא נבנה קוד חדש.'}`
        : '',
    head = r ? r.a.name : c ? `הבנת כבר ${parts(c)}` : 'אפשר להתחיל',
    line = r
      ? `${r.p} מהפרויקט. ${r.s ? `הבנת ממנו ${pct(r.s)}%` : 'עוד לא התחלת כאן'}.`
      : `${pct(score(N, now))}% מהפרויקט.${built}`,
    key = JSON.stringify([a, head, line, rows.map((z) => [z.w, z.s])]);
  if (key === cornerKey) return;
  cornerKey = key;
  $('#know').textContent = head;
  $('#built').textContent = line;
  const b = $('#bar');
  if (b.children.length !== rows.length)
    b.replaceChildren(
      ...rows.map((z) => {
        const e = document.createElement('button');
        e.innerHTML = '<i><b></b></i>';
        e.onpointerenter = e.onfocus = () => tellMap(z.i);
        e.onpointerleave = e.onblur = () => tellMap(null);
        e.onclick = () => go({ a: z.i });
        return e;
      }),
    );
  rows.forEach((z, i) => {
    const e = b.children[i];
    e.style.cssText = `--c:${z.a.color};flex-grow:${(100 * z.w) / all}`;
    e.firstChild.firstChild.style.width = z.s ? `max(4px, ${z.s}%)` : '0';
    e.classList.toggle('off', !!r && z.i !== r.i);
    e.setAttribute('aria-label', `${z.a.name}, ${z.p} מהפרויקט`);
  });
}
function mapBox() {
  const m = $('#map');
  m.hidden = at.a !== null || at.tour !== null || at.news || !!at.dec;
  if (m.hidden) {
    focus = null;
    tellMap = () => {};
    mapKey = '';
    return corner();
  }
  const rows = byArea(),
    key = JSON.stringify([folded, rows.map((r) => [r.a.name, r.p, r.s])]);
  if (key === mapKey) return corner();
  mapKey = key;
  m.classList.toggle('folded', folded);
  m.innerHTML = `<button id="fold" aria-expanded="${!folded}">${folded ? 'תחומים' : '<span class="sr">לצמצם את רשימת התחומים</span>'}</button><ul>${rows.map((r) => `<li><button data-m="${r.i}" style="--c:${r.a.color}"><i class="dot"></i><span>${esc(r.a.name)}</span><em>${r.p}</em></button></li>`).join('')}</ul>`;
  const tell = (r) => {
    at.hits = r ? r.a.ids : null;
    focus = r ? r.i : null;
    m.querySelectorAll('[data-m]').forEach((e) => e.classList.toggle('off', !!r && +e.dataset.m !== r.i));
    corner();
    light();
  };
  tellMap = (i) => tell(rows.find((z) => z.i === i) ?? null);
  $('#fold').onclick = () => {
    folded = !folded;
    try {
      localStorage.setItem('map', folded ? 'closed' : 'open');
    } catch {
      /* ההעדפה לא תישמר, והמסך עובד כרגיל */
    }
    tell(null);
    mapBox();
  };
  tell(null);
  m.querySelectorAll('[data-m]').forEach((e) => {
    const r = rows.find((z) => z.i === +e.dataset.m);
    e.onpointerenter = e.onfocus = () => tell(r);
    e.onpointerleave = e.onblur = () => tell(null);
    e.onclick = () => go({ a: r.i });
  });
}
/* החלונית: הרעיון, הסיבה, החלופה, השורות. ורק בסוף שאלה אחת */
const LV = ['עוד לא הכרת', 'קראת', 'ענית נכון', 'מצאת את הבאג', 'זוכר לאורך זמן'];
const isDue = (x) => x.v >= 2 && !x.ch && !!x.due && +new Date(x.due) <= Date.now();
const when = (d) => {
  const n = Math.ceil((+new Date(d) - Date.now()) / 864e5);
  return n <= 1 ? 'מחר' : n === 2 ? 'בעוד יומיים' : `בעוד ${n} ימים`;
};
const parts = (n) => (n === 1 ? 'חלק אחד' : `${n} חלקים`);
/* why = הסבר, code = קוד, links = קשרים, test = בדיקה */
let quiz = null,
  tab = 'why',
  hint = 0,
  hintAt = 0;
/* עץ הקשרים: מה נבחר בו, איזה צד פתוח עד הסוף, ומאיפה הגענו */
let link = null,
  wide = {},
  trail = [];
/* בתחום מוצגים קודם הקבצים הגדולים. השאר בלחיצה */
const TOP = 5;
let allFiles = false;
function panel() {
  const owed = live && at.news,
    open = owed || !!at.dec || (at.a !== null && !(at.tour !== null && !at.deep));
  side.hidden = !open;
  document.body.classList.toggle('open', open);
  if (!open) return;
  side.style.setProperty('--hue', owed || at.dec ? '#eef1f6' : A[at.a].color);
  side.scrollTop = 0;
  const close = '<button id="x" aria-label="חזרה רמה אחת">×</button>';
  if (owed) return debtPanel(close);
  if (at.dec) return decPanel(close);
  if (at.n === null) {
    const xs = at.f ? N.filter((x) => x.f === at.f) : A[at.a].ids.map((i) => N[i]),
      s = score(xs);
    const bar = `<div class="lv" role="img" aria-label="${pct(s)}%">${Array.from({ length: 20 }, (_, i) => `<i class="${i < s / 5 ? 'on' : ''}"></i>`).join('')}</div><p class="soft">${s ? `הבנת ${pct(s)}%` : 'עוד לא התחלת כאן'}</p><p class="part"><b>${share(xs)}</b> מכל הפרויקט</p>`;
    if (at.f) {
      const h = xs.find((x) => !x.n);
      side.innerHTML = `<header>${close}<h1>${fname(at.f)}</h1>${h?.h ? `<p class="soft">${ltr(base(at.f))}</p>` : ''}<p>${esc(sub(h ?? {}) || 'עוד אין תיאור לקובץ הזה.')}</p>${bar}</header><div id="body">${contents(at.f)}</div>`;
    } else {
      const fs = [...new Set(xs.filter((x) => !x.t).map((x) => x.f))]
          .map((f) => {
            const q = xs.filter((x) => x.f === f);
            return { f, p: share(q), d: sub(q.find((x) => !x.n) ?? {}), s: score(q), w: q.reduce((z, x) => z + x.w, 0) };
          })
          .sort((a, b) => b.w - a.w),
        place = new Map(fs.map((x, i) => [x.f, i])),
        first = xs
          .filter((x) => x.x && !x.x.old && x.v < 2 && !x.no)
          .sort((a, b) => place.get(a.f) - place.get(b.f) || b.w - a.w)[0],
        rest = fs.length - TOP,
        shown = allFiles || rest < 2 ? fs : fs.slice(0, TOP);
      side.innerHTML = `<header class="area">${close}<h1>${esc(A[at.a].name)}</h1><p>${esc(A[at.a].text)}</p></header><div id="body">${first ? `<button class="go wide" data-n="${esc(first.id)}">${s ? 'להמשיך' : 'להתחיל כאן'}</button><p class="soft mid">${esc(first.x.t)}</p>` : ''}<ul class="ls files">${shown.map((x) => `<li><button data-f="${esc(x.f)}" title="${esc(x.d)}"><span>${fname(x.f)}</span><em>${x.p}</em><i style="width:${(100 * x.w) / fs[0].w}%"><b style="width:${x.s}%"></b></i></button></li>`).join('')}</ul>${shown.length < fs.length ? `<button class="txt" data-all>עוד ${rest} קבצים קטנים</button>` : ''}</div>`;
    }
  } else {
    const x = N[at.n],
      k = x.x,
      L = x.k ? x.k.split('\n') : [];
    const src = L.length
      ? `<div class="src" role="group" aria-label="הקוד">${L.map((t, i) => {
          const e = k?.lines[i],
            b = `<u>${x.l + i}</u><span>${esc(t) || ' '}</span>`;
          return e ? `<button data-l="${i}">${b}</button>` : `<div>${b}</div>`;
        }).join('')}${x.more ? `<div><u></u><span class="soft">+${x.more}</span></div>` : ''}</div>`
      : '';
    const links = tree(x);
    if (x.t) {
      tab = 'links';
      side.innerHTML = `<header>${close}<h1>${nm(x)}</h1><p>מידע ששמור בענן. כאן נפגשים חלקים שלא קוראים זה לזה.</p></header><div id="body">${links}</div>`;
      return branches();
    }
    const old = k?.old,
      due = isDue(x),
      can = k && !old; // יש הסבר עדכני, ולכן יש גם שאלה עליו
    const ask = live
      ? D.prep?.link !== 'ok'
        ? '<p class="soft" style="margin-top:14px">עוד אין הסבר מלא לחלק הזה. המשפט למעלה הוא ההערה שכתובה בקוד.</p>'
        : `<button class="go alt" data-ask>לבקש מ-Claude להסביר</button><p id="askmsg" role="status" class="soft">${D.prep?.busy.includes(x.id) ? 'Claude כותב את ההסבר עכשיו.' : ''}</p>`
      : '<p class="soft">באב־הטיפוס יש הסבר מלא רק בחלק מהתאים.</p>';
    const state = x.ch
      ? 'הקוד השתנה מאז שהבנת אותו, וכדאי לרענן'
      : x.no
        ? 'בחרת לא ללמוד את החלק הזה'
        : due
          ? `${LV[x.v]}. הגיע הזמן לבדוק שוב`
          : `${LV[x.v]}${x.v >= 2 && x.due ? `. הבדיקה הבאה ${when(x.due)}` : ''}`;
    const tabs = [
      ['why', 'הסבר'],
      ['code', 'קוד'],
      ['links', `קשרים ${x.up.length + x.down.filter((i) => !x.up.includes(i)).length}`],
    ]
      .map(([t, h]) => `<button role="tab" data-tab="${t}" aria-selected="${tab === t}">${h}</button>`)
      .join('');
    const mine = (D.decisions ?? []).filter((d) => d.parts.includes(x.id)),
      big = mine.length
        ? `<h2>חלק מהחלטה גדולה יותר</h2>${mine.map((d) => `<button class="txt" data-d="${esc(d.id)}">${esc(d.title)}</button>`).join('<br>')}`
        : '';
    const body = {
      why: () =>
        k
          ? `<p class="lead">${esc(k.idea)}</p>${k.ex ? `<div class="ex"><h2>לדוגמה</h2><p>${esc(k.ex)}</p></div>` : ''}${old ? '<p class="soft">ההסבר נכתב לפני השינוי האחרון בקוד.</p>' : ''}<h2>${k.whyKnown === false ? 'מה היה נשבר בלי זה' : 'למה ככה'}</h2><p>${esc(k.why)}</p><h2>מה היה אפשר אחרת</h2><p>${esc(k.alt)}</p>${big}${old ? ask : ''}`
          : `<p class="lead">${esc(sub(x) || 'עוד אין הסבר לחלק הזה, וגם אין הערה בקוד.')}</p>${ask}`,
      code: () =>
        `${k && Object.keys(k.lines).length ? `<p id="why" class="soft">לחץ על שורה צבועה כדי להבין אותה.</p>` : ''}${src}`,
      links: () => links,
    }[tab === 'test' ? 'why' : tab]();
    const more = live
      ? `<div class="more"><button class="txt" data-edit>לפתוח בעורך</button>${x.v < 2 && !x.no ? '<button class="txt" data-read>קראתי, בלי בדיקה</button>' : ''}${x.v < 2 ? `<button class="txt" data-no>${x.no ? 'להחזיר ללמידה' : 'לא ללמוד את זה'}</button>` : ''}</div>`
      : '';
    const main = due
      ? '<button class="go" data-test>מצא את הבאג</button>'
      : x.v >= 2 && !x.ch
        ? at.tour !== null
          ? '<button class="go" data-on>להמשיך</button>'
          : ''
        : tab === 'why' && src && can
          ? '<button class="go" data-tab="code">לראות בקוד</button>'
          : can || live
            ? '<button class="go" data-test>לבדוק שהבנתי</button>'
            : '';
    side.innerHTML = `<header class="${tab}">${close}<h1>${nm(x)}</h1>${k ? `<p class="soft">${ltr(x.n || base(x.f))}</p>` : ''}<div class="lv" role="img" aria-label="${LV[x.v]}">${[1, 2, 3, 4].map((i) => `<i class="${i <= x.v ? 'on' : ''}"></i>`).join('')}</div><p class="soft">${state}. ${share([x])} מכל הפרויקט</p><div class="tabs" role="tablist">${tabs}</div></header><div id="body">${body}${tab === 'why' ? more : ''}</div>${main && tab !== 'links' ? `<footer>${main}</footer>` : ''}`;
    if (tab === 'links') branches();
    if (tab === 'test') test(x);
  }
}
/* מה יש בקובץ, לפי מי שמפעיל את מי. כל פונקציה מופיעה פעם אחת, מתחת למי שהכי קרוב לנקודת הכניסה */
const SHARED = 4;
let opened = {};
function contents(f) {
  const xs = N.filter((x) => x.f === f && x.n),
    ids = new Set(xs.map((x) => x.i));
  if (!xs.length) return '<p class="soft">אין כאן פונקציות גדולות, ולכן הקובץ נלמד כחלק אחד.</p>';
  const calls = new Map(xs.map((x) => [x.i, new Set(x.down.filter((i) => ids.has(i)))])),
    users = new Map(xs.map((x) => [x.i, 0]));
  /* מתודה שייכת למחלקה שלה, גם אם אף אחד לא קורא לה */
  for (const x of xs) {
    const c = x.n.includes('.') && xs.find((y) => y.n === x.n.slice(0, x.n.lastIndexOf('.')));
    if (c) calls.get(c.i).add(x.i);
  }
  for (const s of calls.values()) for (const i of s) users.set(i, users.get(i) + 1);
  const order = (a, b) => !!N[b].x - !!N[a].x || N[b].w - N[a].w,
    shared = [...ids].filter((i) => users.get(i) >= SHARED).sort((a, b) => users.get(b) - users.get(a)),
    kids = new Map([...ids].map((i) => [i, []])),
    seen = new Set(shared);
  const spread = (from) => {
    const todo = from.filter((i) => !seen.has(i) || shared.includes(i));
    todo.forEach((i) => seen.add(i));
    while (todo.length) {
      const i = todo.shift();
      for (const k of [...calls.get(i)].sort(order))
        if (!seen.has(k)) {
          seen.add(k);
          kids.get(i).push(k);
          todo.push(k);
        }
    }
  };
  const size = (i) => 1 + kids.get(i).reduce((n, k) => n + size(k), 0),
    tops = [...ids].filter((i) => !users.get(i));
  spread(tops);
  spread(shared);
  /* פונקציות שקוראות זו לזו במעגל, בלי כניסה מבחוץ */
  for (const i of [...ids].sort(order))
    if (!seen.has(i)) {
      tops.push(i);
      spread([i]);
    }
  const busy = tops.filter((i) => kids.get(i).length).sort((a, b) => !!N[b].x - !!N[a].x || size(b) - size(a)),
    alone = tops.filter((i) => !kids.get(i).length).sort(order),
    all = xs.length <= 14;
  const item = (i, first) => {
    const x = N[i],
      ks = kids.get(i),
      open = opened[x.id] ?? (all || !!first),
      note = x.ch ? 'השתנה מאז שהבנת' : x.x ? x.x.t : sub(x);
    return `<li><div class="row" style="--c:${A[x.a].color}">${ks.length ? `<button class="fold" data-fold="${esc(x.id)}" aria-expanded="${open}" aria-label="${open ? 'לסגור' : 'לפתוח'} את מה ש-${esc(x.n)} מפעיל"></button>` : '<s></s>'}<button class="leaf" data-n="${esc(x.id)}"><i class="v${x.v}"></i><span>${id(x)}${note ? `<small>${esc(note)}</small>` : ''}</span><em>${share([x])}</em></button></div>${ks.length && open ? `<ul>${ks.map((k) => item(k)).join('')}</ul>` : ''}</li>`;
  };
  const part = (h, why, is, f) =>
    is.length
      ? `<h2>${h}</h2><p class="soft">${why}</p><ul class="in tree">${is.map((i, n) => item(i, f && !n)).join('')}</ul>`
      : '';
  return (
    part('מה מפעיל את מה', 'מתחת לכל פונקציה: מי שהיא מפעילה בתוך הקובץ.', busy, true) +
    part('כלי עזר', `כל אחד מהם משמש לפחות ${SHARED} פונקציות כאן.`, shared) +
    part(busy.length || shared.length ? 'עומדות לבד' : 'מה יש בפנים', 'לא מפעילות אף פונקציה אחרת בקובץ.', alone)
  );
}
/* מימין מי שמשתמש בחלק, באמצע החלק עצמו, ומשמאל במה הוא נעזר. כל ענף הוא שורה אמיתית בקוד */
/* בעץ מופיעים השמות מהקוד, כדי שיתאימו לשורה שמוכיחה את הקשר. השם בעברית מתחת */
const id = (x) => ltr(x.n || base(x.f));
const FEW = 4,
  MANY = 40;
const kin = (x) => {
  // קודם טבלאות וחלקים שאפשר כבר ללמוד, ואחר כך לפי חשיבות
  const rank = (y) => (y.t ? 3 : y.x ? 2 : y.n ? 1 : 0),
    sort = (xs) => [...new Set(xs)].sort((a, b) => rank(N[b]) - rank(N[a]) || N[b].w - N[a].w);
  return { up: sort(x.up.filter((i) => !x.down.includes(i))), down: sort(x.down) };
};
function tree(x) {
  const k = kin(x);
  if (!k.up.length && !k.down.length) return '<p class="soft">לא נמצא בקוד חלק אחר שמחובר אליו ישירות.</p>';
  const leaf = (i, d) => {
    const y = N[i];
    return `<button class="leaf" data-k="${esc(y.id)}" style="--c:${A[y.a].color}"><i class="v${y.v}"></i><span>${id(y)}<small>${y.t ? 'טבלה בענן' : y.x ? esc(y.x.t) : y.n ? (y.f === x.f ? 'באותו קובץ' : ltr(base(y.f))) : d === 'down' ? 'פונקציה קטנה בקובץ' : 'קובץ'}</small></span></button>`;
  };
  const arm = (d, h, none) => {
    const xs = k[d],
      m = wide[d] ? MANY : FEW,
      cut = xs.length > m + 1 ? xs.slice(0, m) : xs,
      rest = xs.length - cut.length;
    return `<div class="arm ${d}"><h2>${h}</h2>${cut.map((i) => leaf(i, d)).join('') || `<p class="soft">${none}</p>`}${rest ? (wide[d] ? `<p class="soft">ועוד ${rest}</p>` : `<button class="txt" data-wide="${d}">ועוד ${rest}</button>`) : ''}</div>`;
  };
  const from = N.find((y) => y.id === trail.at(-1));
  return `${from ? `<button class="txt" data-back>חזרה אל ${id(from)}</button>` : ''}<div class="tree${wide.up || wide.down ? ' big' : ''}" role="group" aria-label="עץ הקשרים"><svg aria-hidden="true"></svg>${arm('up', x.t ? 'כותבים לכאן' : 'משתמשים בו', x.t ? 'לא נמצא מי כותב לכאן' : 'לא נמצא מי קורא לו')}<div class="me"><i class="v${x.v}"></i><b>${id(x)}</b></div>${arm('down', x.t ? 'קוראים מכאן' : 'נעזר ב', x.t ? 'לא נמצא מי קורא מכאן' : 'לא נעזר באף חלק אחר')}</div><p id="about"></p>`;
}
/* המשפט נקרא לפי כיוון הקשר: a הוא מי שהשורה כתובה אצלו. בטבלה שקוראים ממנה הכיוון הפוך */
const SAY = {
  call: (a, b) => `${a} קורא ל-${b}`,
  value: (a, b) => `${a} משתמש ב-${b}`,
  pass: (a, b) => `${a} מעביר הלאה את ${b}, כדי שיופעל אחר כך`,
  string: (a, b) => `כפתור ש-${a} מצייר מפעיל את ${b}`,
  api: (a, b) => `${a} פונה לשרת, אל ${b}`,
  write: (a, b) => `${a} כותב אל ${b}`,
  read: (a, b) => `${b} קורא מתוך ${a}`,
};
function branches() {
  const x = N[at.n],
    box = side.querySelector('.tree');
  if (!box) return;
  const k = kin(x),
    ids = [...k.up, ...k.down].map((i) => N[i].id);
  if (!ids.includes(link)) link = N[k.up[0] ?? k.down[0]].id;
  const all = [...box.querySelectorAll('.leaf')],
    y = N.find((z) => z.id === link);
  all.forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === link));
  const tell = (a, b) => {
    const e = a.ev.get(b.i);
    if (!e) return '';
    const [v, w, code] = e;
    const to = b.n || v === 'value' ? id(b) : `פונקציה קטנה בקובץ ${id(b)}`; // קובץ לא נקרא, רק מה שבתוכו
    return `<p>${(SAY[v] ?? SAY.call)(id(a), to)} <span class="soft">(<bdi dir="ltr">${esc(base(w))}</bdi>)</span></p>${code ? `<pre class="line">${esc(code)}</pre>` : ''}`;
  };
  const about = y.t ? '' : (y.x?.idea ?? sub(y));
  side.querySelector('footer')?.remove();
  side.insertAdjacentHTML(
    'beforeend',
    `<footer id="rel" role="status"><button class="txt" data-jump="${esc(y.id)}">לעץ שלו</button>${tell(x, y)}${tell(y, x)}</footer>`,
  );
  $('#about').innerHTML = about ? `<b>מה עושה ${id(y)}?</b> ${esc(about)}` : '';
  /* מודדים אחרי שהדפדפן סידר את השמות, כי שם ארוך תופס שתי שורות */
  const me = box.querySelector('.me'),
    dot = me.querySelector('i'),
    tall = Math.min(box.offsetHeight, 250);
  me.style.marginTop = `${Math.max(0, tall / 2 - dot.offsetHeight / 2)}px`;
  const spot = (e) => {
    let l = 0,
      t = 0;
    for (let n = e; n && n !== box; n = n.offsetParent) {
      l += n.offsetLeft;
      t += n.offsetTop;
    }
    return [l + e.offsetWidth / 2, t + e.offsetHeight / 2];
  };
  const [cx, cy] = spot(dot),
    r = dot.offsetWidth / 2;
  const line = (b) => {
    const [lx, ly] = spot(b.querySelector('i')),
      up = !!b.closest('.up'),
      s = up ? 1 : -1,
      x1 = lx - s * 8,
      x2 = cx + s * (r + 5),
      m = (x1 + x2) / 2,
      on = b.dataset.k === link;
    /* הקו תמיד מצויר מהמשתמש אל מי שמשתמשים בו, ולכן החץ מראה את כיוון הקריאה */
    const d = up ? `M${x1} ${ly}C${m} ${ly} ${m} ${cy} ${x2} ${cy}` : `M${x2} ${cy}C${m} ${cy} ${m} ${ly} ${x1} ${ly}`;
    return [
      on,
      `<path d="${d}" class="${on ? 'on' : ''}" style="--c:${on ? b.style.getPropertyValue('--c') : '#fff'}"/>`,
      up,
      x1,
      ly,
    ];
  };
  const ls = all.map(line).sort((a, b) => a[0] - b[0]),
    head = (px, py, c) => `<path class="head" d="M${px} ${py}l7 -4.5v9z" style="fill:${c}"/>`,
    hot = all.find((b) => b.dataset.k === link)?.style.getPropertyValue('--c');
  box.querySelector('svg').innerHTML =
    ls.map((l) => l[1]).join('') +
    (k.up.length ? head(cx + r + 2, cy, ls.some((l) => l[0] && l[2]) ? hot : '#8b96a8') : '') +
    ls
      .filter((l) => !l[2])
      .map((l) => head(l[3] - 1, l[4], l[0] ? hot : '#8b96a8'))
      .join('');
  light();
}
/* החלטות גדולות: למה זה בנוי ככה. כל אחת עם ציטוט שמוכיח אותה, והחלקים שלה נדלקים במוח */
const decOf = (k) => D.decisions?.find((d) => d.id === k);
const decHits = () => {
  const ids = new Set(at.dec === true ? D.decisions.flatMap((d) => d.parts) : (decOf(at.dec)?.parts ?? []));
  return N.filter((x) => ids.has(x.id)).map((x) => x.i);
};
const slipped = new Set();
function decPanel(close) {
  const d = decOf(at.dec);
  if (!d) {
    const n = D.decisions.filter((x) => x.done).length;
    const ways = T.flatMap((t, i) => (t.now ? [] : [[t, i]])),
      rows = D.decisions.map(
        (x) =>
          `<li><button data-d="${esc(x.id)}"><span>${esc(x.title)}${x.why_known ? '' : '<small>שוחזר מההיסטוריה של הפרויקט</small>'}</span><em>${x.done ? 'הבנת' : ''}</em></button></li>`,
      );
    side.innerHTML = `<header>${close}<h1>איך זה עובד?</h1></header><div id="body">${ways.length ? `<h2>מסלולים בתוך הקוד</h2><p class="soft">כל מסלול עונה על שאלה אחת, תחנה אחרי תחנה.</p><ul class="ls">${ways.map(([t, i]) => `<li><button data-way="${i}"><span>${esc(t.q)}<small>${t.s.length} תחנות</small></span></button></li>`).join('')}</ul>` : ''}${rows.length ? `<h2>למה זה בנוי ככה</h2><p class="soft">ההחלטות הגדולות, ומה שילמנו על כל אחת.${n ? ` הבנת ${n} מתוך ${rows.length}.` : ''}</p><ul class="ls">${rows.join('')}</ul>` : ''}</div>`;
    return;
  }
  const parts = decHits().map((i) => N[i]);
  side.innerHTML = `<header>${close}<h1>${esc(d.title)}</h1>${d.done ? '<p class="soft">כבר הבנת את ההחלטה הזו</p>' : ''}</header><div id="body"><p class="lead">${esc(d.answer)}</p><h2>${d.why_known ? 'הסיבה' : 'הסיבה, לפי ההיסטוריה'}</h2><p>${esc(d.why)}</p><div class="ex"><h2>המחיר</h2><p>${esc(d.price)}</p></div><h2>מה היה אפשר אחרת</h2><p>${esc(d.alternative)}</p>${parts.length ? `<h2>איפה רואים את זה בקוד</h2><ul class="in tree">${parts.map((x) => `<li><div class="row" style="--c:${A[x.a].color}"><button class="leaf" data-n="${esc(x.id)}"><i class="v${x.v}"></i><span>${id(x)}<small>${x.t ? 'טבלה בענן' : esc(x.x?.t ?? sub(x))}</small></span></button></div></li>`).join('')}</ul>` : ''}<h2>איפה זה כתוב</h2>${d.sources.map((s) => `<blockquote><p dir="auto">${esc(s.quote)}</p><cite>${s.note ? 'יומן ההחלטות' : s.file ? ltr(s.file) : ''}${s.commit ? ` commit ${ltr(s.commit)}` : ''}</cite></blockquote>`).join('')}</div>${live && !d.done ? (slipped.has(d.id) ? '<footer><p class="soft">השאלה תחזור בפעם הבאה שתפתח את התוכנה.</p></footer>' : '<footer><button class="go" data-dq>לבדוק שהבנתי</button></footer>') : ''}`;
}
async function decide(d, b) {
  const ok = +b.dataset.o === d.a;
  side.querySelectorAll('.opt').forEach((o) => {
    o.disabled = true;
    if (+o.dataset.o === d.a) o.classList.add('yes');
  });
  if (!ok) b.classList.add('no');
  try {
    await B.decide(d.id, ok);
  } catch (e) {
    return stage(`<p role="alert">${esc(msg(e))}</p>`);
  }
  if (ok) d.done = new Date().toISOString();
  else slipped.add(d.id);
  setTimeout(
    () =>
      at.dec === d.id &&
      stage(
        `<p class="won${ok ? ' yes' : ''}">${ok ? 'נכון' : 'עוד לא'}</p><p class="lead">${esc(d.because)}</p>`,
        `<button class="go" data-d="${ok ? '' : esc(d.id)}">${ok ? 'לשאר ההחלטות' : 'לקרוא שוב'}</button>`,
      ),
    calm ? 0 : 600,
  );
}
function debtPanel(close) {
  const d = D.debt,
    rows = d.top.map((t) => [N.find((y) => y.id === t.id), t]).filter(([y]) => y);
  const why = (t) =>
    [t.fresh && 'נגעו בו השבוע', t.turns > 1 && `השתנה ${t.turns} פעמים`, t.users > 1 && `${t.users} חלקים נשענים עליו`]
      .filter(Boolean)
      .slice(0, 2)
      .join(', ') || 'חשוב לפי המקום שלו בפרויקט';
  side.innerHTML = `<header>${close}<h1>החוב שלי</h1><p class="soft">קוד שנכתב בשבילך ומחכה שתכיר אותו. הכי כדאי להתחיל מקוד חשוב שמשתנה הרבה.</p></header><div id="body"><dl class="sum"><div><dt>נבנו השבוע</dt><dd>${d.built}</dd></div><div><dt>מתוכם הבנת</dt><dd>${d.paid}</dd></div><div><dt>למדת השבוע</dt><dd>${d.learned}</dd></div></dl><h2>מה הכי דחוף</h2><ul class="ls">${rows.map(([y, t]) => `<li><button data-n="${esc(y.id)}"><span>${nm(y)}<small>${why(t)}</small></span><em>${y.x ? 'יש הסבר' : ''}</em></button></li>`).join('')}</ul>${d.waived ? `<p class="soft" style="margin-top:14px">בחרת לא ללמוד ${parts(d.waived)}. הם לא נספרים כאן, וגם לא כמובנים.</p>` : ''}</div>`;
}
/* הבדיקה מחליפה את תוכן החלונית, כדי שההסבר לא יהיה מול העיניים */
const stage = (html, foot = '') => {
  $('#body').innerHTML = html;
  side.querySelector('.tabs')?.remove();
  side.querySelector('footer')?.remove();
  if (foot) side.insertAdjacentHTML('beforeend', `<footer>${foot}</footer>`);
  side.scrollTop = 0;
};
const showQ = (q, kind) => {
  quiz = { ...q, kind };
  stage(
    `<h2>שאלה אחת</h2><p class="lead">${esc(q.q)}</p>${q.o.map((o, i) => `<button class="opt" data-o="${i}">${esc(o)}</button>`).join('')}`,
  );
};
const auto = (q) => ({ q: q.text, o: q.options, a: q.answer, because: q.why });
async function test(x) {
  tab = 'test';
  const here = () => N[at.n]?.id === x.id && tab === 'test';
  try {
    if (isDue(x)) {
      const r = await B.review(x.id);
      if (!here()) return;
      if (!r) return stage('<p class="lead">אין כאן שאלה הוגנת כרגע.</p>');
      if (r.q) return showQ(auto(r.q), 'review');
      quiz = { bug: r.bug, kind: 'review', left: 2 };
      return stage(
        `<h2>מצא את הבאג</h2><p class="lead">שתלנו טעות אחת בעותק של הקוד.${r.bug.cut ? ' זה קטע מתוך פונקציה ארוכה.' : ''} לחץ על השורה השגויה.</p>${x.x ? `<p class="soft">תזכורת: ${esc(x.x.idea)}</p>` : ''}<div class="src" role="group" aria-label="הקוד עם הטעות">${r.bug.code.map((t, i) => `<button data-b="${i}" class="plain"><u>${x.l + r.bug.from + i}</u><span>${esc(t) || ' '}</span></button>`).join('')}</div><p id="say" role="status"></p>`,
      );
    }
    /* אחרי טעות כבר ראית את התשובה, ולכן הניסיון הבא הוא שאלה אחרת, מתוך הקוד */
    if (x.x && !x.x.old && !missed.has(x.id)) return showQ(x.x, 'question');
    const q = live && (await B.question(x.id, (tries[x.id] = (tries[x.id] ?? -1) + 1)));
    if (!here()) return;
    q
      ? showQ(auto(q), 'question')
      : x.x && !x.x.old
        ? showQ(x.x, 'question')
        : stage('<p class="lead">אין שאלה טובה לחלק הזה בלי הסבר.</p>');
  } catch (e) {
    if (here()) stage(`<p role="alert">${esc(msg(e))}</p>`);
  }
}
let asking = null;
async function askLesson(x) {
  if (asking) return;
  asking = x.id;
  const b = side.querySelector('[data-ask]'),
    say = (t) => {
      const m = $('#askmsg');
      if (m && N[at.n]?.id === x.id) m.textContent = t;
    };
  b.disabled = true;
  say('Claude קורא את הקוד. זה לוקח בערך חצי דקה.');
  try {
    const l = await B.lesson(x.id);
    const y = N.find((z) => z.id === x.id);
    if (y) {
      y.x = l;
      if (at.n === y.i) panel();
    }
  } catch (e) {
    say(msg(e));
    const c = side.querySelector('[data-ask]');
    if (c) c.disabled = false;
  }
  asking = null;
}
side.onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const x = N[at.n];
  if (b.id === 'x')
    return at.dec
      ? go(at.dec === true ? {} : { dec: true })
      : at.news
        ? go({})
        : tab === 'test'
          ? ((tab = 'why'), panel())
          : at.tour !== null
            ? ((at.deep = false), go({ n: T[at.tour].s[at.stop] }, true))
            : at.n !== null
              ? go(at.f ? { f: at.f } : { a: at.a })
              : at.f
                ? go({ a: at.a })
                : go({});
  if (b.dataset.n) {
    const i = N.findIndex((y) => y.id === b.dataset.n);
    return i >= 0 && go({ n: i });
  }
  if ('way' in b.dataset) return startTour(+b.dataset.way);
  if ('d' in b.dataset) return go({ dec: b.dataset.d || true });
  if (at.dec && 'dq' in b.dataset) {
    const d = decOf(at.dec);
    return stage(
      `<h2>שאלה אחת</h2><p class="lead">${esc(d.q)}</p>${d.o.map((o, i) => `<button class="opt" data-o="${i}">${esc(o)}</button>`).join('')}`,
    );
  }
  if (at.dec && b.dataset.o) return decide(decOf(at.dec), b);
  if (b.dataset.fold) {
    opened[b.dataset.fold] = b.getAttribute('aria-expanded') !== 'true';
    $('#body').innerHTML = contents(at.f);
    side.querySelector(`[data-fold="${CSS.escape(b.dataset.fold)}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (b.dataset.k) {
    link = b.dataset.k;
    return branches();
  }
  if (b.dataset.wide) {
    wide[b.dataset.wide] = true;
    $('#body').innerHTML = tree(x);
    return branches();
  }
  if (b.dataset.jump || 'back' in b.dataset) {
    const back = 'back' in b.dataset,
      i = N.findIndex((y) => y.id === (back ? trail.at(-1) : b.dataset.jump));
    if (i < 0) return;
    const here = at.n;
    trail = back ? trail.slice(0, -1) : [...trail, x.id];
    go({ n: i }, at.tour !== null, 'links');
    link = N[here].id; // מראים קודם את הקשר שדרכו הגענו
    return branches();
  }
  if (b.dataset.f) return go({ f: b.dataset.f });
  if ('all' in b.dataset) {
    allFiles = true;
    return panel();
  }
  if (b.dataset.l) {
    side.querySelectorAll('.src .on').forEach((y) => y.classList.remove('on'));
    b.classList.add('on');
    $('#why').textContent = x.x.lines[b.dataset.l];
    $('#why').className = '';
    return;
  }
  if (b.dataset.tab) {
    tab = b.dataset.tab;
    panel();
    return light();
  }
  if ('test' in b.dataset) return test(x);
  if ('on' in b.dataset) return onward();
  if ('ask' in b.dataset) return askLesson(x);
  if ('edit' in b.dataset) return B.edit(x.id);
  if ('read' in b.dataset) return answer(x, 'read', true);
  if ('no' in b.dataset)
    return B.waive(x.id, !x.no).then((r) => {
      x.no = !x.no;
      Object.assign(D, r);
      status();
      panel();
    });
  if (b.dataset.o) {
    const ok = +b.dataset.o === quiz.a;
    side.querySelectorAll('.opt').forEach((o) => {
      o.disabled = true;
      if (+o.dataset.o === quiz.a) o.classList.add('yes');
    });
    if (!ok) b.classList.add('no');
    return setTimeout(() => answer(x, quiz.kind, ok, quiz.because), calm ? 0 : 600);
  }
  if (b.dataset.b) {
    const { bug } = quiz,
      ok = +b.dataset.b === bug.row;
    if (!ok && --quiz.left) {
      b.classList.add('no');
      b.disabled = true;
      return ($('#say').textContent = 'לא השורה הזו. יש לך עוד ניסיון אחד.');
    }
    if (!ok) b.classList.add('no');
    side.querySelectorAll('[data-b]').forEach((l) => {
      l.disabled = true;
      if (+l.dataset.b === bug.row) l.classList.add('yes');
    });
    return setTimeout(() => answer(x, 'review', ok, '', bug), calm ? 0 : 700);
  }
};
const tries = {},
  missed = new Set();
const onward = () => {
  if (at.tour === null) return go({});
  at.deep = false;
  step(1);
};
async function answer(x, kind, ok, because = '', bug = null) {
  const was = score(N),
    v0 = x.v;
  let r = { level: kind === 'read' ? Math.max(1, x.v) : ok ? Math.max(2, x.v) : x.v };
  if (live)
    try {
      r = await B.answer(x.id, kind, ok);
      x = N.find((y) => y.id === x.id) ?? x;
      Object.assign(D, { next: r.next, debt: r.debt });
    } catch (e) {
      return stage(`<p role="alert">${esc(msg(e))}</p>`);
    }
  if (kind === 'question') ok ? missed.delete(x.id) : missed.add(x.id);
  x.v = r.level;
  x.due = r.due;
  if (ok) x.ch = false;
  tab = 'why';
  setDay(now);
  if (x.v > v0) flash.push({ i: x.i, t: 0 }, ...[...x.up, ...x.down].map((i) => ({ i, t: -0.35, k: 0.45 })));
  light();
  status();
  labels();
  if (kind === 'read') return panel();
  const d = score(N) - was,
    head = !ok ? 'עוד לא' : x.v > v0 ? (x.v === 2 ? 'התא נדלק' : 'התא התחזק') : 'נכון';
  const more = ok
    ? `${d > 0.004 ? `הבנת עוד ${d.toFixed(2)}% מהפרויקט. ` : ''}${x.due ? `נבדוק שוב ${when(x.due)}${x.v === 2 ? ', הפעם עם "מצא את הבאג"' : ''}.` : ''}`
    : kind === 'review'
      ? 'זה קורה. נחזור על זה מחר.'
      : 'קרא שוב בנחת, ואז תגיע שאלה אחרת.';
  stage(
    `<p class="won${ok ? ' yes' : ''}">${head}</p>${bug ? `<p>השורה המקורית:</p><pre class="line">${esc(bug.was.trim())}</pre><p>מה ששתלנו:</p><pre class="line bad">${esc(bug.now.trim())}</pre>` : because ? `<p class="lead">${esc(because)}</p>` : ''}<p class="soft">${more}</p>`,
    ok || kind === 'review'
      ? `<button class="go" data-on>${at.tour !== null ? (at.stop < T[at.tour].s.length - 1 ? 'לחלק הבא' : 'לסיים') : 'חזרה למוח'}</button>`
      : '<button class="go" data-tab="why">לקרוא שוב</button>',
  );
  const bar = side.querySelector('.lv');
  bar?.querySelectorAll('i').forEach((e, i) => e.classList.toggle('on', i < x.v));
  if (bar) bar.nextElementSibling.textContent = LV[x.v];
}
const mk = (t, f, alt) => {
  const b = document.createElement('button');
  b.className = 'go' + (alt ? ' alt' : '');
  b.textContent = t;
  b.onclick = f;
  return b;
};

/* מסלול: שאלה אחת שעוברת בין תאים, לפי הסדר שבו הקוד רץ. האור הולך רק על קשרים אמיתיים, גם אם צריך לעבור דרך תא ביניים */
function route(a, b) {
  const from = new Map([[a, -1]]),
    todo = [a];
  while (todo.length && !from.has(b)) {
    const i = todo.shift();
    for (const k of [...N[i].down, ...N[i].up])
      if (!from.has(k)) {
        from.set(k, i);
        todo.push(k);
      }
  }
  if (!from.has(b)) return null;
  const out = [];
  for (let i = b; i >= 0; i = from.get(i)) out.unshift(i);
  return out;
}
let via = [];
function startTour(k) {
  at.tour = k;
  at.stop = 0;
  at.deep = false;
  trace();
  go({ n: T[k].s[0] }, true);
}
function trace() {
  const k = at.tour;
  if (path3) scene.remove(path3);
  path3 = new THREE.Group();
  via = [];
  const s = T[k].s,
    r = T[k].r ?? s,
    legs = [];
  /* כל קטע יודע בין אילו תחנות הוא, כדי שרק הדרך לתחנה הבאה תהיה מוארת */
  let k0 = 0;
  r.slice(1).forEach((b, i) => {
    const w = route(r[i], b);
    w?.slice(1).forEach((y, z) => legs.push([w[z], y, k0]));
    if (w) via.push(...w);
    if (b === s[k0 + 1]) k0++;
  });
  const m = (i, k) => {
    const mine = legs.map((l, j) => [l[2], j]).filter((l) => l[0] === k);
    return new THREE.ShaderMaterial({
      uniforms: { ...U, at: { value: i - mine[0][1] }, all: { value: mine.length }, on: { value: 0 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: 'varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'uniform float time,at,all,on;varying float u;void main(){float g=(at+u)/all,d=(g-fract(time*.35)*1.3+.15)*all,s=exp(-d*d*14.)*step(.9,on);gl_FragColor=vec4(vec3(.85,.9,1.)*(on*.45+s*1.5),1.);}',
    });
  };
  legs.forEach(([a, b, k], i) => {
    const real = N[a].down.includes(b),
      q = real ? arc(pos[a], pos[b]) : arc(pos[b], pos[a]);
    const c = real ? q : new THREE.QuadraticBezierCurve3(q.v2, q.v1, q.v0),
      t = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.0013, 6), m(i, k));
    t.userData = { k, ends: [a, b] };
    path3.add(t);
  });
  scene.add(path3);
}
/* התחנה הנוכחית, הבאה, והדרך ביניהן */
function leg() {
  const s = T[at.tour].s,
    out = new Set([s[at.stop], s[at.stop + 1] ?? s[at.stop]]);
  path3?.children.forEach((t) => t.userData.k === at.stop && t.userData.ends.forEach((i) => out.add(i)));
  return [...out];
}
function step(d) {
  const s = T[at.tour].s;
  at.stop += d;
  if (at.stop >= s.length) {
    scene.remove(path3);
    path3 = null;
    return go({});
  }
  go({ n: s[at.stop] }, true);
}
function drawTour() {
  const b = $('#tour');
  if (at.n !== null) b.style.setProperty('--hue', A[N[at.n].a].color);
  if (at.tour === null && path3) {
    scene.remove(path3);
    path3 = null;
  }
  b.hidden = at.tour === null || at.deep;
  $('#time').hidden = !b.hidden || (innerWidth < 860 && !side.hidden);
  if (b.hidden) return;
  path3?.children.forEach(
    (t) => (t.material.uniforms.on.value = t.userData.k === at.stop ? 1 : t.userData.k < at.stop ? 0.3 : 0.1),
  );
  const s = T[at.tour].s,
    x = N[s[at.stop]],
    last = at.stop === s.length - 1;
  const next = (alt) => mk(last ? 'לסיים' : T[at.tour].now ? 'משהו אחר' : 'לתחנה הבאה', () => step(1), alt),
    deep = (alt) =>
      mk(
        isDue(x) ? 'מצא את הבאג' : 'ללמוד את זה',
        () => {
          const due = isDue(x);
          at.deep = true;
          go({ n: s[at.stop] }, true);
          if (due) test(x);
        },
        alt,
      );
  const now = T[at.tour].now,
    head = now
      ? `<p class="soft">${isDue(x) ? 'חזרה' : 'חדש'}, ${esc(A[x.a].name)}</p>`
      : `<div class="steps" aria-hidden="true">${s.map((_, i) => `<i class="${i === at.stop ? 'on' : i < at.stop ? 'past' : ''}"></i>`).join('')}</div><p class="soft">${esc(T[at.tour].q)}${/[?.]$/.test(T[at.tour].q) ? '' : ','} תחנה ${at.stop + 1} מתוך ${s.length}</p>`;
  b.innerHTML = `${head}<h1>${x.x ? esc(x.x.t) : ltr(x.n)}</h1><p>${isDue(x) ? 'כבר הבנת את החלק הזה. בוא נראה אם זה נשאר.' : esc(x.x?.idea ?? sub(x))}</p>${last ? '' : `<p class="soft">אחר כך: ${nm(N[s[at.stop + 1]])}</p>`}`;
  b.append(...(T[at.tour].now ? [deep, next] : [next, deep]).map((f, i) => f(!!i)));
  if (at.stop) b.append(mk('אחורה', () => step(-1), true));
}

/* שאלות וחיפוש */
const q = $('#q'),
  sug = $('#sug');
function suggest() {
  const t = q.value.trim().toLowerCase(),
    hit = t
      ? N.filter((x) => (title(x) + ' ' + x.n + ' ' + x.d + ' ' + x.f).toLowerCase().includes(t)).sort(
          (a, b) => !!b.x - !!a.x || b.w - a.w,
        )
      : [];
  const li = (h, f) => {
    const l = document.createElement('li'),
      b = document.createElement('button');
    b.innerHTML = h;
    b.onclick = () => {
      sug.hidden = true;
      q.value = '';
      f();
    };
    l.append(b);
    return l;
  };
  sug.replaceChildren(
    ...T.map((x, i) => [x.q, () => startTour(i)])
      .filter((x) => !t || x[0].includes(q.value.trim()))
      .map((x) => li(esc(x[0]) + '<small>מסלול מודרך בתוך הקוד</small>', x[1])),
    ...(D.decisions ?? [])
      .filter((d) => t && (d.title + ' ' + d.answer).toLowerCase().includes(t))
      .slice(0, 4)
      .map((d) => li(`${esc(d.title)}<small>החלטה בפרויקט</small>`, () => go({ dec: d.id }))),
    ...hit
      .slice(0, 7)
      .map((x) => li(`${nm(x)}<small>${esc(A[x.a].name)}${x.f ? ', ' + esc(base(x.f)) : ''}</small>`, () => go({ n: x.i }))),
  );
  if (!sug.children.length) {
    const l = document.createElement('li');
    l.textContent = 'לא מצאתי. נסה מילה אחרת.';
    l.style.padding = '10px 14px';
    sug.append(l);
  }
  sug.hidden = false;
  at.hits = hit.length ? hit.map((x) => x.i) : null;
  light();
}
q.oninput = q.onfocus = suggest;
addEventListener('pointerdown', (e) => {
  if (!$('#ask').contains(e.target) && !sug.hidden) {
    sug.hidden = true;
    at.hits = null;
    light();
  }
});
q.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    q.blur();
    sug.querySelector('button')?.click();
  }
};
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!sug.hidden) {
    sug.hidden = true;
    at.hits = null;
    q.blur();
    return light();
  }
  if (at.tour !== null) return go({});
  if (at.a !== null) $('#x')?.click();
});

/* תוויות */
let lbs = [];
const box = $('#labels');
function labels() {
  box.replaceChildren();
  lbs = [];
  const add = (p, html, f, c, cls = '') => {
    const b = document.createElement('button');
    b.className = 'lb ' + cls;
    b.style.setProperty('--c', c);
    b.innerHTML = html;
    b.onclick = f;
    box.append(b);
    lbs.push({ b, p });
  };
  if (at.tour !== null && !at.deep) {
    const { s } = T[at.tour],
      cur = at.stop;
    /* מספר על כל תחנה, ושם רק למי שחשוב עכשיו: איפה אתה ולאן ממשיכים */
    s.map((i, k) => [i, k])
      .filter(([, k]) => !T[at.tour].now || k === cur)
      .sort((a, b) => (a[1] !== cur) - (b[1] !== cur) || (a[1] !== cur + 1) - (b[1] !== cur + 1))
      .forEach(([i, k]) => {
        add(
          pos[i],
          `<i class="num${k === cur ? ' on' : k < cur ? ' past' : ''}">${T[at.tour].now ? '' : k + 1}</i>${k === cur ? `<b>${cur || T[at.tour].now ? 'אתה כאן' : 'מתחילים כאן'}</b>` : k === cur + 1 ? `<span>${nm(N[i])}</span>` : ''}`,
          () => {
            at.stop = k;
            step(0);
          },
          A[N[i].a].color,
          'n st',
        );
        lbs.at(-1).b.title = title(N[i]);
      });
    /* תא שהדרך עוברת בו ואינו תחנה: רק השם שלו, קטן */
    return leg()
      .filter((i) => !s.includes(i))
      .forEach((i) => add(pos[i], `<span class="soft">${id(N[i])}</span>`, () => {}, '#a3adbd', 'n'));
  }
  if (at.dec) return at.hits?.slice(0, 7).forEach((i) => add(pos[i], id(N[i]), () => go({ n: i }), A[N[i].a].color, 'n'));
  if (at.news) return;
  if (at.a === null)
    A.forEach((a, i) => {
      add(
        a.c.clone().multiplyScalar(i === 6 || i === 5 ? 1 : 1.3),
        `<b><i class="dot"></i>${esc(a.name)}</b>`,
        () => go({ a: i }),
        a.color,
      );
      const l = lbs.at(-1);
      l.area = i;
      l.b.onpointerenter = () => tellMap(i);
      l.b.onpointerleave = () => tellMap(null);
    });
  else if (at.n !== null)
    near(at.n)
      .slice(0, 6)
      .forEach((i) => add(pos[i], nm(N[i]), () => go({ n: i }), A[N[i].a].color, 'n'));
  else if (!at.f) {
    const fs = [...new Set(A[at.a].ids.filter((i) => !N[i].t).map((i) => N[i].f))]
      .map((f) => [f, N.filter((x) => x.f === f)])
      .map(([f, xs]) => [f, xs.map((x) => x.i), xs.reduce((z, x) => z + x.w, 0)])
      .sort((a, b) => b[2] - a[2])
      .slice(0, TOP);
    fs.forEach(([f, ids], i) =>
      add(mid(ids), `<b><i class="dot"></i>${fname(f)}</b>`, () => go({ f }), A[at.a].color, i ? 'minor' : ''),
    );
  } else
    N.filter((x) => x.f === at.f && x.n)
      .sort((a, b) => !!b.x - !!a.x || b.w - a.w)
      .slice(0, 9)
      .forEach((x) => add(pos[x.i], x.x ? esc(x.x.t) : ltr(x.n), () => go({ n: x.i }), A[x.a].color, 'n'));
}
const v = V(0, 0, 0),
  proj = (p) => {
    v.copy(p).project(cam);
    return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight, v.z];
  };
function placeLabels() {
  // תווית שמתנגשת באחרת, או יוצאת מהאזור הפנוי, נעלמת
  // ומה שכבר כתוב על המסך (המסלול, מפת הפרויקט, האחוז) תופס את המקום קודם
  const used = [$('#tour'), $('#map'), $('#top').firstElementChild]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width)
      .map((r) => [r.left - 12, r.top - 8, r.width + 24, r.height + 16]),
    slim = innerWidth < 860,
    L = !side.hidden && !slim ? side.offsetLeft + side.offsetWidth + 12 : 6,
    B = innerHeight - (slim && !side.hidden ? innerHeight * 0.54 : $('#time').hidden ? 16 : 100);
  const order = focus === null ? lbs : [...lbs].sort((a, b) => (b.area === focus) - (a.area === focus));
  for (const l of order) {
    const [x, y, z] = proj(l.p),
      w = (l.w ??= l.b.offsetWidth),
      h = (l.h ??= l.b.offsetHeight),
      X = Math.min(innerWidth - w - 8, Math.max(L, x - w / 2)),
      Y0 = y + (l.b.classList.contains('st') ? -14 : l.b.classList.contains('n') ? 10 : -h / 2);
    let Y = Y0,
      bad = true;
    const at0 = l.o ?? 0;
    /* מספר של תחנה תמיד יושב בדיוק על התא שלו, או נעלם */
    for (const o of l.b.classList.contains('st') ? [0] : [at0, 0, -h - 4, h + 4, -2 * h - 8, 2 * h + 8, -3 * h, 3 * h]) {
      Y = Y0 + o;
      bad =
        z > 1 ||
        (l.b.classList.contains('n') && (x < L || x > innerWidth - 10)) ||
        Y < 70 ||
        Y + h > B ||
        (Y < 190 && X + w > innerWidth - 290 && !slim) ||
        used.some((r) => X < r[0] + r[2] + 8 && X + w + 8 > r[0] && Y < r[1] + r[3] + 4 && Y + h + 4 > r[1]);
      if (!bad) {
        l.o = o;
        break;
      }
    }
    l.b.style.opacity = bad ? 0 : focus !== null && l.area !== focus ? 0.1 : 1;
    l.b.classList.toggle('hot', focus !== null && l.area === focus);
    l.b.style.pointerEvents = bad ? 'none' : '';
    l.b.style.transform = `translate(${X}px,${Y}px)`;
    if (!bad) used.push([X, Y, w, h]);
  }
}

/* עכבר */
const tip = $('#tip');
let down = null,
  over = -1;
function pick(x, y) {
  let b = -1,
    d = 22;
  const ids = at.n !== null ? [at.n, ...N[at.n].up, ...N[at.n].down] : (idsOf() ?? N.keys());
  for (const i of ids) {
    if (N[i].b > now) continue;
    const [a, c, z] = proj(pos[i]);
    if (z > 1) continue;
    const r = Math.hypot(a - x, c - y) + cam.position.distanceTo(pos[i]) * 1.5;
    if (r < d) {
      d = r;
      b = i;
    }
  }
  return b;
}
const gl = $('#gl');
gl.onpointerdown = (e) => {
  down = [e.clientX, e.clientY];
  ctl.autoRotate = false;
  fly = null;
};
gl.onpointermove = (e) => {
  if (e.buttons || e.pointerType === 'touch') return (tip.hidden = true);
  over = pick(e.clientX, e.clientY);
  tip.hidden = over < 0;
  gl.style.cursor = over < 0 ? '' : 'pointer';
  if (over < 0) return;
  const x = N[over];
  tip.innerHTML = (at.a === null ? `<b>${esc(A[x.a].name)}</b><br>` : '') + nm(x);
  tip.style.transform = `translate(${Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 16)}px,${Math.max(8, e.clientY - 46)}px)`;
};
gl.onpointerleave = () => {
  tip.hidden = true;
};
gl.onclick = (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  const i = pick(e.clientX, e.clientY);
  tip.hidden = true;
  if (i < 0) return;
  at.a === null ? go({ a: N[i].a }) : !at.f && !N[i].t ? go({ f: N[i].f }) : go({ n: i });
};

/* זמן */
const t = $('#t');
t.max = days.length;
t.value = days.length;
let run = false;
const he = (d) => new Date(d + 'T12:00').toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });
$('#new').textContent = live ? 'החוב שלי' : 'מה השתנה השבוע';
$('#why2').onclick = () => go(at.dec ? {} : { dec: true });
$('#new').onclick = () => (at.news ? go({}) : go({ news: true }));
function setDay(x) {
  now = x;
  U.day.value = x >= days.length ? days.length + 9 : x;
  t.value = x;
  mapBox();
  $('#day').textContent = he(days[Math.min(days.length - 1, Math.floor(x))]);
  if (!run && at.a === null) labels();
}
t.oninput = () => {
  run = false;
  icon();
  setDay(+t.value);
};
const icon = () => {
  $('#pi').setAttribute('d', run ? 'M4 2h4v16H4zM12 2h4v16h-4z' : 'M5 2l13 8-13 8z');
  $('#play').setAttribute('aria-label', run ? 'לעצור' : 'להריץ את הצמיחה של הפרויקט');
};
$('#play').onclick = () => {
  run = !run;
  if (run && now >= days.length) {
    if (at.a !== null || at.news || at.dec) go({});
    setDay(0);
  }
  icon();
};

function size() {
  const w = innerWidth,
    h = innerHeight;
  renderer.setSize(w, h, false);
  comp.setPixelRatio(renderer.getPixelRatio());
  comp.setSize(w, h);
  cam.aspect = w / h;
  U.px.value = h * renderer.getPixelRatio() * 1.45;
  lbs.forEach((l) => (l.w = l.h = undefined));
  drawTour();
  cam.updateProjectionMatrix();
}
document.fonts?.addEventListener('loadingdone', () => tab === 'links' && at.n !== null && branches());
/* חלון צר: המפה מתחילה מצומצמת, ואפשר לפתוח אותה מעל המוח */
if (small()) folded = true;
let was = small();
addEventListener('resize', () => {
  size();
  if (small() && !was) {
    folded = true;
    mapBox();
  }
  was = small();
  if (tab === 'links' && at.n !== null) branches();
  frameIt();
});
let off = 0,
  offy = 0,
  last = performance.now();
function frame(ms) {
  const dt = Math.min(0.06, (ms - last) / 1000);
  last = ms;
  if (!calm) U.time.value += dt;
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / 1.25);
    const k = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (2 - 2 * fly.t) ** 3 / 2;
    cam.position.lerpVectors(fly.p0, fly.p1, k);
    ctl.target.lerpVectors(fly.c0, fly.c1, k);
    if (fly.t === 1) fly = null;
  }
  const slim = innerWidth < 860,
    ox = slim ? 0 : !side.hidden ? -(side.offsetWidth + 22) / 2 + 30 : at.tour !== null ? 210 : 0,
    oy = side.hidden || !slim ? (at.tour !== null && !at.deep && slim ? innerHeight * 0.12 : 0) : innerHeight * 0.25,
    e = calm ? 1 : 1 - Math.exp(-dt * 6);
  off += (ox - off) * e;
  offy += (oy - offy) * e;
  cam.setViewOffset(innerWidth, innerHeight, off, offy, innerWidth, innerHeight);
  for (let i = 0; i < S.length; i++) if (i % 4 !== 2) S[i] += (goal[i] - S[i]) * (calm ? 1 : 1 - Math.exp(-dt * 5));
  U.dim.value +=
    ((focus === null && (at.a === null || at.n !== null || at.tour !== null) ? 1 : 0.22) - U.dim.value) *
    (calm ? 1 : 1 - Math.exp(-dt * 7));
  for (let i = 0; i < n; i++) S[i * 4 + 2] = 0;
  /* במסך הבית החלקים שמחכים לך נושמים, כדי שגם מוח כבוי יזמין להתחיל */
  if (live && !calm && at.a === null && at.tour === null && !at.news && !at.dec && D.next?.ids.length && (hint += dt) > 1.1) {
    hint = 0;
    const i = N.findIndex((x) => x.id === D.next.ids[hintAt++ % D.next.ids.length]);
    if (i >= 0) flash.push({ i, t: 0, k: 0.9 });
  }
  flash = flash.filter((f) => (f.t += dt) < 1.6);
  for (const f of flash) if (f.t > 0) S[f.i * 4 + 2] = Math.max(S[f.i * 4 + 2], (f.k ?? 1) * Math.exp(-f.t * 2.6));
  tex.needsUpdate = true;
  if (run) {
    const x = now + dt * 17;
    if (x >= days.length) {
      run = false;
      icon();
      setDay(days.length);
    } else setDay(x);
  }
  ctl.update();
  cam.updateMatrixWorld();
  placeLabels();
  comp.render();
}
/* סנכרון חי: הקוד השתנה בדיסק. תאים שכבר קיימים נשארים במקום, ומה שהשתנה מהבהב */
const he2 = (s) => new Date(s).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
let linking = false,
  note = '';
async function connect() {
  linking = true;
  note = 'נפתח חלון של Windows. אשר שם את ההתקנה, והתחבר בדפדפן לחשבון Claude שלך.';
  const r = await B.connect().catch((e) => ({ manual: msg(e) }));
  if (r.manual) note = r.manual;
  status();
}
async function relink() {
  note = 'בודק...';
  status();
  const l = await B.relink();
  linking = l !== 'ok';
  note =
    l === 'ok'
      ? 'Claude מחובר. אפשר להפעיל הסברים אוטומטיים.'
      : l === 'out'
        ? 'מותקן, אבל עוד לא מחובר לחשבון.'
        : 'עוד לא מותקן.';
  D.prep.link = l;
  status();
  setTimeout(() => {
    note = '';
    status();
  }, 12000);
}
function learnBtn() {
  const b = $('#learn'),
    x = D.next;
  b.hidden = !live || !x?.ids.length || at.a !== null || at.tour !== null || at.news || !!at.dec;
  $('#plan').hidden = b.hidden;
  if (b.hidden) return;
  /* בלי מכסה יומית: רק מה הדבר הבא, ואז עוד אחד אם רוצים */
  const first = N.find((y) => y.id === x.ids[0]);
  b.textContent = x.q;
  $('#plan').textContent = first ? `${x.review?.includes(first.id) ? 'חזרה' : 'הבא בתור'}: ${title(first)}` : '';
  b.onclick = () => {
    const s = D.next.ids.map((id) => N.findIndex((y) => y.id === id)).filter((i) => i >= 0);
    if (!s.length) return;
    T = [...T.filter((t) => !t.now), { q: D.next.q, s, r: [], now: true }];
    startTour(T.length - 1);
  };
}
function status() {
  learnBtn();
  $('#why2').hidden = !D.decisions?.length && !D.tours?.length;
  if (!live) return;
  const s = D.sync,
    p = D.prep,
    b = $('#sync');
  b.replaceChildren();
  const add = (t, f, box = b) => {
    const x = document.createElement(f ? 'button' : 'span');
    x.textContent = t;
    if (f) x.onclick = f;
    box.append(x);
    return x;
  };
  /* בשורה: מצב אחד, ורק מה שדורש ממך פעולה. כל השאר בחלונית החיבורים */
  add(
    s.reading
      ? 'קורא את ההיסטוריה מ-git...'
      : p?.busy.length
        ? `Claude מסביר ${parts(p.busy.length)}...`
        : s.last
          ? `השתנה ב-${he2(s.last.when)}: ${s.last.names.slice(0, 2).join(', ') || 'קוד נמחק'}${s.last.ids.length > 2 ? ` ועוד ${s.last.ids.length - 2}` : ''}`
          : s.watching
            ? 'מסונכרן'
            : 'הסנכרון החי לא פעיל',
  );
  if (note) add(note);
  if (s.library === 'none' || s.library === 'error')
    add(libNote || (s.library === 'none' ? 'לחבר את ההסברים מ-GitHub' : 'ההסברים לא מתעדכנים. לחבר שוב'), connectLib);
  if (s.behind) add(`ב-GitHub יש ${s.behind === 1 ? 'עדכון אחד' : `${s.behind} עדכונים`}. למשוך`, pullCode);
  const c = $('#conn'),
    open = $('#gear').getAttribute('aria-expanded') === 'true';
  c.hidden = !open;
  if (!open) return;
  c.replaceChildren();
  const row = (h, t, label, f) => {
    const d = document.createElement('div'),
      x = document.createElement('p');
    x.innerHTML = `<b>${esc(h)}</b><span>${esc(t)}</span>`;
    d.append(x);
    if (label) add(label, f, d);
    c.append(d);
  };
  row('פרויקט', `${D.name}${s.branch && s.branch !== 'HEAD' ? `, ענף ${s.branch}` : ''}`, 'להחליף', async () => {
    const d = await B.pick().catch(() => null);
    if (d) location.reload();
  });
  row('GitHub', { ok: 'נבדק כל 5 דקות', none: 'אין ריפו מרוחק', error: 'אין כרגע חיבור' }[s.remote]);
  row(
    'ההסברים',
    { ok: 'מתעדכנים לבד מהריפו הפרטי', none: 'עוד לא מחוברים', error: 'לא מתעדכנים' }[s.library],
    s.library === 'ok' ? '' : 'לחבר',
    connectLib,
  );
  const ph = s.phone;
  if (ph && s.library !== 'none')
    row(
      'הטלפון',
      !ph.on
        ? 'כבוי. כשמדליקים, ההתקדמות שלך נשמרת גם בריפו הפרטי'
        : ph.error ||
            (ph.at
              ? `מסונכרן. נבדק ב-${new Date(ph.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`
              : 'מסתנכרן...'),
      ph.on ? 'לכבות' : 'להדליק',
      () => B.phone(!ph.on),
    );
  if (p.link === 'ok')
    row(
      'Claude Code',
      `${p.auto ? 'מסביר לבד קוד חדש' : 'מסביר רק כשאתה מבקש'}. היום ${p.calls} מתוך ${p.limit} בקשות${p.error ? `. ${p.error}` : ''}`,
      p.auto ? 'לכבות' : 'להפעיל',
      () => B.auto(!p.auto),
    );
  else row('Claude Code', 'לא חובה. משלים הסברים לקוד ישן', linking ? 'לבדוק שוב' : 'לחבר', linking ? relink : connect);
}
let libNote = '';
async function connectLib() {
  if (libNote.startsWith('התחבר')) return;
  libNote = 'התחבר ל-GitHub בחלון שנפתח...';
  status();
  try {
    await B.library();
    libNote = '';
  } catch (x) {
    libNote = `${msg(x).slice(0, 110)}. לנסות שוב`;
  }
  status();
}
async function pullCode() {
  try {
    await B.pull();
  } catch (x) {
    note = msg(x);
    status();
  }
}
$('#gear').onclick = () => {
  const g = $('#gear');
  g.setAttribute('aria-expanded', g.getAttribute('aria-expanded') !== 'true');
  status();
};
function update(next) {
  const tour =
      at.tour !== null ? { ...T[at.tour], s: T[at.tour].s.map((i) => N[i].id), r: T[at.tour].r?.map((i) => N[i].id) } : null,
    stop = at.stop,
    deep = at.deep,
    sig = (x) => x && JSON.stringify([x.k, x.x, x.v, x.ch, x.l]),
    before = at.n !== null ? sig(N[at.n]) : '',
    id = at.n !== null ? N[at.n].id : null,
    f = at.f,
    a = at.a,
    news = at.news,
    dec = at.dec,
    was = new Map(N.map((x, i) => [x.id, [pos[i].toArray(), S[i * 4], S[i * 4 + 1], x.x]])),
    end = now >= days.length,
    y = side.scrollTop;
  const fresh = next.sync.last?.when !== D.sync.last?.when ? (next.sync.last?.ids ?? []) : [];
  data(next);
  place(Object.fromEntries([...was].map(([k, v]) => [k, v[0]])));
  regions();
  build();
  flash = [];
  N.forEach((x, i) => {
    const o = was.get(x.id);
    if (o) {
      S[i * 4] = o[1];
      S[i * 4 + 1] = o[2];
    }
  });
  t.max = days.length;
  if (end) setDay(days.length);
  const i = id ? N.findIndex((x) => x.id === id) : -1;
  Object.assign(at, { n: null, f: null, a: null, hits: null, tour: null, news: false, dec: null });
  sug.hidden = true;
  if (i >= 0) Object.assign(at, { n: i, f: N[i].f || null, a: N[i].a });
  else if (f && N.some((x) => x.f === f)) Object.assign(at, { f, a: N.find((x) => x.f === f).a });
  else if (a !== null && !f && id === null && A[a]) at.a = a;
  at.news = news && at.a === null;
  if (dec && at.a === null) {
    at.dec = dec;
    at.hits = decHits();
  }
  if (tour) {
    const ix = (k) => N.findIndex((x) => x.id === k),
      s = tour.s.map(ix),
      r = tour.r?.map(ix);
    if (i >= 0 && s.every((k) => k >= 0)) {
      T = [...T.filter((t) => t.q !== tour.q), { ...tour, s, r: r?.every((k) => k >= 0) ? r : [] }];
      at.tour = T.length - 1;
      at.stop = stop;
      at.deep = deep;
      trace();
    } else if (path3) {
      scene.remove(path3);
      path3 = null;
    }
  }
  if (i < 0 || sig(N[i]) !== before) {
    panel();
    side.scrollTop = y;
  }
  crumbs();
  drawTour();
  light();
  labels();
  setDay(now);
  status();
  fresh.forEach((k, j) => {
    const i = N.findIndex((x) => x.id === k);
    if (i >= 0) flash.push({ i, t: -Math.min(1, j * 0.04), k: 1.4 });
  });
}
if (live) {
  document.body.classList.add('live');
  B.onUpdate(update);
  B.onStatus((s) => {
    const { lessons, ...r } = s;
    Object.assign(D, r);
    status();
    if (lessons) {
      let open = false;
      N.forEach((x) => {
        const l = lessons[x.id];
        if (l && JSON.stringify(l) !== JSON.stringify(x.x)) {
          x.x = l;
          open ||= x.i === at.n;
        }
      });
      if (open && tab !== 'test') panel();
      if (at.n !== null || at.f) labels();
    }
  });
  status();
}
cam.position.set(4.6, 1.4, 3);
size();
setDay(days.length);
go({});
S.set(goal);
$('#load').remove();
$('#new').addEventListener('click', () => setDay(now));
renderer.setAnimationLoop(frame);
window.brain = {
  get quiz() {
    return quiz;
  },
  update,
  go,
  startTour,
  step,
  at,
  learn,
  setDay,
  get N() {
    return N;
  },
  get E() {
    return E;
  },
  get D() {
    return D;
  },
  pos: (i) => pos[i],
  proj: (i) => proj(pos[i]),
};
