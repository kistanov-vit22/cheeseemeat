// Собирает из файлов сайта начальные данные для сервера: node tools/export-seed.js
// Перед переездом запустите ещё раз, если каталог на сайте с тех пор меняли.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'server/shop/seed');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const w = {};
new Function('window', read('config.js'))(w);
const source = read('demo-data.js');
new Function('window', source)(w);
const CFG = w.APP_CONFIG, DATA = w.DEMO_DATA;

// Спрятанные строки «скрыто пока: {…}» переносим скрытыми
const hidden = source.split('\n').map(l => /^\s*\/\/ скрыто пока:\s*(\{.*\}),?\s*$/.exec(l)).filter(Boolean).map(m => new Function('return ' + m[1])());
const catByName = Object.fromEntries(DATA.categories.map(c => [c.name, c]));

const byCat = {}, byId = {}, sections = [];
for (const s of CFG.sections) {
  sections.push({
    title: s.title, tint: s.tint, shelf: s.shelf || '', meat: CFG.meatGroups.includes(s.title), visible: true,
    cats: s.cats.map(c => {
      (c.from || []).forEach(f => { byCat[f] = c.name; });
      (c.items || []).forEach(id => { byId[id] = c.name; });
      return { name: c.name, image: c.photo || (catByName[(c.from || [])[0]] || {}).image || '', tileProduct: CFG.tileProducts[c.name] || '', visible: true };
    })
  });
}
for (const c of hidden.filter(x => !x.id)) {
  let s = sections.find(x => x.title === c.group);
  if (!s) sections.push(s = { title: c.group, tint: '#f3efe8', shelf: '', meat: false, visible: false, cats: [] });
  s.cats.push({ name: c.name, image: c.image, tileProduct: '', visible: false });
}
const known = new Set(sections.flatMap(s => s.cats.map(c => c.name)));

const product = visible => p => {
  const old = (p.categories || [])[0] || p.category, category = byId[p.id] || byCat[old] || old;
  if (!known.has(category)) throw new Error('Нет категории: ' + category);
  if (p.image && !fs.existsSync(path.join(root, decodeURIComponent(p.image)))) throw new Error('Нет фото: ' + p.image);
  const nums = a => (a || []).map(Number).sort((x, y) => x - y), piece = p.cut ? [] : nums(p.piece);
  return {
    code: p.id, name: p.name, category, description: p.description || '', image: p.image ? decodeURIComponent(p.image) : '',
    available: p.available !== false, visible, price: p.price || null, old_price: p.oldPrice || null, badge: p.badge || '',
    sale: p.cut ? 'weight' : piece.length ? 'piece' : 'unit', weight: /^[xх]+$/i.test(p.weight || '') ? '' : p.weight || '',
    weights: nums(p.weights), min: p.wmin || null, max: p.wmax || null, step: p.wstep || null, span: p.span || null,
    piece: piece.length ? [piece[0], piece[piece.length - 1]] : [], meat: p.meat || [], search: old === category ? '' : old, same_as: p.sameAs || ''
  };
};
const products = DATA.catalog.map(product(true)).concat(hidden.filter(x => x.id).map(product(false)));

fs.writeFileSync(path.join(out, 'catalog.json'), JSON.stringify({
  sections, products, zones: DATA.zones, pickup: DATA.pickup, banners: CFG.banners, collections: CFG.collections,
  settings: {
    shop_name: CFG.shopName, tagline: CFG.tagline, contacts_text: CFG.contactsText, phone: CFG.supportPhone,
    notice_title: CFG.notice.title, notice_items: CFG.notice.items.join('\n'),
    evening_only: CFG.eveningOnly, evening_until: CFG.eveningUntil, evening_text: CFG.eveningText, days_ahead: CFG.daysAhead,
    open_hour: CFG.openHour, close_hour: CFG.closeHour
  }
}, null, 1) + '\n');

// Образец цен: считает код самого сайта, с ним сверяются тесты сервера
const app = read('app.js'), src = n => app.match(new RegExp('^  function ' + n + '\\(.*$', 'm'))[0].replace(/\/\/ .*$/, '');
const site = new Function('CFG', 'U', 'state', 'var W_SPAN=50;' + ['spanOf', 'weightLabel', 'pieceOf', 'pieceGrams', 'byWeight', 'per100', 'fmt100', 'fmt', 'priceText', 'unitPrice'].map(n =>
  n === 'fmt' ? "function fmt(n){return Math.round(n).toLocaleString('ru-RU').replace(/\\s/g,'\\u00a0')+'\\u00a0'+CFG.currency}" : src(n)).join('\n') + ';return {unitPrice,weightLabel,priceText}')(CFG);
const prices = [];
for (const p of DATA.catalog.filter(p => p.price)) {
  for (const g of p.cut ? (p.weights || [0, 1, 5, 20].map(n => (p.wmin || 200) + n * (p.wstep || 100)).filter(g => g <= (p.wmax || 3000))) : [0]) {
    prices.push([p.id, g, site.unitPrice(p, g), site.priceText(p), g ? site.weightLabel(g, p) : '']);
  }
}
fs.writeFileSync(path.join(out, 'prices.json'), JSON.stringify(prices) + '\n');
console.log('товаров', products.length, 'разделов', sections.length, 'образцов цен', prices.length);
