import { contextBridge, ipcRenderer as r } from 'electron';
contextBridge.exposeInMainWorld('btl', {
  load: () => r.invoke('load'),
  pick: () => r.invoke('pick'),
  projects: () => r.invoke('projects'),
  swap: (name: string) => r.invoke('swap', name),
  pull: () => r.invoke('pull'),
  edit: (id: string) => r.invoke('edit', id),
  answer: (id: string, kind: string, ok: boolean) => r.invoke('answer', id, kind, ok),
  review: (id: string) => r.invoke('review', id),
  waive: (id: string, v: boolean) => r.invoke('waive', id, v),
  decide: (id: string, ok: boolean) => r.invoke('decide', id, ok),
  lesson: (id: string) => r.invoke('lesson', id),
  auto: (v: boolean) => r.invoke('auto', v),
  library: () => r.invoke('library'),
  phone: (v: boolean) => r.invoke('phone', v),
  ask: (text: string) => r.invoke('ask', text),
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
