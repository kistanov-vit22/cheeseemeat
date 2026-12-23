const test = require('node:test');
const assert = require('node:assert');
const U = require('../utils.js');

test('телефон: любой привычный ввод даёт один вид', () => {
  for (const v of ['9969374759', '89969374759', '79969374759', '+7 996 937-47-59', '+7 (89969374759'])
    assert.equal(U.formatPhone(v), '+7 (996) 937-47-59', v);
});
test('телефон: набор и стирание по одной цифре', () => {
  let v = '';
  for (const c of '89969374759') v = U.formatPhone(v + c);
  assert.equal(v, '+7 (996) 937-47-59');
  for (let i = 0; i < 20 && v; i++) v = U.formatPhone(v.slice(0, -1), true);
  assert.equal(v, '');
});
test('телефон: номер другой страны не портим', () => {
  assert.equal(U.formatPhone('+375291234567'), '+375291234567');
  assert.ok(U.isPhone('+375291234567'));
});
test('телефон: проверка', () => {
  assert.ok(U.isPhone('+7 (996) 937-47-59'));
  for (const v of ['', '9', '+7 (996) 937-47-5', '+7 (000) 000-00-00']) assert.ok(!U.isPhone(v), v);
});
test('адрес: нужна улица и дом', () => {
  for (const v of ['9 Мая, 58/3', 'ул Московская д 75', 'Ленина 1']) assert.ok(U.isStreet(v), v);
  for (const v of ['Лвтволвтв', '9 Мая', '12345', '']) assert.ok(!U.isStreet(v), v);
});
test('поиск: окончания, е/ё, порядок', () => {
  assert.ok(U.score('Колбасы', 'Колбаса «Докторская»'));
  assert.ok(U.score('варёные колбасы', 'Вареные колбасы'));
  assert.ok(U.score('сыры', 'Сыр «Маасдам»') > U.score('сыры', 'Сырокопчёная'));
  assert.equal(U.score('колбаса сыр', 'Колбаса «Докторская»'), 0);
});
test('вид мяса берём только из текста', () => {
  assert.deepEqual(U.detectMeat('Пельмени «Пуговки» свино-говяжьи'), ['pork', 'beef']);
  assert.deepEqual(U.detectMeat('Колбаса «Краковская» гов.-свин.'), ['pork', 'beef']);
  assert.deepEqual(U.detectMeat('Пельмени «Домашние» с мясной начинкой'), []);
});

test('поиск: сгущёнка, сало без салями, первое слово выше', () => {
  assert.ok(U.score('сгущенка', 'Молоко сгущённое «Рогачёвъ»') > 0);
  assert.ok(U.score('сало', 'Сало домашнее') > 0);
  assert.strictEqual(U.score('сало', 'Салями «Австрийская»'), 0);
  assert.strictEqual(U.score('сало', 'Салат «Чука»'), 0);
  assert.ok(U.score('салями', 'Сыр «Салями»') > 0);
  assert.ok(U.rank('сыр', 'Сыр «Гауда»') > U.rank('сыр', 'Котлеты с ветчиной и сыром'));
  assert.ok(U.rank('молоко', 'Молоко «Нарада»') > U.rank('молоко', 'Колбаса «Вязанка» с молоком'));
});

test('поиск: опечатки исправляем, чужие слова не трогаем', () => {
  const w = {}; new Function('window', require('fs').readFileSync(require('path').join(__dirname, '..', 'demo-data.js'), 'utf8'))(w);
  const names = w.DEMO_DATA.catalog.map(p => p.name + ' ' + p.category).join(' ');
  const text = names + ' ' + w.DEMO_DATA.catalog.map(p => p.description).join(' ');
  const fix = { 'калбаса': 'колбаса', 'пелмени': 'пельмени', 'пильмени': 'пельмени', 'малако': 'молоко', 'сасиски': 'сосиски', 'сыр гуада': 'сыр гауда', 'пармизан': 'пармезан', 'халадец': 'холодец', 'чорный': 'черный' };
  for (const q in fix) assert.strictEqual(U.correct(q, text, names), fix[q], q);
  for (const q of ['колбаса', 'сыр', 'телефон', 'сигареты', 'водка', 'торт', 'виски', 'морковь', 'айфон', 'цццц', 'лук']) assert.strictEqual(U.correct(q, text, names), '', q);
});
