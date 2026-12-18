import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_CONFIG, matcher, tierResolver } from './config';
import { listFiles, type History } from './git';
import { buildGraph, type Graph } from './graph';
import { extract, langOf } from './parse';
import { changed } from './store';
import type { Config, FileFacts, LearnState, Tier, Unit } from './types';
import { computeWeights, LEVEL_SHARE, mastery } from './weights';

export interface Project {
  files: FileFacts[];
  tier: Map<string, Tier>;
  unassigned: string[];
  skipped: string[];
  graph: Graph;
  weights: Map<string, number>;
  config: Config;
}

const MAX_BYTES = 2 << 20;
export class Scanner {
  private cache = new Map<string, { key: string; facts: FileFacts }>();
  constructor(private root: string) {}
  async scan(config: Config = DEFAULT_CONFIG): Promise<Project> {
    const tierOf = tierResolver(config),
      tier = new Map<string, Tier>(),
      unassigned: string[] = [],
      skipped: string[] = [],
      files: FileFacts[] = [];
    for (const p of (await listFiles(this.root)).sort()) {
      const t = tierOf(p);
      if (t === 'excluded') continue;
      if (!t) {
        if (langOf(p)) unassigned.push(p);
        continue;
      }
      let text: string;
      try {
        const full = join(this.root, p);
        if ((await stat(full)).size > MAX_BYTES) {
          skipped.push(p);
          continue;
        }
        text = await readFile(full, 'utf8');
      } catch {
        continue;
      } // נמחק מהדיסק ועוד לא מ-git
      if (!text.trim()) continue;
      const key = createHash('sha1').update(text).digest('hex');
      let c = this.cache.get(p);
      if (c?.key !== key) this.cache.set(p, (c = { key, facts: extract(p, text, config.tables) }));
      files.push(c.facts);
      tier.set(p, t);
    }
    const graph = buildGraph(files, config);
    return {
      files,
      tier,
      unassigned,
      skipped,
      graph,
      config,
      weights: computeWeights(files, (p) => tier.get(p)!, graph, config),
    };
  }
}

export const unitsOf = (p: Project) => p.files.flatMap((f) => f.units.filter((u) => u.measured));
export const inFocus = (p: Project) => {
  const m = matcher(p.config.focus);
  return (u: Unit) => m(u.file);
};
export function scores(p: Project, s: LearnState) {
  const level = (id: string) => s.nodes[id]?.level ?? 0,
    us = unitsOf(p),
    f = us.filter(inFocus(p));
  return {
    total: mastery(
      us.map((u) => u.id),
      p.weights,
      level,
    ),
    focus: f.length
      ? mastery(
          f.map((u) => u.id),
          p.weights,
          level,
        )
      : undefined,
  };
}

/** "מה ללמוד עכשיו?": מיקוד קודם, רמת הקובץ לפני הפונקציות, ואז משקל × פער × כמה הקוד חי */
export function queue(p: Project, s: LearnState, h: History, maxLevel = 2, now = new Date()): Unit[] {
  const focus = inFocus(p),
    order = p.config.focus;
  const score = (u: Unit) => {
    const r = s.nodes[u.id],
      gap = LEVEL_SHARE[maxLevel] - LEVEL_SHARE[r?.level ?? 0];
    return (
      (p.weights.get(u.id) ?? 0) *
      Math.max(gap, r && changed(r, u) ? 0.25 : 0) *
      (r && changed(r, u) ? 1.5 : 1) *
      (1 + Math.log2(1 + (h.churn.get(u.file) ?? 0)) / 10)
    );
  };
  const isFile = (u: Unit) => u.kind === 'file' || u.kind === 'opaque';
  const started = (u: Unit) =>
    isFile(u) || (s.nodes[`${u.file}::file`]?.level ?? 0) > 0 || !!s.nodes[`${u.file}::file`]?.retryAfter;
  return unitsOf(p)
    .map((u) => ({ u, v: score(u) }))
    .filter(({ u, v }) => v > 0 && !(s.nodes[u.id]?.retryAfter && new Date(s.nodes[u.id].retryAfter!) > now))
    .sort(
      (a, b) =>
        +focus(b.u) - +focus(a.u) ||
        +started(b.u) - +started(a.u) ||
        (focus(a.u) && isFile(a.u) && isFile(b.u)
          ? order.indexOf(a.u.file) - order.indexOf(b.u.file)
          : +isFile(b.u) - +isFile(a.u)) ||
        b.v - a.v,
    )
    .map((x) => x.u);
}
