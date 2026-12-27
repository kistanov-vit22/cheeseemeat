/* Оформление заказа: доставка / самовывоз, слоты времени, статусы заказа */
(function () {
  'use strict';
  var A = window.App;
  if (!A) return;
  var esc = A.esc, fmt = A.fmt, $ = A.$, CFG = A.cfg, WA = A.wa, U = window.ShopUtils;

  // Статусы. В таблице владелец выбирает их из выпадающего списка — значения совпадают дословно.
  var FLOW = {
    delivery: ['Новый', 'Готовится', 'В пути', 'Выполнен'],
    pickup: ['Новый', 'Готовится', 'Готов к выдаче', 'Выполнен']
  };
  var STATUS_HINT = {
    'Новый': 'Заказ принят, скоро подтвердим',
    'Готовится': 'Собираем ваш заказ',
    'В пути': 'Курьер уже едет к вам',
    'Готов к выдаче': 'Можно забирать',
    'Выполнен': 'Заказ выполнен. Приятного аппетита!',
    'Отменён': 'Заказ отменён'
  };

  var co = null; // состояние формы оформления

  // Запрос номера работает только внутри мессенджера. Скрипт MAX подключён и в обычном браузере, но там initData пустой.
  var IN_MAX = !!(WA && WA.initData && WA.requestContact);
  var MAX_LOGO = '<svg viewBox="0 0 43 42" width="22" height="22" aria-hidden="true"><defs><linearGradient id="maxg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#4cf"/><stop offset=".5" stop-color="#53e"/><stop offset="1" stop-color="#93d"/></linearGradient></defs><path fill="url(#maxg)" fill-rule="evenodd" clip-rule="evenodd"' + ' d="M21.47 41.88c-4.11 0-6.02-.6-9.34-3-2.1 2.7-8.75 4.81-9.04 1.2 0-2.71-.6-5-1.28-7.5C1 29.5.08 26.07.08 21.1.08 9.23 9.82.3 21.36.3c11.55 0 20.6 9.37 20.6 20.91a20.6 20.6 0 0 1-20.49 20.67m.17-31.32c-5.62-.29-10 3.6-10.97 9.7-.8 5.05.62 11.2 1.83 11.52.58.14 2.04-1.04 2.95-1.95a10.4 10.4 0 0 0 5.08 1.81 10.7 10.7 0 0 0 11.19-9.97 10.7 10.7 0 0 0-10.08-11.1Z"/></svg>';

  // ---------- вспомогательное ----------
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmm(min) { return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dayDate(i) { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate() + i); }
  function dayLabel(i) {
    if (i === 0) return 'Сегодня';
    if (i === 1) return 'Завтра';
    return dayDate(i).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  // Доставка только вечером (CFG.eveningOnly): выбирают день, часов не обещаем. На сегодня принимаем до eveningUntil.
  function slotsFor(i) {
    if (CFG.eveningOnly) return [{ label: 'вечером', ok: i > 0 || new Date().getHours() < CFG.eveningUntil }];
    var now = Date.now(), base = dayDate(i), step = CFG.slotMinutes, out = [];
    for (var m = CFG.openHour * 60; m + step <= CFG.closeHour * 60; m += step) {
      var start = base.getTime() + m * 60000;
      out.push({ label: hhmm(m) + '–' + hhmm(m + step), ok: start >= now + CFG.leadMinutes * 60000 });
    }
    return out;
  }
  function firstDayWithSlots() {
    for (var i = 0; i < CFG.daysAhead; i++) if (slotsFor(i).some(function (s) { return s.ok; })) return i;
    return 0;
  }
  function rand(n) {
    var s = '', c = 'abcdefghijkmnpqrstuvwxyz23456789';
    for (var i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  function zone() { var z = A.state.data.zones; for (var i = 0; i < z.length; i++) if (z[i].id === co.zoneId) return z[i]; return null; }
  function point() { var p = A.state.data.pickup; for (var i = 0; i < p.length; i++) if (p[i].id === co.pickupId) return p[i]; return null; }
  function userUnsafe() { try { return (WA && WA.initDataUnsafe && WA.initDataUnsafe.user) || null; } catch (e) { return null; } }

  function calc() {
    var sub = A.cartTotal(), fee = 0, minOrder = 0, z = null;
    if (co.mode === 'delivery') {
      z = zone();
      if (z) {
        minOrder = Number(z.minOrder) || 0;
        var free = Number(z.freeFrom) || 0;
        fee = (free > 0 && sub >= free) ? 0 : (Number(z.price) || 0);
      }
    }
    return { sub: sub, fee: fee, total: sub + fee, minOrder: minOrder, zone: z };
  }

  // Пока покупатель заполняет форму, соединяемся с Google и просим скрипт приготовить список товаров: заказ уйдёт быстрее.
  // Ответ не важен: не получилось — заказ отправится как обычно.
  var warmAt = 0;
  function warmUp() {
    var API = CFG.ORDER_URL || CFG.API_URL;
    if (!API || CFG.server || Date.now() - warmAt < 180000) return;
    warmAt = Date.now();
    fetch(API + '?action=warm', { cache: 'no-store' }).then(function (r) { return r.text(); }).catch(function () { warmAt = 0; });
  }

  // ---------- форма ----------
  function openCheckout() {
    warmUp();
    var d = A.state.data, profile = A.store('profile') || {}, u = userUnsafe();
    var name = profile.name || (u ? [u.first_name, u.last_name].filter(Boolean).join(' ') : '');
    var pl = A.store('place') || {}; // так адрес хранила прошлая версия сайта
    var zoneId = profile.zoneId || pl.zoneId;
    var hasDelivery = d.zones.length > 0, hasPickup = d.pickup.length > 0;
    co = {
      mode: hasDelivery ? 'delivery' : 'pickup',
      zoneId: d.zones.some(function (z) { return z.id === zoneId; }) ? zoneId : (d.zones.length === 1 ? d.zones[0].id : ''),
      pickupId: d.pickup.length ? d.pickup[0].id : '',
      day: firstDayWithSlots(), slot: '',
      name: name, phone: U.formatPhone(profile.phone || ''), address: profile.address || pl.address || '', flat: profile.flat || '', comment: '',
      hasDelivery: hasDelivery, hasPickup: hasPickup, sending: false,
      key: rand(24) // по нему сервер узнаёт повторную отправку того же заказа
    };
    if (CFG.eveningOnly) co.slot = 'asap'; // сервер понимает только «asap» или часы, «вечером» дописываем в комментарий
    else if (co.day === 0 && slotsFor(0).some(function (x) { return x.ok; })) co.slot = 'asap'; // по умолчанию «как можно скорее»
    var body =
      '<div class="seg" id="co-seg"></div>' +
      '<div class="field" data-f="name"><label for="co-name">Имя</label><input id="co-name" autocomplete="name" maxlength="60" enterkeyhint="next" value="' + esc(co.name) + '"></div>' +
      '<div class="field" data-f="phone"><label for="co-phone">Телефон</label><input id="co-phone" type="tel" inputmode="tel" autocomplete="tel" enterkeyhint="next" placeholder="+7 (900) 000-00-00" value="' + esc(co.phone) + '">' +
      (IN_MAX ? '<button type="button" class="btn btn--max" data-action="co-phone">' + MAX_LOGO + '<span>Подставить номер из MAX</span></button>' : '') + '</div>' +
      '<div id="co-dyn"></div>' +
      '<div class="field"><span class="lbl">День</span><div class="slots" id="co-days"></div></div>' +
      (CFG.eveningOnly ? '<p class="hint hint--day">' + esc(CFG.eveningText) + '</p>' : '<div class="field" data-f="slot"><span class="lbl">Время</span><div class="slots" id="co-slots"></div></div>') +
      '<div class="field"><label for="co-comment">Комментарий</label><textarea id="co-comment" maxlength="300" placeholder="Пожелания к заказу или курьеру"></textarea></div>' +
      '<div class="totals" id="co-totals"></div>';
    var foot = '<div class="err" id="co-err" hidden></div><button class="btn" id="co-submit" data-action="co-submit">Заказать</button>';
    var sh = A.openSheet('checkout', 'Оформление', body, foot, { form: true });

    function take(t, e) {
      if (t.id === 'co-name') co.name = t.value;
      else if (t.id === 'co-phone') {
        // Часть клавиатур Android держит цифры «в наборе»: если в это время менять поле, они вставляют их ещё раз.
        // Маску накладываем, когда набор закончен (compositionend) или поле потеряло фокус.
        if (!(e && e.isComposing)) maskPhone(t, e);
        co.phone = t.value;
      }
      else if (t.id === 'co-flat') co.flat = t.value;
      else if (t.id === 'co-address') { co.address = t.value; suggest(t.value); }
      else if (t.id === 'co-comment') co.comment = t.value;
      clearErr(t.closest('.field'));
      if (t.id !== 'co-comment') saveProfileSoon(); // запоминаем, даже если заказ не оформили
    }
    sh.addEventListener('input', function (e) { take(e.target, e); });
    sh.addEventListener('pointerdown', warmUp); // форму держали открытой дольше трёх минут: готовим заново
    sh.addEventListener('compositionend', function (e) { if (e.target.id === 'co-phone') take(e.target); });
    sh.addEventListener('focusout', function (e) { if (e.target.id === 'co-phone' && e.target.value !== U.formatPhone(e.target.value, true)) take(e.target); });
    sh.addEventListener('change', function (e) {
      if (/^co-(name|phone|flat|address)$/.test(e.target.id)) take(e.target); // автозаполнение иногда присылает только change
      if (e.target.id === 'co-zone') { co.zoneId = e.target.value; saveProfileSoon(); clearErr(e.target.closest('.field')); renderDyn(); renderTotals(); }
      if (e.target.id === 'co-point') { co.pickupId = e.target.value; clearErr(e.target.closest('.field')); renderDyn(); }
    });
    renderSeg(); renderDyn(); renderDays(); renderSlots(); renderTotals();
  }

  // Маска: меняем поле, только если вид отличается, и возвращаем курсор к той же цифре.
  function maskPhone(inp, e) {
    var raw = inp.value, del = !!(e && e.inputType && e.inputType.indexOf('delete') === 0);
    var caret = inp.selectionStart, atEnd = caret == null || caret >= raw.length;
    if (del && !atEnd && raw.replace(/\D/g, '') === co.phone.replace(/\D/g, '')) { // стёрли скобку или дефис: убираем цифру перед ними
      if (e.inputType === 'deleteContentForward') { // клавиша Delete: убираем цифру после
        var next = raw.slice(caret).search(/\d/);
        if (next >= 0) raw = raw.slice(0, caret + next) + raw.slice(caret + next + 1);
      }
      var cutAt = e.inputType === 'deleteContentForward' ? -1 : raw.slice(0, caret).search(/\d\D*$/);
      if (cutAt > 1) { raw = raw.slice(0, cutAt) + raw.slice(cutAt + 1); caret = cutAt; }
    }
    var out = U.formatPhone(raw, del);
    if (out === raw) return;
    var before = raw.slice(0, caret || 0).replace(/\D/g, '').length;
    inp.value = out;
    var pos = out.length;
    if (!atEnd) { pos = 0; for (var n = 0; pos < out.length && n < before; pos++) if (/\d/.test(out.charAt(pos))) n++; }
    try { inp.setSelectionRange(pos, pos); } catch (x) {}
  }

  // Подсказки адреса DaData: включаются, когда в config.js вписан dadataToken. Без ключа поле работает как обычное.
  var sugTimer, sugSeq = 0;
  function suggest(v) {
    clearTimeout(sugTimer);
    var seq = ++sugSeq;
    if (!CFG.dadataToken) return;
    if (v.trim().length < 3) { paintSuggest([]); return; }
    sugTimer = setTimeout(function () {
      var q = { query: v, count: 5 };
      if (CFG.dadataCity) { q.locations = [{ city: CFG.dadataCity }]; q.restrict_value = true; }
      fetch('https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/address', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Token ' + CFG.dadataToken }, body: JSON.stringify(q)
      }).then(function (r) { return r.json(); })
        .then(function (r) { if (seq === sugSeq) paintSuggest((r.suggestions || []).map(function (x) { return x.value; })); })
        .catch(function () { if (seq === sugSeq) paintSuggest([]); });
    }, 250);
  }
  function paintSuggest(list) {
    var el = $('#co-suggest'); if (!el) return;
    el.innerHTML = list.map(function (v) { return '<button type="button" data-action="co-suggest" data-v="' + esc(v) + '">' + esc(v) + '</button>'; }).join('');
    el.hidden = !list.length;
  }

  var saveTimer;
  function saveProfileSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveProfile, 400); }
  function saveProfile() {
    var old = A.store('profile') || {};
    A.store('profile', {
      name: co.name.trim() || old.name || '',
      phone: co.phone.trim() || old.phone || '',
      address: co.address.trim() || old.address || '',
      flat: co.flat.trim(), zoneId: co.zoneId
    });
  }

  function renderSeg() {
    var el = $('#co-seg'); if (!el) return;
    if (!(co.hasDelivery && co.hasPickup)) { el.hidden = true; return; }
    el.innerHTML =
      '<button type="button" data-action="co-mode" data-v="delivery" class="' + (co.mode === 'delivery' ? 'is-on' : '') + '">Доставка</button>' +
      '<button type="button" data-action="co-mode" data-v="pickup" class="' + (co.mode === 'pickup' ? 'is-on' : '') + '">Самовывоз</button>';
  }

  function renderDyn() {
    var el = $('#co-dyn'); if (!el) return;
    var d = A.state.data, html = '';
    // поля ниже создаём заново, поэтому ошибки, которые ещё не исправлены, возвращаем на место
    var errs = Array.prototype.map.call(el.querySelectorAll('.is-bad'), function (f) { return [f.dataset.f, f.querySelector('.err').textContent]; });
    if (co.mode === 'delivery') {
      html += '<div class="field" data-f="zone"><label for="co-zone">Район доставки</label><select id="co-zone">' + (zone() ? '' : '<option value="" disabled selected>Выберите район</option>') +
        d.zones.map(function (z) {
          var price = Number(z.price) ? fmt(z.price) : 'бесплатно';
          return '<option value="' + esc(z.id) + '"' + (z.id === co.zoneId ? ' selected' : '') + '>' + esc(z.name) + ' · ' + price + '</option>';
        }).join('') + '</select></div>';
      var z = zone();
      if (z) {
        var bits = [];
        if (z.eta && !CFG.eveningOnly) bits.push('Время доставки: ' + esc(z.eta));
        if (Number(z.minOrder)) bits.push('Минимальный заказ: ' + fmt(z.minOrder));
        if (Number(z.freeFrom)) bits.push('Бесплатно от ' + fmt(z.freeFrom));
        if (bits.length) html += '<p class="hint">' + bits.join(' · ') + '</p>';
      }
      html += '<div class="field" data-f="address"><label for="co-address">Улица и дом</label><input id="co-address" autocomplete="address-line1" maxlength="150" enterkeyhint="next" placeholder="Например: 9 Мая, 58" value="' + esc(co.address) + '"><div class="suggest" id="co-suggest" hidden></div></div>' +
        '<div class="field" data-f="flat"><label for="co-flat">Квартира, подъезд, этаж</label><input id="co-flat" autocomplete="address-line2" maxlength="45" placeholder="Если частный дом, оставьте пустым" value="' + esc(co.flat) + '"></div>';
    } else {
      html += '<div class="field" data-f="point"><label for="co-point">Где забрать</label><select id="co-point">' +
        d.pickup.map(function (p) {
          return '<option value="' + esc(p.id) + '"' + (p.id === co.pickupId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
        }).join('') + '</select></div>';
      var p = point();
      if (p) html += '<p class="hint">' + esc(p.address) + (p.hours ? ' · ' + esc(p.hours) : '') + '</p>';
    }
    el.innerHTML = html;
    errs.forEach(function (x) { bad(x[0], x[1]); });
    if (!document.querySelector('.is-bad')) showErr('');
  }

  function renderDays() {
    var el = $('#co-days'); if (!el) return;
    var html = '';
    for (var i = 0; i < CFG.daysAhead; i++) {
      html += '<button type="button" class="slot' + (co.day === i ? ' is-on' : '') + '"' + (CFG.eveningOnly && !slotsFor(i)[0].ok ? ' disabled' : '') + ' data-action="co-day" data-i="' + i + '">' + esc(dayLabel(i)) + '</button>';
    }
    el.innerHTML = html;
  }

  function renderSlots() {
    var el = $('#co-slots'); if (!el) return;
    var slots = slotsFor(co.day);
    var any = slots.some(function (s) { return s.ok; });
    if (co.slot === 'asap' ? !(co.day === 0 && any) : (co.slot && !slots.some(function (s) { return s.ok && s.label === co.slot; }))) co.slot = '';
    var html = '';
    if (co.day === 0 && any) html += '<button type="button" class="slot' + (co.slot === 'asap' ? ' is-on' : '') + '" data-action="co-slot" data-v="asap">Как можно скорее</button>';
    html += slots.map(function (s) {
      return '<button type="button" class="slot' + (co.slot === s.label ? ' is-on' : '') + '"' + (s.ok ? '' : ' disabled') + ' data-action="co-slot" data-v="' + esc(s.label) + '">' + s.label + '</button>';
    }).join('');
    if (co.slot === 'asap') html += '<p class="hint" style="width:100%">Как можно скорее: ' + esc(CFG.asapText || 'в течение 1–2 часов') + '. Подтвердим время по телефону.</p>';
    if (!any) html += '<p class="hint" style="width:100%">На этот день свободного времени нет, выберите другой день</p>';
    el.innerHTML = html;
  }

  function renderTotals() {
    var el = $('#co-totals'); if (!el) return;
    var c = calc(), html = '';
    html += '<div class="row"><span>Товары</span><span>' + A.approx() + fmt(c.sub) + '</span></div>';
    if (co.mode === 'delivery') {
      html += '<div class="row"><span>Доставка</span><span>' + (!c.zone ? 'выберите район' : c.fee ? fmt(c.fee) : 'бесплатно') + '</span></div>';
      var free = c.zone ? Number(c.zone.freeFrom) || 0 : 0;
      if (free > 0 && c.sub < free) html += '<p class="hint">Добавьте товаров на ' + fmt(free - c.sub) + ', и доставка будет бесплатной</p>';
      if (c.minOrder > c.sub) html += '<p class="err">Минимальный заказ для этого района: ' + fmt(c.minOrder) + '</p>';
    }
    html += '<div class="row big"><span>Итого</span><span>' + A.approx() + fmt(c.total) + '</span></div>';
    if (A.approx()) html += '<p class="hint">Сумма примерная: точную посчитаем после нарезки</p>';
    el.innerHTML = html;
    var btn = $('#co-submit'); if (btn) btn.textContent = 'Заказать · ' + A.approx() + fmt(c.total);
  }

  function showErr(msg) { var e = $('#co-err'); if (!e) return; e.textContent = msg || ''; e.hidden = !msg; }
  // ошибку пишем прямо под полем
  function bad(f, msg) {
    var el = document.querySelector('.sheet[data-sheet="checkout"] [data-f="' + f + '"]'); if (!el) return;
    el.classList.add('is-bad');
    var inp = el.querySelector('input, select'); if (inp) inp.setAttribute('aria-invalid', 'true');
    var p = el.querySelector('.err') || el.appendChild(document.createElement('p'));
    p.className = 'err'; p.textContent = msg;
  }
  function clearErr(el) {
    if (!el || !el.classList.contains('is-bad')) return;
    el.classList.remove('is-bad');
    var p = el.querySelector('.err'), inp = el.querySelector('[aria-invalid]');
    if (p) p.remove();
    if (inp) inp.removeAttribute('aria-invalid');
    if (!document.querySelector('.is-bad')) showErr('');
  }

  // Возвращает текст общей ошибки или пустую строку. Ошибки полей показывает на местах.
  function validate() {
    var c = calc(), fields = 0;
    document.querySelectorAll('.is-bad').forEach(clearErr);
    function need(ok, f, msg) { if (!ok) { bad(f, msg); fields++; } }
    need(co.name.trim().length >= 2, 'name', 'Напишите, как к вам обращаться');
    need(U.isPhone(co.phone), 'phone', 'Проверьте номер: после +7 должно быть 10 цифр');
    if (co.mode === 'delivery') {
      need(!!co.zoneId, 'zone', 'Выберите район доставки');
      need(U.isStreet(co.address), 'address', 'Укажите улицу и номер дома, например: 9 Мая, 58');
    } else need(!!co.pickupId, 'point', 'Выберите, где забрать заказ');
    need(!!co.slot, 'slot', 'Выберите время');
    if (CFG.eveningOnly && !slotsFor(co.day)[0].ok) { co.day = firstDayWithSlots(); renderDays(); return 'На сегодня заказы уже не принимаем. Поставили следующий день, проверьте и отправьте ещё раз'; }
    if (!A.cartLines().length) return 'В корзине нет товаров';
    if (fields) {
      var first = document.querySelector('.is-bad'), inp = first.querySelector('input, select');
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (inp) inp.focus({ preventScroll: true });
      return fields > 1 ? 'Проверьте поля, отмеченные красным' : 'Проверьте поле, отмеченное красным';
    }
    if (co.mode === 'delivery' && c.minOrder > c.sub) return 'Минимальный заказ ' + fmt(c.minOrder) + '. Добавьте товаров ещё на ' + fmt(c.minOrder - c.sub);
    return '';
  }

  // ---------- отправка ----------
  // Вес нарезки дублируем в комментарий: так он дойдёт до магазина при любой версии скрипта приёма заказов.
  function orderComment() {
    if (CFG.server) return co.comment.trim(); // свой сервер получает вес отдельным полем
    var cut = A.cartLines().filter(function (l) { return l.grams; });
    var text = [CFG.eveningOnly ? 'Доставка вечером.' : '', co.comment.trim()].filter(Boolean).join(' ');
    if (!cut.length) return text;
    var list = cut.map(function (l) { return l.p.name.replace(/^Сыр /, '') + ' ' + l.weight + (l.qty > 1 ? ' ×' + l.qty : ''); }).join('; ');
    return (text ? text + '\n' : '') + 'ВЕС: ' + list + '. Итого с весом ≈ ' + calc().total + ' ₽';
  }

  function fullAddress() {
    var flat = co.flat.trim();
    return co.address.trim() + (flat ? ', ' + (/^\d+$/.test(flat) ? 'кв. ' : '') + flat : '');
  }

  function payload() {
    return {
      action: 'order',
      items: A.cartLines().map(function (l) { return l.grams ? { id: l.p.id, qty: l.qty, grams: l.grams } : { id: l.p.id, qty: l.qty }; }),
      mode: co.mode, zoneId: co.mode === 'delivery' ? co.zoneId : '', pickupId: co.mode === 'pickup' ? co.pickupId : '',
      date: ymd(dayDate(co.day)), slot: co.slot,
      name: co.name.trim(), phone: co.phone.trim(), address: co.mode === 'delivery' ? fullAddress() : '',
      comment: orderComment(), key: co.key,
      initData: (WA && WA.initData) || ''
    };
  }

  function slotText() {
    return dayLabel(co.day).toLowerCase() + ', ' + (CFG.eveningOnly ? 'вечером' : co.slot === 'asap' ? 'как можно скорее' : co.slot);
  }

  function localOrder(id, token, serverOrder) {
    var c = calc(), z = zone(), p = point();
    var cut = !!A.approx(); // с нарезкой верим своему расчёту: старый скрипт считает цену за кг за штуку
    if (cut && !CFG.server) serverOrder = null;
    return {
      approx: cut,
      id: id, token: token, createdAt: Date.now(), mode: co.mode, status: 'Новый',
      total: serverOrder && serverOrder.total != null ? serverOrder.total : c.total,
      fee: serverOrder && serverOrder.delivery != null ? serverOrder.delivery : c.fee,
      slot: slotText(),
      where: co.mode === 'delivery' ? (fullAddress() + (z ? ' (' + z.name + ')' : '')) : (p ? p.name + ', ' + p.address : ''),
      items: A.cartLines().map(function (l) { return { id: l.p.id, grams: l.grams, name: l.p.name + (l.grams ? ', ' + l.weight : ''), qty: l.qty, sum: l.sum }; })
    };
  }

  function submit() {
    if (co.sending) return;
    var err = validate();
    if (err) { showErr(err); A.haptic('error'); return; }
    showErr('');
    co.sending = true;
    var btn = $('#co-submit'); btn.disabled = true; btn.classList.add('is-loading'); btn.innerHTML = '<span class="spin" aria-hidden="true"></span><span>Отправляем…</span>';
    A.progress.start();

    var p;
    var API = CFG.ORDER_URL || CFG.API_URL; // ORDER_URL: тест — каталог из демо, а заказ уходит в таблицу
    if (!API) {
      p = new Promise(function (res) { setTimeout(function () { res({ ok: true, order: { id: 'D' + (1000 + Math.floor(Math.random() * 9000)), token: rand(12) } }); }, 600); });
    } else {
      p = fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload()) })
        .then(function (r) { return r.json(); });
    }
    p = p.then(function (r) { A.progress.done(); return r; }, function (e) { A.progress.done(); throw e; });
    p.then(function (res) {
      if (!res || res.error || !res.order) throw new Error((res && res.error) || 'Не удалось отправить заказ');
      var o = localOrder(res.order.id, res.order.token, res.order);
      var list = A.store('orders') || [];
      list.unshift(o);
      A.store('orders', list.slice(0, 30));
      clearTimeout(saveTimer); saveProfile();
      A.clearCart();
      A.closeSheet('checkout'); A.closeSheet('cart');
      A.haptic('success');
      openOrder(o.id);
    }).catch(function (e) {
      co.sending = false;
      btn.disabled = false; btn.classList.remove('is-loading'); renderTotals();
      showErr(errText(e));
      A.haptic('error');
    });
  }

  function errText(e) {
    var m = (e && e.message) || '';
    // скрипт приёма заказов не нашёл товары в своей таблице: покупатель тут ни при чём
    if (/нет доступных/i.test(m)) return 'Магазин пока не смог принять заказ. Корзина и адрес сохранены, попробуйте чуть позже.';
    if (e instanceof TypeError || e instanceof SyntaxError || !m) return 'Не получилось связаться с магазином. Проверьте интернет и повторите, корзина сохранена.';
    return m;
  }

  // ---------- номер из MAX ----------
  function phoneFromMax(btn) {
    function fail(code) {
      bad('phone', /refused/.test(code) ? 'Вы не поделились номером. Введите его вручную.' : 'MAX не передал номер. Введите его вручную.');
      var i = $('#co-phone'); if (i) i.focus();
    }
    clearErr(btn.closest('.field'));
    btn.disabled = true;
    Promise.resolve().then(function () { return WA.requestContact(); }).then(function (r) {
      if (!r || !r.phone) { fail((r && r.error && r.error.code) || ''); return; }
      co.phone = U.formatPhone('+' + String(r.phone).replace(/\D/g, ''));
      var i = $('#co-phone'); if (i) i.value = co.phone;
      saveProfileSoon();
    }).catch(function (e) { fail(String((e && e.error && e.error.code) || (e && e.code) || e)); })
      .then(function () { btn.disabled = false; });
  }

  // ---------- заказы и статусы ----------
  function orders() { return A.store('orders') || []; }
  function saveOrder(o) {
    var list = orders();
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(o.id)) list[i] = o;
    A.store('orders', list);
  }
  function findOrder(id) { var l = orders(); for (var i = 0; i < l.length; i++) if (String(l[i].id) === String(id)) return l[i]; return null; }
  function isFinal(o) { return o.status === 'Выполнен' || o.status === 'Отменён'; }

  function refreshOrder(o) {
    if (isFinal(o)) return Promise.resolve(o);
    var API = CFG.ORDER_URL || CFG.API_URL;
    if (!API) { // демо: статус «двигается» сам каждые 20 секунд
      var flow = FLOW[o.mode], idx = Math.min(Math.floor((Date.now() - o.createdAt) / 20000), flow.length - 1);
      o.status = flow[idx]; saveOrder(o); return Promise.resolve(o);
    }
    return fetch(API + '?action=status&id=' + encodeURIComponent(o.id) + '&token=' + encodeURIComponent(o.token), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) { if (res && res.status) { o.status = res.status; saveOrder(o); } return o; })
      .catch(function () { return o; });
  }

  function badgeClass(s) { return s === 'Выполнен' ? ' is-done' : (s === 'Отменён' ? ' is-cancel' : ''); }

  function orderBody(o) {
    var flow = FLOW[o.mode] || FLOW.delivery, html = '';
    html += '<div class="row"><span class="badge' + badgeClass(o.status) + '">' + esc(o.status) + '</span><span class="muted">' + new Date(o.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</span></div>';
    html += '<p style="margin-top:8px">' + esc(STATUS_HINT[o.status] || '') + '</p>';
    if (o.status !== 'Отменён') {
      var cur = flow.indexOf(o.status);
      html += '<ul class="track">' + flow.map(function (s, i) {
        return '<li class="' + (i < cur ? 'is-done' : (i === cur ? (s === 'Выполнен' ? 'is-done' : 'is-now') : '')) + '">' + esc(s) + '</li>';
      }).join('') + '</ul>';
    }
    html += '<div class="line"><div class="muted">' + (o.mode === 'delivery' ? 'Доставка' : 'Самовывоз') + ' · ' + esc(o.slot) + '</div><div>' + esc(o.where) + '</div></div>';
    html += (o.items || []).map(function (it) {
      return '<div class="line row"><span>' + esc(it.name) + ' × ' + it.qty + '</span><span>' + fmt(it.sum) + '</span></div>';
    }).join('');
    if (o.mode === 'delivery') html += '<div class="line row"><span>Доставка</span><span>' + (o.fee ? fmt(o.fee) : 'бесплатно') + '</span></div>';
    html += '<div class="row big" style="padding-top:10px;font-weight:700;font-size:17px"><span>Итого</span><span>' + (o.approx ? '≈ ' : '') + fmt(o.total) + '</span></div>';
    html += '<button class="btn" style="margin-top:14px" data-action="order-repeat" data-id="' + esc(o.id) + '">Повторить заказ</button>';
    if (CFG.supportPhone) html += '<p class="hint" style="margin-top:12px">Вопросы по заказу: ' + esc(CFG.supportPhone) + '</p>';
    return html;
  }

  var pollTimer = null;
  function openOrder(id) {
    var o = findOrder(id);
    if (!o) { A.toast('Заказ не найден на этом устройстве'); return; }
    var sh = A.openSheet('order', 'Заказ №' + o.id, orderBody(o), '');
    var f = sh.querySelector('.sheet__foot'); if (f) f.remove();
    function tick() {
      var cur = findOrder(id);
      if (!cur || !A.sheetEl('order')) { clearInterval(pollTimer); return; }
      refreshOrder(cur).then(function (u) {
        var s = A.sheetEl('order');
        if (s) s.querySelector('.sheet__body').innerHTML = orderBody(u);
        if (isFinal(u)) clearInterval(pollTimer);
      });
    }
    clearInterval(pollTimer);
    tick();
    pollTimer = setInterval(tick, 15000);
  }

  function openOrders() {
    var list = orders();
    if (!list.length) {
      A.openSheet('orders', 'Мои заказы', '<div class="empty"><p>Здесь появятся ваши заказы: состав, сумма и статус.</p><button class="btn" data-action="home">Выбрать продукты</button></div>', '');
      return;
    }
    var sh = A.openSheet('orders', 'Мои заказы', '<div id="orders-list"></div>', '');
    var f = sh.querySelector('.sheet__foot'); if (f) f.remove();
    function paint() {
      var el = $('#orders-list'); if (!el) return;
      el.innerHTML = orders().map(function (o) {
        return '<div class="order-card" data-action="order-open" data-id="' + esc(o.id) + '"><div class="row"><b>№' + esc(o.id) + '</b><span class="badge' + badgeClass(o.status) + '">' + esc(o.status) + '</span></div>' +
          '<div class="muted" style="margin-top:4px">' + esc(o.slot) + ' · ' + fmt(o.total) + '</div>' +
          '<button class="btn btn--ghost btn--sm" style="margin-top:8px" data-action="order-repeat" data-id="' + esc(o.id) + '">Повторить заказ</button></div>';
      }).join('');
    }
    paint();
    var box = $('#orders-list'); if (box) box.classList.add('is-sync');
    A.progress.start();
    Promise.all(orders().map(refreshOrder)).then(function () { A.progress.done(); paint(); if (box) box.classList.remove('is-sync'); },
      function () { A.progress.done(); if (box) box.classList.remove('is-sync'); });
  }

  function repeatOrder(id) {
    var o = findOrder(id); if (!o) return;
    var cat = A.state.data.catalog, added = 0, missing = [];
    (o.items || []).forEach(function (it) {
      var p = null, id = (A.state.data.same || {})[it.id] || it.id;
      for (var i = 0; i < cat.length; i++) if ((it.id && cat[i].id === id) || (!it.id && cat[i].name === it.name)) { p = cat[i]; break; }
      var key = p ? (p.cut ? p.id + '@' + (it.grams || 1000) : p.id) : '';
      if (p && A.validKey(key)) {
        if (p.cut) A.setWeight(p.id, A.gramsInCart(p.id) + (it.grams || 1000) * it.qty);
        else A.setQty(key, (A.state.cart[key] || 0) + it.qty);
        added++;
      } else missing.push(it.name);
    });
    A.closeSheet('order', true); A.closeSheet('orders', true);
    if (!added) { A.toast('Этих товаров сейчас нет в наличии'); return; }
    A.toast(missing.length ? 'Добавили в корзину. Нет в наличии: ' + missing.join(', ') : 'Заказ добавлен в корзину');
    A.haptic('success');
    A.openCart();
  }

  // ---------- подключение к каталогу ----------
  A.onCheckout = openCheckout;
  A.onAction = function (a, el) {
    switch (a) {
      case 'co-mode': if (co) { co.mode = el.dataset.v; renderSeg(); renderDyn(); renderTotals(); A.haptic('select'); } break;
      case 'co-day': if (co) { co.day = Number(el.dataset.i); renderDays(); renderSlots(); A.haptic('select'); } break;
      case 'co-slot': if (co) { co.slot = el.dataset.v; renderSlots(); var f = document.querySelector('[data-f="slot"]'); clearErr(f); A.haptic('select'); } break;
      case 'co-phone': phoneFromMax(el); break;
      case 'co-suggest':
        co.address = el.dataset.v; $('#co-address').value = co.address; paintSuggest([]); clearErr(el.closest('.field')); saveProfileSoon(); $('#co-flat').focus();
        break;
      case 'co-submit': submit(); break;
      case 'open-orders': openOrders(); break;
      case 'order-open': openOrder(el.dataset.id); break;
      case 'order-repeat': repeatOrder(el.dataset.id); break;
    }
  };
  A.onReady = function () {
    // Диплинк https://max.ru/<бот>?startapp=order_<номер>
    try {
      var sp = WA && WA.initDataUnsafe && WA.initDataUnsafe.start_param;
      if (sp && String(sp).indexOf('order_') === 0) {
        var id = String(sp).slice(6);
        if (findOrder(id)) openOrder(id); else openOrders();
      }
    } catch (e) {}
  };
  // если каталог уже загрузился раньше, чем подключился этот файл
  if (A.state && A.state.data && A.state.data.catalog.length) A.onReady();
})();
