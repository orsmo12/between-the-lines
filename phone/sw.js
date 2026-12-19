/* רק הקבצים של האפליקציה. ההסברים וההתקדמות נשמרים בנפרד, ולא עוברים כאן */
const SHELL = 'btl-2';
const FILES = ['./', './app.js', './app.css', './fonts.css', './icon.svg', './manifest.webmanifest'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((k) => Promise.all(k.filter((x) => x !== SHELL).map((x) => caches.delete(x))))
      .then(() => self.clients.claim()),
  ),
);
/* קודם הרשת, כדי שגרסה חדשה תגיע מיד. בלי רשת, מה ששמור */
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          e.waitUntil(caches.open(SHELL).then((c) => c.put(e.request, copy)));
        }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r ?? Response.error())),
  );
});
