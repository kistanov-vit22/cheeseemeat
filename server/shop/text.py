"""Мелочи для текста: адрес страницы из русского названия, рубли."""
from django.utils.text import slugify

LETTERS = dict(zip('абвгдеёжзийклмнопрстуфхцчшщъыьэюя', (
    'a b v g d e e zh z i y k l m n o p r s t u f h c ch sh sch  y  e yu ya').split(' ')))


def make_slug(name, limit=80):
    slug = slugify(''.join(LETTERS.get(c, c) for c in name.lower()))
    return slug[:limit].strip('-') or 'tovar'


def unique_slug(model, name, pk=None):
    base = slug = make_slug(name)
    n = 1
    while model.objects.filter(slug=slug).exclude(pk=pk).exists():
        n += 1
        slug = f'{base}-{n}'
    return slug


def digits(n):
    return f'{n:,}'.replace(',', '\u00a0')


def rub(n):
    return digits(n) + '\u00a0₽'


def half_up(num, den):
    """num/den, половина вверх: так же округляет Math.round на сайте."""
    return (2 * num + den) // (2 * den)
