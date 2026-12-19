import { posix } from 'node:path';
import { matcher } from './config';
import type { Config, FileFacts, RawRef, Unit } from './types';

export interface Graph {
  units: Map<string, Unit>;
  /** מזהה -> הצמתים שמשתמשים בו / שהוא משתמש בהם (הפניות שנפתרו בוודאות) */
  usedBy: Map<string, Set<string>>;
  uses: Map<string, Set<string>>;
  /** רק קריאות ממש: תקלה בנקרא מגיעה לקורא */
  calledBy: Map<string, Set<string>>;
  /** קובץ -> הקבצים שמשתמשים בו */
  fileUsedBy: Map<string, Set<string>>;
  /** כל קשר בדיוק פעם אחת, עם השורה שמוכיחה אותו */
  edges: Edge[];
  /** טבלאות בענן: מי כותב ומי קורא */
  tables: Map<string, Edge[]>;
}
export interface Edge {
  from: string;
  to: string;
  via: RawRef['via'] | 'api' | 'write' | 'read';
  row: number;
}

export function buildGraph(files: FileFacts[], config: Config): Graph {
  const units = new Map<string, Unit>(),
    top = new Map<string, Map<string, Unit>>(),
    paths = new Set(files.map((f) => f.path)),
    mains = new Map(files.map((f) => [f.path, f.main]));
  for (const f of files) {
    const m = new Map<string, Unit>();
    top.set(f.path, m);
    for (const u of f.units) {
      units.set(u.id, u);
      if (u.kind === 'function' || u.kind === 'class') m.set(u.qname, u);
    }
  }
  const groups = config.sharedScope.map((g) => {
    const is = matcher(g);
    return files.map((f) => f.path).filter(is);
  });
  const fileUsedBy = new Map<string, Set<string>>(),
    calledBy = new Map<string, Set<string>>(),
    usedBy = new Map<string, Set<string>>(),
    uses = new Map<string, Set<string>>();
  const edges = new Map<string, Edge>(),
    tables = new Map<string, Edge[]>();
  const link = (m: Map<string, Set<string>>, k: string, v: string) => {
    let s = m.get(k);
    if (!s) m.set(k, (s = new Set()));
    s.add(v);
  };

  const resolveModule = (from: string, mod: string, name?: string): string | undefined => {
    if (from.endsWith('.py')) {
      const dots = /^\.*/.exec(mod)![0].length,
        rest = mod.slice(dots).split('.').filter(Boolean);
      const roots = dots ? [posix.join(posix.dirname(from), ...Array(dots - 1).fill('..'))] : ['', posix.dirname(from)];
      for (const r of roots)
        for (const tail of [name ? [...rest, name] : null, rest]) {
          if (!tail?.length) continue;
          const p = posix.join(r, ...tail);
          for (const c of [`${p}.py`, `${p}/__init__.py`]) if (paths.has(c)) return c;
        }
      return;
    }
    if (!mod.startsWith('.')) return;
    const p = posix.join(posix.dirname(from), mod),
      b = p.replace(/\.((m|c)?js|jsx)$/, '');
    return [
      p,
      ...['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs'].flatMap((e) => [`${b}.${e}`]),
      ...['ts', 'tsx', 'js', 'jsx'].map((e) => `${b}/index.${e}`),
    ].find((c) => paths.has(c));
  };

  for (const f of files) {
    const own = top.get(f.path)!,
      shared = groups
        .filter((g) => g.includes(f.path))
        .flat()
        .filter((p) => p !== f.path);
    const alias = new Map<string, { file: string; name?: string }>();
    for (const i of f.imports) {
      const t = resolveModule(f.path, i.module, i.name);
      if (!t || t === f.path) continue;
      link(fileUsedBy, t, f.path);
      const isModule = !i.name || (f.path.endsWith('.py') && posix.basename(t) === `${i.name}.py` && !top.get(t)!.has(i.name));
      if (i.alias)
        alias.set(i.alias, { file: t, name: isModule ? undefined : i.name === 'default' ? (mains.get(t) ?? i.name) : i.name });
    }
    const sharedFind = (n: string) => {
      const hit = shared.filter((p) => top.get(p)!.has(n));
      return hit.length === 1 ? top.get(hit[0])!.get(n) : undefined;
    };
    for (const u of f.units)
      for (const r of u.refs) {
        let t: Unit | undefined;
        if (r.owner === 'self' || r.owner === 'this' || r.owner === 'cls')
          t = u.qname.includes('.')
            ? units.get(`${f.path}::method::${u.qname.slice(0, u.qname.lastIndexOf('.'))}.${r.name}`)
            : undefined;
        else if (r.owner) {
          const a = alias.get(r.owner);
          if (a && !a.name) t = top.get(a.file)!.get(r.name);
        } else {
          const a = alias.get(r.name);
          t = own.get(r.name) ?? (a?.name ? top.get(a.file)!.get(a.name) : undefined) ?? sharedFind(r.name);
        }
        if (!t || t.id === u.id) continue;
        link(usedBy, t.id, u.id);
        link(uses, u.id, t.id);
        if (r.via === 'call') link(calledBy, t.id, u.id);
        const key = `${u.id}\0${t.id}`,
          was = edges.get(key);
        if (!was || (r.via === 'call' && was.via !== 'call')) edges.set(key, { from: u.id, to: t.id, via: r.via, row: r.row });
        if (t.file !== f.path) link(fileUsedBy, t.file, f.path);
      }
  }
  // חלקים שלא קוראים זה לזה ישירות: האפליקציה פונה לכתובת API, ושני הצדדים נפגשים בטבלה
  for (const f of files)
    for (const u of f.units)
      for (const m of u.meets) {
        if (m.kind === 'table') {
          let l = tables.get(m.name);
          if (!l) tables.set(m.name, (l = []));
          l.push({ from: u.id, to: m.name, via: m.write ? 'write' : 'read', row: m.row });
          continue;
        }
        const g = files.filter((x) =>
          new RegExp(`(^|/)${m.name.slice(1).replace(/[.]/g, '\\.')}(/index|/route)?\\.(js|mjs|ts|py)$`).test(x.path),
        );
        if (g.length !== 1) continue;
        const t =
          g[0].units.find((x) => x.measured && /^(module\.exports|handler|default|POST|GET)$/.test(x.name)) ?? g[0].units[0];
        edges.set(`${u.id}\0${t.id}`, { from: u.id, to: t.id, via: 'api', row: m.row });
      }
  return { units, usedBy, uses, calledBy, fileUsedBy, edges: [...edges.values()], tables };
}
