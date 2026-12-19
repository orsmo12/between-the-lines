import * as THREE from 'three';
/* איך המוח נראה. קובץ אחד למחשב ולטלפון, כדי שזה תמיד יהיה אותו מוח */
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  flat = (xs) => xs.flatMap((v) => [v.x, v.y, v.z]);
const GL = `uniform sampler2D st;uniform float time,day,px,N,dim;vec4 S(float i){return texture2D(st,vec2((i+.5)/N,.5));}`;
const mat = (U, v, f) =>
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

/** N = תאים (i, b, t, w, up, down), E = קשרים, pos = מקום לכל תא, rgb = הצבע של תא */
export function cells(U, N, E, pos, rgb) {
  const out = [];
  out.push(
    new THREE.Points(
      geo({
        position: [flat(pos), 3],
        color: [N.flatMap((x, i) => rgb(i).toArray()), 3],
        inf: [N.flatMap((x) => [x.i, x.b, x.t ? 2.1 : 0.55 + Math.sqrt(x.w) * 1.25, 0]), 4],
      }),
      mat(
        U,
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
    out.push(
      new THREE.LineSegments(
        geo({ position: [P, 3], color: [C, 3], inf: [I, 3] }),
        mat(
          U,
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
    out.push(
      new THREE.LineSegments(
        geo({ position: [P, 3], color: [C, 3], inf: [I, 4], b: [J, 1] }),
        mat(
          U,
          `attribute vec3 color;attribute vec4 inf;attribute float b;varying vec3 c;varying float a,t,on;void main(){vec4 p=S(inf.x),q=S(inf.y);float f=min(p.y,q.y),l=min(p.x,q.x),w=min(p.w,q.w)*max(step(.9,p.w),step(.9,q.w));float born=smoothstep(0.,6.,day-b+1.);on=max(step(.2,l)*.5*f,w)*step(.99,born);t=inf.z*1.3-fract(time*.16+inf.w)*1.6+.15;c=mix(vec3(.34,.4,.5),color,max(smoothstep(0.,.3,l),w));a=born*max(mix(.008*dim,.028+.11*l,f*f),w*.55);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          `varying vec3 c;varying float a,t,on;void main(){float s=exp(-t*t*900.)*on;gl_FragColor=vec4(c+s,a+s*.9);}`,
        ),
      ),
    );
  }
  return out;
}

/* מסלול: שאלה אחת שעוברת בין תאים, לפי הסדר שבו הקוד רץ. האור הולך רק על קשרים אמיתיים, גם אם צריך לעבור דרך תא ביניים */
export function hop(N, a, b) {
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

/** הדרך המוארת של מסלול. s = התחנות, real = הדרך האמיתית בקוד. מחזיר את התאים שהדרך עוברת בהם */
/** rgb(i) = הצבע של התחום של התא. הקו עובר מהצבע של תא אחד לצבע של הבא, ולכן כל מסלול נראה אחר בלי צבעים חדשים */
export function wire(into, U, N, pos, s, real, rgb) {
  const r = real ?? s,
    via = [],
    legs = [];
  /* כל קטע יודע בין אילו תחנות הוא, כדי שרק הדרך לתחנה הבאה תהיה מוארת */
  let k0 = 0;
  r.slice(1).forEach((b, i) => {
    const w = hop(N, r[i], b);
    w?.slice(1).forEach((y, z) => legs.push([w[z], y, k0]));
    if (w) via.push(...w);
    if (b === s[k0 + 1]) k0++;
  });
  const soft = (i) => rgb(i).clone().convertLinearToSRGB().multiplyScalar(1.1),
    m = (i, k, a, b) => {
      const mine = legs.map((l, j) => [l[2], j]).filter((l) => l[0] === k);
      return new THREE.ShaderMaterial({
        uniforms: {
          thin: { value: 1 },
          ...U,
          at: { value: i - mine[0][1] },
          all: { value: mine.length },
          on: { value: 0 },
          ca: { value: soft(a) },
          cb: { value: soft(b) },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        /* thin: כשמתקרבים הקו נשאר קו, ולא הופך לצינור שמסתיר הכול */
        vertexShader:
          'uniform float thin;varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position-normal*.0013*(1.-thin),1.);}',
        fragmentShader:
          'uniform float time,at,all,on;uniform vec3 ca,cb;varying float u;void main(){float g=(at+u)/all,d=(g-fract(time*.35)*1.3+.15)*all,s=exp(-d*d*14.)*step(.9,on);gl_FragColor=vec4(mix(mix(ca,cb,smoothstep(.1,.9,u)),vec3(1.),s*.55)*(on*.5+s*1.5),1.);}',
      });
    };
  legs.forEach(([a, b, k], i) => {
    const real = N[a].down.includes(b),
      q = real ? arc(pos[a], pos[b]) : arc(pos[b], pos[a]);
    const c = real ? q : new THREE.QuadraticBezierCurve3(q.v2, q.v1, q.v0),
      t = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.0013, 6), m(i, k, a, b));
    t.userData = { k, ends: [a, b] };
    into.add(t);
  });
  return via;
}
