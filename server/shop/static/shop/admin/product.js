// Показываем только поля выбранного способа продажи
addEventListener('DOMContentLoaded', function () {
  var sale = document.getElementById('id_sale');
  if (!sale) return;
  function paint() {
    document.querySelector('.sale-weight').hidden = sale.value !== 'weight';
    document.querySelector('.sale-piece').hidden = sale.value !== 'piece';
    document.querySelector('.field-weight_text').hidden = sale.value !== 'unit';
  }
  sale.addEventListener('change', paint);
  paint();
});
