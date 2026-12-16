import * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkGrade, checkPrep, gradeRequest, prepKey, prepRequest, whyOf, PREP_V, type Grade, type Prep, type Request, type Unit } from '../core/index';
import { askClaude } from './claude';
import type { Session } from './session';

/** חלונות של VS Code הם משמאל לימין. הסימון הזה מסדר משפט עברי עם מילים באנגלית */
export const rtl = (s: string) => `\u2067${s}\u2069`;

/** רמה 3: כל מה שקורה מול Claude. הסכמה, תקציב יומי, מטמון ואימות */
export class Level3 {
  private running = new Map<string, Promise<Prep>>();
  constructor(private ctx: vscode.ExtensionContext) {}

  async consent(s: Session): Promise<boolean> {
    const key = 'consent:' + s.root;
    if (this.ctx.globalState.get(key)) return true;
    const yes = 'כן, להמשיך';
    const a = await vscode.window.showInformationMessage(rtl('ברמה 3 אתה מסביר, ו-Claude בודק.'), { modal: true, detail: rtl(`הקוד של מה שאתה לומד, הודעות ה-commit שלו וההסבר שלך יישלחו ל-Claude דרך המנוי שלך. בערך שתי קריאות לכל בדיקה, ועד ${s.project.config.dailyCalls} ביום.`) }, yes);
    if (a !== yes) return false;
    await this.ctx.globalState.update(key, true); return true;
  }

  private async call<T>(s: Session, u: Unit, why: string, r: Request, check: (d: unknown) => T, tries: number): Promise<T> {
    for (let i = 1; ; i++) {
      await s.spend(u, why);
      const a = await askClaude(r.prompt, r.schema, { model: s.project.config.model });
      await this.ctx.globalState.update('claudeOk', true);
      s.log.info(`Claude (${why}): ${(a.ms / 1000).toFixed(1)} שניות, הערכת עלות ${a.cost.toFixed(4)}$`);
      try { return check(a.data); } catch (e) { s.log.warn((e as Error).message); if (i >= tries) throw e; }
    }
  }

  /** ננעל ונשמר לפני שההסבר קיים. שתי לחיצות על אותו צומת = קריאה אחת */
  prepare(s: Session, u: Unit): Promise<Prep> {
    const name = `prep-${prepKey(u)}.json`, old = this.running.get(name); if (old) return old;
    const p = (async () => {
      const hit = await s.store.readCache(name) as Prep | undefined; if (hit?.v === PREP_V && hit.id === u.id) return hit;
      const project = s.project, text = await readFile(join(s.root, u.file), 'utf8'), commits = await whyOf(s.root, u.file, u.start.row, u.end.row, s.history);
      const prep = await this.call(s, u, 'prep', prepRequest(u, project, text, commits), d => checkPrep(d, u, project, text), 2);
      await s.store.writeCache(name, prep); return prep;
    })().finally(() => this.running.delete(name));
    this.running.set(name, p); return p;
  }
  grade = (s: Session, u: Unit, prep: Prep, explanation: string): Promise<Grade> => this.call(s, u, 'grade', gradeRequest(prep, explanation), d => checkGrade(d, prep), 1);
}
