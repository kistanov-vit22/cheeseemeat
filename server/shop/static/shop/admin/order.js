// Сборка заказа: суммы пересчитываются, пока вписывают граммы. В базу попадают после «Сохранить», там их ещё раз считает сервер.
addEventListener('DOMContentLoaded', function () {
  function rub(n) { return Math.round(n).toLocaleString('ru-RU') + ' ₽'; }
  function val(row, name) { var i = row.querySelector('.field-' + name + ' input'); return i ? i.value.trim() : ''; }
  function recount() {
    var total = Number((document.getElementById('id_delivery') || {}).value) || 0, about = false;
    document.querySelectorAll('.line-sum').forEach(function (el) {
      var row = el.closest('tr'), missing = row.querySelector('.field-is_missing input').checked, grams = val(row, 'picked_grams');
      var del = row.querySelector('.delete input'), gone = missing || (del && del.checked), kg = el.dataset.kg === '1', guess = kg && grams === '' && !gone;
      var sum = gone ? 0 : !kg ? val(row, 'price') * val(row, 'qty') : guess ? Number(el.dataset.estimate) : Math.round(val(row, 'price') * grams / 1000);
      row.classList.toggle('is-missing', missing);
      el.textContent = (guess ? '≈ ' : '') + rub(sum);
      total += sum; about = about || guess;
    });
    var out = document.querySelector('.field-total_text .order-total');
    if (out) out.textContent = (about ? '≈ ' : '') + rub(total);
  }
  if (document.querySelector('.line-sum')) {
    document.addEventListener('input', recount);
    document.addEventListener('change', recount);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy]');
    if (!b) return;
    var box = document.querySelector('.receipt'), label = b.textContent;
    function done() { b.textContent = 'Скопировано'; setTimeout(function () { b.textContent = label; }, 1500); }
    if (b.dataset.copy) navigator.clipboard.writeText(new URL(b.dataset.copy, location.href).href).then(done);
    else navigator.clipboard.writeText(box.value).then(done);
  });
});
