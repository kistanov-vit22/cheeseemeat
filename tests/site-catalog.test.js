// Скрипт таблицы должен читать каталог сайта и считать цены так же, как сайт (app.js: unitPrice)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const data = read('demo-data.js');
const w = {}; new Function('window', data)(w);
const load = () => new Function('UrlFetchApp', 'Logger', read('SiteCatalog.gs') + ';return {parseSiteData_,siteCatalog_,siteZones_}')(
  { fetch: () => ({ getContentText: () => data }) }, { log() {} });
const app = read('app.js');
const src = n => app.match(new RegExp('^  function ' + n + '\\(.*$', 'm'))[0].replace(/\/\/ .*$/, '');
const site = new Function('var W_SPAN=50;' + ['spanOf', 'pieceOf', 'unitPrice'].map(src).join('\n') + ';return unitPrice')();

test('разбор совпадает с настоящими данными', () => assert.deepStrictEqual(load().parseSiteData_(data), w.DEMO_DATA));
test('цены всех доступных товаров как на сайте', () => {
  const S = load(); let n = 0;
  for (const p of w.DEMO_DATA.catalog.filter(p => p.available && p.price !== null))
    for (const g of p.cut ? (p.weights || [p.wmin || 200, 700]) : [0]) {
      const [r] = S.siteCatalog_([g ? { id: p.id, qty: 1, grams: g } : { id: p.id, qty: 1 }]);
      assert.strictEqual(r.price, site(p, g), p.id + '@' + g); n++;
    }
  assert.ok(n > 100);
});
test('недоступный, неизвестный товар и вес без граммов не проходят', () => {
  const c = w.DEMO_DATA.catalog, off = c.find(p => p.available === false), cut = c.find(p => p.cut && p.available);
  assert.deepStrictEqual(load().siteCatalog_([{ id: 'нет', qty: 1 }, { id: off.id, qty: 1, grams: off.cut ? 200 : undefined }, { id: cut.id, qty: 1 }]), []);
});
for (const zone of w.DEMO_DATA.zones) test('заказ через doPost: сумма, разный вес одного товара, ' + zone.name, () => {
  const rows = [], props = { ALLOW_NO_AUTH: 'true' };
  const ps = { getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } };
  const doPost = new Function('UrlFetchApp', 'Logger', 'LockService', 'PropertiesService', 'SpreadsheetApp', 'Utilities', 'ContentService',
    read('Code.gs') + '\n' + read('SiteCatalog.gs') + ';return doPost')(
    { fetch: () => ({ getContentText: () => data }) }, {}, { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, { getScriptProperties: () => ps },
    { getActiveSpreadsheet: () => ({ getSheetByName: () => ({ appendRow: r => rows.push(r) }) }) }, { getUuid: () => '1234-5678-abcd-ef' },
    { MimeType: {}, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) });
  const c = w.DEMO_DATA.catalog, cut = c.find(p => p.cut && !p.weights && p.available), one = c.find(p => !p.cut && !p.piece && p.available && p.price > 0);
  const sum = site(cut, 500) + site(cut, 800) + one.price * 9;
  const r = doPost({ postData: { contents: JSON.stringify({ action: 'order', mode: 'delivery', zoneId: zone.id, address: '9 Мая, 58', name: 'Тест', phone: '+7 (900) 000-00-00', date: '2026-12-24', slot: 'asap',
    items: [{ id: cut.id, qty: 1, grams: 500 }, { id: cut.id, qty: 1, grams: 800 }, { id: one.id, qty: 9 }] }) } });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(rows[0][12], sum);
  assert.strictEqual(rows[0][9], '9 Мая, 58 (' + zone.name + ')');
  assert.strictEqual(r.order.total, sum + (sum >= zone.freeFrom ? 0 : zone.price));
});

// Кэш: после прогрева заказ не ходит на сайт, а новый товар всё равно находится
const cached = () => {
  const env = { text: data, fetches: 0, store: {} };
  env.run = () => new Function('UrlFetchApp', 'CacheService', read('SiteCatalog.gs') + ';return {siteLoad_,siteCatalog_,siteZones_}')(
    { fetch: () => { env.fetches++; return { getContentText: () => env.text }; } },
    { getScriptCache: () => ({ get: k => env.store[k] || null, put: (k, v) => { assert.ok(Buffer.byteLength(v) < 100000, 'список не помещается в кэш'); env.store[k] = v; } }) });
  return env;
};
test('после прогрева список берётся из кэша и совпадает со свежим', () => {
  const env = cached(), items = () => w.DEMO_DATA.catalog.filter(p => p.available && p.price !== null).map(p => ({ id: p.id, qty: 1, grams: p.cut ? 500 : undefined }));
  const S = env.run(); S.siteLoad_();
  const warm = env.run(), got = warm.siteCatalog_(items());
  assert.strictEqual(env.fetches, 1);
  assert.deepStrictEqual(got, load().siteCatalog_(items()));
  assert.deepStrictEqual(warm.siteZones_(), load().siteZones_());
});
test('товар, появившийся после прогрева, находится', () => {
  const env = cached(), p = w.DEMO_DATA.catalog.find(p => !p.cut && p.available && p.price > 0);
  env.store['site-v1'] = JSON.stringify({ catalog: w.DEMO_DATA.catalog.filter(x => x.id !== p.id), zones: w.DEMO_DATA.zones });
  assert.strictEqual(env.run().siteCatalog_([{ id: p.id, qty: 1 }]).length, 1);
  assert.strictEqual(env.fetches, 1);
});
