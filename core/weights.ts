import { TIERS, TIER_SHARE } from './config';
import type { Config, FileFacts, Tier } from './types';
import type { Graph } from './graph';

/** מזהה צומת -> אחוז מכל הפרויקט. הסכום תמיד 100 */
export function computeWeights(files: FileFacts[], tierOf: (p: string) => Tier, g: Graph, config: Config): Map<string, number> {
  const mult = (k: string) => config.overrides[k] ?? 1,
    out = new Map<string, number>();
  const raw = new Map(
    files.map((f) => {
      const n = f.units.filter((u) => u.measured && (u.kind === 'function' || u.kind === 'method')).length;
      return [f.path, (1 + Math.log2(1 + (g.fileUsedBy.get(f.path)?.size ?? 0))) * Math.sqrt(1 + n) * mult(f.path)];
    }),
  );
  const sum = (t: Tier) => files.filter((f) => tierOf(f.path) === t).reduce((s, f) => s + raw.get(f.path)!, 0);
  const live = TIERS.filter((t) => sum(t) > 0),
    total = live.reduce((s, t) => s + TIER_SHARE[t], 0);
  for (const t of live) {
    const s = sum(t);
    for (const f of files.filter((f) => tierOf(f.path) === t)) {
      const W = 100 * (TIER_SHARE[t] / total) * (raw.get(f.path)! / s),
        ms = f.units.filter((u) => u.measured);
      const r = ms.map((u) =>
        u.kind === 'file' || u.kind === 'opaque'
          ? 0
          : (1 + Math.log2(1 + (g.usedBy.get(u.id)?.size ?? 0))) * Math.pow(u.tokens, 0.25) * mult(u.id),
      );
      const rs = r.reduce((a, b) => a + b, 0);
      ms.forEach((u, i) => out.set(u.id, u.kind === 'file' || u.kind === 'opaque' ? (rs ? W * 0.2 : W) : (W * 0.8 * r[i]) / rs));
    }
  }
  return out;
}

export const LEVEL_SHARE = [0, 0.25, 0.5, 0.75, 1];
export function mastery(ids: Iterable<string>, weights: Map<string, number>, level: (id: string) => number): number {
  let w = 0,
    m = 0;
  for (const id of ids) {
    const x = weights.get(id) ?? 0;
    w += x;
    m += x * LEVEL_SHARE[level(id)];
  }
  return w ? (100 * m) / w : 0;
}
