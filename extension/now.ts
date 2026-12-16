import * as vscode from 'vscode';
import { inFocus, mastery, queue, scores, type Unit } from '../core/index';
import type { Session } from './session';
import { code, esc, glyph, page, pct, roots } from './ui';

/** ראש סרגל הצד: מה עכשיו, ואיפה אני במסלול. כל קובץ הוא שורה, וכל פונקציה היא מילה בשורה */
export class Now implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView; session?: Session;
  constructor(private ext: vscode.Uri) {}
  resolveWebviewView(v: vscode.WebviewView) {
    this.view = v; v.webview.options = { enableScripts: true, localResourceRoots: roots(this.ext) };
    v.webview.onDidReceiveMessage((m: { a: string; path?: string }) => m.a === 'next' ? vscode.commands.executeCommand('btl.next') : m.a === 'map' ? vscode.commands.executeCommand('btl.map', m.path) : undefined);
    v.onDidDispose(() => { this.view = undefined; }); v.onDidChangeVisibility(() => v.visible && this.update());
    this.update();
  }
  update() {
    const s = this.session; if (!this.view?.visible || !s?.project) return;
    const p = s.project, sc = scores(p, s.state), n: Unit | undefined = queue(p, s.state, s.history, s.maxLevel())[0], focus = inFocus(p), lv = (u: Unit) => s.level(u);
    const files = p.config.focus.map(x => p.files.find(f => f.path === x)).filter(f => !!f).filter(f => focus(f!.units[0]));
    const rows = files.map(f => {
      const us = f!.units.filter(u => u.measured), w = us.reduce((a, u) => a + (p.weights.get(u.id) ?? 0), 0) || 1;
      let x = 0; const blocks = us.map(u => { const l = 300 * (p.weights.get(u.id) ?? 0) / w, r = `${lv(u) ? `<rect class="band" x="${x.toFixed(2)}" y="0" width="${l.toFixed(2)}" height="${lv(u) * 4}"/>` : ''}${s.isChanged(u) ? `<rect class="pencil" x="${x.toFixed(2)}" y="0" width="3" height="16"/>` : ''}`; x += l; return r; }).join('');
      const m = pct(mastery(us.map(u => u.id), p.weights, id => s.state.nodes[id]?.level ?? 0)), name = f!.path.split('/').pop()!;
      return `<li><button data-a="map" data-path="${esc(f!.path)}" title="${esc(f!.path)}" aria-label="${esc(name)}, ${m}"><span class="nm">${code(name)}<span class="soft">${m}</span></span><svg viewBox="0 0 300 17" preserveAspectRatio="none" aria-hidden="true">${blocks}${[0, 4, 8, 12, 16].map(y => `<rect class="line" x="0" y="${y}" width="300" height="1"/>`).join('')}</svg></button></li>`;
    }).join('');
    this.view.webview.html = page(this.view.webview, this.ext, {
      title: 'עכשיו', css: CSS,
      body: `${n ? `<section class="next">${glyph(s.level(n), { size: 34, changed: s.isChanged(n), self: s.record(n)?.via === 'self' })}<div><p class="what">${code(n.kind === 'file' || n.kind === 'opaque' ? n.name : n.qname)}</p>${n.kind === 'file' || n.kind === 'opaque' ? '' : `<p class="soft">${code(n.file.split('/').pop()!)}</p>`}</div></section><button class="btn main" data-a="next">${s.level(n) >= 2 ? 'להסביר למה' : s.isChanged(n) ? 'לראות מה השתנה' : 'ללמוד את זה עכשיו'}</button>` : '<p class="done">סיימת להיום. מה שנשאר יחזור מחר.</p>'}
        ${rows ? `<h2>המסלול שלי<span>${pct(sc.focus ?? 0)}</span></h2><ul>${rows}</ul>` : ''}<button class="link all" data-a="map">המפה של כל הפרויקט, ${pct(sc.total)}</button>`,
      script: `const v=acquireVsCodeApi();document.querySelectorAll('button').forEach(b=>b.onclick=()=>v.postMessage({a:b.dataset.a,path:b.dataset.path}))`,
    });
  }
}
const CSS = `body{padding:10px 20px 12px}.next{display:flex;gap:12px;align-items:center}.next>div{min-width:0}.what{font-weight:600;font-size:14px}.btn{display:block;width:100%;text-align:center;margin-top:10px}
h2{display:flex;justify-content:space-between;margin:16px 0 6px;font:600 15px var(--book)}ul{display:grid;gap:7px}li button{display:block;width:100%}.nm{display:flex;justify-content:space-between;flex-direction:row-reverse;gap:8px;font-size:12px;margin-bottom:2px}.nm code{overflow-wrap:normal}
svg[preserveAspectRatio]{display:block;width:100%;height:17px;}.line{fill:var(--rule)}li button:hover .line{fill:var(--soft)}.all{margin-top:12px}.done{font:500 18px/1.35 var(--book)}`;
