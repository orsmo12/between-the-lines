import { contextBridge, ipcRenderer as r } from 'electron';
contextBridge.exposeInMainWorld('btl', {
  load: () => r.invoke('load'),
  pick: () => r.invoke('pick'),
  pull: () => r.invoke('pull'),
  edit: (id: string) => r.invoke('edit', id),
  learn: (id: string, level: number, via: string) => r.invoke('learn', id, level, via),
  lesson: (id: string) => r.invoke('lesson', id),
  auto: (v: boolean) => r.invoke('auto', v),
  library: () => r.invoke('library'),
  connect: () => r.invoke('connect'),
  relink: () => r.invoke('relink'),
  question: (id: string, attempt: number) => r.invoke('question', id, attempt),
  saveLayout: (l: unknown) => r.invoke('layout', l),
  onStatus: (f: (s: unknown) => void) => {
    r.on('status', (_, s) => f(s));
  },
  onUpdate: (f: (d: unknown) => void) => {
    r.on('update', (_, d) => f(d));
  },
});
