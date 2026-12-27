from datetime import timedelta
from unittest.mock import patch
from urllib.error import URLError

from django.core import mail
from django.test import override_settings
from django.utils import timezone

from shop.models import Order
from shop.notify import order_text, send_pending
from shop.orders import create_order

from .base import NOON, CatalogTestCase, order_data

ON = override_settings(TELEGRAM_BOT_TOKEN='t', TELEGRAM_CHAT_ID='1', ORDER_EMAIL='a@example.com', EMAIL_HOST='smtp')


class NotifyTest(CatalogTestCase):
    def setUp(self):
        self.order = create_order(order_data(comment='Позвоните'), NOON)
        Order.objects.update(created_at=timezone.now())

    def test_text(self):
        text = order_text(self.order)
        for part in ('Новый заказ №1007', 'Доставка · 28.12.2026 · вечером', '+7 (900) 000-00-00', '9 Мая, 58 (Центральный район)', 'Комментарий: Позвоните', '× 9 = 900', 'Итого: 1\u00a0150'):
            self.assertIn(part, text)

    @ON
    def test_failure_is_retried_and_nothing_sent_twice(self):
        with patch('urllib.request.urlopen', side_effect=URLError('x')), self.assertLogs('shop.notify', 'WARNING') as logs:
            self.assertEqual(send_pending(), 1)
        self.assertNotIn('bott/', str(logs.output))
        self.assertEqual(len(mail.outbox), 1)
        with patch('urllib.request.urlopen') as telegram:
            self.assertEqual(send_pending(), 1)
            self.assertEqual(send_pending(), 0)
        self.assertEqual((telegram.call_count, len(mail.outbox)), (1, 1))

    @ON
    def test_old_orders_are_not_sent(self):
        Order.objects.update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(send_pending(), 0)

    def test_not_configured(self):
        with override_settings(ORDER_EMAIL='', TELEGRAM_BOT_TOKEN=''):
            self.assertEqual(send_pending(), 0)
