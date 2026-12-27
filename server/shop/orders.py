"""Приём заказа. Составу верим, ценам, доставке и доступности товаров с телефона покупателя нет."""
import re
import secrets
from datetime import date as Date, timedelta

from django.db import transaction
from django.utils import timezone

from .models import Order, OrderItem, PickupPoint, Product, ShopSettings, Zone
from .text import rub


class OrderError(Exception):
    """Текст показываем покупателю."""


def text(data, key, limit):
    value = data.get(key)
    return value.replace('\x00', '').strip()[:limit] if isinstance(value, str) else ''


def is_phone(value):  # как isPhone в utils.js
    digits = re.sub(r'\D', '', value)
    if value.startswith('+') and not digits.startswith('7'):
        return 10 <= len(digits) <= 15
    return bool(re.fullmatch(r'7[3489]\d{9}', digits))


def read_items(raw):
    if not isinstance(raw, list) or not raw or len(raw) > 100:
        raise OrderError('В корзине нет товаров')
    wanted = []
    for it in raw:
        try:
            code, qty, grams = str(it['id']), int(it['qty']), int(it.get('grams') or 0)
        except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
            raise OrderError('Не удалось прочитать корзину. Обновите страницу')
        if not 1 <= qty <= 99:
            raise OrderError('Одного товара можно заказать не больше 99')
        wanted.append((code, qty, grams))
    found = {p.code: p for p in Product.objects.select_related('category__section', 'same_as__category__section').filter(code__in=[w[0] for w in wanted])}
    items, gone = [], []
    for code, qty, grams in wanted:
        product = found.get(code)
        product = product and (product.same_as or product)
        if not product or not product.can_order:
            gone.append(product.name if product else 'один из товаров')
        elif not product.valid_grams(grams):
            raise OrderError(f'У товара «{product.name}» изменился вес на выбор. Обновите страницу и добавьте его снова')
        else:
            items.append(OrderItem(qty=qty).fill_from(product, grams))
    if gone:
        raise OrderError('Закончились: ' + ', '.join(gone) + '. Обновите страницу, остальное в корзине сохранится')
    return items


def read_day(data, shop, now):
    today = now.date()
    try:
        day = Date.fromisoformat(text(data, 'date', 10))
    except ValueError:
        raise OrderError('Выберите день')
    if not today <= day < today + timedelta(days=shop.days_ahead):
        raise OrderError('На этот день заказать нельзя, выберите другой')
    slot = text(data, 'slot', 20)
    if shop.evening_only:
        if day == today and now.hour >= shop.evening_until:
            raise OrderError('На сегодня заказы уже не принимаем, выберите другой день')
        return day, 'вечером'
    if slot == 'asap':
        return day, 'как можно скорее'
    if not re.fullmatch(r'\d{2}:\d{2}–\d{2}:\d{2}', slot):
        raise OrderError('Выберите время')
    return day, slot


def create_order(data, now=None):
    now = timezone.localtime(now)
    key = text(data, 'key', 40) or None
    done = key and Order.objects.filter(client_key=key).first()
    if done:
        return done

    shop = ShopSettings.load()
    name, phone = text(data, 'name', 60), text(data, 'phone', 25)
    if len(name) < 2 or not is_phone(phone):
        raise OrderError('Проверьте имя и телефон')
    items = read_items(data.get('items'))
    subtotal = sum(i.sum for i in items)
    day, slot = read_day(data, shop, now)
    order = Order(name=name, phone=phone, date=day, slot=slot, comment=text(data, 'comment', 300), client_key=key, token=secrets.token_hex(8))

    if data.get('mode') == 'pickup':
        point = PickupPoint.objects.filter(is_active=True, pk__in=[p for p in [text(data, 'pickupId', 10)] if p.isdecimal()]).first()
        if not point:
            raise OrderError('Выберите, где забрать заказ')
        order.mode, order.address = Order.Mode.PICKUP, f'{point.name}, {point.address}'
    else:
        zone = Zone.objects.filter(is_active=True, code=text(data, 'zoneId', 40)).first()
        if not zone:
            raise OrderError('Выберите район доставки')
        if subtotal < zone.min_order:
            raise OrderError(f'Минимальный заказ для этого района: {rub(zone.min_order)}')
        address = text(data, 'address', 200)
        if len(address) < 5:
            raise OrderError('Укажите улицу и номер дома')
        order.zone, order.address, order.delivery = zone, f'{address} ({zone.name})', zone.fee(subtotal)
    order.total = order.ordered_total = subtotal + order.delivery

    with transaction.atomic():
        # Строка настроек заперта до конца записи, поэтому номера не повторяются, а повторная отправка видит первый заказ
        counter = ShopSettings.objects.select_for_update().get(pk=1)
        done = key and Order.objects.filter(client_key=key).first()
        if done:
            return done
        if Order.objects.filter(phone=phone, created_at__gte=now - timedelta(minutes=10)).count() >= 5:
            raise OrderError('Слишком много заказов подряд. Попробуйте через 10 минут')
        order.number = counter.next_order_number
        order.save()
        for item in items:
            item.order = order
        OrderItem.objects.bulk_create(items)
        ShopSettings.objects.filter(pk=1).update(next_order_number=order.number + 1)
    return order
