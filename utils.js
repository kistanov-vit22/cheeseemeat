/* Чистые функции без интерфейса: телефон, адрес, поиск, вид мяса. Проверяются тестами: node --test tests/*.test.js */
(function (root) {
  'use strict';

  // ---------- телефон ----------
  // Российский номер приводим к виду +7 (900) 000-00-00. Понимаем ввод с 8, 7, +7 и сразу с 9.
  // Номер другой страны (начинается с + и не с 7) не форматируем, чтобы не испортить.
  function formatPhone(raw, deleting) {
    var s = String(raw == null ? '' : raw).trim(), d = s.replace(/\D/g, '');
    if (s.charAt(0) === '+' && d.charAt(0) !== '7') return '+' + d.slice(0, 15);
    if (!d) return '';
    var n = /^[78]/.test(d) ? d.slice(1) : d;
    if (n.length > 10 && /^[78]/.test(n)) n = n.slice(1); // после +7 ещё раз набрали 8 или 7
    n = n.slice(0, 10);
    if (!n) return deleting ? '' : '+7 (';
    var out = '+7 (' + n.slice(0, 3);
    if (n.length > 3) out += ') ' + n.slice(3, 6);
    if (n.length > 6) out += '-' + n.slice(6, 8);
    if (n.length > 8) out += '-' + n.slice(8, 10);
    return out;
  }
  function isPhone(v) {
    var s = String(v || '').trim(), d = s.replace(/\D/g, '');
    if (s.charAt(0) === '+' && d.charAt(0) !== '7') return d.length >= 10 && d.length <= 15;
    return /^7[3489]\d{9}$/.test(d);
  }

  // ---------- адрес ----------
  // Нужны название улицы и номер дома после него: «9 Мая, 58» подходит, «9 Мая» и «Лвтволвтв» нет.
  function isStreet(v) { return /[a-zа-яё]{3}.*\d/i.test(String(v || '')); }

  // ---------- поиск ----------
  var ENDING = /(иями|ями|ами|ого|его|ому|ему|ыми|ими|ые|ие|ый|ий|ой|ая|яя|ое|ее|ую|юю|ых|их|ов|ев|ей|ах|ях|ам|ям|ом|ем|ы|и|а|я|о|е|у|ю|ь)$/;
  // слова, у которых общее правило даёт чужую основу: «сало» находило бы салями и салат
  var SALO = /^сал(о|а|у|ом|е)$/, SGUSH = /^сгущ/, GRECH = /^греч(ь?к|н)/;
  function stem(w) {
    if (SALO.test(w)) return 'сало';
    if (w === 'салями') return w;
    if (/^сир(а|ы|у|ом)?$/.test(w)) return 'сыр';
    if (SGUSH.test(w)) return 'сгущ'; // сгущёнка и сгущённое молоко
    if (GRECH.test(w)) return 'греч'; // гречка и гречневая крупа
    if (w.length < 4) return w;
    var s = w.replace(ENDING, '');
    return s.length >= 3 ? s : w;
  }
  function words(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/).filter(Boolean);
  }
  // 0 — не подходит; чем больше, тем точнее совпадение. Нужны все слова запроса.
  function score(query, text) {
    var ws = words(text), total = 0, qs = words(query);
    for (var i = 0; i < qs.length; i++) {
      var q = stem(qs[i]), best = 0;
      for (var j = 0; j < ws.length && best < 2; j++) {
        if (stem(ws[j]) === q) best = 2;
        else if (ws[j].indexOf(q) === 0) best = 1;
      }
      if (!best) return 0;
      total += best;
    }
    return total;
  }

  // Порядок выдачи по названию: выше товары, у которых запрос стоит первым словом («Сыр …» раньше «Котлеты с сыром»).
  function rank(query, name) {
    var s = score(query, name);
    return s && score(words(query)[0], words(name)[0]) === 2 ? s + 5 : s;
  }

  // ---------- опечатки ----------
  // Буквы, которые путают на слух, считаем за пол-ошибки, пропущенный мягкий знак и сдвоенную букву тоже.
  var ALIKE = ['оа', 'ео', 'еиэя', 'ыи', 'ую', 'бп', 'дт', 'гк', 'зс', 'вф', 'жш', 'шщ', 'чщ', 'цсз'];
  function swapCost(a, b) {
    if (a === b) return 0;
    return ALIKE.some(function (g) { return g.indexOf(a) >= 0 && g.indexOf(b) >= 0; }) ? 0.5 : 1;
  }
  function skipCost(s, i) { return /[ьъ]/.test(s.charAt(i)) || s.charAt(i) === s.charAt(i - 1) ? 0.5 : 1; }
  function distance(a, b) {
    var d = [[0]], i, j;
    for (i = 1; i <= a.length; i++) d[i] = [d[i - 1][0] + skipCost(a, i - 1)];
    for (j = 1; j <= b.length; j++) d[0][j] = d[0][j - 1] + skipCost(b, j - 1);
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      var v = Math.min(d[i - 1][j - 1] + swapCost(a.charAt(i - 1), b.charAt(j - 1)), d[i - 1][j] + skipCost(a, i - 1), d[i][j - 1] + skipCost(b, j - 1));
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) v = Math.min(v, d[i - 2][j - 2] + 0.5); // переставили соседние буквы
      d[i][j] = v;
    }
    return d[a.length][b.length];
  }
  function allowed(len) { return len < 3 ? 0 : len < 5 ? 0.5 : len < 6 ? 1 : len < 8 ? 1.5 : 2; }
  // Исправляет слова запроса, которых нет в каталоге. text — все слова каталога, names — слова, на которые можно исправлять.
  // Возвращает исправленный запрос или пустую строку, если исправлять нечего или похожего слова нет.
  function correct(query, text, names) {
    var count = {}, changed = false, known = words(text);
    words(names).forEach(function (w) { if (w.length > 2 && !/\d/.test(w)) count[w] = (count[w] || 0) + 1; });
    var out = words(query).map(function (w) {
      var q = stem(w), best = null;
      if (known.some(function (k) { return stem(k) === q || k.indexOf(q) === 0; })) return w;
      Object.keys(count).forEach(function (k) {
        var s = stem(k), dist = distance(q, s);
        if (s.length > q.length + 1 && q.length > 4 && distance(q, s.slice(0, q.length)) <= 0.5) dist = Math.min(dist, 0.75); // слово ещё не дописали
        if (dist > allowed(q.length)) return;
        var form = distance(w, k); // из форм одного слова берём самую похожую: «калбаса» — «колбаса», а не «колбасы»
        if (!best || dist < best.d || (dist === best.d && (form < best.f || (form === best.f && count[k] > count[best.k])))) best = { k: k, d: dist, f: form };
      });
      if (!best) return null;
      changed = true;
      return best.k;
    });
    return changed && out.indexOf(null) < 0 ? out.join(' ') : '';
  }

  // ---------- вид мяса ----------
  // Берём только то, что прямо написано в названии или описании товара.
  var MEAT = [
    { id: 'pork', title: 'Свинина', emoji: '🐖', re: /(^|[^а-я])свин/ },
    { id: 'beef', title: 'Говядина', emoji: '🐄', re: /(^|[^а-я])(говя|гов\.|телят|телеч|телячь)/ },
    { id: 'lamb', title: 'Баранина', emoji: '🐑', re: /(^|[^а-я])(баран|ягнят)/ },
    { id: 'horse', title: 'Конина', emoji: '🐎', re: /(^|[^а-я])конин/ },
    { id: 'poultry', title: 'Птица', emoji: '🐔', re: /(^|[^а-я])(кури[нц]|куроч|цыпл|индей|утин|утк)/ }
  ];
  function detectMeat(text) {
    var t = String(text || '').toLowerCase().replace(/ё/g, 'е');
    return MEAT.filter(function (m) { return m.re.test(t); }).map(function (m) { return m.id; });
  }

  var api = { formatPhone: formatPhone, isPhone: isPhone, isStreet: isStreet, score: score, rank: rank, correct: correct, words: words, MEAT: MEAT, detectMeat: detectMeat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ShopUtils = api;
})(typeof window !== 'undefined' ? window : globalThis);
