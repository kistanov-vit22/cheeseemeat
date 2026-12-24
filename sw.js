// Сервисный воркер: статика открывается без сети, данные из таблицы всегда берутся свежими.
// При изменении файлов сайта поднимите номер версии, чтобы клиенты получили обновление.
var VERSION = 'v185-adzhika-shokolad';
var CACHE = 'cheese-' + VERSION;
var FILES = ['./', 'index.html', 'styles.css?v=4', 'tiles.css?v=10', 'polish.css?v=2', 'nav.css?v=4', 'fresh.css?v=4', 'fonts/onest-cyr.woff2', 'fonts/onest-lat.woff2', 'fonts/onest-rub.woff2', 'config.js?v=17', 'demo-data.js?v=176', 'utils.js?v=3', 'app.js?v=33', 'checkout.js?v=14', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE && k.indexOf('cheese-') === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // API и чужие домены не трогаем
  // сначала сеть (чтобы правки доходили сразу), при отсутствии сети — кэш
  e.respondWith(fetch(req).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req).then(function (m) { return m || caches.match('index.html'); });
  }));
});
