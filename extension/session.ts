import * as vscode from 'vscode';
import { join } from 'node:path';
import { changed, DEFAULT_CONFIG, FINDJOB_CONFIG, initParsers, parseConfig, Quizzer, readHistory, reconcile, Scanner, scores, setLevel, Store, localDay, unitsOf,
  type Config, type History, type LearnState, type Level, type NodeRecord, type Project, type Unit } from '../core/index';

/** כל מה שחי בזמן שהפרויקט פתוח. מקור יחיד לעץ, לתגים ולכרטיס */
export class Session {
  project!: Project; state!: LearnState; history!: History; quiz!: Quizzer;
  readonly store: Store; private scanner: Scanner;
  private changedEmitter = new vscode.EventEmitter<void>(); readonly onChange = this.changedEmitter.event;
  private count = { day: '', n: 0 };
  get calls() { return this.count.day === localDay() ? this.count.n : 0; }
  set calls(n: number) { this.count = { day: localDay(), n }; }
  private running?: Promise<void>; private again = false;

  constructor(readonly root: string, private ctx: vscode.ExtensionContext, readonly log: vscode.LogOutputChannel) {
    const key = Buffer.from(root).toString('base64url').slice(-40);
    this.store = new Store(root, join(ctx.globalStorageUri.fsPath, 'backup', key));
    this.scanner = new Scanner(root);
  }
  exists = async () => (await this.store.readConfig()) !== undefined;

  /** findjob מזוהה לפי הקבצים שלו. כל פרויקט אחר מתחיל מ"הכול ליבה" */
  async create() {
    const has = (p: string) => vscode.workspace.fs.stat(vscode.Uri.file(join(this.root, p))).then(() => true, () => false);
    const findjob = await has('agent_core/agents/hunter.py') && await has('prototype/src/app3.js');
    await this.store.init(JSON.stringify(findjob ? FINDJOB_CONFIG : DEFAULT_CONFIG, null, 2) + '\n');
  }

  refresh(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    return this.running = (async () => {
      try { do { this.again = false; await this.scan(); } while (this.again); } finally { this.running = undefined; }
    })();
  }
  private async scan() {
    const t0 = Date.now();
    await initParsers(join(this.ctx.extensionPath, 'dist'));
    const config: Config = parseConfig(await this.store.readConfig() ?? JSON.stringify(DEFAULT_CONFIG));
    const state = this.state ?? await this.store.load();
    const [project, history] = await Promise.all([this.scanner.scan(config), readHistory(this.root)]);
    const r = reconcile(state, project.graph.units);
    this.state = state; this.project = project; this.history = history;
    this.quiz = new Quizzer(project.graph, history, project.files.map(f => f.path));
    if (r.dirty) { await this.store.save(state); for (const [from, to] of r.moved) await this.store.event({ type: 'moved', from, to }); }
    this.calls = await this.store.callsToday();
    await this.daily();
    this.log.info(`סריקה: ${project.files.length} קבצים, ${unitsOf(project).length} צמתים, ${Date.now() - t0}ms`);
    if (project.unassigned.length) this.log.info('לא משויכים לשום שכבה:', project.unassigned.join(', '));
    if (project.skipped.length) this.log.warn('גדולים מדי, לא נסרקו:', project.skipped.join(', '));
    for (const f of project.files) if (f.parseErrors) this.log.warn(`${f.path}: ${f.parseErrors} שגיאות פירוק`);
    this.changedEmitter.fire();
  }
  /** אחרי שחזור או תקלה: קוראים מחדש מהדיסק */
  reload() { this.state = undefined as unknown as LearnState; return this.refresh(); }

  private async daily() {
    const key = 'daily:' + this.root, today = localDay();
    if (this.ctx.globalState.get(key) === today) return;
    const s = scores(this.project, this.state);
    await this.store.event({ type: 'daily', total: +s.total.toFixed(2), focus: s.focus === undefined ? null : +s.focus.toFixed(2) });
    await this.ctx.globalState.update(key, today);
  }

  /** נרשם לפני הקריאה. זורק כשנגמר התקציב היומי */
  async spend(u: Unit, why: string) {
    const max = this.project.config.dailyCalls;
    if ((this.calls = await this.store.callsToday()) >= max) throw new Error(`נגמרו ${max} הקריאות ל-Claude להיום. מחר אפשר להמשיך, ורמות 1–2 עובדות בלי Claude.`);
    await this.store.event({ type: 'call', node: u.id, why }); this.calls++; this.changedEmitter.fire();
  }

  /** רמה 3 נכנסת לתור לבד רק אחרי ש-Claude ענה פעם אחת במחשב הזה, וכל עוד נשאר תקציב */
  maxLevel = () => this.ctx.globalState.get('claudeOk') && this.calls < this.project.config.dailyCalls ? 3 : 2;

  record = (u: Unit): NodeRecord | undefined => this.state.nodes[u.id];
  level = (u: Unit): Level => this.record(u)?.level ?? 0;
  isChanged = (u: Unit) => { const r = this.record(u); return !!r && r.level > 0 && changed(r, u); };

  async setLevel(u: Unit, level: Level, via: NodeRecord['via'], type: string) {
    const from = this.level(u);
    setLevel(this.state, u, level, via);
    await this.commit({ type, node: u.id, from, to: level });
  }
  /** "ראיתי" מפתיחה: אף פעם לא מוריד רמה, ולא מוחק סימון "השתנה" */
  async seen(u: Unit) { if (this.level(u) === 0) { const retry = this.record(u)?.retryAfter ?? null; setLevel(this.state, u, 1, 'open').retryAfter = retry; await this.commit({ type: 'open', node: u.id, from: 0, to: 1 }); } }
  async patch(u: Unit, p: Partial<NodeRecord>, event?: Record<string, unknown>) {
    const r = this.record(u) ?? setLevel(this.state, u, 0, 'open');
    Object.assign(r, p); await this.commit(event);
  }
  private async commit(event?: Record<string, unknown>) { await this.store.save(this.state); if (event) await this.store.event(event); this.changedEmitter.fire(); }
}
