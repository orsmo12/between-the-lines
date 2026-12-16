import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { changeQuestion, passed, queue, tomorrow, whyOf, type Grade, type Prep, type Question, type Unit } from '../core/index';
import type { Level3 } from './level3';
import type { Session } from './session';

type Step = 'guess' | 'read' | 'explain' | 'wait' | 'quiz' | 'done' | 'error';
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** טקסט עם עברית מוצג מימין לשמאל, גם אם הוא מתחיל במילה באנגלית */
const dir = (s: string) => /[֐-׿]/.test(s) ? 'rtl' : 'ltr';
const clip = (s: string, n: number) => s.length > n ? s.slice(0, n - 3).trimEnd() + '...' : s;
const code = (s: string) => `<bdi dir="ltr"><code>${esc(s)}</code></bdi>`;
/** שמות קוד בתוך משפט עברי נשארים משמאל לימין */
const mixed = (s: string) => esc(s).replace(/&#\d+;|[A-Za-z_$](?:[\w$./-]*[\w$])?(?:\([^)֐-׿&]*\))?/g, m => m[0] === '&' ? m : `<bdi dir="ltr"><code>${m}</code></bdi>`);
const block = (s: string) => `<div class="q" dir="${dir(s)}">${s.split('\n').map(l => `<div dir="${dir(l)}">${esc(l)}</div>`).join('')}</div>`;

/**
 * כרטיס לימוד אחד. עד רמה 2: ניחוש, קריאה, שתי שאלות, חשיפה. רמה 3: הסבר, שתי שאלות, מחוון.
 * התשובות הנכונות והמחוון לא נשלחים לחלון לפני שאור ענה.
 */
export class Card {
  private panel?: vscode.WebviewPanel; private u?: Unit; private step: Step = 'guess'; private deep = false;
  private qs: Question[] = []; private answers: number[] = []; private guess = ''; private whole = ''; private body = ''; private message = '';
  private prep?: Prep; private grading?: Promise<Grade>; private gradeResult?: Grade; private appealed = new Set<number>();
  /** מתחלף בכל כרטיס, כדי שתשובה מאוחרת של Claude לא תיכתב על כרטיס אחר */
  private turn = 0;
  constructor(private session: () => Session | undefined, private openCode: (u: Unit) => Promise<void>, private reading: (on: boolean) => void, private l3: Level3) {}

  /** חזרה מהקוד אל הכרטיס */
  back() { this.panel?.reveal(undefined, false); if (this.step === 'read' && this.u) return this.on({ a: 'ready' }); }

  /** בוחר לבד: מי שכבר מבין מה הקוד עושה ממשיך ל"למה" */
  show(u: Unit) { const s = this.session(); if (!s) return; const l = s.level(u); return l >= 3 || (l === 2 && !s.isChanged(u)) ? this.explain(u) : this.learn(u); }

  private reset(u: Unit, step: Step, deep: boolean) {
    this.turn++; this.u = u; this.body = u.body + u.sig; this.step = step; this.deep = deep; this.answers = []; this.qs = []; this.guess = this.whole = this.message = '';
    this.prep = this.grading = this.gradeResult = undefined; this.appealed.clear();
  }
  private open(s: Session) {
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('btl.card', 'לימוד', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [] });
      this.panel.onDidDispose(() => { this.panel = undefined; this.turn++; this.reading(false); });
      this.panel.webview.onDidReceiveMessage(m => this.on(m).catch(e => { s.log.error(e); vscode.window.showErrorMessage(`Between the Lines: ${e.message}`); }));
    }
    this.render(); this.panel.reveal(undefined, false);
  }
  learn(u: Unit) {
    const s = this.session(); if (!s) return;
    this.reset(u, 'guess', false); this.qs = s.quiz.pair(u, s.record(u)?.attempts ?? 0); this.open(s);
  }
  async explain(u: Unit) {
    const s = this.session(); if (!s) return;
    if (s.level(u) < 2) return this.learn(u);
    if (!await this.l3.consent(s)) return;
    this.reset(u, 'explain', true); this.open(s);
    this.l3.prepare(s, u).catch(e => s.log.warn(`הכנה ברקע נכשלה: ${e.message}`)); // מתחיל בזמן שאור כותב, בלי לדעת מה הוא כותב
  }

  private async on(m: { a: string; text?: string; i?: number }) {
    const s = this.session(), u0 = this.u; if (!s || !u0) return;
    const u = s.project.graph.units.get(u0.id);
    if (m.a === 'next') return this.next(s);
    if (!u?.measured || u.body + u.sig !== this.body) { // הקוד השתנה באמצע: השאלות כבר לא תקפות
      vscode.window.showInformationMessage('הקוד השתנה בזמן הלימוד. מתחילים את הכרטיס מחדש.');
      return u?.measured ? this.show(u) : this.next(s);
    }
    const text = (m.text ?? '').trim().slice(0, 8000);
    if (m.a === 'guess') {
      this.guess = text; this.step = 'read'; this.render();
      if (text) await this.saveNote(s, u, 'הניחוש שלי');
      await this.openCode(u);
    } else if (m.a === 'explained') {
      if (text.split(/\s+/).length < 5) { this.message = 'כתוב לפחות משפט אחד: מה זה עושה ולמה.'; this.guess = text; return this.render(); }
      this.guess = text; this.message = '';
      await this.saveNote(s, u, 'ההסבר שלי'); // לפני השליחה, כדי שתקלה לא תמחק אותו
      await this.check(s, u);
    } else if (m.a === 'retry') await this.check(s, u);
    else if (m.a === 'deeper') await this.explain(u);
    else if (m.a === 'code') await this.openCode(u);
    else if (m.a === 'ready') { await s.seen(u); this.step = this.qs.length === 2 ? 'quiz' : 'done'; if (this.step === 'done') await this.reveal(s, u); this.render(); }
    else if (m.a === 'answer' && this.step === 'quiz' && Number.isInteger(m.i) && m.i! >= -1 && m.i! < 4 && this.answers.length < this.qs.length) {
      this.answers.push(m.i!);
      if (this.answers.length === this.qs.length) await (this.deep ? this.finishDeep(s, u) : this.finish(s, u)); else this.render();
    } else if (m.a === 'self') { await s.setLevel(u, Math.max(2, s.level(u)) as 2, 'self', 'self'); await this.next(s); }
    else if (m.a === 'later') { await s.patch(u, { retryAfter: tomorrow() }, { type: 'later', node: u.id }); await this.next(s); }
    else if (m.a === 'appeal' && this.prep && this.gradeResult?.items[m.i!] && !this.appealed.has(m.i!)) {
      this.appealed.add(m.i!); await s.store.event({ type: 'appeal', node: u.id, item: this.prep.rubric[m.i!].text, reason: this.gradeResult.items[m.i!].reason }); this.render();
    }
  }
  private async saveNote(s: Session, u: Unit, title: string) {
    const links = [...s.project.graph.uses.get(u.id) ?? []].slice(0, 6).map(i => s.project.graph.units.get(i)!);
    await s.patch(u, { note: await s.store.note(u, links, title, this.guess) });
  }
  private right = () => this.answers.map((a, i) => a === this.qs[i].answer);
  private results = () => this.answers.map((a, i) => a === -1 ? 'idk' : a === this.qs[i].answer ? 'ok' : 'wrong');

  private async finish(s: Session, u: Unit) {
    const ok = this.right().every(Boolean), attempts = (s.record(u)?.attempts ?? 0) + 1;
    if (ok) await s.setLevel(u, Math.max(2, s.level(u)) as 2, 'check', 'quiz');
    await s.patch(u, { attempts, retryAfter: ok ? null : tomorrow() }, { type: 'answers', node: u.id, templates: this.qs.map(q => q.template), result: this.results() });
    this.step = 'done'; await this.reveal(s, u); this.render();
  }

  private fail(s: Session, e: Error) { s.log.error(e); this.message = e.message; this.step = 'error'; this.render(); }
  /** הבדיקה של ההסבר רצה בזמן שאור עונה על השאלות */
  private async check(s: Session, u: Unit) {
    const turn = this.turn; this.step = 'wait'; this.answers = []; this.gradeResult = undefined; this.render();
    try {
      const prep = await this.l3.prepare(s, u); if (turn !== this.turn) return;
      this.prep = prep;
      const rel = s.quiz.pair(u, (s.record(u)?.attempts ?? 0) + 1).slice(0, 1); // שאלת קשר, מסקריפט
      this.qs = [changeQuestion(prep), ...rel];
      this.grading = this.l3.grade(s, u, prep, this.guess); this.grading.catch(() => {}); // השגיאה מטופלת ב-finishDeep
      this.step = 'quiz'; this.render();
    } catch (e) { if (turn === this.turn) this.fail(s, e as Error); }
  }
  private async finishDeep(s: Session, u: Unit) {
    const turn = this.turn, prep = this.prep!; this.step = 'wait'; this.render();
    let g: Grade;
    try { g = await this.grading!; } catch (e) { if (turn === this.turn) this.fail(s, e as Error); return; }
    if (turn !== this.turn) return;
    const now = s.project.graph.units.get(u.id); // הקוד אולי השתנה בזמן שחיכינו
    if (!now || now.body + now.sig !== this.body) return this.on({ a: 'stale' });
    this.gradeResult = g;
    const ok = passed(prep, g, this.right()), attempts = (s.record(u)?.attempts ?? 0) + 1;
    if (ok) await s.setLevel(u, 3, 'check', 'explain');
    await s.patch(u, { attempts, retryAfter: ok ? null : tomorrow() }, { type: 'answers', node: u.id, deep: true, rubric: g.items.map(i => i.ok), templates: this.qs.map(q => q.template), result: this.results() });
    this.step = 'done'; await this.reveal(s, u); this.render();
  }

  /** ההסבר מגיע רק אחרי הניסיון: הערת הקוד, וה-commits שהשורות האלה נולדו בהם */
  private async reveal(s: Session, u: Unit) {
    const why = (await whyOf(s.root, u.file, u.start.row, u.end.row, s.history)).slice(0, 5);
    const claude = this.deep && this.prep ? `<h2>ההסבר של Claude, להשוואה</h2>${this.prep.summary.map(c => `<p>${mixed(c.text)} <span class="dim">${c.from === c.to ? `שורה ${c.from}` : `שורות ${c.from}–${c.to}`}</span></p>`).join('')}${this.prep.whyKnown ? '' : '<p class="dim">הסיבה המקורית לא כתובה בשום מקום, ולכן Claude לא ניחש אותה.</p>'}` : '';
    this.whole = `${this.guess ? `<h2>${this.deep ? 'ההסבר שלך' : 'הניחוש שלך'}</h2>${block(this.guess)}` : ''}${claude}
      <h2>מה כתוב בקוד</h2>${u.doc ? block(clip(u.doc, 1500)) : '<p class="dim">אין הערה שמסבירה את הקוד הזה.</p>'}
      <h2>למה הוא נראה ככה</h2>${why.length ? `<ul>${why.map(c => `<li><bdi dir="${dir(c.subject)}">${esc(clip(c.subject, 170))}</bdi> <span class="dim">${esc(c.at.slice(0, 10))}${c.claude ? ' · Claude' : ''}</span></li>`).join('')}</ul>` : '<p class="dim">אין commits לשורות האלה עדיין.</p>'}`;
  }
  private async next(s: Session) {
    const n = queue(s.project, s.state, s.history, s.maxLevel())[0];
    if (n) return this.show(n);
    this.panel?.dispose(); vscode.window.showInformationMessage('אין עוד מה ללמוד היום. מה שנשאר יחזור מחר.');
  }

  private render() {
    if (!this.panel || !this.u) return;
    const u = this.u, s = this.session()!, nonce = randomBytes(16).toString('base64'), by = s.project.graph.usedBy.get(u.id)?.size ?? 0, whole = u.kind === 'file' || u.kind === 'opaque';
    const btn = (a: string, t: string, cls = '', i?: number) => `<button class="${cls}" data-a="${a}"${i === undefined ? '' : ` data-i="${i}"`}>${t}</button>`;
    const note = this.message ? `<p class="err" role="alert">${esc(this.message)}</p>` : '';
    let main = '';
    if (this.step === 'guess') main = `<h2><label for="g">לפני שפותחים: מה לדעתך ${whole ? 'התפקיד של הקובץ' : 'הפונקציה עושה'}?</label></h2><p class="dim">משפט אחד. לא מקבל ציון, וזה בסדר לטעות.</p>
      <textarea id="g" rows="3" dir="auto" autofocus></textarea><div class="row">${btn('guess', 'שמור ופתח את הקוד', 'main')}${btn('later', 'לא עכשיו')}</div>`;
    if (this.step === 'explain') main = `<h2><label for="g">הסבר במילים שלך: מה ${whole ? 'הקובץ' : 'הפונקציה'} עושה, ולמה היא קיימת?</label></h2><p class="dim">כאילו אתה מסביר לחבר שמצטרף לפרויקט. כדאי לכתוב גם מה יישבר בלי הקוד הזה. עדיף בלי להציץ.</p>
      <textarea id="g" rows="7" dir="auto" autofocus></textarea>${note}<div class="row">${btn('explained', 'בדוק אותי', 'main')}${btn('code', 'הצג את הקוד')}${btn('later', 'לא עכשיו')}</div>`.replace('ולמה היא קיימת', whole ? 'ולמה הוא קיים' : 'ולמה היא קיימת');
    if (this.step === 'wait') main = `<h2 role="status">${this.answers.length ? 'Claude מסיים לבדוק את ההסבר...' : 'Claude מכין את השאלות...'}</h2><p class="dim">ההסבר שלך כבר נשמר בפתק.</p>`;
    if (this.step === 'error') main = `<h2>הבדיקה לא הושלמה</h2>${note}<p>ההסבר שלך נשמר, והרמה לא השתנתה.</p><div class="row">${btn('retry', 'נסה שוב', 'main')}${btn('next', 'הבא בתור')}</div>`;
    if (this.step === 'read') main = `<h2>קרא את הקוד</h2><p>הוא פתוח בלשונית לידך, והשורות מסומנות. כשתסיים, לחץ "קראתי" למעלה או בשורת המצב. ${this.qs.length === 2 ? 'השאלות יבואו אחרי שתסיים, אז כדאי לשים לב מי משתמש בו ומה הוא בודק.' : 'אין כאן מספיק קשרים לשאלות הוגנות, ולכן בסוף תסמן בעצמך.'}</p>
      <div class="row">${btn('ready', this.qs.length === 2 ? 'קראתי, שאל אותי' : 'קראתי', 'main')}${btn('code', 'הצג שוב את הקוד')}</div>`;
    if (this.step === 'quiz') { const n = this.answers.length, q = this.qs[n]; main = `<p class="dim">שאלה ${n + 1} מתוך ${this.qs.length}</p><h2>${mixed(q.text)}</h2><div class="opts">${q.options.map((o, i) => btn('answer', code(o), 'opt', i)).join('')}</div><div class="row">${btn('answer', 'לא יודע', '', -1)}</div>`; }
    if (this.step === 'done') {
      const asked = this.answers.length > 0, r = this.right(), g = this.gradeResult, ok = g ? passed(this.prep!, g, r) : asked && r.every(Boolean);
      const title = !asked ? '' : g ? (ok ? 'הסברת את זה היטב. עכשיו זה ברמה 3: מסביר למה.' : 'עוד לא ברמה 3. מה שחסר מסומן כאן, ומחר אפשר לנסות שוב.') : ok ? 'שתי תשובות נכונות. עכשיו זה ברמה 2: מבין מה עושה.' : 'עוד לא, וזה בסדר. מחר יחכו לך כאן שאלות אחרות.';
      main = `${title ? `<h2>${title}</h2>` : ''}
        ${g ? g.items.map((x, i) => { const it = this.prep!.rubric[i]; return `<div class="res ${x.ok ? 'ok' : 'no'}"><p>${x.ok ? '✓' : '✗'} ${mixed(it.text)}${it.must ? '' : ' <span class="dim">(בונוס)</span>'}</p><p>${mixed(x.reason)}</p>${x.ok ? '' : this.appealed.has(i) ? '<p class="dim">הערעור נרשם. הרמה לא משתנה ממנו.</p>' : btn('appeal', 'לא מסכים', 'link', i)}</div>`; }).join('') : ''}
        ${this.answers.map((a, i) => { const q = this.qs[i]; return `<div class="res ${r[i] ? 'ok' : a === -1 ? '' : 'no'}"><p>${r[i] ? '✓' : a === -1 ? '–' : '✗'} ${mixed(q.text)}</p>${r[i] ? '' : `<p>${a === -1 ? '' : `ענית: ${code(q.options[a])}<br>`}התשובה: ${code(q.options[q.answer])}</p>`}<p class="dim">${mixed(q.why)}</p></div>`; }).join('')}
        ${this.whole}<div class="row">${btn('next', 'הבא בתור', 'main')}${!g && ok ? btn('deeper', 'להמשיך לרמה 3') : ''}${btn('code', 'חזור לקוד')}${asked ? '' : btn('self', 'אני מבין מה זה עושה')}</div>`;
    }
    this.panel.title = `לימוד: ${whole ? u.name : u.qname}`;
    this.reading(this.step === 'read');
    const key = JSON.stringify(`${this.deep ? 'x' : 'g'}:${u.id}`).replace(/</g, '\\u003c'), draft = JSON.stringify(this.step === 'explain' ? this.guess : '').replace(/</g, '\\u003c');
    this.panel.webview.html = `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><title>לימוד</title><style nonce="${nonce}">
body{font:var(--vscode-font-size)/1.6 var(--vscode-font-family);color:var(--vscode-foreground);max-width:660px;margin:0 auto;padding:28px 24px}
h1{font-size:1.15em;margin:0 0 4px;font-weight:600;overflow-wrap:anywhere}h2{font-size:1.15em;margin:26px 0 6px;font-weight:600}p{margin:4px 0 10px}.dim{color:var(--vscode-descriptionForeground)}.err{color:var(--vscode-errorForeground)}
code{font-family:var(--vscode-editor-font-family);font-size:.95em;background:none;color:inherit;overflow-wrap:anywhere}
textarea{width:100%;box-sizing:border-box;font:inherit;padding:8px 10px;resize:vertical;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-contrastBorder,transparent))}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:18px}button{font:inherit;padding:6px 14px;cursor:pointer;border:1px solid var(--vscode-button-border,transparent);border-radius:2px;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}
button:hover{background:var(--vscode-button-secondaryHoverBackground)}button.main{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}button.main:hover{background:var(--vscode-button-hoverBackground)}
button.link,button.link:hover{padding:0;border:0;background:none;color:var(--vscode-textLink-foreground);text-decoration:underline}
:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}.opts{display:grid;gap:8px;margin-top:14px}.opt{text-align:start;padding:10px 14px}
.q{white-space:normal;padding-inline-start:12px;border-inline-start:2px solid var(--vscode-textBlockQuote-border)}.res{margin:14px 0}.res p{margin:2px 0}.ok p:first-child{color:var(--vscode-testing-iconPassed)}.no p:first-child{color:var(--vscode-testing-iconFailed)}
ul{padding-inline-start:20px;margin:4px 0}li{margin:4px 0}</style></head><body>
<h1>${code(whole ? u.file : clip(u.signature, 160))}</h1><p class="dim">${whole ? '' : code(u.file) + ' · '}${whole ? `קבצים שנשענים עליו: ${s.project.graph.fileUsedBy.get(u.file)?.size ?? 0}` : `מקומות שמשתמשים בה: ${by}`}</p>
<main>${main}</main><script nonce="${nonce}">const v=acquireVsCodeApi();let sent=false;const g=document.getElementById('g');
if(g){g.value=${draft}||(v.getState()?.k===${key}?v.getState().t:'');g.oninput=()=>v.setState({k:${key},t:g.value});g.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))document.querySelector('.main').click()}}
document.querySelectorAll('button').forEach(b=>b.onclick=()=>{const a=b.dataset.a;if(sent&&a!=='code')return;if(a!=='code')sent=true;v.postMessage({a,text:g?.value,i:b.dataset.i===undefined?undefined:+b.dataset.i})});</script></body></html>`;
  }
}
