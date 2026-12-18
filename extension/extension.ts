import * as vscode from 'vscode';
import { join } from 'node:path';
import { extract, initParsers, queue, readHistory, listFiles, DIR, type Unit } from '../core/index';
import { askClaude } from '../desktop/claude';
import { Card } from './card';
import { Level3 } from './level3';
import { MapView } from './map';
import { Margin, rangeOf } from './margin';
import { Now } from './now';
import { Session } from './session';
import { Badges, Tree, unitOf, type Filter } from './tree';
import { rtl } from './ui';

const SEEN_MS = 5000;

export async function activate(ctx: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel('Between the Lines', { log: true });
  const tree = new Tree(ctx.extensionUri), badges = new Badges(), bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  const view = vscode.window.createTreeView('btl.tree', { treeDataProvider: tree, showCollapseAll: true });
  const ready = () => session?.project && session.state ? session : undefined;
  const margin = new Margin(ctx.extensionUri, ready), now = new Now(ctx.extensionUri), START = `$(mortar-board) ${rtl('מה ללמוד עכשיו?')}`;
  bar.command = 'btl.next'; bar.text = START; bar.tooltip = 'Between the Lines';
  ctx.subscriptions.push(log, view, bar, margin, vscode.window.registerWebviewViewProvider('btl.now', now), vscode.window.onDidChangeVisibleTextEditors(() => margin.update()), vscode.window.registerFileDecorationProvider(badges));
  const state = (s: 'new' | 'ready' | 'error' | 'nofolder') => { if (s !== 'ready') bar.hide(); else bar.show(); return vscode.commands.executeCommand('setContext', 'btl.state', s); };

  const root = vscode.workspace.workspaceFolders?.find(f => f.uri.scheme === 'file')?.uri.fsPath;
  const session = root ? new Session(root, ctx, log) : undefined;
  session?.onChange(() => { tree.session = badges.session = now.session = session; tree.fire(); badges.update(); now.update(); margin.update(); map.update(); });

  const refresh = async (how: 'refresh' | 'reload' = 'refresh') => {
    if (!session) return void state('nofolder');
    try { if (!await session.exists()) return void state('new'); await session[how](); await state('ready'); }
    catch (e) { log.error(e as Error); if (!ready()) { tree.session = undefined; tree.fire(); await state('error'); } else vscode.window.showWarningMessage(`Between the Lines: ${(e as Error).message}`); }
  };

  // "ראיתי" נספר רק אחרי שהגעת בכוונה ונשארת
  let timer: NodeJS.Timeout | undefined;
  const openUnit = async (u: Unit, o: { focus?: boolean; lines?: [number, number] } = {}) => {
    const s = ready(); if (!s) return;
    const uri = vscode.Uri.file(join(s.root, u.file)), r = rangeOf(u), whole = u.kind === 'file' || u.kind === 'opaque';
    const ed = await vscode.window.showTextDocument(uri, { preview: true, selection: new vscode.Range(r.start, r.start) });
    margin.setFocus(o.focus ? u : undefined); margin.update();
    const lit = o.lines && new vscode.Range(o.lines[0], 0, o.lines[1], ed.document.lineAt(Math.min(o.lines[1], ed.document.lineCount - 1)).text.length);
    margin.highlight(ed, lit ? [lit] : whole || o.focus ? [] : [r]); ed.revealRange(lit ?? (whole ? new vscode.Range(0, 0, 0, 0) : r), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    clearTimeout(timer);
    timer = setTimeout(() => { const now = vscode.window.activeTextEditor; if (now?.document.uri.toString() === uri.toString() && now.visibleRanges.some(v => v.intersection(r))) s.seen(u).catch(e => log.error(e)); }, SEEN_MS);
  };
  const card = new Card(ready, ctx.extensionUri, openUnit, on => {
    bar.text = on ? `$(check) ${rtl('קראתי, אפשר לשאול')}` : START; bar.command = on ? 'btl.back' : 'btl.next';
    bar.backgroundColor = on ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    void vscode.commands.executeCommand('setContext', 'btl.reading', on);
    if (!on) margin.setFocus(undefined);
  }, new Level3(ctx));
  const map = new MapView(ctx.extensionUri, ready, { open: u => openUnit(u), study: u => card.show(u) });

  const cmd = (id: string, f: (...a: any[]) => unknown) => ctx.subscriptions.push(vscode.commands.registerCommand('btl.' + id, async (...a) => { try { await f(...a); } catch (e) { log.error(e as Error); vscode.window.showErrorMessage(`Between the Lines: ${(e as Error).message}`); } }));
  const onUnit = (id: string, f: (s: Session, u: Unit) => unknown) => cmd(id, (i: unknown) => { const s = ready(), u = unitOf(i); if (s && u) return f(s, s.project.graph.units.get(u.id) ?? u); });

  cmd('start', async () => { if (!session) return; await session.create(); await refresh(); if (ready()) await vscode.commands.executeCommand('btl.next'); });
  cmd('refresh', () => refresh());
  cmd('open', (id: string) => { const u = ready()?.project.graph.units.get(id); if (u) return openUnit(u); });
  cmd('next', async () => {
    const s = ready(); if (!s) return vscode.commands.executeCommand('btl.tree.focus');
    const u = queue(s.project, s.state, s.history, s.maxLevel())[0];
    return u ? card.show(u) : vscode.window.showInformationMessage('אין עוד מה ללמוד היום. מה שנשאר יחזור מחר.');
  });
  cmd('map', (p?: unknown) => { if (ready()) map.show(typeof p === 'string' ? p : (p as { path?: string })?.path); });
  cmd('back', () => card.back());
  cmd('filter', async () => {
    const p = await vscode.window.showQuickPick([{ label: 'הכול', f: 'all' }, { label: 'לא ראיתי', f: 'unseen' }, { label: 'השתנה מאז שלמדתי', f: 'changed' }], { placeHolder: 'מה להציג בעץ?' });
    if (p) { tree.filter = p.f as Filter; view.description = p.f === 'all' ? undefined : p.label; tree.fire(); }
  });
  onUnit('study', (_, u) => card.show(u));
  onUnit('explain', (s, u) => s.level(u) < 2 ? vscode.window.showInformationMessage('קודם רמה 2: להבין מה הקוד עושה. אחר כך למה.').then(() => card.learn(u)) : card.explain(u));
  onUnit('markSeen', (s, u) => s.setLevel(u, 1, 'self', 'self'));
  onUnit('markKnow', (s, u) => s.level(u) >= 3 || (s.level(u) === 2 && s.record(u)?.via === 'check' && !s.isChanged(u)) ? undefined : s.setLevel(u, 2, 'self', 'self'));
  onUnit('ack', (s, u) => s.patch(u, { sig: u.sig, body: u.body }, { type: 'ack', node: u.id }));
  onUnit('note', async (s, u) => { const n = s.record(u)?.note; if (n) await vscode.window.showTextDocument(vscode.Uri.file(join(s.store.dir, n))); });
  cmd('weight', async (i: { kind: string; path?: string; unit?: Unit }) => {
    const s = ready(), key = i?.unit ? (i.unit.kind === 'file' || i.unit.kind === 'opaque' ? i.unit.file : i.unit.id) : i?.path; if (!s || !key) return;
    const p = await vscode.window.showQuickPick([['לא חשוב לי', 0], ['פחות', 0.5], ['רגיל', 1], ['יותר', 2], ['הכי חשוב', 3]].map(([label, v]) => ({ label: label as string, description: `×${v}`, v: v as number })), { placeHolder: `כמה חשוב ${key}?` });
    if (!p) return;
    const uri = vscode.Uri.file(join(s.store.dir, 'config.json')), c = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'));
    c.overrides ??= {}; if (p.v === 1) delete c.overrides[key]; else c.overrides[key] = p.v;
    await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(c, null, 2) + '\n')); await refresh();
  });
  cmd('config', async () => { const s = ready(); if (s) await vscode.window.showTextDocument(vscode.Uri.file(join(s.store.dir, 'config.json'))); });
  cmd('log', () => log.show());
  cmd('restore', async () => {
    if (!session) return; const b = await session.store.backups();
    if (!b.length) return void vscode.window.showInformationMessage('אין עדיין גיבויים לפרויקט הזה.');
    const p = await vscode.window.showQuickPick(b, { placeHolder: 'מאיזה יום לשחזר? הקובץ הנוכחי יישמר בצד.' });
    if (p) { await session.store.restore(p); await refresh('reload'); }
  });
  cmd('doctor', () => doctor(ctx, root, log));

  // סריקה אחרי שמירה או שינוי מבחוץ (Claude Code, git), בהשהיה קצרה
  if (root) {
    let t: NodeJS.Timeout | undefined;
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, '**/*.{py,js,mjs,cjs,ts,sql,yml,yaml}')), c = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, `${DIR}/config.json`));
    const go = (u: vscode.Uri) => { if (/[\\/](node_modules|\.git|dist)[\\/]/.test(u.fsPath) || !ready()) return; clearTimeout(t); t = setTimeout(() => refresh(), 1500); };
    for (const x of [w, c]) { x.onDidChange(go); x.onDidCreate(go); x.onDidDelete(go); ctx.subscriptions.push(x); }
    ctx.subscriptions.push({ dispose: () => { clearTimeout(t); clearTimeout(timer); } });
  }
  await refresh();
}

/** שלב 0 במפרט: האם כל מה שהתכנון נשען עליו באמת עובד במחשב הזה */
async function doctor(ctx: vscode.ExtensionContext, root: string | undefined, log: vscode.LogOutputChannel) {
  const lines = ['# בדיקת התאמה למחשב', '', `VS Code ${vscode.version} · Node ${process.versions.node} · ${process.platform}`, ''];
  const run = async (name: string, f: () => Promise<string>) => { try { lines.push(`- ✓ ${name}: ${await f()}`); } catch (e) { log.error(e as Error); lines.push(`- ✗ ${name}: ${(e as Error).message}`); } };
  await run('שלושת הדקדוקים', async () => {
    await initParsers(join(ctx.extensionPath, 'dist'));
    for (const [p, t] of [['a.py', 'def f(x):\n    return x\n'], ['a.js', 'const f = x => x'], ['a.ts', 'function f(x: number): number { return x }']]) { const r = extract(p, t); if (r.parseErrors || r.units.length !== 2) throw new Error(`הפירוק של ${p} נכשל`); }
    return 'Python, JavaScript, TypeScript';
  });
  if (root) await run('git', async () => `${(await listFiles(root)).length} קבצים, ${(await readHistory(root)).commits.length} commits (${root})`);
  const ask = await vscode.window.showInformationMessage(rtl('לבדוק גם את Claude? זו קריאה אחת קטנה שיורדת מהמנוי שלך. לא נשלח קוד מהפרויקט.'), { modal: true }, 'כן, לבדוק');
  if (ask) await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'שואל את Claude...' }, () => run('Claude דרך המנוי', async () => {
    const r = await askClaude('החזר את המילה "שלום" בשדה word.', { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] });
    await ctx.globalState.update('claudeOk', true);
    return `ענה "${(r.data as { word: string }).word}" תוך ${(r.ms / 1000).toFixed(1)} שניות`;
  })); else lines.push('- – Claude: לא נבדק');
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'markdown', content: lines.join('\n') + '\n' }));
}
export function deactivate() {}
