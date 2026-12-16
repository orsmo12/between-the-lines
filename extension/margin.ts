import * as vscode from 'vscode';
import { join, relative } from 'node:path';
import type { Unit } from '../core/index';
import type { Session } from './session';

export const iconOf = (level: number, self: boolean, changed: boolean) => `l${level}${self && (level === 1 || level === 2) ? '-self' : ''}${changed && level ? '-ch' : ''}`;
export const rangeOf = (u: Unit) => new vscode.Range(u.start.row, u.start.col, u.end.row, u.end.col);

/** מה שקורה בתוך העורך: הסימן ליד פונקציות שכבר נגעת בהן, וקריאה ממוקדת בזמן לימוד */
export class Margin {
  private types = new Map<string, vscode.TextEditorDecorationType>();
  private dim = vscode.window.createTextEditorDecorationType({ opacity: '0.32' });
  private lit = vscode.window.createTextEditorDecorationType({ backgroundColor: new vscode.ThemeColor('editor.inactiveSelectionBackground') });
  private focus?: Unit;
  constructor(private ext: vscode.Uri, private session: () => Session | undefined) {}
  dispose() { for (const t of [...this.types.values(), this.dim, this.lit]) t.dispose(); }

  private type(icon: string) {
    let t = this.types.get(icon);
    if (!t) this.types.set(icon, t = vscode.window.createTextEditorDecorationType({
      light: { gutterIconPath: vscode.Uri.joinPath(this.ext, 'media', icon + '-light.svg') }, dark: { gutterIconPath: vscode.Uri.joinPath(this.ext, 'media', icon + '-dark.svg') }, gutterIconSize: '80%',
    }));
    return t;
  }
  setFocus(u?: Unit) { if (this.focus?.id !== u?.id) { this.focus = u; this.update(); } }
  highlight(ed: vscode.TextEditor, r: vscode.Range[]) { ed.setDecorations(this.lit, r); }

  update() {
    const s = this.session(); if (!s) return;
    for (const ed of vscode.window.visibleTextEditors) {
      if (ed.document.uri.scheme !== 'file') continue;
      const path = relative(s.root, ed.document.uri.fsPath).replace(/\\/g, '/'), f = s.project.files.find(f => f.path === path), by = new Map<string, vscode.Range[]>();
      for (const u of f?.units ?? []) {
        const r = s.record(u); if (!r?.level || (u.kind !== 'function' && u.kind !== 'method')) continue; // קוד שלא נגעת בו נשאר נקי
        const k = iconOf(r.level, r.via === 'self', s.isChanged(u)); by.set(k, [...by.get(k) ?? [], new vscode.Range(u.start.row, 0, u.start.row, 0)]);
      }
      for (const k of by.keys()) this.type(k);
      for (const [k, t] of this.types) ed.setDecorations(t, by.get(k) ?? []);
      const u = this.focus, end = ed.document.lineAt(ed.document.lineCount - 1).range.end;
      ed.setDecorations(this.dim, u && u.file === path && u.kind !== 'file' && u.kind !== 'opaque' ? [new vscode.Range(0, 0, u.start.row, u.start.col), new vscode.Range(u.end.row, u.end.col, end.line, end.character)] : []);
    }
  }
  path = (s: Session, u: Unit) => vscode.Uri.file(join(s.root, u.file));
}
