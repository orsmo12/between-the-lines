import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';

export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** טקסט עם עברית מוצג מימין לשמאל, גם אם הוא מתחיל במילה באנגלית */
export const dir = (s: string) => /[֐-׿]/.test(s) ? 'rtl' : 'ltr';
export const clip = (s: string, n: number) => s.length > n ? s.slice(0, n - 3).trimEnd() + '...' : s;
export const code = (s: string) => `<bdi dir="ltr"><code>${esc(s)}</code></bdi>`;
/** שמות קוד בתוך משפט עברי נשארים משמאל לימין */
export const mixed = (s: string) => esc(s).replace(/&#\d+;|[A-Za-z_$](?:[\w$./-]*[\w$])?(?:\([^)֐-׿&]*\))?/g, m => m[0] === '&' ? m : `<bdi dir="ltr"><code>${m}</code></bdi>`);
/** חלונות של VS Code הם משמאל לימין. הסימון הזה מסדר משפט עברי עם מילים באנגלית */
export const rtl = (s: string) => `⁧${s}⁩`;
export const json = (v: unknown) => JSON.stringify(v).replace(/[<\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
export const pct = (n: number) => `${n > 0 && n < 1 ? Math.max(0.1, n).toFixed(1) : Math.round(n)}%`;
export const LEVELS = ['לא ראיתי', 'ראיתי', 'מבין מה עושה', 'מסביר למה', 'יכול לשנות'];

/** חמש שורות, ארבעה רווחים. רמה n = n רווחים מלאים. gained: הרווח שהתמלא עכשיו, ונצבע מול העיניים */
export function glyph(level: number, o: { self?: boolean; changed?: boolean; gained?: boolean; size?: number } = {}): string {
  const lines = [[0, 60], [0, 46], [10, 46], [10, 36], [0, 54]], y = (i: number) => i * 11;
  const bands = Array.from({ length: level }, (_, i) => `<rect class="band${o.self ? ' self' : ''}${o.gained && i === level - 1 ? ' gained' : ''}" x="0" y="${y(i) + 2}" width="60" height="9"/>`).join('');
  return `<svg class="glyph" width="${o.size ?? 60}" viewBox="0 0 60 46" role="img" aria-label="${LEVELS[level]}${o.changed ? ', השתנה' : ''}">${bands}${lines.map(([x, w], i) => `<rect class="line" x="${x}" y="${y(i)}" width="${w}" height="2"/>`).join('')}${o.changed ? '<rect class="pencil" x="57" y="-2" width="3" height="50"/>' : ''}</svg>`;
}

const BASE = (font: (f: string) => string) => `
@font-face{font-family:Book;src:url(${font('hebrew')}) format('woff2');font-weight:300 900;unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F}
@font-face{font-family:Book;src:url(${font('latin')}) format('woff2');font-weight:300 900;unicode-range:U+0000-00FF,U+2000-200B,U+2011-206F,U+2190-2193,U+2212}
:root{--ink:var(--vscode-foreground);--soft:var(--vscode-descriptionForeground);--mark:var(--vscode-betweenTheLines-mark);--blue:var(--vscode-betweenTheLines-edit);
--wash:color-mix(in srgb,var(--mark) 34%,transparent);--rule:color-mix(in srgb,var(--ink) 20%,transparent);--book:Book,'Frank Ruehl CLM','David',serif;--mono:var(--vscode-editor-font-family),monospace}
*{box-sizing:border-box}body{margin:0;padding:0;font:13px/1.5 var(--vscode-font-family);color:var(--ink)}
h1,h2,h3,p,ul,ol,dl,dd{margin:0;padding:0}h1,h2,h3{font-weight:inherit;font-size:inherit}ul,ol{list-style:none}
code{font-family:var(--mono);font-size:.9em;background:none;color:inherit;padding:0;overflow-wrap:anywhere}.soft{color:var(--soft)}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:start}
.btn{padding:6px 14px;border:1px solid var(--vscode-button-border,transparent);border-radius:2px;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}
.btn:hover{background:var(--vscode-button-secondaryHoverBackground)}.btn.main{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}.btn.main:hover{background:var(--vscode-button-hoverBackground)}
.link{color:var(--vscode-textLink-foreground)}.link:hover{text-decoration:underline}
:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
.glyph{display:block;overflow:visible;flex:none}.glyph .line{fill:var(--ink);opacity:.62}.band{fill:var(--mark)}.band.self{fill:none;stroke:var(--mark);stroke-width:9;stroke-dasharray:8 5;height:0;transform:translateY(4.5px)}.pencil{fill:var(--blue)}
.hl{background:var(--wash);box-decoration-break:clone;-webkit-box-decoration-break:clone;padding:0 .2em}
@media (prefers-reduced-motion:no-preference){.gained{transform-origin:100% 0;animation:fill .7s .25s cubic-bezier(.3,.7,.2,1) both}@keyframes fill{from{transform:scaleX(0)}}}
.vscode-high-contrast .glyph .line{opacity:1}.vscode-high-contrast .hl{outline:1px solid var(--mark)}`;

export function page(w: vscode.Webview, ext: vscode.Uri, o: { title: string; css: string; body: string; script?: string; src?: string }): string {
  const nonce = randomBytes(16).toString('base64'), media = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(ext, 'media', f)).toString();
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; font-src ${w.cspSource}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>${esc(o.title)}</title><style nonce="${nonce}">${BASE(f => media(`book-${f}.woff2`))}${o.css}</style></head><body>${o.body}
${o.script ? `<script nonce="${nonce}">${o.script}</script>` : ''}${o.src ? `<script nonce="${nonce}" src="${media(o.src)}"></script>` : ''}</body></html>`;
}
export const roots = (ext: vscode.Uri) => [vscode.Uri.joinPath(ext, 'media')];
