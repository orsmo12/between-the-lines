import * as vscode from 'vscode';
import { join } from 'node:path';
import { inFocus, mastery, scores, unitsOf, type Unit } from '../core/index';
import type { Session } from './session';

export type Filter = 'all' | 'unseen' | 'changed';
type Item = { kind: 'dir'; path: string; name: string } | { kind: 'file'; path: string } | { kind: 'class'; unit: Unit } | { kind: 'unit'; unit: Unit } | { kind: 'info'; text: string; tip: string };
export const unitOf = (i: unknown): Unit | undefined => (i as { unit?: Unit })?.unit;
const pct = (n: number) => `${n > 0 && n < 1 ? n.toFixed(1) : Math.round(n)}%`;
const LEVELS = ['לא ראיתי', 'ראיתי', 'מבין מה עושה', 'מסביר למה', 'יכול לשנות'];

export class Tree implements vscode.TreeDataProvider<Item> {
  private e = new vscode.EventEmitter<void>(); readonly onDidChangeTreeData = this.e.event;
  filter: Filter = 'all'; session?: Session;
  constructor(private ext: vscode.Uri) {}
  fire = () => this.e.fire();

  private shown = (u: Unit) => { const s = this.session!; return this.filter === 'all' || (this.filter === 'unseen' ? s.level(u) === 0 : s.isChanged(u)); };
  private score = (us: Unit[]) => { const s = this.session!; return mastery(us.map(u => u.id), s.project.weights, id => s.state.nodes[id]?.level ?? 0); };

  getChildren(i?: Item): Item[] {
    const s = this.session; if (!s?.project) return [];
    const all = unitsOf(s.project).filter(this.shown);
    if (i?.kind === 'class') return all.filter(u => u.file === i.unit.file && u.qname.startsWith(i.unit.qname + '.')).map(unit => ({ kind: 'unit', unit }));
    if (i?.kind === 'file') {
      const f = s.project.files.find(f => f.path === i.path)!, mine = f.units.filter(u => u.measured && this.shown(u));
      const cls = f.units.filter(c => c.kind === 'class' && mine.some(u => u.qname.startsWith(c.qname + '.')));
      return [...mine.filter(u => !cls.some(c => u.qname.startsWith(c.qname + '.'))).map(unit => ({ kind: 'unit' as const, unit })), ...cls.map(unit => ({ kind: 'class' as const, unit }))]
        .sort((a, b) => +(b.unit.kind === 'file') - +(a.unit.kind === 'file') || a.unit.start.row - b.unit.start.row || a.unit.start.col - b.unit.start.col);
    }
    if (i?.kind === 'unit' || i?.kind === 'info') return [];
    const base = i ? i.path + '/' : '', dirs = new Set<string>(), files = new Set<string>();
    for (const u of all) if (u.file.startsWith(base)) { const r = u.file.slice(base.length), k = r.indexOf('/'); if (k < 0) files.add(u.file); else dirs.add(r.slice(0, k)); }
    const out: Item[] = [...[...dirs].sort().map(d => ({ kind: 'dir' as const, path: base + d, name: d })), ...[...files].sort().map(path => ({ kind: 'file' as const, path }))];
    if (!i) {
      const sc = scores(s.project, s.state), n = s.project.config.focus.length;
      out.unshift({ kind: 'info', text: sc.focus === undefined ? `כל הפרויקט: ${pct(sc.total)}` : `המסלול שלי: ${pct(sc.focus)}  ·  כל הפרויקט: ${pct(sc.total)}`, tip: (n ? `המסלול: ${n} קבצים מתוך config.json.\n` : '') + `בדיקות עד רמה 3, ולכן המקסימום כרגע הוא 75%.\nקריאות ל-Claude היום: ${s.calls} מתוך ${s.project.config.dailyCalls}` });
      if (out.length === 1) out.push({ kind: 'info', text: this.filter === 'changed' ? 'שום דבר לא השתנה מאז שלמדת' : 'אין כאן כלום', tip: '' });
    }
    return out;
  }

  getTreeItem(i: Item): vscode.TreeItem {
    const s = this.session!, St = vscode.TreeItemCollapsibleState;
    if (i.kind === 'info') { const t = new vscode.TreeItem(i.text); t.iconPath = new vscode.ThemeIcon('graph'); t.tooltip = i.tip; return t; }
    if (i.kind === 'dir' || i.kind === 'file') {
      const us = unitsOf(s.project).filter(u => i.kind === 'file' ? u.file === i.path : u.file.startsWith(i.path + '/')), ch = us.filter(s.isChanged).length;
      const t = new vscode.TreeItem(i.kind === 'dir' ? i.name : i.path.split('/').pop()!, i.kind === 'file' && s.project.files.find(f => f.path === i.path)?.lang === undefined ? St.Collapsed : St.Collapsed);
      t.id = `${this.filter}:${i.kind}:${i.path}`; t.contextValue = i.kind;
      t.description = pct(this.score(us)) + (ch ? ` · ${ch} השתנו` : '') + (i.kind === 'file' && inFocus(s.project)(us[0]) ? ' · במסלול' : '');
      t.iconPath = i.kind === 'dir' ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
      if (i.kind === 'file') t.resourceUri = vscode.Uri.file(join(s.root, i.path));
      t.tooltip = `${i.path}\nמשקל: ${us.reduce((a, u) => a + (s.project.weights.get(u.id) ?? 0), 0).toFixed(1)}% מהפרויקט`;
      return t;
    }
    const u = i.unit;
    if (i.kind === 'class') {
      const us = unitsOf(s.project).filter(x => x.file === u.file && x.qname.startsWith(u.qname + '.')), t = new vscode.TreeItem(u.qname, St.Collapsed);
      t.id = `${this.filter}:${u.id}`; t.iconPath = new vscode.ThemeIcon('symbol-class'); t.description = pct(this.score(us)); return t;
    }
    const r = s.record(u), lv = s.level(u), ch = s.isChanged(u), whole = u.kind === 'file' || u.kind === 'opaque';
    const t = new vscode.TreeItem(u.kind === 'file' ? 'רמת הקובץ' : u.kind === 'opaque' ? 'הקובץ כולו' : u.qname.includes('.') ? u.name : u.qname);
    t.id = `${this.filter}:${u.id}`;
    const icon = `l${Math.min(lv, 3)}${r?.via === 'self' && (lv === 1 || lv === 2) ? '-self' : ''}`;
    t.iconPath = { light: vscode.Uri.joinPath(this.ext, 'media', icon + '-light.svg'), dark: vscode.Uri.joinPath(this.ext, 'media', icon + '-dark.svg') };
    t.description = ch ? 'השתנה' : '';
    t.contextValue = 'unit' + (ch ? '-changed' : '') + (r?.note ? '-note' : '');
    const by = s.project.graph.usedBy.get(u.id)?.size ?? 0;
    t.tooltip = [u.signature || u.file, `${LEVELS[lv]}${r?.via === 'self' && lv ? ' (סימון עצמי)' : ''}`, `משקל: ${(s.project.weights.get(u.id) ?? 0).toFixed(2)}%${whole ? '' : ` · משתמשים בה: ${by}`}`, ch ? 'הקוד השתנה מאז שלמדת אותו' : ''].filter(Boolean).join('\n');
    t.accessibilityInformation = { label: `${t.label}, ${LEVELS[lv]}${ch ? ', השתנה' : ''}` };
    t.command = { command: 'btl.open', title: 'פתח', arguments: [u.id] };
    return t;
  }
}

export class Badges implements vscode.FileDecorationProvider {
  private e = new vscode.EventEmitter<undefined>(); readonly onDidChangeFileDecorations = this.e.event;
  session?: Session; private by = new Map<string, vscode.FileDecoration>();
  update() {
    this.by.clear(); const s = this.session;
    if (s?.project) for (const f of s.project.files) {
      const us = f.units.filter(u => u.measured), p = mastery(us.map(u => u.id), s.project.weights, id => s.state.nodes[id]?.level ?? 0), ch = us.some(s.isChanged);
      if (p <= 0) continue; // קובץ שלא נגעת בו נשאר נקי
      this.by.set(vscode.Uri.file(join(s.root, f.path)).toString(), new vscode.FileDecoration(String(Math.min(99, Math.max(1, Math.round(p)))), `הבנה: ${pct(p)}${ch ? ' · השתנה מאז שלמדת' : ''}`, ch ? new vscode.ThemeColor('charts.orange') : p >= 50 ? new vscode.ThemeColor('charts.green') : undefined));
    }
    this.e.fire(undefined);
  }
  provideFileDecoration = (uri: vscode.Uri) => uri.scheme === 'file' ? this.by.get(uri.toString()) : undefined;
}
