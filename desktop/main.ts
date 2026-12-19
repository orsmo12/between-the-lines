import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } from 'electron';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import { initParsers } from '../core/index';
import { Engine } from './engine';
import { Library } from './library';
import { execFileSync } from 'node:child_process';

if (process.env.BTL_DATA) app.setPath('userData', process.env.BTL_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
protocol.registerSchemesAsPrivileged([{ scheme: 'btl', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// בגרסה הארוזה git מגיע עם התוכנה. אם יש git במחשב, הוא קודם
const home = dirname(process.execPath),
  ownGit = join(home, 'git', 'cmd');
const pathKey = Object.keys(process.env).find((x) => x.toUpperCase() === 'PATH') ?? 'PATH';
process.env[pathKey] = [process.env[pathKey], join(homedir(), '.local', 'bin'), existsSync(ownGit) && ownGit]
  .filter(Boolean)
  .join(delimiter);
const bundled = () => {
  try {
    const d = join(home, 'projects'),
      p = readdirSync(d).find((x) => existsSync(join(d, x, '.git')));
    return p && join(d, p);
  } catch {
    return undefined;
  }
};

let win: BrowserWindow | undefined, engine: Engine | undefined;
const file = () => join(app.getPath('userData'), 'settings.json');
const settings = (): { project?: string } => {
  try {
    return JSON.parse(readFileSync(file(), 'utf8'));
  } catch {
    return {};
  }
};
const log = (m: string) => {
  try {
    appendFileSync(join(app.getPath('userData'), 'log.txt'), `${new Date().toISOString()} ${m}\n`);
  } catch {
    /* אין לאן לכתוב */
  }
};
const send = async () => {
  const e = engine;
  if (!e) return;
  const s = await e.snapshot();
  if (engine === e && win && !win.isDestroyed()) win.webContents.send('update', s);
};

async function open(root: string) {
  const top = await Engine.check(root),
    backup = join(app.getPath('userData'), 'backup', createHash('sha1').update(top).digest('hex').slice(0, 12));
  const origin = (() => {
      try {
        return execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: top, encoding: 'utf8', windowsHide: true });
      } catch {
        return '';
      }
    })(),
    at = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(\.git)?\s*$/.exec(origin),
    packed = existsSync(join(home, 'projects')),
    library =
      at &&
      new Library(
        join(packed ? home : app.getPath('userData'), 'between-the-lines-data'),
        `https://github.com/${at[1]}/between-the-lines-data`,
        at[2],
      );
  const e = new Engine(
    top,
    backup,
    (what) =>
      what === 'status'
        ? win?.webContents.send('status', { sync: e.sync, prep: e.prep, next: e.next(), debt: e.debt() })
        : what === 'lessons'
          ? win?.webContents.send('status', {
              sync: e.sync,
              prep: e.prep,
              next: e.next(),
              debt: e.debt(),
              lessons: e.ready4screen(),
            })
          : void send().catch((x) => log(String(x))),
    log,
    library || undefined,
    packed && dirname(top.replaceAll('/', sep)) === join(home, 'projects'),
  );
  await e.open();
  engine?.stop();
  engine = e;
  e.start();
  writeFileSync(file(), JSON.stringify({ project: top }));
  return e.snapshot();
}
/** פותח חלון רגיל של Windows עם ההתקנה הרשמית, ואחריה ההתחברות של Claude בדפדפן. התוכנה לא רואה סיסמה ולא טוקן */
async function connect() {
  if (process.platform !== 'win32') return { manual: 'curl -fsSL https://claude.ai/install.sh | bash && claude auth login' };
  const f = join(__dirname, 'connect-claude.cmd'),
    err = await shell.openPath(f); // דרך Windows עצמו, כמו לחיצה כפולה. תהליך מנותק נפתח שם בלי חלון
  if (err) log(`connect: ${err}`);
  return err ? { manual: `החלון לא נפתח. אפשר להפעיל ידנית את הקובץ ${f}` } : {};
}

/** רק החלון שלנו יכול לבקש דברים, ורק מהרשימה הזו */
const on = (name: string, f: (...a: any[]) => unknown) =>
  ipcMain.handle(name, (ev, ...a) => {
    if (!ev.senderFrame?.url.startsWith('btl://app/')) throw new Error('בקשה לא מוכרת');
    return f(...a);
  });
const need = () => {
  if (!engine) throw new Error('אין פרויקט פתוח.');
  return engine;
};

on('load', async () => {
  if (engine) return engine.snapshot();
  const p = process.env.BTL_PROJECT ?? settings().project ?? bundled();
  if (!p) return null;
  try {
    return await open(p);
  } catch (e) {
    log(String(e));
    return null;
  }
});
on('pick', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'בחירת פרויקט', properties: ['openDirectory'] });
  return r.canceled ? null : open(r.filePaths[0]);
});
on('answer', async (id: string, kind: string, ok: boolean) => {
  const e = need(),
    r = await e.answer(String(id), kind === 'review' || kind === 'question' ? kind : 'read', ok === true);
  return { ...r, next: e.next(), debt: e.debt() };
});
on('review', (id: string) => need().review(String(id)));
on('waive', async (id: string, v: boolean) => {
  const e = need();
  await e.waive(String(id), v === true);
  return { next: e.next(), debt: e.debt() };
});
on('decide', (id: string, ok: boolean) => need().decide(String(id), ok === true));
on('lesson', (id: string) => need().lesson(String(id)));
on('question', (id: string, attempt: number) => need().question(String(id), Math.max(0, Math.trunc(attempt) || 0)));
on('auto', (v: boolean) => need().setAuto(v === true));
on('relink', () => need().checkClaude());
on('library', () => need().connectLibrary());
on('phone', (v: boolean) => need().setPhone(v === true));
on('connect', () => connect());
on('layout', (l: unknown) => need().saveLayout(l));
on('pull', async () => {
  await need().pull();
  await send();
});
on('edit', (id: string) => {
  const e = need(),
    u = e.project.graph.units.get(String(id));
  if (u)
    return shell.openExternal(
      `vscode://file/${encodeURI(join(e.root, u.file).replaceAll('\\', '/').replace(/^\//, ''))}:${u.start.row + 1}`,
    );
});
/** רק לכתובת הזו, ורק טקסט. הכתובת עצמה לא מגיעה מהמסך */
on('ask', (text: unknown) => shell.openExternal(`https://claude.ai/new?q=${encodeURIComponent(String(text).slice(0, 4000))}`));

void app
  .whenReady()
  .then(async () => {
    mkdirSync(app.getPath('userData'), { recursive: true });
    await initParsers(__dirname);
    const ui = join(__dirname, 'ui');
    protocol.handle('btl', (r) => {
      const p = decodeURIComponent(new URL(r.url).pathname).replace(/^\//, '') || 'index.html';
      return /^[\w.-]+$/.test(p) ? net.fetch(pathToFileURL(join(ui, p)).href) : new Response('', { status: 404 });
    });
    session.defaultSession.setPermissionRequestHandler((_, __, ok) => ok(false));
    win = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 720,
      minHeight: 560,
      backgroundColor: '#07090f',
      autoHideMenuBar: true,
      title: 'Between the Lines',
      webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e, u) => {
      if (!u.startsWith('btl://app/')) e.preventDefault();
    });
    win.on(
      'focus',
      () =>
        void engine
          ?.refresh()
          .then(async (ch) => {
            if (ch) await send();
          })
          .catch((e) => log(String(e))),
    );
    await win.loadURL('btl://app/');
  })
  .catch((e) => {
    log(String(e?.stack ?? e));
    dialog.showErrorBox('Between the Lines', String(e?.message ?? e));
    app.quit();
  });
app.on('second-instance', () => {
  if (win?.isMinimized()) win.restore();
  win?.focus();
});
app.on('window-all-closed', () => {
  engine?.stop();
  app.quit();
});
