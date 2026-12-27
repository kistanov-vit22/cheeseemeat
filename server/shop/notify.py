import json
import logging
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import Order
from .text import rub

log = logging.getLogger(__name__)


def order_text(order):
    items = list(order.items.all())
    about = '≈ ' if any(i.needs_weighing for i in items) else ''
    lines = [
        f'Новый заказ №{order.number}',
        f'{order.get_mode_display()} · {order.date:%d.%m.%Y} · {order.slot}',
        f'{order.name}, {order.phone}',
        order.address,
    ]
    if order.comment:
        lines.append(f'Комментарий: {order.comment}')
    lines += [''] + [f'{i.name} × {i.qty} = {rub(i.sum)}' for i in items] + ['']
    if order.mode == Order.Mode.DELIVERY:
        lines.append(f'Доставка: {rub(order.delivery)}')
    lines += [f'Итого: {about}{rub(order.total)}', '', f'{settings.SITE_URL}/admin/shop/order/{order.pk}/change/']
    return '\n'.join(lines)


def send_telegram(order):
    body = json.dumps({'chat_id': settings.TELEGRAM_CHAT_ID, 'text': order_text(order)[:4000], 'disable_web_page_preview': True}).encode()
    request = urllib.request.Request(f'https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}/sendMessage', body, {'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=20):
        pass


def send_email(order):
    send_mail(f'Новый заказ №{order.number}, {rub(order.total)}', order_text(order), None, [settings.ORDER_EMAIL])


def channels():
    if settings.TELEGRAM_BOT_TOKEN and settings.TELEGRAM_CHAT_ID:
        yield 'telegram_sent_at', send_telegram
    if settings.ORDER_EMAIL and settings.EMAIL_HOST:
        yield 'email_sent_at', send_email


def send_pending():
    """Отправляет то, что ещё не ушло. Сбой одного канала не мешает другому, попробуем в следующий раз."""
    sent = 0
    # старше суток не шлём: после включения бота не придёт пачка давно собранных заказов
    fresh = Order.objects.filter(created_at__gte=timezone.now() - timedelta(days=1))
    for field, send in channels():
        for order in fresh.filter(**{field: None}).order_by('number').prefetch_related('items'):
            try:
                send(order)
            except Exception as e:  # текст ошибки без адреса запроса: в адресе токен бота
                log.warning('Заказ №%s не отправлен (%s): %s', order.number, field, type(e).__name__)
                break
            Order.objects.filter(pk=order.pk).update(**{field: timezone.now()})
            sent += 1
    return sent
