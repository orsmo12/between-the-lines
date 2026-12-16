import picomatch from 'picomatch';
import type { Config, Tier } from './types';

export const TIER_SHARE: Record<Tier, number> = { core: 55, infra: 25, extension: 20 };
export const TIERS: Tier[] = ['core', 'infra', 'extension'];

/** פרויקט בלי הגדרות: הכול ליבה, חוץ ממה שבוודאות לא קוד ללימוד */
export const DEFAULT_CONFIG: Config = {
  exclude: ['**/node_modules/**', '**/dist/**', '**/test/**', '**/tests/**', '**/*.test.*', '**/*.d.ts', '**/*.config.*', '*.mjs'],
  tiers: { core: ['**/*.{py,js,mjs,cjs,ts}'], infra: [], extension: [] },
  sharedScope: [], focus: [], overrides: {}, dailyCalls: 20, model: 'sonnet',
};

export const FINDJOB_CONFIG: Config = {
  exclude: ['src/**', 'legacy/**', 'tests/**', 'docs/**', 'data/**', 'supabase/schema.sql', 'scripts/e2e_browser.js'],
  tiers: {
    core: ['agent_core/agents/{hunter,ats,live,letters,letter_graph}.py', 'agent_core/{profile,taste,handoffs,brief}.py',
      'scripts/{nightly,letters_job,assistant_job}.py', 'prototype/src/{app1_head,app1_tail,app2,app3,app4,onb_q,plan}.js', 'web/api/{chat,addjob}.js'],
    infra: ['agent_core/*.py', 'prototype/src/cloud.js', 'prototype/src/build.py', 'web/api/{_llm,cron}.js', 'web/sw.js', 'supabase/*.sql', '.github/workflows/{nightly,letters}.yml'],
    extension: ['agent_core/agents/*.py', 'prototype/src/office.js', 'scripts/*.py', 'web/api/*.js'],
  },
  sharedScope: [['prototype/src/*.js']],
  focus: ['agent_core/agents/hunter.py', 'agent_core/llm_router.py', 'agent_core/cloud_store.py', 'prototype/src/cloud.js', 'prototype/src/app3.js'],
  overrides: {}, dailyCalls: 20, model: 'sonnet',
};

const strings = (v: unknown, where: string): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) throw new Error(`config.json: ${where} צריך להיות רשימה של מחרוזות`);
  return v;
};

export function parseConfig(text: string): Config {
  const r = JSON.parse(text);
  const overrides: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.overrides ?? {})) {
    if (typeof v !== 'number' || v < 0 || v > 3) throw new Error(`config.json: המכפיל של ${k} צריך להיות בין 0 ל-3`);
    overrides[k] = v;
  }
  return {
    exclude: strings(r.exclude, 'exclude'),
    tiers: { core: strings(r.tiers?.core, 'tiers.core'), infra: strings(r.tiers?.infra, 'tiers.infra'), extension: strings(r.tiers?.extension, 'tiers.extension') },
    sharedScope: (r.sharedScope ?? []).map((g: unknown) => strings(g, 'sharedScope')),
    focus: strings(r.focus, 'focus'), overrides,
    dailyCalls: typeof r.dailyCalls === 'number' ? r.dailyCalls : DEFAULT_CONFIG.dailyCalls,
    model: typeof r.model === 'string' && /^[\w.-]+$/.test(r.model) ? r.model : DEFAULT_CONFIG.model,
  };
}

export function matcher(globs: string[]): (p: string) => boolean {
  if (!globs.length) return () => false;
  const m = picomatch(globs, { dot: true });
  return p => m(p); // picomatch מקבל פרמטר שני, ולכן אסור להעביר אותו ישירות ל-filter
}

/** הכלל הראשון שמתאים קובע: קודם exclude, ואז ליבה, תשתית, הרחבה */
export function tierResolver(c: Config) {
  const out = matcher(c.exclude);
  const by = TIERS.map(t => [t, matcher(c.tiers[t])] as const);
  return (p: string): Tier | 'excluded' | undefined => out(p) ? 'excluded' : by.find(([, m]) => m(p))?.[0];
}
