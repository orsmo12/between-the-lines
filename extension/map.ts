import * as vscode from 'vscode';
import type { Unit } from '../core/index';
import type { Session } from './session';
import { clip, glyph, LEVELS, page, roots } from './ui';

/** הצד של VS Code במפה. הציור עצמו ב-media/map.js */
export class MapView {
  private panel?: vscode.WebviewPanel; private enter?: string; private live = false;
  constructor(private ext: vscode.Uri, private session: () => Session | undefined, private on: { open: (u: Unit) => unknown; study: (u: Unit) => unknown }) {}

  show(path?: string) {
    this.enter = path;
    if (this.panel) { this.panel.reveal(); return this.update(); }
    const p = this.panel = vscode.window.createWebviewPanel('btl.map', 'המפה', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: roots(this.ext) });
    p.iconPath = { light: vscode.Uri.joinPath(this.ext, 'media/l2-light.svg'), dark: vscode.Uri.joinPath(this.ext, 'media/l2-dark.svg') };
    p.onDidDispose(() => { this.panel = undefined; this.live = false; });
    p.webview.onDidReceiveMessage((m: { a: string; id?: string }) => {
      if (m.a === 'ready') { this.live = true; return this.update(); } // גם אחרי שהלשונית הוסתרה וחזרה
      const u = m.id && this.session()?.project.graph.units.get(m.id); if (u) return m.a === 'study' ? this.on.study(u) : this.on.open(u);
    });
    p.webview.html = page(p.webview, this.ext, { title: 'המפה', css: CSS, src: 'map.js',
      body: '<div class="wrap"><aside id="side" aria-live="polite"></aside><main><nav id="crumb"></nav><div class="scroll"><div id="sheet" dir="ltr"><div id="tall"></div></div></div></main></div><div id="tip" dir="ltr" hidden></div>' });
  }
  update() {
    const s = this.session(); if (!this.panel || !this.live || !s) return;
    const g = s.project.graph, ok = (i: string) => !!g.units.get(i)?.measured, links = (m: Map<string, Set<string>>, id: string) => [...m.get(id) ?? []].filter(ok);
    const glyphs: Record<string, string> = {};
    for (let l = 0; l <= 4; l++) for (const self of [false, true]) for (const changed of [false, true]) glyphs[`${l}${self ? 's' : ''}${changed ? 'c' : ''}`] = glyph(l, { self, changed, size: 40 });
    const files = s.project.files.map(f => ({ path: f.path, tier: s.project.tier.get(f.path), units: f.units.filter(u => u.measured).map(u => {
      const whole = u.kind === 'file' || u.kind === 'opaque', r = s.record(u);
      return { id: u.id, label: whole ? (u.kind === 'file' ? `${u.name} (כללי)` : u.name) : u.qname, w: s.project.weights.get(u.id) ?? 0, level: s.level(u), self: r?.via === 'self' && r.level < 3, changed: s.isChanged(u), doc: clip(u.doc, 220), uses: links(g.uses, u.id), usedBy: links(g.usedBy, u.id) };
    }).filter(u => u.w > 0) })).filter(f => f.units.length);
    void this.panel.webview.postMessage({ enter: this.enter, data: { files, glyphs, levels: LEVELS, tiers: [{ id: 'core', name: 'ליבה' }, { id: 'infra', name: 'תשתית' }, { id: 'extension', name: 'הרחבה' }] } });
    this.enter = undefined;
  }
}
const CSS = `
html,body{height:100%}.wrap{display:grid;grid-template-columns:250px minmax(0,1fr);height:100vh}
#side{padding:26px 24px;overflow:auto;border-inline-end:1px solid var(--rule)}#side .name{font-size:14px;font-weight:600;margin-top:16px}#side .glyph+.name{margin-top:18px}.lvl{font:500 19px/1.3 var(--book);margin-top:14px}.doc{font:400 16px/1.5 var(--book);margin-top:14px;white-space:pre-line}
.big{font:500 25px/1.3 var(--book)}.big+.soft{margin-top:8px}.key{margin-top:30px;display:grid;gap:14px}.key li{display:flex;gap:14px;align-items:center}.edit{border-bottom:2px solid var(--blue)}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:18px}#side h3{font:600 15px var(--book);margin:22px 0 4px}#side ul:not(.key) li{padding:1px 0}
main{display:flex;flex-direction:column;min-width:0;padding:20px 26px 20px}#crumb{display:flex;gap:12px;min-height:20px;margin-bottom:16px;color:var(--soft)}#crumb bdi{color:var(--ink)}
.scroll{flex:1;min-height:0;overflow:auto}#sheet{position:relative;height:100%}#sheet>*{position:absolute}#tall{width:1px;visibility:hidden}
.tier{font:600 16px/22px var(--book);text-align:left;direction:ltr!important}.lab{height:16px;line-height:16px;font-size:12px;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--soft)}.lab code{overflow-wrap:normal}.lab:hover,.lab.rel{color:var(--ink)}.lab.tiny{visibility:hidden}
.blk{cursor:pointer;background:color-mix(in srgb,var(--ink) 9%,transparent);overflow:hidden}.blk i{position:absolute;inset:0 0 auto;height:0;background:var(--mark)}.blk.self i{background:repeating-linear-gradient(90deg,var(--mark) 0 5px,transparent 5px 8px)}
.blk s{position:absolute;inset:0}.blk.ruled s{background:linear-gradient(color-mix(in srgb,var(--ink) 42%,transparent) 1px,transparent 1px) 0 0/100% 25%}.blk.changed::after{content:'';position:absolute;inset:0 auto 0 0;width:min(4px,50%);background:var(--blue)}
.focus .blk{opacity:.28}.focus .blk.rel{opacity:1}.focus .lab:not(.rel){opacity:.4}.blk.sel,.blk:focus-visible{outline:2px solid var(--ink);outline-offset:1px;z-index:2;overflow:visible}
.vscode-high-contrast .blk{background:color-mix(in srgb,var(--ink) 24%,transparent)}
#tip{position:fixed;z-index:9;display:flex;gap:10px;padding:3px 8px;font-size:12px;pointer-events:none;color:var(--vscode-editorHoverWidget-foreground);background:var(--vscode-editorHoverWidget-background);border:1px solid var(--vscode-editorHoverWidget-border)}#tip[hidden]{display:none}#tip span{color:var(--soft)}
body:not(.calm) #sheet:not(.still)>*{transition:left .28s,top .28s,width .28s,height .28s,opacity .14s;transition-timing-function:cubic-bezier(.3,.7,.2,1)}body:not(.calm) .blk i{transition:height .5s}.fresh{opacity:0!important}
@media(max-width:760px){.wrap{grid-template-columns:1fr;grid-template-rows:1fr auto}main{order:-1;padding:16px}#side{border:0;border-top:1px solid var(--rule);max-height:38vh;padding:16px}}
`;
