/* Каталог, поиск, корзина. Оформление заказа — в checkout.js */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG;
  var U = window.ShopUtils;
  var WA = window.WebApp || null; // есть только внутри MAX

  // ---------- утилиты ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) {
    return Math.round(n).toLocaleString('ru-RU').replace(/\s/g, '\u00a0') + '\u00a0' + CFG.currency; // неразрывные пробелы: «600 ₽» не рвётся
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function store(key, val) {
    try {
      if (val === undefined) { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
  }
  function haptic(kind) {
    try {
      if (!WA || !WA.HapticFeedback) return;
      if (kind === 'select') WA.HapticFeedback.selectionChanged().catch(function () {});
      else if (kind === 'success' || kind === 'error' || kind === 'warning') WA.HapticFeedback.notificationOccurred(kind).catch(function () {});
      else WA.HapticFeedback.impactOccurred(kind || 'light').catch(function () {});
    } catch (e) {}
  }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-on'); }, 2200);
  }

  // иконки (линейные, берут цвет текста)
  var ICON_PATHS = {
    pin: '<path d="M12 21s-6-5.6-6-10.2A6 6 0 0 1 18 10.8C18 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    close: '<path d="M7 7l10 10M17 7L7 17"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.2-4.2"/>',
    menu: '<path d="M5 8h14M5 12h14M5 16h14"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    cart: '<path d="M3 4h2.2l2 11h10.2l1.9-8H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>',
    orders: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-3-1.8L12 20l-3-1.8L6 20V5a1 1 0 0 1 1-1z"/><path d="M9 9h6M9 13h6"/>'
  };
  function icon(name, size) {
    size = size || 22;
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON_PATHS[name] + '</svg>';
  }

  // ---------- состояние ----------
  var state = {
    data: { catalog: [], categories: [], zones: [], pickup: [], settings: {} },
    cart: store('cart') || {},     // { productId: qty }
    query: '',
    group: 0,
    meat: '',                      // выбранный вид мяса в открытом списке
  };
  var openCat = null;      // название открытой категории

  function product(id) {
    for (var i = 0; i < state.data.catalog.length; i++) if (state.data.catalog[i].id === id) return state.data.catalog[i];
    return null;
  }
  // Весовой нарезной товар (cut): цена за 1 кг, покупатель выбирает диапазон веса.
  // Ключ в корзине — 'id@граммы' (нижняя граница диапазона), у штучных товаров — просто id.
  var W_MIN = 200, W_MAX = 3000, W_STEP = 100, W_SPAN = 50;
  function keyId(key) { return String(key).split('@')[0]; }
  function keyGrams(key) { return Number(String(key).split('@')[1]) || 0; }
  // Ширина диапазона: по умолчанию 50 г (сыры), у товара можно задать span (пельмени — 100 г).
  function spanOf(p) { return (p && p.span) || W_SPAN; }
  function weightLabel(g, p) { if (p && p.weights) return (g >= 500 && g % 500 === 0) ? String(g / 1000).replace('.', ',') + ' кг' : g + ' г'; return g + '–' + (g + spanOf(p)) + ' г'; }
  function cutNote(p) { if (p.weights) return p.weights.length > 4 && p.weights.every(function (w) { return w % 500 === 0; }) ? 'Развесной: от ' + String(p.weights[0] / 1000).replace('.', ',') + ' до ' + String(p.weights[p.weights.length - 1] / 1000).replace('.', ',') + ' кг, шаг 0,5 кг' : 'Развесной: ' + p.weights.join(' / ') + ' г'; return /сыр/i.test(p.category) ? 'Нарезка от ' + (p.wmin || 200) + ' г' : 'Развесные, от ' + (p.wmin || 200) + ' г'; }
  // Штучный товар с ценой за кг и примерным весом штуки (piece: [от, до] в граммах): цену показываем вилкой, в корзине считаем по середине.
  function pieceOf(p) { return p && !p.cut && p.piece && p.piece.length ? p.piece : null; }
  function pieceGrams(p) { var a = pieceOf(p), lo = a[0], hi = a[a.length - 1]; return lo === hi ? lo + ' г' : lo + '–' + hi + ' г'; }
  function pieceRange(p) { var a = pieceOf(p), lo = a[0], hi = a[a.length - 1], pl = Math.round(p.price * lo / 1000); return lo === hi ? '≈ ' + fmt(pl) : '≈ ' + pl.toLocaleString('ru-RU') + '–' + fmt(p.price * hi / 1000); }
  // Цену товаров на развес показываем за 100 г. Там, где меньше 500 г не продаём (пельмени, котлеты), оставляем за кг.
  function byWeight(p) { return !!(p.cut || pieceOf(p)); }
  function per100(p) { return byWeight(p) && !(p.weights && p.weights[0] >= 500); }
  function fmt100(n) { return (Math.round(n) / 10).toLocaleString('ru-RU').replace(/\s/g, '\u00a0') + '\u00a0' + CFG.currency; }
  function priceText(p) { return per100(p) ? fmt100(p.price) + ' / 100 г' : fmt(p.price) + (byWeight(p) ? ' / кг' : ''); }
  function priceHTML(p) {
    if (p.pricePending || !p.price) return '<span class="price">Цена уточняется</span>';
    var old = p.oldPrice > p.price ? ' <s class="old">' + (per100(p) ? fmt100(p.oldPrice) : fmt(p.oldPrice)) + '</s>' : '';
    return '<span class="price">' + priceText(p) + old + '</span>' + (per100(p) ? '<small class="perkg">' + fmt(p.price) + ' / кг</small>' : '');
  }
  function metaText(p) { return p.cut ? cutNote(p) : pieceOf(p) ? '1 ' + pieceUnit(p) + ' ≈ ' + pieceGrams(p) : esc(p.weight); }
  function pieceUnit(p) { return /сосиск/i.test(p.category || '') ? 'уп.' : 'шт'; }
  // если про цену за кг уже сказано в описании, второй раз не пишем
  function pieceNote(p) { return pieceOf(p) && !/Цена (указана )?за 1 кг/.test(p.description) ? '<p class="muted" style="margin-top:8px">Цена за 1 кг — ' + fmt(p.price) + '. Вес ' + (pieceUnit(p) === 'уп.' ? 'упаковки' : 'штуки') + ' ≈ ' + pieceGrams(p) + ', он может отличаться, поэтому точную стоимость уточним при взвешивании.</p>' : ''; }
  function unitPrice(p, g) { if (pieceOf(p)) return Math.round(p.price * (p.piece[0] + p.piece[p.piece.length - 1]) / 2000); if (p.cut && p.weights) return Math.round(p.price * g / 1000); return p.cut ? Math.round(p.price * (g + spanOf(p) / 2) / 1000) : p.price; } // по середине диапазона
  function validKey(key) { var p = product(keyId(key)); return !!(p && p.available && !!p.cut === !!keyGrams(key)); }
  function gramsInCart(id) {
    var keys = Object.keys(state.cart);
    for (var i = 0; i < keys.length; i++) if (keyId(keys[i]) === id) return keyGrams(keys[i]);
    return 0;
  }
  // g = 0 — убрать из корзины; строка остаётся на своём месте в списке
  function setWeight(id, g) {
    var pm = product(id); g = g < ((pm && pm.wmin) || W_MIN) ? 0 : Math.min(g, maxW(id));
    var pw = product(id);
    if (g && pw && pw.weights && pw.weights.length) { var wl = pw.weights, gg = wl[wl.length - 1]; for (var wi = 0; wi < wl.length; wi++) { if (wl[wi] >= g) { gg = wl[wi]; break; } } g = gg; }
    var next = {}, placed = false;
    Object.keys(state.cart).forEach(function (k) {
      if (keyId(k) !== id) next[k] = state.cart[k];
      else if (g && !placed) { next[id + '@' + g] = 1; placed = true; }
    });
    if (g && !placed) next[id + '@' + g] = 1;
    state.cart = next;
    saveCart();
    renderQtyUI(id);
    renderTabbar();
  }
  function maxW(id) { var p = product(id); return p && p.weights && p.weights.length ? p.weights[p.weights.length - 1] : (p && p.wmax) || W_MAX; }
  function stepW(id, g, dir) {
    var p = product(id);
    if (p && p.weights && p.weights.length) {
      var wl = p.weights, i;
      if (dir > 0) { for (i = 0; i < wl.length; i++) if (wl[i] > g) return wl[i]; return wl[wl.length - 1]; }
      for (i = wl.length - 1; i >= 0; i--) if (wl[i] < g) return wl[i];
      return 0;
    }
    var st = (p && p.wstep) || W_STEP, mn = (p && p.wmin) || W_MIN; return dir > 0 ? (g ? g + st : mn) : g - st;
  }
  function weightStepper(id, g) {
    return '<div class="stepper stepper--w"><button data-action="w-dec" data-id="' + esc(id) + '" aria-label="Меньше">−</button><span>' + weightLabel(g, product(id)) + '</span><button data-action="w-inc" data-id="' + esc(id) + '" aria-label="Больше"' + (g >= maxW(id) ? ' disabled' : '') + '>+</button></div>';
  }

  function cartLines() {
    var lines = [];
    Object.keys(state.cart).forEach(function (key) {
      var q = state.cart[key];
      if (!validKey(key) || !(q > 0)) return;
      var p = product(keyId(key)), g = keyGrams(key), price = unitPrice(p, g);
      lines.push({ p: p, key: key, grams: g, weight: g ? weightLabel(g, p) : (pieceOf(p) ? '≈ ' + pieceGrams(p) : ''), piece: !!pieceOf(p), price: price, qty: q, sum: price * q });
    });
    return lines;
  }
  function cartTotal() { return cartLines().reduce(function (s, l) { return s + l.sum; }, 0); }
  function approx() { return cartLines().some(function (l) { return l.grams || l.piece; }) ? '≈ ' : ''; }
  function cartCount() { return cartLines().reduce(function (s, l) { return s + l.qty; }, 0); }
  function saveCart() { store('cart', state.cart); }
  function setQty(id, qty) {
    if (qty <= 0) delete state.cart[id]; else state.cart[id] = Math.min(qty, 99);
    saveCart();
    renderQtyUI(keyId(id));
    renderTabbar();
  }
  function clearCart() { state.cart = {}; saveCart(); renderTabbar(); repaintOpen(); }

  // ---------- загрузка данных ----------
  function normalize(d) {
    d = d || {};
    var rows = [];
    (d.catalog || []).forEach(function (r) {
      if (r && Array.isArray(r.categories) && r.categories.length) r.categories.forEach(function (c) { var x = {}; for (var k in r) x[k] = r[k]; x.category = c; rows.push(x); });
      else rows.push(r);
    });
    var catalog = rows.map(function (r) {
      return {
        id: String(r.id), category: String(r.category || 'Другое'), name: String(r.name || ''),
        description: String(r.description || ''), pricePending: r.price === null, price: Number(r.price) || 0, weight: /^[xх]+$/i.test(String(r.weight || '').trim()) ? '' : String(r.weight || ''), // «XXXXX»: вес ещё не известен
        emoji: String(r.emoji || '🍽️'), image: String(r.image || ''),
        badge: String(r.badge || ''), oldPrice: Number(r.oldPrice) || 0,
        cut: r.cut === true || String(r.cut).toLowerCase() === 'true', span: Number(r.span) || 0, wmin: Number(r.wmin) || 0, wstep: Number(r.wstep) || 0, wmax: Number(r.wmax) || 0,
        piece: Array.isArray(r.piece) ? r.piece.map(Number).filter(Boolean).sort(function (a, b) { return a - b; }) : null,
        weights: Array.isArray(r.weights) ? r.weights.map(Number).filter(Boolean).sort(function (a, b) { return a - b; }) : null,
        meat: Array.isArray(r.meat) ? r.meat.map(String) : null,
        available: r.price !== null && !(r.available === false || String(r.available).toLowerCase() === 'false' || String(r.available) === '0' || String(r.available).toLowerCase() === 'нет'),
      };
    }).filter(function (p) { return p.id && p.name; });
    var cats = (d.categories || []).map(function (c) {
      return { group: String(c.group || 'Каталог'), name: String(c.name || ''), emoji: String(c.emoji || '🍽️'), image: String(c.image || '') };
    }).filter(function (c) { return c.name; });
    // категории, которых нет в списке, но которые есть у товаров, добавляем сами
    var known = {};
    cats.forEach(function (c) { known[c.name] = true; });
    catalog.forEach(function (p) {
      if (!known[p.category]) { known[p.category] = true; cats.push({ group: 'Каталог', name: p.category, emoji: p.emoji, image: '' }); }
    });
    // пустые категории не показываем
    var used = {};
    catalog.forEach(function (p) { used[p.category] = true; });
    if (!CFG.showEmptyCategories) cats = cats.filter(function (c) { return used[c.name]; });
    return { catalog: catalog, categories: cats, zones: d.zones || [], pickup: d.pickup || [], settings: d.settings || {} };
  }

  // ---------- полоска загрузки: быстро до 70%, дальше медленно, после ответа добивает до 100% ----------
  var Progress = (function () {
    var bar = document.getElementById('topbar'), n = 0, v = 0, tick = null, hideT = null;
    function set(x, ms) { if (!bar) return; bar.style.transition = 'transform ' + ms + 'ms cubic-bezier(.2,.8,.2,1), opacity .25s ease'; bar.style.transform = 'scaleX(' + x + ')'; v = x; }
    function start() {
      if (!bar) return;
      n++; if (n > 1) return;
      clearTimeout(hideT); clearInterval(tick);
      bar.style.transition = 'none'; bar.style.opacity = '1'; bar.style.transform = 'scaleX(0)'; void bar.offsetWidth;
      set(0.7, 300);
      tick = setInterval(function () { set(v + (0.95 - v) * 0.06, 600); }, 600);
    }
    function done() {
      if (!bar || n === 0) return;
      n--; if (n > 0) return;
      clearInterval(tick);
      set(1, 200);
      hideT = setTimeout(function () { bar.style.opacity = '0'; }, 220);
    }
    return { start: start, done: done };
  })();

  function loadData() {
    if (!CFG.API_URL) return Promise.resolve(normalize(window.DEMO_DATA));
    return fetch(CFG.API_URL + '?action=bootstrap', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.error) throw new Error(d.error);
        store('bootstrap', d);
        return normalize(d);
      })
      .catch(function (e) {
        var cached = store('bootstrap');
        if (cached) { toast('Нет связи, показываем сохранённый каталог'); return normalize(cached); }
        throw e;
      });
  }

  function load() {
    Progress.start();
    return loadData().then(function (d) { Progress.done(); return d; }, function (e) { Progress.done(); throw e; });
  }

  // ---------- рендер ----------
  function groups() {
    var list = [];
    state.data.categories.forEach(function (c) { if (list.indexOf(c.group) < 0) list.push(c.group); });
    return list;
  }

  function qtyControl(p) {
    if (p.pricePending) return '';
    if (!p.available) return '<span class="muted">Нет в наличии</span>';
    if (p.cut) {
      var g = gramsInCart(p.id);
      return g ? weightStepper(p.id, g) : '<button class="btn btn--sm" data-action="w-inc" data-id="' + esc(p.id) + '">В корзину</button>';
    }
    var q = state.cart[p.id] || 0;
    if (!q) return '<button class="btn btn--sm" data-action="add" data-id="' + esc(p.id) + '">В корзину</button>';
    return '<div class="stepper"><button data-action="dec" data-id="' + esc(p.id) + '" aria-label="Меньше">−</button><span>' + q + '</span><button data-action="inc" data-id="' + esc(p.id) + '" aria-label="Больше">+</button></div>';
  }

  // заглушка без фото: аккуратный значок вместо эмодзи
  var PH = '<svg class="ph" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 46V35L44 17l12 14v15z"/><path d="M8 35h36l12-4"/><circle cx="20" cy="41" r="2.2"/><circle cx="34" cy="42" r="1.8"/><circle cx="46" cy="40" r="2"/></svg>';
  function catImage(name) {
    var cs = state.data.categories;
    for (var i = 0; i < cs.length; i++) if (cs[i].name === name) return cs[i].image || '';
    return '';
  }
  function catCount(name) {
    var n = 0, cs = state.data.catalog;
    for (var i = 0; i < cs.length; i++) if (cs[i].category === name) n++;
    return n;
  }
  // у товара без своего фото показываем фото его категории, у категории без фото — заглушку
  function mediaHTML(image, emoji, fallback) {
    var src = image || fallback || '';
    return src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" data-ph="1">' : PH;
  }
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && t.dataset.ph && t.parentNode) t.parentNode.innerHTML = PH;
  }, true);

  function cardHTML(p) {
    return '<article class="card' + (p.available ? '' : ' is-off') + '" data-pid="' + esc(p.id) + '">' +
      '<div class="card__img" data-action="open-product" data-id="' + esc(p.id) + '">' + mediaHTML(p.image, p.emoji, catImage(p.category)) + (p.badge ? '<span class="pbadge">' + esc(p.badge) + '</span>' : '') + '</div>' +
      '<div class="card__body">' +
        '<div class="card__name" data-action="open-product" data-id="' + esc(p.id) + '">' + esc(p.name) + '</div>' +
        '<div class="card__meta">' + metaText(p) + '</div>' +
        '<div class="card__foot"><span class="prices">' + priceHTML(p) + '</span><span class="qty" data-qty="' + esc(p.id) + '">' + qtyControl(p) + '</span></div>' +
      '</div></article>';
  }

  function tileHTML(c) {
    var soon = !catCount(c.name);
    return '<button class="card tile' + (soon ? ' tile--soon' : '') + '" data-action="open-cat" data-cat="' + esc(c.name) + '">' +
      '<span class="card__img">' + mediaHTML(c.image, c.emoji) + '</span>' +
      '<span class="card__body"><span class="card__name">' + esc(c.name) + '</span>' + (soon ? '<span class="soon">Скоро</span>' : '') + '</span></button>';
  }

  // ---------- вид мяса ----------
  // Поле meat у товара важнее; если его нет, читаем название и описание. Молочку, бакалею и т. п. не трогаем.
  function groupOf(cat) {
    var cs = state.data.categories;
    for (var i = 0; i < cs.length; i++) if (cs[i].name === cat) return cs[i].group;
    return '';
  }
  function meatOf(p) {
    if (p.meat) return p.meat;
    if ((CFG.meatGroups || []).indexOf(groupOf(p.category)) < 0) return [];
    return U.detectMeat(p.name + ' ' + p.description);
  }
  // Список товаров с фильтром. Фильтр появляется, когда в списке есть хотя бы два вида мяса.
  function listHTML(items) {
    var count = {}, unknown = 0;
    items.forEach(function (p) { var m = meatOf(p); if (!m.length) unknown++; m.forEach(function (id) { count[id] = (count[id] || 0) + 1; }); });
    var kinds = U.MEAT.filter(function (m) { return count[m.id]; }), bar = '', note = '';
    if (!count[state.meat]) state.meat = '';
    if (kinds.length > 1) {
      bar = '<div class="filters" role="group" aria-label="Вид мяса">' + [{ id: '', title: 'Все', emoji: '' }].concat(kinds).map(function (m) {
        var on = state.meat === m.id;
        return '<button class="filter' + (on ? ' is-on' : '') + '" data-action="meat" data-v="' + m.id + '" aria-pressed="' + on + '">' + (m.emoji ? '<span aria-hidden="true">' + m.emoji + '</span>' : '') + m.title + (m.id ? '<i>' + count[m.id] + '</i>' : '') + '</button>';
      }).join('') + '</div>';
    }
    if (state.meat) {
      items = items.filter(function (p) { return meatOf(p).indexOf(state.meat) >= 0; });
      if (unknown) note = '<p class="filters__note">Ещё ' + unknown + ' ' + plural(unknown, 'товар', 'товара', 'товаров') + ' без указания мяса. Они видны во вкладке «Все».</p>';
    }
    return bar + '<div class="grid">' + items.map(cardHTML).join('') + '</div>' + note;
  }
  function plural(n, one, few, many) {
    var a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
  }

  // быстрые категории кружками (только те, где уже есть товары)
  function renderCircles() {
    var el = $('#circles');
    var list = state.data.categories.filter(function (c) { return catCount(c.name) > 0; });
    el.hidden = !list.length || !!state.query.trim();
    el.innerHTML = list.map(function (c) {
      return '<button class="circle" data-action="open-cat" data-cat="' + esc(c.name) + '"><span class="circle__img">' + mediaHTML(c.image, c.emoji) + '</span><span class="circle__t">' + esc(c.name) + '</span></button>';
    }).join('');
  }

  // нижняя панель
  function renderTabbar() {
    var n = cartCount();
    var tabs = [
      ['home', 'grid', 'Каталог'],
      ['open-cart', 'cart', n ? approx() + fmt(cartTotal()) : 'Корзина'],
      ['open-orders', 'orders', 'Заказы'],
    ];
    $('#tabbar').innerHTML = '<div class="tabbar__in">' + tabs.map(function (t) {
      var isCart = t[0] === 'open-cart';
      return '<button class="tab' + (t[0] === 'home' ? ' is-on' : '') + (isCart && n ? ' has-items' : '') + '" data-action="' + t[0] + '"' +
        (isCart ? ' aria-label="Корзина, товаров: ' + n + '"' : '') + '>' + icon(t[1], 24) + '<span>' + t[2] + '</span>' +
        (isCart && n ? '<i class="tab__n">' + n + '</i>' : '') + '</button>';
    }).join('') + '</div>';
  }

  function renderHeader() {
    $('#menuBtn').innerHTML = icon('menu');
    $('#searchIcon').innerHTML = icon('search', 20);
    $('#searchClear').innerHTML = icon('close', 18);
    $('#catsNext').innerHTML = icon('chevron', 18);
    $('#catsPrev').innerHTML = icon('back', 18);
    $('#shopName').textContent = CFG.shopName;
    $('#tagline').textContent = CFG.tagline;
    document.title = CFG.shopName;
  }

  function renderBanners() {
    var el = $('#banners'), list = CFG.banners || [];
    el.hidden = !list.length || !!state.query.trim();
    el.innerHTML = list.map(function (b, i) {
      return '<button class="banner banner--' + (i % 3) + '" data-action="banner" data-cat="' + esc(b.cat || '') + '"><b>' + esc(b.title) + '</b><span>' + esc(b.text) + '</span></button>';
    }).join('');
  }

  // Табы строим один раз, дальше только переключаем подсветку: перерисовка на каждый шаг прокрутки и давала мигание.
  function renderChips() {
    $('#cats').innerHTML = groups().map(function (g, i) {
      return '<button class="chip" data-action="chip" data-gi="' + i + '">' + esc(g) + '</button>';
    }).join('');
    setGroup(0);
    updateCatsEdges();
  }
  function setGroup(i) {
    state.group = i;
    var box = $('#cats'), act = null;
    box.querySelectorAll('.chip').forEach(function (c) {
      var on = Number(c.dataset.gi) === i;
      c.classList.toggle('is-active', on);
      if (on) { act = c; c.setAttribute('aria-current', 'true'); } else c.removeAttribute('aria-current');
    });
    if (act) box.scrollTo({ left: act.offsetLeft - (box.clientWidth - act.offsetWidth) / 2, behavior: 'smooth' });
  }
  // затухание и стрелка у края, за которым есть ещё табы
  function updateCatsEdges() {
    var box = $('#cats'), wrap = $('#catsWrap'), max = box.scrollWidth - box.clientWidth;
    wrap.classList.toggle('more-left', box.scrollLeft > 4);
    wrap.classList.toggle('more-right', box.scrollLeft < max - 4);
  }

  // Поиск: сначала категории, потом товары. Описание смотрим, только если по названию и категории пусто.
  function searchHTML(q) {
    var cats = state.data.categories.filter(function (c) { return catCount(c.name) && U.score(q, c.name + ' ' + c.group); });
    var seen = {}, hits = [], weak = [];
    state.data.catalog.forEach(function (p, i) {
      if (seen[p.id]) return;
      var byName = U.rank(q, p.name), full = byName || U.score(q, p.name + ' ' + p.category + ' ' + groupOf(p.category));
      if (full) { seen[p.id] = true; hits.push({ p: p, s: byName ? 10 + byName : full, i: i }); }
      else if (U.score(q, p.name + ' ' + p.description)) { seen[p.id] = true; weak.push({ p: p, s: 0, i: i }); }
    });
    var items = (hits.length ? hits : weak).sort(function (a, b) { return b.p.available - a.p.available || b.s - a.s || a.i - b.i; }).map(function (h) { return h.p; });
    if (!items.length && !cats.length) {
      return '<div class="empty"><p>По запросу «' + esc(q) + '» ничего не нашли.<br>Проверьте слово или выберите раздел:</p><div class="found">' +
        groups().map(function (g, i) { return '<button class="filter" data-action="go-group" data-gi="' + i + '">' + esc(g) + '</button>'; }).join('') + '</div></div>';
    }
    return '<section class="section">' +
      (cats.length ? '<h2>Категории</h2><div class="found">' + cats.map(function (c) {
        return '<button class="found__cat" data-action="open-cat" data-cat="' + esc(c.name) + '"><span class="found__img">' + mediaHTML(c.image) + '</span><span>' + esc(c.name) + '<small>' + catCount(c.name) + ' ' + plural(catCount(c.name), 'товар', 'товара', 'товаров') + '</small></span></button>';
      }).join('') + '</div>' : '') +
      (items.length ? '<h2>Товары <small class="muted">' + items.length + '</small></h2>' + listHTML(items) : '') + '</section>';
  }

  function renderCatalog() {
    var q = state.query.trim(), html = '';
    $('#catsWrap').hidden = !!q;
    $('#searchClear').hidden = !$('#search').value;
    if (q) html = searchHTML(q);
    else groups().forEach(function (g, gi) {
      var cats = state.data.categories.filter(function (c) { return c.group === g; });
      html += '<section class="section" id="grp-' + gi + '" data-gi="' + gi + '"><h2>' + esc(g) + '</h2><div class="grid">' + cats.map(tileHTML).join('') + '</div></section>';
    });
    $('#catalog').innerHTML = html;
    renderBanners();
    renderCircles();
    updateCatsEdges();
  }
  function setQuery(v) {
    var had = !!state.query.trim();
    state.query = v; state.meat = '';
    if (v.trim() || had) { if (stack.length) closeAll(); window.scrollTo(0, 0); }
    renderCatalog();
    syncGuard();
  }
  function clearSearch() { clearTimeout(searchTimer); $('#search').value = ''; setQuery(''); }

  // точечное обновление кнопки количества, чтобы не перерисовывать всю сетку
  function renderQtyUI(id) {
    var p = product(id);
    if (!p) return;
    var sel = id.replace(/"/g, '\\"');
    document.querySelectorAll('[data-qty="' + sel + '"]').forEach(function (el) { el.innerHTML = qtyControl(p); });
    var sq = document.querySelector('[data-sheet-qty="' + sel + '"]');
    if (sq) sq.innerHTML = qtyControl(p);
    refreshCartSheet();
  }

  // ---------- шторки ----------
  var stack = [];
  function syncBack() {
    document.body.classList.toggle('has-sheet', stack.length > 0);
    if (!WA || !WA.BackButton) return;
    try { if (stack.length) WA.BackButton.show(); else WA.BackButton.hide(); } catch (e) {}
  }
  function openSheet(id, title, bodyHTML, footHTML, opts) {
    closeSheet(id, true);
    var page = !!(opts && opts.page); // страница: шапка с поиском и нижнее меню остаются на экране
    var ov = document.createElement('div');
    ov.className = 'overlay'; ov.dataset.sheet = id;
    ov.addEventListener('click', function () { closeTop(); });
    var sh = document.createElement('div');
    sh.className = 'sheet' + (page ? ' sheet--page' : '') + (opts && opts.form ? ' sheet--form' : ''); sh.dataset.sheet = id;
    sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-label', title);
    sh.innerHTML = '<div class="sheet__head">' + (page ? '<button class="sheet__x" data-action="close" aria-label="Назад в каталог">' + icon('back') + '</button><h2>' + esc(title) + '</h2>'
      : '<h2>' + esc(title) + '</h2><button class="sheet__x" data-action="close" aria-label="Закрыть">' + icon('close', 18) + '</button>') + '</div>' +
      '<div class="sheet__body">' + bodyHTML + '</div>' + (footHTML ? '<div class="sheet__foot">' + footHTML + '</div>' : '');
    if (!page) $('#sheets').appendChild(ov);
    $('#sheets').appendChild(sh);
    requestAnimationFrame(function () { ov.classList.add('is-in'); sh.classList.add('is-in'); });
    stack.push(id);
    syncBack();
    syncGuard();
    return sh;
  }
  function closeSheet(id, silent) {
    var els = document.querySelectorAll('[data-sheet="' + id + '"]');
    if (!els.length) return;
    els.forEach(function (el) {
      if (silent) { el.remove(); return; }
      el.removeAttribute('data-sheet'); el.classList.remove('is-in'); el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 270);
    });
    stack = stack.filter(function (s) { return s !== id; });
    if (id === 'category') openCat = null;
    if (!silent) syncBack();
    syncGuard();
  }
  function closeTop() { if (stack.length) closeSheet(stack[stack.length - 1]); }
  function closeAll() { stack.slice().forEach(function (id) { closeSheet(id); }); }
  function sheetEl(id) { return document.querySelector('.sheet[data-sheet="' + id + '"]'); }

  // «Назад» (свайп на Android, кнопка браузера) закрывает верхнее окошко, а не уходит с сайта.
  // Пока открыто хоть одно окошко, в истории браузера лежит одна служебная запись.
  var guardOn = false, selfBack = false;
  function layers() { return stack.length + (state.query.trim() ? 1 : 0); }
  function syncGuard() {
    if (layers() > 0 && !guardOn) {
      try { history.pushState({ layer: 1 }, ''); guardOn = true; } catch (e) {}
    } else if (layers() === 0 && guardOn) {
      // с задержкой: если сразу откроется другое окошко, запись остаётся
      setTimeout(function () {
        if (layers() === 0 && guardOn) { guardOn = false; selfBack = true; history.back(); }
      }, 0);
    }
  }
  window.addEventListener('popstate', function () {
    if (selfBack) { selfBack = false; return; }
    if (!guardOn) return;
    guardOn = false; // служебную запись «назад» уже забрал
    if (stack.length) closeTop();
    else if (state.query.trim()) clearSearch();
    syncGuard();
  });

  if (WA && WA.BackButton) { try { WA.BackButton.onClick(closeTop); } catch (e) {} }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeTop(); });

  // категория
  function categoryBody(name) {
    var items = state.data.catalog.filter(function (p) { return p.category === name; });
    if (!items.length) return '<div class="empty">Товары появятся совсем скоро</div>';
    return listHTML(items);
  }
  function openCategory(name) {
    state.meat = '';
    openSheet('category', name, categoryBody(name), '', { page: true });
    openCat = name;
  }
  function repaintOpen() {
    if (openCat && sheetEl('category')) sheetEl('category').querySelector('.sheet__body').innerHTML = categoryBody(openCat);
  }

  // карточка товара
  function openProduct(id) {
    var p = product(id);
    if (!p) return;
    var body = '<div class="hero-img">' + mediaHTML(p.image, p.emoji, catImage(p.category)) + '</div>' +
      '<p class="muted" style="margin-bottom:6px">' + metaText(p) + '</p><p>' + esc(p.description) + '</p>' + pieceNote(p);
    var foot = '<div class="row"><span class="prices prices--big">' + priceHTML(p) + '</span><span data-sheet-qty="' + esc(p.id) + '">' + qtyControl(p) + '</span></div>';
    openSheet('product', p.name, body, foot);
  }

  // корзина
  function cartSheetBody() {
    var lines = cartLines();
    if (!lines.length) return '<div class="empty"><p>В корзине пока пусто</p><button class="btn" data-action="home">Выбрать продукты</button></div>';
    return lines.map(function (l) {
      return '<div class="line row"><div><div class="line__name">' + esc(l.p.name) + '</div><div class="muted">' + (l.grams ? priceText(l.p) : l.piece ? priceText(l.p) + ' · 1 ' + pieceUnit(l.p) + ' ≈ ' + pieceGrams(l.p) : fmt(l.p.price) + (l.p.weight ? ' · ' + esc(l.p.weight) : '')) + '</div></div>' +
        '<div style="text-align:right">' + (l.grams ? weightStepper(l.p.id, l.grams) : '<div class="stepper"><button data-action="dec" data-id="' + esc(l.key) + '" aria-label="Меньше">−</button><span>' + l.qty + '</span><button data-action="inc" data-id="' + esc(l.key) + '" aria-label="Больше">+</button></div>') +
        '<div class="price" style="margin-top:4px">' + (l.grams || l.piece ? '≈ ' : '') + fmt(l.sum) + '</div></div></div>';
    }).join('') + cartNotice();
  }
  // условия заказа: раньше всплывали на входе, теперь ждут в корзине
  function minOrder() {
    var m = state.data.zones.map(function (z) { return Number(z.minOrder) || 0; });
    return m.length ? Math.min.apply(null, m) : 0;
  }
  function cartNotice() {
    var n = CFG.notice, min = minOrder();
    if (!n) return '';
    var items = (min ? ['Минимальный заказ от ' + fmt(min) + '. Стоимость доставки зависит от района, покажем её при оформлении.'] : []).concat(n.items);
    return '<div class="note"><b>' + esc(n.title) + '</b><ul>' + items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
  }
  function cartSheetFoot() {
    if (!cartLines().length) return '';
    var left = minOrder() - cartTotal();
    return (left > 0 ? '<p class="cart-min">До минимального заказа ещё ' + fmt(left) + '</p>' : '') + (approx() ? '<p class="muted" style="margin:0 0 8px;font-size:13px">Сумма примерная: точную стоимость уточним при взвешивании.</p>' : '') + '<div class="row big"><span>Итого за товары</span><b class="price">' + approx() + fmt(cartTotal()) + '</b></div>' +
      '<button class="btn" data-action="checkout">Оформить заказ</button>' +
      '<button class="btn btn--ghost" data-action="clear-cart">Очистить корзину</button>';
  }
  function openCart() { openSheet('cart', 'Корзина', cartSheetBody(), cartSheetFoot()); }
  function refreshCartSheet() {
    var sh = sheetEl('cart');
    if (!sh) return;
    sh.querySelector('.sheet__body').innerHTML = cartSheetBody();
    var foot = sh.querySelector('.sheet__foot');
    if (foot) { foot.innerHTML = cartSheetFoot(); foot.hidden = !foot.innerHTML; }
  }

  // меню
  function openMenu() {
    var orders = store('orders') || [];
    var html = '<button class="menu-item" data-action="open-orders">' + icon('orders') + '<span>Мои заказы<small>' + (orders.length || 'Пока нет') + '</small></span>' + icon('chevron', 18) + '</button>';
    if (CFG.contactsText || CFG.supportPhone) html += '<div class="note" style="margin-top:12px">' + esc(CFG.contactsText || '') + (CFG.supportPhone ? '<br>' + esc(CFG.supportPhone) : '') + '</div>';
    openSheet('menu', 'Меню', html, '');
  }

  // ---------- события ----------
  var chipLock = 0; // пока страница едет к выбранному разделу, подсветку табов прокруткой не меняем
  function scrollToGroup(i) {
    clearTimeout(chipLock);
    chipLock = setTimeout(function () { chipLock = 0; }, 400);
    var sec = document.getElementById('grp-' + i);
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var a = el.dataset.action, id = el.dataset.id;
    switch (a) {
      case 'add': setQty(id, 1); haptic('light'); break;
      case 'inc': setQty(id, (state.cart[id] || 0) + 1); haptic('select'); break;
      case 'dec': setQty(id, (state.cart[id] || 0) - 1); haptic('select'); break;
      case 'w-inc': var wg = gramsInCart(id); setWeight(id, stepW(id, wg, 1)); haptic(wg ? 'select' : 'light'); break;
      case 'w-dec': setWeight(id, stepW(id, gramsInCart(id), -1)); haptic('select'); break;
      case 'open-product': openProduct(id); break;
      case 'open-cat': openCategory(el.dataset.cat); break;
      case 'open-cart': openCart(); break;
      case 'clear-cart': clearCart(); closeSheet('cart'); break;
      case 'close': closeTop(); break;
      case 'chip': setGroup(Number(el.dataset.gi)); scrollToGroup(state.group); break;
      case 'go-group': clearSearch(); setGroup(Number(el.dataset.gi)); scrollToGroup(state.group); break;
      case 'cats-next': case 'cats-prev':
        var cb = $('#cats'); cb.scrollBy({ left: (a === 'cats-next' ? 1 : -1) * cb.clientWidth * 0.7, behavior: 'smooth' });
        break;
      case 'meat':
        state.meat = el.dataset.v; haptic('select');
        if (openCat) repaintOpen(); else renderCatalog();
        break;
      case 'banner':
        if (el.dataset.cat) openCategory(el.dataset.cat); else scrollToGroup(0);
        break;
      case 'home':
        closeAll(); if ($('#search').value) clearSearch(); window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'clear-search': clearSearch(); $('#search').focus(); break;
      case 'open-menu': openMenu(); break;
      case 'checkout':
        if (window.App && window.App.onCheckout) window.App.onCheckout();
        break;
      case 'open-orders': closeSheet('menu', true); if (window.App && window.App.onAction) window.App.onAction(a, el); break;
      default:
        if (window.App && window.App.onAction) window.App.onAction(a, el);
    }
  });

  var searchTimer;
  $('#search').addEventListener('input', function (e) {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { setQuery(e.target.value); }, 180);
  });
  // «Найти» на клавиатуре: показать результат и убрать клавиатуру
  $('#searchForm').addEventListener('submit', function (e) {
    e.preventDefault(); clearTimeout(searchTimer);
    if ($('#search').value !== state.query) setQuery($('#search').value);
    $('#search').blur();
  });

  // высоту шапки и нижнего меню отдаём стилям: по ним встают табы и страница категории
  function measure() {
    var st = document.documentElement.style;
    st.setProperty('--top-h', $('#top').offsetHeight + 'px');
    st.setProperty('--tab-h', $('#tabbar').offsetHeight + 'px');
    updateCatsEdges();
  }
  $('#cats').addEventListener('scroll', updateCatsEdges, { passive: true });
  window.addEventListener('resize', measure);

  // подсветка активного раздела при прокрутке
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (chipLock) { // ждём, пока плавная прокрутка закончится
      clearTimeout(chipLock); chipLock = setTimeout(function () { chipLock = 0; }, 120);
      return;
    }
    if (ticking || state.query.trim()) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var current = null, line = $('#top').offsetHeight + $('#catsWrap').offsetHeight + 24;
      document.querySelectorAll('.section').forEach(function (s) { if (s.getBoundingClientRect().top < line) current = Number(s.dataset.gi); });
      if (current != null && current !== state.group) setGroup(current);
    });
  }, { passive: true });

  // ---------- публичный API для checkout.js ----------
  window.App = {
    cfg: CFG, wa: WA, state: state,
    progress: Progress, esc: esc, fmt: fmt, $: $, store: store, toast: toast, haptic: haptic, icon: icon,
    approx: approx, validKey: validKey, setWeight: setWeight, gramsInCart: gramsInCart, weightLabel: weightLabel,
    cartLines: cartLines, cartTotal: cartTotal, clearCart: clearCart, setQty: setQty, openCart: openCart,
    openSheet: openSheet, closeSheet: closeSheet, sheetEl: sheetEl,
    onCheckout: null, onAction: null, onReady: null,
  };

  // ---------- старт ----------
  function start() {
    renderHeader(); renderTabbar(); measure();
    try { if (WA && WA.ready) WA.ready(); } catch (e) {}
    load().then(function (d) {
      state.data = d;
      $('#loading').hidden = true;
      // убрать из корзины то, чего уже нет в меню
      Object.keys(state.cart).forEach(function (key) { if (!validKey(key)) delete state.cart[key]; });
      Object.keys(state.cart).forEach(function (key) { if (keyGrams(key) && state.cart[key]) setWeight(keyId(key), keyGrams(key)); });
      saveCart();
      renderChips(); renderCatalog(); renderTabbar(); measure();
      var cat = $('#catalog'); cat.removeAttribute('aria-busy'); cat.classList.add('is-fresh'); setTimeout(function () { cat.classList.remove('is-fresh'); }, 400);
      if (window.App.onReady) window.App.onReady();
    }).catch(function () {
      var ld = $('#loading'), cat = $('#catalog');
      cat.innerHTML = ''; cat.removeAttribute('aria-busy'); $('#catsWrap').hidden = true; $('#banners').innerHTML = '';
      ld.className = 'empty load-err'; ld.hidden = false;
      ld.innerHTML = '<span>Не удалось загрузить каталог. Проверьте интернет.</span><button class="btn btn--ghost" type="button">Повторить</button>';
      ld.querySelector('button').addEventListener('click', function () { location.reload(); });
    });
  }
  start();
})();
