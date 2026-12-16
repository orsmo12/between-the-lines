import * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { changeQuestion, numbered, passed, queue, tomorrow, whyOf, type Grade, type Prep, type Question, type Unit } from '../core/index';
import type { Level3 } from './level3';
import type { Session } from './session';
import { clip, code, dir, esc, glyph, json, mixed, page, roots } from './ui';

type Step = 'guess' | 'read' | 'explain' | 'wait' | 'quiz' | 'done' | 'error';
/**
 * כרטיס לימוד אחד. עד רמה 2: ניחוש, קריאה, שתי שאלות, חשיפה. רמה 3: הסבר, שתי שאלות, מחוון.
 * התשובות הנכונות והמחוון לא נשלחים לחלון לפני שאור ענה.
 */
export class Card {
  private panel?: vscode.WebviewPanel; private u?: Unit; private step: Step = 'guess'; private deep = false;
  private qs: Question[] = []; private answers: number[] = []; private guess = ''; private whole = ''; private from = 0; private body = ''; private message = '';
  private prep?: Prep; private grading?: Promise<Grade>; private gradeResult?: Grade; private appealed = new Set<number>();
  /** מתחלף בכל כרטיס, כדי שתשובה מאוחרת של Claude לא תיכתב על כרטיס אחר */
  private turn = 0;
  constructor(private session: () => Session | undefined, private ext: vscode.Uri, private openCode: (u: Unit, o?: { focus?: boolean; lines?: [number, number] }) => Promise<void>, private reading: (on: boolean) => void, private l3: Level3) {}

  /** חזרה מהקוד אל הכרטיס */
  back() { this.panel?.reveal(undefined, false); if (this.step === 'read' && this.u) return this.on({ a: 'ready' }); }

  /** בוחר לבד: מי שכבר מבין מה הקוד עושה ממשיך ל"למה" */
  show(u: Unit) { const s = this.session(); if (!s) return; const l = s.level(u); return l >= 3 || (l === 2 && !s.isChanged(u)) ? this.explain(u) : this.learn(u); }

  private reset(u: Unit, step: Step, deep: boolean) {
    this.turn++; this.from = this.session()!.level(u); this.u = u; this.body = u.body + u.sig; this.step = step; this.deep = deep; this.answers = []; this.qs = []; this.guess = this.whole = this.message = '';
    this.prep = this.grading = this.gradeResult = undefined; this.appealed.clear();
  }
  private open(s: Session) {
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('btl.card', 'לימוד', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: roots(this.ext) });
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
      await this.openCode(u, { focus: true });
    } else if (m.a === 'explained') {
      if (text.split(/\s+/).length < 5) { this.message = 'כתוב לפחות משפט אחד: מה זה עושה ולמה.'; this.guess = text; return this.render(); }
      this.guess = text; this.message = '';
      await this.saveNote(s, u, 'ההסבר שלי'); // לפני השליחה, כדי שתקלה לא תמחק אותו
      await this.check(s, u);
    } else if (m.a === 'retry') await this.check(s, u);
    else if (m.a === 'deeper') await this.explain(u);
    else if (m.a === 'code') await this.openCode(u, { focus: this.step === 'read' });
    else if (m.a === 'lines' && this.prep?.summary[m.i!]) { const c = this.prep.summary[m.i!]; await this.openCode(u, { lines: [c.from - 1, c.to - 1] }); }
    else if (m.a === 'ready') { await s.seen(u); this.step = this.qs.length === 2 ? 'quiz' : 'done'; if (this.step === 'done') await this.reveal(s, u); this.render(); }
    else if (m.a === 'answer' && this.step === 'quiz' && Number.isInteger(m.i) && m.i! >= -1 && m.i! < 4 && this.answers.length < this.qs.length) {
      this.answers.push(m.i!);
      if (this.answers.length === this.qs.length) await (this.deep ? this.finishDeep(s, u) : this.finish(s, u)); else this.render();
    } else if (m.a === 'self') { await s.setLevel(u, Math.max(2, s.level(u)) as 2, 'self', 'self'); await this.next(s); }
    else if (m.a === 'later') { await s.patch(u, { retryAfter: tomorrow() }, { type: 'later', node: u.id }); await this.next(s); }
    else if (m.a === 'appeal' && this.prep && this.gradeResult?.items[m.i!] && !this.appealed.has(m.i!)) {
      this.appealed.add(m.i!); await s.store.event({ type: 'appeal', node: u.id, item: this.prep.rubric[m.i!].text, reason: this.gradeResult.items[m.i!].reason }); this.whole = this.whole.replace(`<button class="link" data-a="appeal" data-i="${m.i}">לא מסכים</button>`, '<p class="soft">הערעור נרשם. הרמה לא משתנה ממנו.</p>'); this.render();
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

  /**
   * דף הפירוש: הקוד באמצע, מה שאור כתב מימין, ומה ש-Claude או הערת הקוד אומרים משמאל.
   * מגיע רק אחרי הניסיון, וכך גם ה-commits שהשורות האלה נולדו בהם.
   */
  private async reveal(s: Session, u: Unit) {
    const why = (await whyOf(s.root, u.file, u.start.row, u.end.row, s.history)).slice(0, 5), units = s.project.files.find(f => f.path === u.file)?.units ?? [];
    const src = await readFile(join(s.root, u.file), 'utf8').catch(() => ''), rows = numbered(u, src, units).code.split('\n').map(l => /^\s*(\d+)\| ?(.*)$/.exec(l) ?? [l, '', l.trim()]), MAX = 46;
    const center = `<div class="src" dir="ltr" tabindex="0" role="region" aria-label="הקוד"><ol>${rows.slice(0, MAX).map(([, n, t]) => `<li${n ? ` data-n="${n}"` : ' class="fold"'}><span class="n">${n}</span><code>${esc(n ? t : '...') || ' '}</code></li>`).join('')}</ol></div>
      <button class="link" data-a="code">${rows.length > MAX ? `עוד ${rows.length - MAX} שורות, בעורך` : 'פתח בעורך'}</button>`;
    const text = (t: string) => `<div dir="${dir(t)}">${t.split('\n').map(l => `<p dir="${dir(l)}">${dir(l) === 'rtl' ? mixed(l) : esc(l)}</p>`).join('')}</div>`;
    const doc = u.doc ? text(clip(u.doc, 900)) : '<p class="soft">אין הערה שמסבירה את הקוד הזה.</p>';
    const g = this.gradeResult, marks = g && this.prep ? `<ul class="marks">${g.items.map((x, i) => {
      const it = this.prep!.rubric[i];
      return `<li><p>${x.ok ? `<span class="hl">${mixed(it.text)}</span>` : `<span class="miss">${mixed(it.text)}</span>`}${it.must ? '' : ' <span class="soft">בונוס</span>'}</p><p class="soft">${mixed(x.reason)}</p>${x.ok ? '' : `<button class="link" data-a="appeal" data-i="${i}">לא מסכים</button>`}</li>`;
    }).join('')}</ul>` : '';
    const mine = this.guess ? `<section class="gloss mine"><h3>${this.deep ? 'הפירוש שלך' : 'הניחוש שלך'}</h3>${text(this.guess)}${marks}</section>` : '';
    const other = this.deep && this.prep
      ? `<section class="gloss"><h3>הפירוש של Claude</h3>${this.prep.summary.map((c, i) => `<p>${mixed(c.text)} <button class="link ref" data-a="lines" data-i="${i}" data-from="${c.from}" data-to="${c.to}">${c.from === c.to ? `שורה ${c.from}` : `שורות ${c.from}–${c.to}`}</button></p>`).join('')}${this.prep.whyKnown ? '' : '<p class="soft">הסיבה המקורית לא כתובה בשום מקום, ולכן Claude לא ניחש אותה.</p>'}</section>`
      : u.doc || !mine ? `<section class="gloss"><h3>מה כתוב בקוד</h3>${doc}</section>` : '';
    this.whole = `<div class="daf${!mine ? ' two' : !other ? ' side' : ''}">${mine}<section class="text">${center}</section>${other}</div>
      <section class="why"><h3>איך הקוד הגיע לכאן</h3>${why.length ? `<ul>${why.map(c => `<li><time>${esc(c.at.slice(8, 10) + '.' + c.at.slice(5, 7))}</time><bdi dir="${dir(c.subject)}">${esc(clip(c.subject, 170))}</bdi></li>`).join('')}</ul>` : '<p class="soft">אין עדיין commits לשורות האלה.</p>'}</section>`;
  }
  private async next(s: Session) {
    const n = queue(s.project, s.state, s.history, s.maxLevel())[0];
    if (n) return this.show(n);
    this.panel?.dispose(); vscode.window.showInformationMessage('אין עוד מה ללמוד היום. מה שנשאר יחזור מחר.');
  }

  private render() {
    if (!this.panel || !this.u) return;
    const u = this.u, s = this.session()!, whole = u.kind === 'file' || u.kind === 'opaque';
    const by = whole ? s.project.graph.fileUsedBy.get(u.file)?.size ?? 0 : s.project.graph.usedBy.get(u.id)?.size ?? 0;
    const btn = (a: string, t: string, main = false) => `<button class="btn${main ? ' main' : ''}" data-a="${a}">${t}</button>`;
    const note = this.message ? `<p class="err" role="alert">${esc(this.message)}</p>` : '';
    const ask = (title: string, hint: string, rows: number) => `<h2 class="q"><label for="g">${title}</label></h2><p class="hint">${hint}</p><textarea id="g" rows="${rows}" dir="auto" autofocus></textarea>`;
    let main = '';
    if (this.step === 'guess') main = `${ask(`מה לדעתך ${whole ? 'התפקיד של הקובץ הזה' : 'הפונקציה הזו עושה'}?`, 'נחש מהשם, לפני שרואים את הקוד. משפט אחד, בלי ציון.', 3)}<div class="row">${btn('guess', 'לקרוא את הקוד', true)}${btn('later', 'לא היום')}</div>`;
    if (this.step === 'explain') main = `${ask(whole ? 'מה הקובץ הזה עושה, ולמה הוא קיים?' : 'מה הפונקציה הזו עושה, ולמה היא קיימת?', 'כאילו אתה מסביר לחבר שמצטרף לפרויקט. מה יישבר בלעדיה?'.replace('בלעדיה', whole ? 'בלעדיו' : 'בלעדיה'), 6)}${note}<div class="row">${btn('explained', 'לבדוק את ההסבר', true)}${btn('code', 'להציץ בקוד')}${btn('later', 'לא היום')}</div>`;
    if (this.step === 'wait') main = `<h2 class="q" role="status">${this.answers.length ? 'Claude מסיים לקרוא את ההסבר שלך' : 'Claude מכין שתי שאלות'}</h2><p class="hint">מה שכתבת כבר שמור בפתק.</p>`;
    if (this.step === 'error') main = `<h2 class="q">הבדיקה לא הושלמה</h2>${note}<p class="hint">ההסבר שלך שמור, והרמה לא השתנתה.</p><div class="row">${btn('retry', 'לנסות שוב', true)}${btn('next', 'לדלג לבא')}</div>`;
    if (this.step === 'read') main = `<h2 class="q">עכשיו קוראים</h2><p class="hint">הקוד פתוח בלשונית לידך, ${whole ? '' : 'ורק הפונקציה הזו מוארת. '}${this.qs.length === 2 ? 'שים לב מי משתמש בו ומה הוא בודק.' : 'אין כאן מספיק קשרים לשאלות הוגנות, ולכן בסוף תסמן בעצמך.'}</p><div class="row">${btn('ready', this.qs.length === 2 ? 'קראתי, אפשר לשאול' : 'קראתי', true)}${btn('code', 'חזרה לקוד')}</div>`;
    if (this.step === 'quiz') {
      const n = this.answers.length, q = this.qs[n];
      main = `<h2 class="q" id="q">${mixed(q.text)}</h2><p class="hint">שאלה ${n + 1} מתוך ${this.qs.length}</p><ol class="opts" aria-labelledby="q">${q.options.map((o, i) => `<li><button class="opt" data-a="answer" data-i="${i}" data-key="${i + 1}"><kbd>${i + 1}</kbd>${code(o)}</button></li>`).join('')}</ol><div class="row"><button class="btn" data-a="answer" data-i="-1" data-key="0">לא יודע</button></div>`;
    }
    const level = s.level(u), done = this.step === 'done';
    if (done) {
      const asked = this.answers.length > 0, r = this.right(), g = this.gradeResult, ok = g ? passed(this.prep!, g, r) : asked && r.every(Boolean);
      const title = !asked ? 'זה הקוד. מבין מה הוא עושה?' : g ? (ok ? 'הסברת למה, ולא רק מה.' : 'ההסבר עוד לא מלא.') : ok ? 'אתה מבין מה זה עושה.' : 'עוד לא.';
      const sub = !asked ? '' : ok ? `רמה ${level} מתוך 4` : g ? 'מה שחסר מסומן בעיפרון כחול. מחר אפשר לנסות שוב.' : 'מחר יחכו לך כאן שאלות אחרות.';
      main = `<h2 class="q">${title}</h2>${sub ? `<p class="hint">${sub}</p>` : ''}
        ${asked ? `<ul class="ans">${this.answers.map((a, i) => { const q = this.qs[i]; return `<li><p>${mixed(q.text)}</p><p>${r[i] || a === -1 ? '' : `<span class="wrong"><span class="vh">ענית: </span>${code(q.options[a])}</span> `}<span class="hl"><span class="vh">${r[i] ? 'נכון: ' : 'התשובה: '}</span>${code(q.options[q.answer])}</span></p>${r[i] && !['impact', 'change', 'together'].includes(q.template) ? '' : `<p class="soft">${mixed(q.why)}</p>`}</li>`; }).join('')}</ul>` : ''}
        <div class="row">${btn('next', 'הבא בתור', true)}${!g && ok ? btn('deeper', 'להסביר גם למה') : ''}${asked ? '' : btn('self', 'כן, אני מבין')}</div>${this.whole}`;
    }
    this.panel.iconPath = { light: vscode.Uri.joinPath(this.ext, `media/l${level}-light.svg`), dark: vscode.Uri.joinPath(this.ext, `media/l${level}-dark.svg`) };
    this.panel.title = `לימוד: ${whole ? u.name : u.qname}`;
    this.reading(this.step === 'read');
    const key = json(`${this.deep ? 'x' : 'g'}:${u.id}`), draft = json(this.step === 'explain' ? this.guess : '');
    this.panel.webview.html = page(this.panel.webview, this.ext, {
      title: 'לימוד', css: CSS,
      body: `<div class="sheet${done ? ' wide' : ''}"><header>${glyph(level, { self: s.record(u)?.via === 'self', changed: s.isChanged(u), gained: done && level > this.from, size: 60 })}<div><h1>${code(whole ? u.file : clip(u.signature, 160))}</h1><p class="soft">${whole ? '' : `${code(u.file)}<br>`}${by === 0 ? 'אף אחד בקוד לא קורא לו ישירות' : by === 1 ? `${whole ? 'קובץ אחד נשען עליו' : 'מקום אחד משתמש בה'}` : whole ? `${by} קבצים נשענים עליו` : `${by} מקומות משתמשים בה`}</p></div></header><main>${main}</main></div>`,
      script: `const v=acquireVsCodeApi();let sent=false;const g=document.getElementById('g');
if(g){g.value=${draft}||(v.getState()?.k===${key}?v.getState().t:'');g.oninput=()=>v.setState({k:${key},t:g.value});g.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))document.querySelector('.main').click()};g.focus();addEventListener('focus',()=>g.focus())}
const free=['code','lines'];document.querySelectorAll('button').forEach(b=>b.onclick=()=>{const a=b.dataset.a;if(sent&&!free.includes(a))return;if(!free.includes(a))sent=true;v.postMessage({a,text:g?.value,i:b.dataset.i===undefined?undefined:+b.dataset.i})});
addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey||g)return;document.querySelector('[data-key="'+e.key+'"]')?.click()});
const li=[...document.querySelectorAll('.src li[data-n]')];document.querySelectorAll('.ref').forEach(b=>{const on=x=>li.forEach(l=>l.classList.toggle('lit',x&&+l.dataset.n>=+b.dataset.from&&+l.dataset.n<=+b.dataset.to));b.onmouseenter=b.onfocus=()=>on(true);b.onmouseleave=b.onblur=()=>on(false)});`,
    });
  }
}

const CSS = `
.sheet{max-width:640px;margin:0 auto;padding:clamp(24px,7vh,72px) 28px 48px}.sheet.wide{max-width:1240px}
header{display:flex;gap:18px;align-items:flex-start;margin-bottom:clamp(28px,6vh,56px)}header>div{min-width:0}h1{font-size:15px;line-height:1.45}h1 code{font-size:1em;font-weight:600}
.q{font:500 clamp(24px,3.4vw,31px)/1.28 var(--book);text-wrap:balance}.q code{font-size:.78em;font-weight:500}.hint{color:var(--soft);margin-top:8px;font-size:14px;max-width:58ch}.err{color:var(--vscode-errorForeground);margin-top:12px}
textarea{display:block;width:100%;margin-top:20px;border:0;border-radius:0;resize:vertical;color:var(--ink);font:400 19px/36px var(--book);padding:0 4px;background:repeating-linear-gradient(transparent 0 35px,var(--rule) 35px 36px) local}
textarea:focus{outline:0;background:repeating-linear-gradient(transparent 0 35px,var(--mark) 35px 36px) local}
.vscode-high-contrast textarea:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:4px}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:26px}
.opts{margin-top:24px;border-top:1px solid var(--rule)}.opts li{border-bottom:1px solid var(--rule)}.opt{display:flex;gap:14px;align-items:baseline;width:100%;padding:13px 6px;font-size:15px}.opt:hover,.opt:focus-visible{background:var(--wash)}
kbd{font:12px var(--vscode-font-family);color:var(--soft);min-width:1em}
.ans{display:grid;gap:18px;margin-top:26px;grid-template-columns:repeat(auto-fit,minmax(280px,1fr))}.ans p+p{margin-top:4px}.wrong{text-decoration:line-through 2px var(--blue);margin-inline-end:8px}
.miss{border-bottom:2px solid var(--blue)}.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.daf{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr) minmax(0,1fr);gap:0 28px;margin-top:44px;align-items:start}.daf.two{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}.daf.side{grid-template-columns:minmax(0,1fr) minmax(0,3fr)}.daf.side .text{border-inline-end:0}
h3{font:600 17px/1.3 var(--book);margin-bottom:10px}.gloss{font:400 17px/1.55 var(--book)}.gloss p+p{margin-top:6px}.gloss code{font-size:.8em}.gloss .soft,.gloss button{font:13px/1.5 var(--vscode-font-family)}
.marks{margin-top:18px;display:grid;gap:14px}.text{border-inline:1px solid var(--rule);padding-inline:20px}.text .link{margin-top:10px}
.src{overflow-x:auto;font-family:var(--mono);font-size:12.5px;line-height:1.65}.src ol{width:max-content;min-width:100%}.src li{display:flex;gap:14px;padding-inline-end:10px}.src li.lit{background:var(--wash)}.src code{font-size:1em;white-space:pre;tab-size:4}.src .n{color:var(--soft);min-width:3ch;text-align:right;opacity:.7;user-select:none}.fold code{color:var(--soft)}
.why{margin-top:44px}.why li{display:flex;gap:16px;padding:3px 0}.why time{color:var(--soft);flex:none;font-variant-numeric:tabular-nums}
@media(max-width:860px){.daf,.daf.two,.daf.side{grid-template-columns:1fr;gap:28px}.text{order:-1;border:0;padding:0}}
`;
