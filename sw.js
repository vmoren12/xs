/* Sin conexión: guarda la página al instalarse y cada componente pesado la primera vez que se usa.
   Los archivos del usuario nunca pasan por aquí: no viajan por la red. */
const CACHE = 'prensit-1';
const SHELL = [
  './', 'manifest.webmanifest', 'css/base.css', 'css/app.css',
  'assets/brand/icon.svg', 'assets/fonts/archivo-var.woff2', 'assets/fonts/martian-mono-var.woff2',
  'js/config.js', 'js/core/device.js', 'js/core/engine.js', 'js/core/filetypes.js', 'js/core/images.js',
  'js/core/ocr.js', 'js/core/office.js', 'js/core/pdf-check.js', 'js/core/pdf-extras.js',
  'js/core/pdf-merge.js', 'js/core/pdf-split.js', 'js/core/pdf.js', 'js/core/pdfa.js', 'js/core/refine.js', 'js/core/vendor.js',
  'js/core/zip.js', 'js/examples.js', 'js/i18n.js', 'js/lib/dom.js', 'js/lib/format.js', 'js/locales/en.js',
  'js/locales/es.js', 'js/main.js', 'js/session.js', 'js/settings.js', 'js/theme.js', 'js/ui/about.js', 'js/ui/busy.js', 'js/ui/clear.js', 'js/ui/compare.js', 'js/ui/describe.js',
  'js/ui/dock.js', 'js/ui/download.js', 'js/ui/drop.js', 'js/ui/fine.js', 'js/ui/lang.js', 'js/ui/limits.js', 'js/ui/list.js',
  'js/ui/preview-source.js', 'js/ui/readout.js', 'js/ui/theme.js', 'js/ui/viewer.js', 'js/workers/ocr.worker.js',
];
/* No cambian sin cambiar CACHE: se sirven de la copia guardada. */
const isStatic = url => /\/(vendor|assets)\//.test(url.pathname);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => /^(prensit|plaf)-/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function load(request) {
  const response = await fetch(request);
  if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(c => c.put(request, copy)).catch(() => {}); }
  return response;
}
async function answer(request) {
  if (isStatic(new URL(request.url))) return await caches.match(request) || load(request);
  try { return await load(request); }
  catch (error) {
    const saved = await caches.match(request, { ignoreSearch: true });
    if (saved) return saved;
    throw error;
  }
}
self.addEventListener('fetch', e => {
  const { method, url } = e.request;
  if (method === 'GET' && url.startsWith(self.registration.scope)) e.respondWith(answer(e.request));
});
