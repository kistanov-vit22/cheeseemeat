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
  // С сервером у товара и категории есть свой адрес: тогда это ссылка (её видят поисковики и можно открыть в новой вкладке), без сервера — кнопка.
  function link(url, attrs, html) { return url ? '<a href="' + esc(url) + '" ' + attrs + '>' + html + '</a>' : '<button ' + attrs + '>' + html + '</button>'; }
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
    plus: '<path d="M12 6v12M6 12h12"/>',
    truck: '<path d="M3 7h10.5v9H3zM13.5 10h4l3 3v3h-7z"/><circle cx="7.5" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/>',
    check: '<path d="M6 12.5l4 4 8-9"/>',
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

  // ---------- устройство каталога ----------
  // Разделы и подкатегории покупателя берём из CFG.sections, данные товаров не меняем.
  function sectionCats(cats) {
    var list = CFG.sections || [], taken = {}, out = [];
    if (!list.length) return cats;
    list.forEach(function (s) { s.cats.forEach(function (c) {
      (c.from || []).forEach(function (f) { taken[f] = true; });
      var src = cats.filter(function (x) { return x.name === (c.from || [])[0]; })[0] || {};
      out.push({ group: s.title, name: c.name, emoji: src.emoji, image: src.image || c.photo || '', url: src.url });
    }); });
    return out.concat(cats.filter(function (c) { return !taken[c.name]; }));
  }
  // Один товар — одна полка: переезд из items важнее, дальше первая категория товара.
  function placeInSections(rows) {
    var list = CFG.sections || [], byCat = {}, byId = {}, seen = {};
    if (!list.length) return rows;
    list.forEach(function (s) { s.cats.forEach(function (c) {
      (c.from || []).forEach(function (f) { byCat[f] = c.name; });
      (c.items || []).forEach(function (id) { byId[id] = c.name; });
    }); });
    return rows.filter(function (r) {
      if (!r || seen[r.id]) return false;
      return (seen[r.id] = true);
    }).map(function (r) {
      var x = {}, to = byId[r.id] || byCat[r.category];
      for (var k in r) x[k] = r[k];
      if (to) { x.was = r.category; x.category = to; }
      return x;
    });
  }
  function sectionOf(title) { return (CFG.sections || []).filter(function (s) { return s.title === title; })[0]; }

  // ---------- загрузка данных ----------
  function normalize(d) {
    d = d || {};
    // sameAs: повтор другой карточки. На сайте не показываем, а в старых корзинах и заказах заменяем на основную.
    var rows = [], same = {}, alt = {};
    (d.catalog || []).forEach(function (r) {
      if (r && r.sameAs) { same[r.id] = String(r.sameAs); alt[r.sameAs] = String(r.name || ''); return; }
      if (r && Array.isArray(r.categories) && r.categories.length) r.categories.forEach(function (c) { var x = {}; for (var k in r) x[k] = r[k]; x.category = c; rows.push(x); });
      else rows.push(r);
    });
    rows = placeInSections(rows);
    var catalog = rows.map(function (r) {
      return {
        id: String(r.id), category: String(r.category || 'Другое'), name: String(r.name || ''), url: String(r.url || ''), alt: [alt[r.id], r.was, r.searchWords].filter(Boolean).join(' '), // alt — название повтора и прежняя категория, по ним тоже ищем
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
    var cats = sectionCats(d.categories || []).map(function (c) {
      return { group: String(c.group || 'Каталог'), name: String(c.name || ''), emoji: String(c.emoji || '🍽️'), image: String(c.image || ''), url: String(c.url || '') };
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
    return { catalog: catalog, same: same, categories: cats, zones: d.zones || [], pickup: d.pickup || [], settings: d.settings || {} };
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
      return g ? weightStepper(p.id, g) : '<button class="btn btn--sm" data-action="w-inc" data-id="' + esc(p.id) + '">' + icon('plus', 20) + '<span>В корзину</span></button>';
    }
    var q = state.cart[p.id] || 0;
    if (!q) return '<button class="btn btn--sm" data-action="add" data-id="' + esc(p.id) + '">' + icon('plus', 20) + '<span>В корзину</span></button>';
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
  function secCats(g) { return state.data.categories.filter(function (c) { return c.group === g && catCount(c.name); }); }
  function secCount(g) { return secCats(g).reduce(function (n, c) { return n + catCount(c.name); }, 0); }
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
      '<div class="card__pic"><div class="card__img" data-action="open-product" data-id="' + esc(p.id) + '">' + mediaHTML(p.image, p.emoji, catImage(p.category)) + (p.badge ? '<span class="pbadge">' + esc(p.badge) + '</span>' : '') + '</div>' +
        '<span class="qty" data-qty="' + esc(p.id) + '">' + qtyControl(p) + '</span></div>' +
      '<div class="card__body"><span class="prices">' + priceHTML(p) + '</span>' +
        link(p.url, 'class="card__name" data-action="open-product" data-id="' + esc(p.id) + '"', esc(p.name)) +
        '<div class="card__meta">' + metaText(p) + '</div>' +
      '</div></article>';
  }

  // Плитка категории: цветная подложка раздела и фото товара на белом фоне (белый растворяется в подложке).
  function tileImage(c) {
    var own = product((CFG.tileProducts || {})[c.name]), cs = state.data.catalog;
    if (own && own.image) return own.image;
    for (var i = 0; i < cs.length; i++) if (cs[i].category === c.name && cs[i].image) return cs[i].image;
    return c.image;
  }
  // крупное фото плитки: photo из config.js (id товара или путь к файлу), иначе фото категории
  function tileCfg(c) { var s = sectionOf(c.group); return (s && s.cats.filter(function (x) { return x.name === c.name; })[0] || {}).photo; }
  function tileOwn(c) { return product(tileCfg(c)); } // на плитке стоит снимок товара, а не категории
  function tilePhoto(c) {
    var p = tileOwn(c);
    return p ? p.image || c.image : tileCfg(c) || c.image;
  }
  function tint(group) { return (sectionOf(group) || {}).tint || '#f3efe8'; }
  // Ряды всегда заполнены: по три в ряд, а остаток добираем крупными плитками. Шесть плиток: широкая, две крупные и три поменьше.
  function tilesHTML(cats) {
    var n = cats.length, lead = n === 6 ? 1 : 0, big = n === 6 ? 3 : n % 3 === 0 ? 0 : n % 3 === 2 ? 2 : Math.min(n, 4);
    return '<div class="tiles' + (n === 5 ? ' tiles--row' : '') + '">' + cats.map(function (c, i) {
      var size = n === 1 || i < lead ? 'full' : i < big ? 'half' : 'third';
      return tileHTML(c, size);
    }).join('') + '</div>';
  }
  function tileHTML(c, size) {
    var soon = !catCount(c.name), look = c.image && CFG.tileLook, photo = look || c.image && (CFG.tilePhotoGroups || []).indexOf(c.group) >= 0;
    return link(c.url, 'class="ctile ctile--' + size + (look ? ' ctile--' + look + (tileOwn(c) ? ' ctile--pack' : '') : photo ? ' ctile--photo' : '') + (soon ? ' tile--soon' : '') + '" style="--tint:' + tint(c.group) + '" data-action="open-cat" data-cat="' + esc(c.name) + '"',
      '<span class="ctile__t">' + esc(c.name) + (soon ? '' : '<small>' + catCount(c.name) + '</small>') + '</span><span class="ctile__img">' + mediaHTML(photo ? tilePhoto(c) : tileImage(c), c.emoji) + '</span>' + (soon ? '<span class="soon">Скоро</span>' : ''));
  }

  // ---------- подборки: кружки, полки и афиши на главной. Состав задаётся в config.js ----------
  function collection(id) {
    var cs = CFG.collections || [];
    for (var i = 0; i < cs.length; i++) if (cs[i].id === id) return cs[i];
    return null;
  }
  function collectionItems(c) { return c.items.map(product).filter(function (p) { return p && p.available; }); }
  function shelfHTML(title, items, more) {
    if (!items.length) return '';
    return '<section class="shelf"><div class="shelf__head"><h2>' + esc(title) + '</h2>' + (more ? '<button class="shelf__more" data-action="open-col" data-col="' + esc(more) + '" aria-label="' + esc(title) + ', показать всё">Все ' + items.length + icon('chevron', 16) + '</button>' : '') + '</div>' +
      '<div class="shelf__row">' + items.slice(0, 10).map(cardHTML).join('') + '</div></section>';
  }
  // «Вы уже заказывали»: из истории заказов на этом телефоне
  function boughtItems() {
    var seen = {}, list = [];
    (store('orders') || []).forEach(function (o) { (o.items || []).forEach(function (it) {
      var p = product(keyId(it.id || it.key || ''));
      if (p && p.available && !seen[p.id]) { seen[p.id] = true; list.push(p); }
    }); });
    return list.slice(0, 12);
  }
  function renderShelves() {
    var el = $('#shelves');
    el.hidden = !!state.query.trim();
    if (el.hidden) { el.innerHTML = ''; return; }
    el.innerHTML = shelfHTML('Вы уже заказывали', boughtItems()) ;
  }

  // ---------- доставка: район и ближайший вечер ----------
  function myZone() {
    var id = (store('profile') || {}).zoneId, z = state.data.zones;
    for (var i = 0; i < z.length; i++) if (z[i].id === id) return z[i];
    return null;
  }
  function renderPlace() {
    var el = $('#place'), z = myZone();
    el.hidden = !state.data.zones.length || !!state.query.trim();
    var when = CFG.eveningOnly ? (new Date().getHours() < CFG.eveningUntil ? 'Привезём сегодня вечером' : 'Привезём завтра вечером') : 'Доставка по городу';
    el.innerHTML = '<button class="place" data-action="open-zone"><span class="place__ic">' + icon('truck', 24) + '</span><span class="place__t"><b>' + when + '</b><small>' +
      (z ? esc(z.name) + ' · ' + (Number(z.price) ? fmt(z.price) : 'бесплатно') : 'Выберите район доставки') + '</small></span>' + icon('chevron', 18) + '</button>';
  }
  function openZone() {
    var cur = myZone();
    openSheet('zone', 'Куда привезти?', '<div class="zones">' + state.data.zones.map(function (z) {
      var on = cur && cur.id === z.id;
      return '<button class="zone' + (on ? ' is-on' : '') + '" data-action="set-zone" data-id="' + esc(z.id) + '" aria-pressed="' + !!on + '"><span><b>' + esc(z.name) + '</b><small>Заказ от ' + fmt(z.minOrder || 0) + (Number(z.price) && Number(z.freeFrom) ? ', бесплатно от ' + fmt(z.freeFrom) : '') + '</small></span><span class="zone__p">' + (Number(z.price) ? fmt(z.price) : 'бесплатно') + (on ? icon('check', 20) : '') + '</span></button>';
    }).join('') + '</div>', '');
  }
  function setZone(id) {
    var pr = store('profile') || {}; pr.zoneId = id; store('profile', pr);
    haptic('select'); closeSheet('zone'); renderPlace(); renderTabbar(); refreshCartSheet();
  }
  // Сколько осталось до минимального заказа или до бесплатной доставки
  function goalHTML() {
    var sum = cartTotal(), z = myZone(), min = z ? Number(z.minOrder) || 0 : minOrder(), free = z && Number(z.price) ? Number(z.freeFrom) || 0 : 0;
    if (!sum) return '';
    var to = sum < min ? min : sum < free ? free : 0;
    if (!to) return z && (!Number(z.price) || free) ? '<div class="goal is-done">' + icon('check', 18) + '<span>Доставка бесплатно</span></div>' : '';
    return '<div class="goal"><span>Ещё <b>' + fmt(to - sum) + '</b> до ' + (to === min ? 'минимального заказа' : 'бесплатной доставки') + '</span><i class="goal__bar"><i style="transform:scaleX(' + Math.min(1, sum / to).toFixed(3) + ')"></i></i></div>';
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
  // cats — подкатегории: тогда товары идут под их заголовками
  function listHTML(items, cats) {
    var count = {}, unknown = 0;
    items.forEach(function (p) { var m = meatOf(p); if (!m.length) unknown++; m.forEach(function (id) { count[id] = (count[id] || 0) + 1; }); });
    var kinds = U.MEAT.filter(function (m) { return count[m.id]; }), bar = '', note = '';
    if (!count[state.meat]) state.meat = '';
    if (kinds.length > 1) {
      bar = '<div class="filters" role="group" aria-label="Вид мяса">' + [{ id: '', title: 'Любое мясо', emoji: '' }].concat(kinds).map(function (m) {
        var on = state.meat === m.id;
        return '<button class="filter' + (on ? ' is-on' : '') + '" data-action="meat" data-v="' + m.id + '" aria-pressed="' + on + '">' + (m.emoji ? '<span aria-hidden="true">' + m.emoji + '</span>' : '') + m.title + (m.id ? '<i>' + count[m.id] + '</i>' : '') + '</button>';
      }).join('') + '</div>';
    }
    if (state.meat) {
      items = items.filter(function (p) { return meatOf(p).indexOf(state.meat) >= 0; });
      if (unknown) note = '<p class="filters__note">Ещё ' + unknown + ' ' + plural(unknown, 'товар', 'товара', 'товаров') + ' без указания мяса. Они видны, если выбрать «Любое мясо».</p>';
    }
    return bar + (cats || [null]).map(function (c) {
      var part = c ? items.filter(function (p) { return p.category === c.name; }) : items;
      return part.length || !c ? (c ? '<h3 class="part">' + esc(c.name) + '</h3>' : '') + '<div class="grid">' + part.map(cardHTML).join('') + '</div>' : '';
    }).join('') + note;
  }
  function plural(n, one, few, many) {
    var a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
  }

  // Кружки: подборки «под повод». Полный каталог остаётся ниже, поэтому кружки его не повторяют.
  function renderCircles() {
    var el = $('#circles'), list = (CFG.collections || []).filter(function (c) { return collectionItems(c).length; });
    el.hidden = !list.length || !!state.query.trim();
    el.innerHTML = list.map(function (c) {
      var p = product(c.cover);
      return '<button class="circle" data-action="open-col" data-col="' + esc(c.id) + '"><span class="circle__img' + (c.fill ? ' circle__img--fill' : '') + '" style="--tint:' + c.tint + '">' + mediaHTML(p && p.image) + '</span><span class="circle__t">' + esc(c.title) + '</span></button>';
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
    $('#tabbar').innerHTML = goalHTML() + '<div class="tabbar__in">' + tabs.map(function (t) {
      var isCart = t[0] === 'open-cart';
      return '<button class="tab' + (t[0] === 'home' ? ' is-on' : '') + (isCart && n ? ' has-items' : '') + '" data-action="' + t[0] + '"' +
        (isCart ? ' aria-label="Корзина, товаров: ' + n + '"' : '') + '>' + icon(t[1], 24) + '<span>' + t[2] + '</span>' +
        (isCart && n ? '<i class="tab__n">' + n + '</i>' : '') + '</button>';
    }).join('') + '</div>';
    document.documentElement.style.setProperty('--tab-h', $('#tabbar').offsetHeight + 'px'); // полоса «ещё до…» меняет высоту
  }

  function renderHeader() {
    $('#menuBtn').innerHTML = icon('menu');
    $('#searchIcon').innerHTML = icon('search', 20);
    $('#searchClear').innerHTML = icon('close', 18);
    $('#catsNext').innerHTML = icon('chevron', 18);
    $('#catsPrev').innerHTML = icon('back', 18);
    $('#shopName').textContent = CFG.shopName;
    $('#tagline').textContent = CFG.tagline;
    if (!CFG.server) document.title = CFG.shopName;
  }

  function renderBanners() {
    var el = $('#banners'), list = CFG.banners || [];
    el.hidden = !list.length || !!state.query.trim();
    el.innerHTML = list.map(function (b) {
      return '<button class="poster' + (b.imageOnly ? ' poster--photo' : '') + '" data-action="banner" data-cat="' + esc(b.cat || '') + '" data-col="' + esc(b.col || '') + '"' + (b.imageOnly ? ' aria-label="' + esc(b.title) + '"' : '') + '>' +
        '<img src="' + esc(b.image) + '" alt="" decoding="async">' + (b.imageOnly ? '' : '<span class="poster__t"><b>' + esc(b.title) + '</b><span>' + esc(b.text) + '</span></span>') + '</button>';
    }).join('');
  }

  // Табы строим один раз, дальше только переключаем подсветку: перерисовка на каждый шаг прокрутки и давала мигание.
  function renderChips() {
    $('#cats').innerHTML = groups().map(function (g, i) {
      return '<button class="chip" data-action="chip" data-gi="' + i + '">' + esc(g) + '</button>';
    }).join('');
    buildSide();
    setGroup(0);
    updateCatsEdges();
  }
  // Компьютер: разделы всегда слева, у открытого видны подкатегории. На телефоне колонка скрыта, там табы.
  // Строим один раз, дальше меняем только классы: так подкатегории раскрываются плавно.
  function buildSide() {
    $('#side').innerHTML = groups().map(function (g) {
      return '<div class="side__box" data-g="' + esc(g) + '"><button class="side__g" data-action="switch-cat" data-cat="sec:' + esc(g) + '"><i style="background:' + tint(g) + '"></i>' + esc(g) + '</button><div class="side__sub"><div>' +
        secCats(g).map(function (c) { return link(c.url, 'class="side__c" data-action="switch-cat" data-cat="' + esc(c.name) + '"', esc(c.name) + '<small>' + catCount(c.name) + '</small>'); }).join('') + '</div></div></div>';
    }).join('');
  }
  function sideGroup() { // какой раздел сейчас открыт или на экране
    if (!openCat) return groups()[state.group];
    return openCat.indexOf('col:') === 0 ? '' : openCat.indexOf('sec:') === 0 ? openCat.slice(4) : groupOf(openCat);
  }
  // byScroll: выделяем раздел сразу, а раскрываем, когда страница остановится (settleBar)
  function renderSide(byScroll) {
    var cur = sideGroup();
    document.querySelectorAll('.side__box').forEach(function (b) { b.classList.toggle('is-on', b.dataset.g === cur); });
    document.querySelectorAll('#side button, #side a').forEach(function (b) {
      var on = b.dataset.cat === openCat;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    if (!byScroll) expandSide();
  }
  var sideTimer;
  function expandSide() {
    var cur = sideGroup(), open = null, changed = false;
    document.querySelectorAll('.side__box').forEach(function (b) {
      var on = b.dataset.g === cur;
      if (on) open = b;
      if (b.classList.contains('is-open') !== on) { b.classList.toggle('is-open', on); changed = true; }
    });
    if (!changed || !open) return;
    clearTimeout(sideTimer); // на низком экране: когда раскрылся, показать раздел целиком
    sideTimer = setTimeout(function () {
      var side = $('#side'), a = open.getBoundingClientRect(), b = side.getBoundingClientRect();
      var d = a.top < b.top ? a.top - b.top : Math.min(a.top - b.top, Math.max(0, a.bottom - b.bottom));
      if (d) side.scrollBy({ top: d, behavior: 'smooth' });
    }, 320);
  }
  // byScroll: раздел сменился от прокрутки. Цвет меняем сразу, а полосу двигаем, когда страница остановится, иначе она дёргается под пальцем.
  var barTimer;
  function setGroup(i, byScroll) {
    state.group = i;
    renderSide(byScroll);
    var box = $('#cats'), act = null;
    box.querySelectorAll('.chip').forEach(function (c) {
      var on = Number(c.dataset.gi) === i;
      c.classList.toggle('is-active', on);
      if (on) { act = c; c.setAttribute('aria-current', 'true'); } else c.removeAttribute('aria-current');
    });
    clearTimeout(barTimer); barTimer = 0;
    if (byScroll) settleBar(); else if (act) centerChip(act);
  }
  function centerChip(act) {
    var box = $('#cats');
    box.scrollTo({ left: act.offsetLeft - (box.clientWidth - act.offsetWidth) / 2, behavior: 'smooth' });
  }
  // Прокрутка затихла: если активный раздел не виден целиком (или под стрелкой), один раз подвинуть полосу к нему.
  function settleBar() {
    clearTimeout(barTimer);
    barTimer = setTimeout(function () {
      barTimer = 0;
      expandSide();
      var box = $('#cats'), act = box.querySelector('.is-active'), max = box.scrollWidth - box.clientWidth;
      if (!act) return;
      var l = act.offsetLeft - box.scrollLeft, r = l + act.offsetWidth;
      if (l < (box.scrollLeft > 4 ? 40 : 0) || r > box.clientWidth - (box.scrollLeft < max - 4 ? 40 : 0)) centerChip(act);
    }, 180);
  }
  // затухание и стрелка у края, за которым есть ещё табы
  function updateCatsEdges() {
    var box = $('#cats'), wrap = $('#catsWrap'), max = box.scrollWidth - box.clientWidth;
    wrap.classList.toggle('more-left', box.scrollLeft > 4);
    wrap.classList.toggle('more-right', box.scrollLeft < max - 4);
  }

  // Поиск: сначала категории, потом товары. Описание смотрим, только если по названию и категории пусто.
  function fixTypos(q) {
    var names = [], text = [];
    state.data.catalog.forEach(function (p) { names.push(p.name, p.category, groupOf(p.category)); text.push(p.description); });
    names = names.join(' ');
    return U.correct(q, names + ' ' + text.join(' '), names);
  }
  // asked — что набрал покупатель, если ищем уже по исправленному запросу
  function searchHTML(q, asked) {
    var cats = state.data.categories.filter(function (c) { return catCount(c.name) && U.score(q, c.name + ' ' + c.group); });
    var seen = {}, hits = [], weak = [];
    state.data.catalog.forEach(function (p, i) {
      if (seen[p.id]) return;
      var byName = U.rank(q, p.name), full = byName || U.score(q, p.name + ' ' + p.alt + ' ' + p.category + ' ' + groupOf(p.category));
      if (full) { seen[p.id] = true; hits.push({ p: p, s: byName ? 10 + byName : full, i: i }); }
      else if (U.score(q, p.name + ' ' + p.description)) { seen[p.id] = true; weak.push({ p: p, s: 0, i: i }); }
    });
    var items = (hits.length ? hits : weak).sort(function (a, b) { return b.p.available - a.p.available || b.s - a.s || a.i - b.i; }).map(function (h) { return h.p; });
    if (!items.length && !cats.length) {
      var fixed = !asked && fixTypos(q);
      if (fixed) return searchHTML(fixed, q);
      if (asked) q = asked;
      return '<div class="empty"><p>По запросу «' + esc(q) + '» ничего не нашли.<br>Проверьте слово или выберите раздел:</p><div class="found">' +
        groups().map(function (g, i) { return '<button class="filter" data-action="go-group" data-gi="' + i + '">' + esc(g) + '</button>'; }).join('') + '</div></div>';
    }
    return '<section class="section">' + (asked ? '<p class="muted fixed-q" role="status">По запросу «' + esc(asked) + '» ничего нет, показываем «' + esc(q) + '»</p>' : '') +
      (cats.length ? '<h2>Категории</h2><div class="found">' + cats.map(function (c) {
        return '<button class="found__cat" data-action="open-cat" data-cat="' + esc(c.name) + '"><span class="found__img">' + mediaHTML(c.image) + '</span><span>' + esc(c.name) + '<small>' + catCount(c.name) + ' ' + plural(catCount(c.name), 'товар', 'товара', 'товаров') + '</small></span></button>';
      }).join('') + '</div>' : '') +
      (items.length ? '<h2>Товары <small class="muted">' + items.length + '</small></h2>' + listHTML(items) : '') + '</section>';
  }

  var homeReady = false; // открыли сразу товар или категорию: главную рисуем, когда к ней вернутся
  function renderCatalog() {
    homeReady = true;
    var q = state.query.trim(), html = '';
    $('#catsWrap').hidden = !!q; $('#catTitle').hidden = !!q;
    $('#searchClear').hidden = !$('#search').value;
    if (q) html = searchHTML(q);
    else groups().forEach(function (g, gi) {
      var cats = state.data.categories.filter(function (c) { return c.group === g; });
      html += '<section class="section" id="grp-' + gi + '" data-gi="' + gi + '"><div class="section__head"><h2>' + esc(g) + '</h2>' + (cats.length > 1 ? link(pageUrl('sec:' + g), 'class="shelf__more" data-action="open-cat" data-cat="sec:' + esc(g) + '" aria-label="' + esc(g) + ', показать все товары"', 'Все ' + secCount(g) + icon('chevron', 16)) : '') + '</div>' + tilesHTML(cats) + '</section>';
      var sec = sectionOf(g), col = sec && sec.shelf && collection(sec.shelf);
      if (col) html += shelfHTML(col.title, collectionItems(col), col.id);
    });
    $('#catalog').innerHTML = html;
    renderBanners();
    renderCircles();
    renderPlace();
    renderShelves();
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
    var pl = document.querySelector('[data-pills="' + sel + '"]');
    if (pl) pl.innerHTML = pillsHTML(p);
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
    if (booting) { ov.classList.add('is-in'); sh.classList.add('is-in'); }
    var h = page && !(booting && PAGE.type === 'product') ? 'h1' : 'h2'; // главный заголовок на странице один
    sh.innerHTML = '<div class="sheet__head">' + (page ? '<button class="sheet__x" data-action="close" aria-label="Назад в каталог">' + icon('back') + '</button><' + h + '>' + esc(title) + '</' + h + '>'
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
    if (id === 'category') { openCat = null; renderSide(); }
    if (id === 'checkout') { renderPlace(); renderTabbar(); } // район могли сменить при оформлении
    if (!silent) syncBack();
    syncGuard();
  }
  function closeTop() { if (stack.length) closeSheet(stack[stack.length - 1]); }
  function closeAll() { stack.slice().forEach(function (id) { closeSheet(id); }); }
  function sheetEl(id) { return document.querySelector('.sheet[data-sheet="' + id + '"]'); }

  // «Назад» (свайп на Android, кнопка браузера) закрывает верхнее окошко, а не уходит с сайта.
  // Пока открыто хоть одно окошко, в истории браузера лежит одна служебная запись.
  // landed — сколько окошек открыл сам адрес страницы (товар, категория): для них лишних записей в истории не делаем.
  var guardOn = false, selfBack = false, booting = false, landed = 0;
  function layers() { return stack.length + (state.query.trim() ? 1 : 0); }
  function syncGuard() {
    if (booting) return;
    landed = Math.min(landed, layers());
    if (!layers() && !homeReady && state.data.catalog.length) renderCatalog();
    if (layers() > landed && !guardOn) {
      try { history.pushState({ layer: 1 }, ''); guardOn = true; } catch (e) {}
    } else if (layers() <= landed && guardOn) {
      // с задержкой: если сразу откроется другое окошко, запись остаётся
      setTimeout(function () {
        if (layers() <= landed && guardOn) { guardOn = false; selfBack = true; history.back(); }
      }, 0);
    }
    syncUrl();
  }

  // Адрес в строке браузера следует за открытым товаром или категорией: ссылкой можно поделиться, страница откроется та же.
  var PAGE = document.getElementById('page') && JSON.parse(document.getElementById('page').textContent);
  var homeTitle = PAGE ? CFG.shopName + (CFG.tagline ? ': ' + CFG.tagline : '') : document.title, openPid = '';
  function pageUrl(name) {
    var o = name.indexOf('col:') === 0 ? collection(name.slice(4)) : name.indexOf('sec:') === 0 ? sectionOf(name.slice(4)) : state.data.categories.filter(function (c) { return c.name === name; })[0];
    return (o && o.url) || '';
  }
  function syncUrl() {
    if (!CFG.server || booting || (guardOn && layers() <= landed)) return; // во втором случае браузер сам вернётся на прежнюю запись
    var url = '/', title = homeTitle;
    for (var i = stack.length - 1; i >= 0; i--) {
      var p = stack[i] === 'product' && product(openPid);
      if (p) { url = p.url; title = p.name; break; }
      if (stack[i] === 'category' && openCat) { url = pageUrl(openCat); title = pageTitle(openCat); break; }
    }
    if (url === location.pathname) return;
    try { history.replaceState(history.state, '', url); } catch (e) {}
    document.title = title === homeTitle ? title : title + ' | ' + CFG.shopName;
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

  // категория, подборка (имя вида «col:сыр») или раздел целиком («sec:Сыры»)
  function pageTitle(name) {
    var col = name.indexOf('col:') === 0 ? collection(name.slice(4)) : null;
    return col ? col.title : name.replace(/^sec:/, '');
  }
  function categoryBody(name) {
    var col = name.indexOf('col:') === 0 ? collection(name.slice(4)) : null;
    if (col) return (col.text ? '<p class="col-lead">' + esc(col.text) + '</p>' : '') + listHTML(collectionItems(col));
    var whole = name.indexOf('sec:') === 0, g = whole ? name.slice(4) : groupOf(name);
    var items = state.data.catalog.filter(function (p) { return whole ? groupOf(p.category) === g : p.category === name; });
    var sib = state.data.categories.filter(function (c) { return c.group === g && (catCount(c.name) || c.name === name); });
    var nav = sib.length > 1 ? '<nav class="subcats" aria-label="' + esc(g) + '">' + [{ name: 'sec:' + g, label: 'Все' }].concat(sib).map(function (c) {
      return link(pageUrl(c.name), 'class="chip' + (c.name === name ? ' is-active' : '') + '"' + (c.name === name ? ' aria-current="true"' : '') + ' data-action="switch-cat" data-cat="' + esc(c.name) + '"', esc(c.label || c.name));
    }).join('') + '</nav>' : '';
    if (!items.length) return nav + '<div class="empty">Товары появятся совсем скоро</div>';
    if (whole) return nav + listHTML(items, sib);
    var next = null;
    sib.forEach(function (c, i) { if (c.name === name) next = sib[i + 1]; });
    return nav + listHTML(items) + (next ? '<button class="next-cat" style="--tint:' + tint(g) + '" data-action="switch-cat" data-cat="' + esc(next.name) + '"><span><small>Дальше</small><b>' + esc(next.name) + '</b></span><span class="next-cat__img">' + mediaHTML(tileImage(next)) + '</span></button>' : '');
  }
  function openCategory(name) {
    state.meat = '';
    openSheet('category', pageTitle(name), categoryBody(name), '', { page: true });
    openCat = name;
    centerSubcat();
    renderSide();
    syncUrl();
  }
  // соседняя подкатегория без возврата на главную
  function switchCategory(name) {
    var sh = sheetEl('category');
    if (!sh) return openCategory(name);
    state.meat = ''; openCat = name;
    var old = sh.querySelector('.subcats'), x = old ? old.scrollLeft : 0;
    sh.setAttribute('aria-label', pageTitle(name));
    sh.querySelector('.sheet__head h1, .sheet__head h2').textContent = pageTitle(name);
    sh.querySelector('.sheet__body').innerHTML = categoryBody(name);
    sh.querySelector('.sheet__body').scrollTop = 0;
    if (sh.querySelector('.subcats')) sh.querySelector('.subcats').scrollLeft = x;
    centerSubcat(true);
    renderSide();
    syncUrl();
  }
  function centerSubcat(smooth) {
    var box = document.querySelector('.subcats'), on = box && box.querySelector('.is-active');
    if (on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
  }
  function repaintOpen() {
    if (openCat && sheetEl('category')) { sheetEl('category').querySelector('.sheet__body').innerHTML = categoryBody(openCat); centerSubcat(); }
  }

  // карточка товара
  function pillsHTML(p) {
    var cur = gramsInCart(p.id), list = (p.weights || [p.wmin || W_MIN, 300, 500, 1000]).filter(function (g, i, a) { return g >= (p.wmin || W_MIN) && g <= maxW(p.id) && a.indexOf(g) === i; });
    if (list.length > 4) list = [list[0], list[1], list[Math.floor(list.length / 2)], list[list.length - 1]];
    return list.map(function (g) {
      return '<button class="pill' + (g === cur ? ' is-on' : '') + '" data-action="w-set" data-id="' + esc(p.id) + '" data-g="' + g + '" aria-pressed="' + (g === cur) + '"><b>' + weightLabel(g, p) + '</b><small>≈ ' + fmt(unitPrice(p, g)) + '</small></button>';
    }).join('');
  }
  function openProduct(id) {
    var p = product(id);
    if (!p) return;
    var similar = state.data.catalog.filter(function (x) { return x.category === p.category && x.id !== p.id && x.available; }).slice(0, 10);
    var body = '<div class="hero-img">' + mediaHTML(p.image, p.emoji, catImage(p.category)) + '</div>' +
      '<h1 class="ptitle">' + esc(p.name) + '</h1><p class="muted pmeta">' + metaText(p) + '</p>' +
      (p.cut && p.available ? '<div class="pills" role="group" aria-label="Сколько положить" data-pills="' + esc(p.id) + '">' + pillsHTML(p) + '</div>' : '') +
      '<p class="pdesc">' + esc(p.description) + '</p>' + pieceNote(p) + shelfHTML('Ещё из этой категории', similar);
    var foot = '<div class="row"><span class="prices prices--big">' + priceHTML(p) + '</span><span data-sheet-qty="' + esc(p.id) + '">' + qtyControl(p) + '</span></div>';
    openPid = id;
    openSheet('product', p.name, body, foot);
    syncUrl();
  }

  // Что добавить к заказу: соседи товаров корзины по подборкам, без повторов
  function cartExtras() {
    var inCart = {}, seen = {}, list = [];
    cartLines().forEach(function (l) { inCart[l.p.id] = true; });
    (CFG.collections || []).forEach(function (c) {
      if (!c.items.some(function (id) { return inCart[id]; })) return;
      collectionItems(c).forEach(function (p) { if (!inCart[p.id] && !seen[p.id]) { seen[p.id] = true; list.push(p); } });
    });
    return list.slice(0, 10);
  }
  // корзина
  function cartSheetBody() {
    var lines = cartLines();
    if (!lines.length) return '<div class="empty"><p>В корзине пока пусто</p><button class="btn" data-action="home">Выбрать продукты</button></div>';
    return goalHTML() + lines.map(function (l) {
      return '<div class="line"><button class="line__img" data-action="open-product" data-id="' + esc(l.p.id) + '" aria-label="' + esc(l.p.name) + '">' + mediaHTML(l.p.image, '', catImage(l.p.category)) + '</button>' +
        '<div class="line__main"><div class="line__name">' + esc(l.p.name) + '</div><div class="muted">' + (l.grams ? priceText(l.p) : l.piece ? priceText(l.p) + ' · 1 ' + pieceUnit(l.p) + ' ≈ ' + pieceGrams(l.p) : fmt(l.p.price) + (l.p.weight ? ' · ' + esc(l.p.weight) : '')) + '</div>' +
        '<div class="line__foot">' + (l.grams ? weightStepper(l.p.id, l.grams) : '<div class="stepper"><button data-action="dec" data-id="' + esc(l.key) + '" aria-label="Меньше">−</button><span>' + l.qty + '</span><button data-action="inc" data-id="' + esc(l.key) + '" aria-label="Больше">+</button></div>') +
        '<b class="price">' + (l.grams || l.piece ? '≈ ' : '') + fmt(l.sum) + '</b></div></div></div>';
    }).join('') + '<button class="clear-link" data-action="clear-cart">Очистить корзину</button>' + shelfHTML('Добавить к заказу', cartExtras()) + cartNotice();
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
    return '<details class="note"><summary>' + esc(n.title) + '</summary><ul>' + items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></details>';
  }
  function cartSheetFoot() {
    if (!cartLines().length) return '';
    return (approx() ? '<p class="muted foot-note">Сумма примерная: точную стоимость уточним при взвешивании.</p>' : '') +
      '<button class="btn btn--total" data-action="checkout"><span>Оформить заказ</span><b>' + approx() + fmt(cartTotal()) + '</b></button>';
  }
  function openCart() { openSheet('cart', 'Корзина', cartSheetBody(), cartSheetFoot()); }
  function refreshCartSheet() {
    var sh = sheetEl('cart');
    if (!sh) return;
    var row = sh.querySelector('.shelf__row'), x = row ? row.scrollLeft : 0;
    sh.querySelector('.sheet__body').innerHTML = cartSheetBody();
    row = sh.querySelector('.shelf__row'); if (row) row.scrollLeft = x;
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
    if (el.tagName === 'A') {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; // «открыть в новой вкладке» оставляем браузеру
      e.preventDefault();
    }
    var a = el.dataset.action, id = el.dataset.id;
    switch (a) {
      case 'add': fly(el); setQty(id, 1); haptic('light'); break;
      case 'inc': setQty(id, (state.cart[id] || 0) + 1); haptic('select'); break;
      case 'dec': setQty(id, (state.cart[id] || 0) - 1); haptic('select'); break;
      case 'w-inc': var wg = gramsInCart(id); if (!wg) fly(el); setWeight(id, stepW(id, wg, 1)); haptic(wg ? 'select' : 'light'); break;
      case 'w-dec': setWeight(id, stepW(id, gramsInCart(id), -1)); haptic('select'); break;
      case 'w-set': if (!gramsInCart(id)) fly(el); setWeight(id, Number(el.dataset.g)); haptic('select'); break;
      case 'open-product': openProduct(id); break;
      case 'open-col': openCategory('col:' + el.dataset.col); break;
      case 'switch-cat': switchCategory(el.dataset.cat); break;
      case 'open-zone': openZone(); break;
      case 'set-zone': setZone(id); break;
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
        if (el.dataset.col) openCategory('col:' + el.dataset.col); else if (el.dataset.cat) openCategory(el.dataset.cat); else scrollToGroup(0);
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

  // товар «улетает» в корзину: видно, куда он попал
  function fly(btn) {
    var box = btn.closest('.card, .sheet'), img = box && box.querySelector('.card__img img, .hero-img img'), to = document.querySelector('#tabbar [data-action="open-cart"]');
    if (!img || !to || !img.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var a = img.getBoundingClientRect(), b = to.getBoundingClientRect(), c = document.createElement('img');
    c.src = img.currentSrc || img.src; c.className = 'fly'; c.alt = '';
    c.style.cssText = 'left:' + (a.left + a.width / 2 - 36) + 'px;top:' + (a.top + a.height / 2 - 36) + 'px';
    document.body.appendChild(c);
    var dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + 16 - (a.top + a.height / 2);
    c.animate([{ transform: 'none', opacity: 1 }, { transform: 'translate(' + dx * 0.4 + 'px,' + (dy * 0.4 - 50) + 'px) scale(.8)', opacity: 1, offset: 0.45 }, { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.2)', opacity: 0.4 }], { duration: 480, easing: 'cubic-bezier(.4,0,.6,1)' })
      .onfinish = function () {
        c.remove();
        var n = document.querySelector('.tab__n');
        if (n) n.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)' }, { transform: 'scale(1)' }], { duration: 260 });
      };
  }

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
    if (barTimer) settleBar(); // страница ещё едет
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
      // запас у границы: назад переключаем чуть позже, чтобы раздел не мигал туда-сюда
      var now = document.getElementById('grp-' + state.group);
      if (current != null && current === state.group - 1 && now && now.getBoundingClientRect().top < line + 40) return;
      if (current != null && current !== state.group) setGroup(current, true);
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
  // Сервер прислал готовую страницу товара или категории: ставим на её место такую же, но с рабочими кнопками
  function openPage() {
    booting = true;
    if (PAGE.type === 'category') openCategory(PAGE.name);
    else if (product(PAGE.id)) { openCategory(PAGE.category); openProduct(PAGE.id); }
    booting = false;
    landed = stack.length;
  }
  function start() {
    renderHeader(); renderTabbar(); measure();
    try { if (WA && WA.ready) WA.ready(); } catch (e) {}
    load().then(function (d) {
      state.data = d;
      $('#loading').hidden = true;
      // убрать из корзины то, чего уже нет в меню
      Object.keys(state.cart).forEach(function (key) {
        var main = (state.data.same || {})[key];
        if (main) { state.cart[main] = Math.min((state.cart[main] || 0) + state.cart[key], 99); delete state.cart[key]; }
      });
      Object.keys(state.cart).forEach(function (key) { if (!validKey(key)) delete state.cart[key]; });
      Object.keys(state.cart).forEach(function (key) { if (keyGrams(key) && state.cart[key]) setWeight(keyId(key), keyGrams(key)); });
      saveCart();
      renderChips(); if (!PAGE) renderCatalog(); renderTabbar(); measure();
      if (PAGE) openPage();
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
