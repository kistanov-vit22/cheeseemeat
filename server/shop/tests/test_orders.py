import json
from datetime import timedelta
from unittest.mock import patch

from shop.models import Order, Product, ShopSettings
from shop.orders import OrderError, create_order

from .base import NOON, CatalogTestCase, order_data


class OrderTest(CatalogTestCase):
    def make(self, now=NOON, **changes):
        return create_order(order_data(**changes), now)

    def test_sum_with_two_weights_of_one_product(self):
        cut = Product.objects.on_site().filter(sale='weight', weight_choices='', is_available=True, min_grams=None).first()
        order = self.make(items=[{'id': cut.code, 'qty': 1, 'grams': 500}, {'id': cut.code, 'qty': 1, 'grams': 800}, {'id': 'p310', 'qty': 9}])
        goods = cut.unit_price(500) + cut.unit_price(800) + 900
        self.assertEqual(order.total, goods + (0 if goods >= 2000 else 250))
        self.assertEqual(order.items.count(), 3)
        self.assertFalse(order.is_exact)

    def test_delivery_rules(self):
        self.assertEqual(self.make().delivery, 250)
        self.assertEqual(self.make(items=[{'id': 'p310', 'qty': 20}]).delivery, 0)
        self.assertEqual(self.make(zoneId='sovetsky', items=[{'id': 'p310', 'qty': 6}]).total, 600)
        with self.assertRaisesMessage(OrderError, 'Минимальный заказ'):
            self.make(items=[{'id': 'p310', 'qty': 7}])

    def test_gone_product_is_named(self):
        Product.objects.filter(code='p310').update(is_available=False)
        with self.assertRaisesMessage(OrderError, self.p('p310').name):
            self.make()
        self.assertFalse(Order.objects.exists())

    def test_old_cart_with_duplicate_gets_main_product(self):
        self.assertEqual(self.make(items=[{'id': 'p44', 'qty': 9}]).items.get().product.code, 'p310')

    def test_numbers_continue_and_retry_is_not_second_order(self):
        first, again, other = self.make(key='a' * 24), self.make(key='a' * 24), self.make(key='b' * 24)
        self.assertEqual((first.number, again.pk, other.number), (1007, first.pk, 1008))
        self.assertEqual(ShopSettings.load().next_order_number, 1009)

    def test_evening_cutoff(self):
        with self.assertRaisesMessage(OrderError, 'На сегодня'):
            self.make(now=NOON.replace(hour=18))
        order = self.make(now=NOON.replace(hour=18), date='2026-12-29')
        self.assertEqual(order.slot, 'вечером')
        for day in ('2026-12-27', '2026-12-31', 'завтра'):
            with self.subTest(day=day), self.assertRaises(OrderError):
                self.make(date=day)

    def test_junk_is_refused(self):
        for bad in ({'items': []}, {'items': 'x'}, {'items': [{'id': 'p310', 'qty': -5}]}, {'items': [{'id': 'p310', 'qty': 9, 'grams': 200}]},
                    {'items': [None]}, {'phone': '123'}, {'name': ['x']}, {'zoneId': 'нет'}, {'address': ''}, {'mode': 'pickup', 'pickupId': '1'}):
            with self.subTest(bad=bad), self.assertRaises(OrderError):
                self.make(**bad)

    def test_flood_from_one_phone(self):
        with patch('django.utils.timezone.now', return_value=NOON):
            for _ in range(5):
                self.make()
            with self.assertRaisesMessage(OrderError, 'подряд'):
                self.make()
        self.make(now=NOON + timedelta(minutes=11))

    def test_old_order_survives_catalog_changes(self):
        order = self.make()
        product = self.p('p310')
        name = product.name
        product.delete()
        item = order.items.get()
        self.assertEqual((item.name, item.sum, item.product), (name, 900, None))


class ApiTest(CatalogTestCase):
    def post(self, data):
        return self.client.post('/api/', data if isinstance(data, str) else json.dumps(data), content_type='text/plain')

    def test_order_and_status(self):
        with patch('shop.orders.timezone.localtime', return_value=NOON):
            got = self.post(order_data()).json()
        self.assertEqual((got['ok'], got['order']['id'], got['order']['total'], got['order']['delivery']), (True, '1007', 1150, 250))
        Order.objects.update(status=Order.Status.ON_WAY)
        self.assertEqual(self.client.get('/api/', {'action': 'status', 'id': '1007', 'token': got['order']['token']}).json(), {'status': 'В пути'})
        for token in ('', 'нет'):
            self.assertEqual(self.client.get('/api/', {'action': 'status', 'id': '1007', 'token': token}).json(), {'error': 'not_found'})

    def test_bad_body(self):
        for body in ('', '[]', '{"action":"x"}'):
            self.assertEqual(self.post(body).status_code, 400)

    def test_client_page_hides_personal_data(self):
        order = create_order(order_data(name='Иннокентий'), NOON)
        page = self.client.get(order.get_absolute_url()).content.decode()
        self.assertIn('Заказ №1007', page)
        for private in ('Иннокентий', '000-00-00', '9 Мая, 58 ('):
            self.assertNotIn(private, page)
        self.assertEqual(self.client.get('/order/1007/wrong/').status_code, 404)
