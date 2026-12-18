import picomatch from 'picomatch';
import type { Config, Tier } from './types';

export const TIER_SHARE: Record<Tier, number> = { core: 55, infra: 25, extension: 20 };
export const TIERS: Tier[] = ['core', 'infra', 'extension'];

/** פרויקט בלי הגדרות: הכול ליבה, חוץ ממה שבוודאות לא קוד ללימוד */
export const DEFAULT_CONFIG: Config = {
  exclude: [
    '**/node_modules/**',
    '**/dist/**',
    '**/test/**',
    '**/tests/**',
    '**/*.test.*',
    '**/*.d.ts',
    '**/*.config.*',
    '*.mjs',
  ],
  tiers: { core: ['**/*.{py,js,mjs,cjs,ts}'], infra: [], extension: [] },
  sharedScope: [],
  tables: ['from', 'table'],
  areas: [],
  focus: [],
  overrides: {},
  dailyCalls: 20,
  model: 'sonnet',
};

const FINDJOB_AREAS = [
  {
    name: 'חיפוש ודירוג',
    text: 'מאיפה המשרות מגיעות, ואיך נקבע מה מתאים לך.',
    color: '#ff6f61',
    files: [
      'agent_core/agents/__init__.py',
      'agent_core/agents/ats.py',
      'agent_core/agents/hunter.py',
      'agent_core/agents/live.py',
      'agent_core/agents/telegram.py',
      'agent_core/taste.py',
      'scripts/calibrate.py',
      'scripts/domain_dry.py',
      'scripts/gaps_audit.py',
      'scripts/probe_company.py',
      'scripts/queue_check.py',
      'scripts/run_hunt.py',
      'scripts/shadow.py',
      'scripts/shared_ad_check.py',
      'scripts/user_diag.py',
      'scripts/verify_companies.py',
      'web/api/addjob.js',
      'web/api/domain.js',
    ],
  },
  {
    name: 'הפרופיל שלך',
    text: 'איך קורות החיים והשאלון הופכים לתוכנית חיפוש.',
    color: '#ffcf3f',
    files: [
      'agent_core/profile.py',
      'prototype/src/app4.js',
      'prototype/src/onb_q.js',
      'prototype/src/plan.js',
      'web/api/cvorder.js',
      'web/api/cvread.js',
      'web/api/cvtrim.js',
    ],
  },
  {
    name: 'מעקב הגשות',
    text: 'באיזה שלב כל הגשה, ומה הצעד הבא.',
    color: '#6fe38f',
    files: ['prototype/src/app1_tail.js', 'prototype/src/app3.js', 'web/api/mailparse.js'],
  },
  {
    name: 'המסכים',
    text: 'מה שרואים בטלפון, ואיך הוא נבנה.',
    color: '#39d0ff',
    files: [
      'prototype/src/app1_head.js',
      'prototype/src/app2.js',
      'prototype/src/build.py',
      'prototype/src/office.js',
      'scripts/smoke_ui.py',
      'web/sw.js',
    ],
  },
  {
    name: 'מכתבים והכנה',
    text: 'מכתבי פנייה, הכנה לראיון ומידע על חברות.',
    color: '#ff67c8',
    files: [
      '.github/workflows/letters.yml',
      'agent_core/agents/growth.py',
      'agent_core/agents/letter_graph.py',
      'agent_core/agents/letters.py',
      'agent_core/agents/linkedin_coach.py',
      'agent_core/agents/prep.py',
      'agent_core/agents/research.py',
      'agent_core/agents/tasks.py',
      'scripts/letter_shadow.py',
      'scripts/letters_job.py',
      'scripts/letters_refresh.py',
      'web/api/prepnow.js',
    ],
  },
  {
    name: 'נתונים וענן',
    text: 'איפה הכול נשמר, ומי רואה מה.',
    color: '#6d9bff',
    files: [
      'agent_core/cloud_store.py',
      'prototype/src/cloud.js',
      'scripts/user_pause.py',
      'supabase/agent_tasks.sql',
      'supabase/delete_account.sql',
      'supabase/findjob.sql',
    ],
  },
  {
    name: 'פנייה ל-AI',
    text: 'כל קריאה למודל עוברת מכאן, עם מכסה.',
    color: '#ffa24a',
    files: [
      'agent_core/budget_guard.py',
      'agent_core/budget_sync.py',
      'agent_core/llm_router.py',
      'web/api/_llm.js',
      'web/api/chat.js',
      'web/api/checkkey.js',
    ],
  },
  {
    name: 'עבודת הצוות',
    text: 'מה רץ מתי, ואיך הסוכנים מדברים ביניהם.',
    color: '#b79bff',
    files: [
      '.github/workflows/nightly.yml',
      'agent_core/__init__.py',
      'agent_core/activity.py',
      'agent_core/agents/meeting.py',
      'agent_core/brief.py',
      'agent_core/handoffs.py',
      'agent_core/push.py',
      'agent_core/run_report.py',
      'agent_core/usage.py',
      'scripts/assistant_job.py',
      'scripts/e2e.py',
      'scripts/health.py',
      'scripts/insights.py',
      'scripts/nightly.py',
      'scripts/push_test.py',
      'web/api/cron.js',
    ],
  },
];

export const FINDJOB_CONFIG: Config = {
  exclude: ['src/**', 'legacy/**', 'tests/**', 'docs/**', 'data/**', 'supabase/schema.sql', 'scripts/e2e_browser.js'],
  tiers: {
    core: [
      'agent_core/agents/{hunter,ats,live,letters,letter_graph}.py',
      'agent_core/{profile,taste,handoffs,brief}.py',
      'scripts/{nightly,letters_job,assistant_job}.py',
      'prototype/src/{app1_head,app1_tail,app2,app3,app4,onb_q,plan}.js',
      'web/api/{chat,addjob}.js',
    ],
    infra: [
      'agent_core/*.py',
      'prototype/src/cloud.js',
      'prototype/src/build.py',
      'web/api/{_llm,cron}.js',
      'web/sw.js',
      'supabase/*.sql',
      '.github/workflows/{nightly,letters}.yml',
    ],
    extension: ['agent_core/agents/*.py', 'prototype/src/office.js', 'scripts/*.py', 'web/api/*.js'],
  },
  sharedScope: [['prototype/src/*.js']],
  tables: ['from', '_url'],
  areas: FINDJOB_AREAS,
  focus: [
    'agent_core/agents/hunter.py',
    'agent_core/llm_router.py',
    'agent_core/cloud_store.py',
    'prototype/src/cloud.js',
    'prototype/src/app3.js',
  ],
  overrides: {},
  dailyCalls: 20,
  model: 'sonnet',
};

const strings = (v: unknown, where: string): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))
    throw new Error(`config.json: ${where} צריך להיות רשימה של מחרוזות`);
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
    tiers: {
      core: strings(r.tiers?.core, 'tiers.core'),
      infra: strings(r.tiers?.infra, 'tiers.infra'),
      extension: strings(r.tiers?.extension, 'tiers.extension'),
    },
    sharedScope: (r.sharedScope ?? []).map((g: unknown) => strings(g, 'sharedScope')),
    tables: r.tables === undefined ? DEFAULT_CONFIG.tables : strings(r.tables, 'tables'),
    areas: (Array.isArray(r.areas) ? r.areas : [])
      .slice(0, 8)
      .map((a: any) => ({
        name: String(a?.name ?? ''),
        text: String(a?.text ?? ''),
        color: /^#[0-9a-f]{6}$/i.test(a?.color) ? a.color : '#9aa4b5',
        files: strings(a?.files, 'areas.files'),
      })),
    focus: strings(r.focus, 'focus'),
    overrides,
    dailyCalls: typeof r.dailyCalls === 'number' ? r.dailyCalls : DEFAULT_CONFIG.dailyCalls,
    model: typeof r.model === 'string' && /^[\w.-]+$/.test(r.model) ? r.model : DEFAULT_CONFIG.model,
  };
}

export function matcher(globs: string[]): (p: string) => boolean {
  if (!globs.length) return () => false;
  const m = picomatch(globs, { dot: true });
  return (p) => m(p); // picomatch מקבל פרמטר שני, ולכן אסור להעביר אותו ישירות ל-filter
}

/** הכלל הראשון שמתאים קובע: קודם exclude, ואז ליבה, תשתית, הרחבה */
export function tierResolver(c: Config) {
  const out = matcher(c.exclude);
  const by = TIERS.map((t) => [t, matcher(c.tiers[t])] as const);
  return (p: string): Tier | 'excluded' | undefined => (out(p) ? 'excluded' : by.find(([, m]) => m(p))?.[0]);
}
