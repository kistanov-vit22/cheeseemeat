/**
 * Товары, цены и зоны доставки для проверки заказа берутся из файла сайта demo-data.js,
 * а не с листа Catalog. Установка описана в README.md, шаг «Приём заказов».
 */
var SITE_DATA_URL = 'https://kistanov-vit22.github.io/cheeseemeat/demo-data.js';

// Читает объект из текста файла. Код из файла не выполняется, только разбираются данные.
function parseSiteData_(text) {
  var i = text.indexOf('{', text.indexOf('window.DEMO_DATA'));
  if (i < 0) throw new Error('Не найдены данные сайта');
  function fail() { throw new Error('Ошибка в файле сайта, позиция ' + i); }
  function skip() {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text.substr(i, 2) === '//') { while (i < text.length && text[i] !== '\n') i++; }
      else if (text.substr(i, 2) === '/*') { var e = text.indexOf('*/', i); if (e < 0) fail(); i = e + 2; }
      else return;
    }
  }
  function str() {
    var q = text[i++], out = '';
    while (text[i] !== q) {
      if (i >= text.length) fail();
      if (text[i] === '\\') {
        var c = text[++i];
        if (c === 'u') { out += String.fromCharCode(parseInt(text.substr(i + 1, 4), 16)); i += 4; }
        else out += c === 'n' ? '\n' : c === 't' ? '\t' : c;
        i++;
      } else out += text[i++];
    }
    i++;
    return out;
  }
  function word() {
    var m = /^[\w$.+-]+/.exec(text.substr(i, 60));
    if (!m) fail();
    i += m[0].length;
    return m[0];
  }
  function isQuote(c) { return c === "'" || c === '"'; }
  function value() {
    skip();
    var c = text[i], out;
    if (isQuote(c)) return str();
    if (c === '[') {
      out = []; i++;
      for (;;) { skip(); if (text[i] === ']') { i++; return out; } out.push(value()); skip(); if (text[i] === ',') i++; else if (text[i] !== ']') fail(); }
    }
    if (c === '{') {
      out = {}; i++;
      for (;;) {
        skip(); if (text[i] === '}') { i++; return out; }
        var k = isQuote(text[i]) ? str() : word();
        skip(); if (text[i++] !== ':') fail();
        out[k] = value();
        skip(); if (text[i] === ',') i++; else if (text[i] !== '}') fail();
      }
    }
    var w = word();
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    if (isNaN(Number(w))) fail();
    return Number(w);
  }
  return value();
}

var siteData_ = null;
function siteFile_() {
  if (!siteData_) siteData_ = parseSiteData_(UrlFetchApp.fetch(SITE_DATA_URL).getContentText('UTF-8'));
  return siteData_;
}

// Цена одной позиции: те же правила, что в app.js (unitPrice)
function sitePrice_(p, grams) {
  var price = Number(p.price) || 0, nums = function (a) { return a.map(Number).filter(Boolean).sort(function (x, y) { return x - y; }); };
  if (p.cut) return Math.round(price * (p.weights ? grams : grams + (Number(p.span) || 50) / 2) / 1000);
  if (p.piece && p.piece.length) { var a = nums(p.piece); return Math.round(price * (a[0] + a[a.length - 1]) / 2000); }
  return price;
}

// Список для проверки заказа: у каждой строки уже посчитана цена за выбранный вес
function siteCatalog_(items) {
  var byId = {};
  siteFile_().catalog.forEach(function (p) { if (!byId[p.id]) byId[p.id] = p; });
  var out = [];
  (items || []).forEach(function (it) {
    var p = byId[String(it.id)], grams = Math.floor(Number(it.grams)) || 0;
    if (!p || p.price === null || p.available === false || !!p.cut !== grams > 0 || grams < 0) return;
    var name = p.name;
    if (p.cut) {
      name += ', ' + (p.weights ? grams : grams + '–' + (grams + (Number(p.span) || 50))) + ' г';
      it.id = p.id + '@' + grams; // один товар с разным весом считаем отдельными строками
    }
    out.push({ id: String(it.id), name: name, price: sitePrice_(p, grams), available: true });
  });
  return out;
}

function siteZones_() {
  return siteFile_().zones.filter(function (z) { return z.active !== false; });
}

// Проверка после установки: выберите siteTest и нажмите «Выполнить», в журнале будет число товаров
function siteTest() {
  var d = siteFile_();
  Logger.log('Товаров на сайте: ' + d.catalog.length + ', зон доставки: ' + d.zones.length);
}
