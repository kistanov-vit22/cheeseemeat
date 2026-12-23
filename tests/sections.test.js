// Устройство каталога в config.js: каждая категория и каждый товар на месте, без повторов.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const w = {};
['config.js', 'demo-data.js'].forEach(f => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), { window: w }));
const cats = [].concat(...w.APP_CONFIG.sections.map(s => Array.from(s.cats)));
const twice = list => list.filter((x, i) => list.indexOf(x) !== i);
const from = [].concat(...cats.map(c => Array.from(c.from || [])));
const items = [].concat(...cats.map(c => Array.from(c.items || [])));

test('названия подкатегорий не повторяются и без цен', () => {
  const names = cats.map(c => c.name);
  assert.deepEqual(twice(names), []);
  assert.deepEqual(names.filter(n => /₽|\d/.test(n)), []);
});
test('каждая категория каталога попала ровно в один раздел', () => {
  assert.deepEqual(twice(from), []);
  assert.deepEqual(from.slice().sort(), Array.from(w.DEMO_DATA.categories, c => c.name).sort());
});
test('переехавшие товары есть в каталоге и указаны один раз', () => {
  const ids = new Set(w.DEMO_DATA.catalog.filter(p => !p.sameAs).map(p => p.id));
  assert.deepEqual(twice(items), []);
  assert.deepEqual(items.filter(id => !ids.has(id)), []);
});
