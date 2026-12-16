import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { queue, tomorrow, whyOf, type Question, type Unit } from '../core/index';
import type { Session } from './session';

type Step = 'guess' | 'read' | 'quiz' | 'done';
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** טקסט עם עברית מוצג מימין לשמאל, גם אם הוא מתחיל במילה באנגלית */
const dir = (s: string) => /[\u0590-\u05ff]/.test(s) ? 'rtl' : 'ltr';
const clip = (s: string, n: number) => s.length > n ? s.slice(0, n - 3).trimEnd() + '...' : s;
const code = (s: string) => `<bdi dir="ltr"><code>${esc(s)}</code></bdi>`;
/** שמות קוד בתוך משפט עברי נשארים משמאל לימין */
const mixed = (s: string) => esc(s).replace(/[A-Za-z_$][\w$./-]*(?:\([^)\u0590-\u05ff]*\))?/g, m => `<bdi dir="ltr"><code>${m}</code></bdi>`);

/** כרטיס לימוד אחד: ניחוש, קריאה, שתי שאלות, חשיפה. התשובות הנכונות לא נשלחות לחלון לפני שאור ענה */
export class Card {
  private panel?: vscode.WebviewPanel; private u?: Unit; private step: Step = 'guess';
  private qs: Question[] = []; private answers: number[] = []; private guess = ''; private whole = '';
  private body = '';
  constructor(private session: () => Session | undefined, private openCode: (u: Unit) => Promise<void>, private reading: (on: boolean) => void) {}
  /** חזרה מהקוד אל הכרטיס */
  back() { this.panel?.reveal(undefined, false); if (this.step === 'read' && this.u) return this.on({ a: 'ready' }); }

  async show(u: Unit) {
    const s = this.session(); if (!s) return;
    this.u = u; this.body = u.body + u.sig; this.step = 'guess'; this.answers = []; this.guess = ''; this.whole = '';
    this.qs = s.quiz.pair(u, s.record(u)?.attempts ?? 0);
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('btl.card', 'לימוד', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [] });
      this.panel.onDidDispose(() => { this.panel = undefined; this.reading(false); });
      this.panel.webview.onDidReceiveMessage(m => this.on(m).catch(e => { s.log.error(e); vscode.window.showErrorMessage(`Between the Lines: ${e.message}`); }));
    }
    this.render(); this.panel.reveal(undefined, false);
  }

  private async on(m: { a: string; text?: string; i?: number }) {
    const s = this.session(), u0 = this.u; if (!s || !u0) return;
    const u = s.project.graph.units.get(u0.id);
    if (m.a === 'next') return this.next(s);
    if (!u?.measured || u.body + u.sig !== this.body) { // הקוד השתנה באמצע: השאלות כבר לא תקפות
      vscode.window.showInformationMessage('הקוד השתנה בזמן הלימוד. מתחילים את הכרטיס מחדש.');
      return u?.measured ? this.show(u) : this.next(s);
    }
    if (m.a === 'guess') {
      this.guess = (m.text ?? '').trim().slice(0, 2000); this.step = 'read'; this.render();
      if (this.guess) { const links = [...s.project.graph.uses.get(u.id) ?? []].slice(0, 6).map(i => s.project.graph.units.get(i)!); await s.patch(u, { note: await s.store.note(u, links, 'הניחוש שלי', this.guess) }); }
      await this.openCode(u);
    } else if (m.a === 'code') await this.openCode(u);
    else if (m.a === 'ready') { await s.seen(u); this.step = this.qs.length === 2 ? 'quiz' : 'done'; if (this.step === 'done') await this.reveal(s, u); this.render(); }
    else if (m.a === 'answer' && this.step === 'quiz' && Number.isInteger(m.i) && m.i! >= -1 && m.i! < 4) {
      this.answers.push(m.i!);
      if (this.answers.length === this.qs.length) { await this.finish(s, u); }
      this.render();
    } else if (m.a === 'self') { await s.setLevel(u, Math.max(2, s.level(u)) as 2, 'self', 'self'); await this.next(s); }
    else if (m.a === 'later') { await s.patch(u, { retryAfter: tomorrow() }, { type: 'later', node: u.id }); await this.next(s); }
  }
  private async finish(s: Session, u: Unit) {
    const ok = this.answers.filter((a, i) => a === this.qs[i].answer).length, attempts = (s.record(u)?.attempts ?? 0) + 1;
    const ev = { templates: this.qs.map(q => q.template), result: this.answers.map((a, i) => a === -1 ? 'idk' : a === this.qs[i].answer ? 'ok' : 'wrong') };
    if (ok === this.qs.length) await s.setLevel(u, Math.max(2, s.level(u)) as 2, 'check', 'quiz');
    await s.patch(u, { attempts, retryAfter: ok === this.qs.length ? null : tomorrow() }, { type: 'answers', node: u.id, ...ev });
    this.step = 'done'; await this.reveal(s, u);
  }
  /** ההסבר מגיע רק אחרי הניסיון: הערת הקוד, וה-commits שהשורות האלה נולדו בהם */
  private async reveal(s: Session, u: Unit) {
    const why = (await whyOf(s.root, u.file, u.start.row, u.end.row, s.history)).slice(0, 5);
    this.whole = `${this.guess ? `<h2>הניחוש שלך</h2><p class="q">${esc(this.guess)}</p>` : ''}
      <h2>מה כתוב בקוד</h2>${u.doc ? `<div class="q" dir="${dir(u.doc)}">${esc(clip(u.doc, 1500)).split('\n').map(l => `<div dir="${dir(l)}">${l}</div>`).join('')}</div>` : '<p class="dim">אין הערה שמסבירה את הקוד הזה.</p>'}
      <h2>למה הוא נראה ככה</h2>${why.length ? `<ul>${why.map(c => `<li><bdi dir="${dir(c.subject)}">${esc(clip(c.subject, 170))}</bdi> <span class="dim">${esc(c.at.slice(0, 10))}${c.claude ? ' · Claude' : ''}</span></li>`).join('')}</ul>` : '<p class="dim">אין commits לשורות האלה עדיין.</p>'}`;
  }
  private async next(s: Session) {
    const n = queue(s.project, s.state, s.history)[0];
    if (n) return this.show(n);
    this.panel?.dispose(); vscode.window.showInformationMessage('אין עוד מה ללמוד היום. מה שנשאר יחזור מחר.');
  }

  private render() {
    if (!this.panel || !this.u) return;
    const u = this.u, s = this.session()!, nonce = randomBytes(16).toString('base64'), by = s.project.graph.usedBy.get(u.id)?.size ?? 0, whole = u.kind === 'file' || u.kind === 'opaque';
    const btn = (a: string, t: string, cls = '', i?: number) => `<button class="${cls}" data-a="${a}"${i === undefined ? '' : ` data-i="${i}"`}>${t}</button>`;
    let main = '';
    if (this.step === 'guess') main = `<h2><label for="g">לפני שפותחים: מה לדעתך ${whole ? 'התפקיד של הקובץ' : 'הפונקציה עושה'}?</label></h2><p class="dim">משפט אחד. לא מקבל ציון, וזה בסדר לטעות.</p>
      <textarea id="g" rows="3" dir="auto" autofocus></textarea><div class="row">${btn('guess', 'שמור ופתח את הקוד', 'main')}${btn('later', 'לא עכשיו')}</div>`;
    if (this.step === 'read') main = `<h2>קרא את הקוד</h2><p>הוא פתוח בלשונית לידך, והשורות מסומנות. כשתסיים, לחץ "קראתי" למעלה או בשורת המצב. ${this.qs.length === 2 ? 'השאלות יבואו אחרי שתסיים, אז כדאי לשים לב מי משתמש בו ומה הוא בודק.' : 'אין כאן מספיק קשרים לשאלות הוגנות, ולכן בסוף תסמן בעצמך.'}</p>
      <div class="row">${btn('ready', this.qs.length === 2 ? 'קראתי, שאל אותי' : 'קראתי', 'main')}${btn('code', 'הצג שוב את הקוד')}</div>`;
    if (this.step === 'quiz') { const n = this.answers.length, q = this.qs[n]; main = `<p class="dim">שאלה ${n + 1} מתוך ${this.qs.length}</p><h2>${mixed(q.text)}</h2><div class="opts">${q.options.map((o, i) => btn('answer', code(o), 'opt', i)).join('')}</div><div class="row">${btn('answer', 'לא יודע', '', -1)}</div>`; }
    if (this.step === 'done') {
      const asked = this.answers.length > 0, ok = asked && this.answers.every((a, i) => a === this.qs[i].answer);
      main = `${asked ? `<h2>${ok ? 'שתי תשובות נכונות. עכשיו זה ברמה 2: מבין מה עושה.' : 'עוד לא, וזה בסדר. מחר יחכו לך כאן שאלות אחרות.'}</h2>` : ''}
        ${this.answers.map((a, i) => { const q = this.qs[i], r = a === q.answer; return `<div class="res ${r ? 'ok' : a === -1 ? '' : 'no'}"><p>${r ? '✓' : a === -1 ? '–' : '✗'} ${mixed(q.text)}</p>${r ? '' : `<p>${a === -1 ? '' : `ענית: ${code(q.options[a])}<br>`}התשובה: ${code(q.options[q.answer])}</p>`}<p class="dim">${mixed(q.why)}</p></div>`; }).join('')}
        ${this.whole}<div class="row">${btn('next', 'הבא בתור', 'main')}${btn('code', 'חזור לקוד')}${asked ? '' : btn('self', 'אני מבין מה זה עושה')}</div>`;
    }
    this.panel.title = `לימוד: ${whole ? u.name : u.qname}`;
    this.reading(this.step === 'read');
    this.panel.webview.html = `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><title>לימוד</title><style nonce="${nonce}">
body{font:var(--vscode-font-size)/1.6 var(--vscode-font-family);color:var(--vscode-foreground);max-width:660px;margin:0 auto;padding:28px 24px}
h1{font-size:1.15em;margin:0 0 4px;font-weight:600;overflow-wrap:anywhere}h2{font-size:1.15em;margin:26px 0 6px;font-weight:600}p{margin:4px 0 10px}.dim{color:var(--vscode-descriptionForeground)}
code{font-family:var(--vscode-editor-font-family);font-size:.95em;background:none;color:inherit;overflow-wrap:anywhere}
textarea{width:100%;box-sizing:border-box;font:inherit;padding:8px 10px;resize:vertical;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-contrastBorder,transparent))}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:18px}button{font:inherit;padding:6px 14px;cursor:pointer;border:1px solid var(--vscode-button-border,transparent);border-radius:2px;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}
button:hover{background:var(--vscode-button-secondaryHoverBackground)}button.main{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}button.main:hover{background:var(--vscode-button-hoverBackground)}
:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}.opts{display:grid;gap:8px;margin-top:14px}.opt{text-align:start;padding:10px 14px}
.q{white-space:normal;padding-inline-start:12px;border-inline-start:2px solid var(--vscode-textBlockQuote-border)}.res{margin:14px 0}.res p{margin:2px 0}.ok p:first-child{color:var(--vscode-testing-iconPassed)}.no p:first-child{color:var(--vscode-testing-iconFailed)}
ul{padding-inline-start:20px;margin:4px 0}li{margin:4px 0}</style></head><body>
<h1>${code(whole ? u.file : u.signature.length > 160 ? u.signature.slice(0, 157) + '...' : u.signature)}</h1><p class="dim">${whole ? '' : code(u.file) + ' · '}${whole ? `קבצים שנשענים עליו: ${s.project.graph.fileUsedBy.get(u.file)?.size ?? 0}` : `מקומות שמשתמשים בה: ${by}`}</p>
<main>${main}</main><script nonce="${nonce}">const v=acquireVsCodeApi();let sent=false;const g=document.getElementById('g');
if(g){g.value=v.getState()?.k===${JSON.stringify(u.id).replace(/</g, '\\u003c')}?v.getState().t:'';g.oninput=()=>v.setState({k:${JSON.stringify(u.id).replace(/</g, '\\u003c')},t:g.value});g.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))document.querySelector('.main').click()}}
document.querySelectorAll('button').forEach(b=>b.onclick=()=>{const a=b.dataset.a;if(sent&&a!=='code')return;if(a!=='code')sent=true;v.postMessage({a,text:g?.value,i:b.dataset.i===undefined?undefined:+b.dataset.i})});</script></body></html>`;
  }
}
