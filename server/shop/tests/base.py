import tempfile
from datetime import datetime
from io import StringIO

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from shop.models import Product

MEDIA = tempfile.TemporaryDirectory()
NOON = timezone.make_aware(datetime(2026, 12, 28, 12, 0))


@override_settings(MEDIA_ROOT=MEDIA.name, SECURE_SSL_REDIRECT=False)
class CatalogTestCase(TestCase):
    """Тесты идут на настоящем каталоге сайта."""

    @classmethod
    def setUpTestData(cls):
        call_command('load_catalog', stdout=StringIO())

    def p(self, code):
        return Product.objects.get(code=code)


def order_data(**changes):
    return {
        'action': 'order', 'mode': 'delivery', 'zoneId': 'central', 'address': '9 Мая, 58', 'name': 'Тест', 'phone': '+7 (900) 000-00-00',
        'date': '2026-12-28', 'slot': 'asap', 'comment': '', 'items': [{'id': 'p310', 'qty': 9}],
    } | changes
