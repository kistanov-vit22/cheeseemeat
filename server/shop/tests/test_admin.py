from django.contrib.auth import get_user_model
from django.forms import FileField
from django.urls import reverse

from shop.admin import receipt
from shop.models import Category, Order, Product, Section, ShopSettings, Zone
from shop.orders import create_order

from .base import NOON, CatalogTestCase, order_data


class AdminTest(CatalogTestCase):
    def setUp(self):
        self.client.force_login(get_user_model().objects.create_superuser('boss', password='x'))

    def post(self, url, data):
        response = self.client.post(url, data)
        if response.status_code != 302:
            context = response.context
            self.fail([context['errors'] if 'errors' in context else '', [f.errors for f in context.get('inline_admin_formsets', [])]])
        return response

    def form(self, url, **changes):
        """Отправляем форму такой, какой её показала админка, с нашими правками."""
        page = self.client.get(url)
        self.assertEqual(page.status_code, 200)
        data = {}
        forms = [page.context['adminform'].form]
        for inline in page.context['inline_admin_formsets']:
            forms += [inline.formset.management_form, *inline.formset.forms]
        for form in forms:
            for field in form:
                if isinstance(field.field, FileField):
                    continue
                value = field.value()
                if value is True:
                    data[field.html_name] = 'on'
                elif value not in (None, False):
                    data[field.html_name] = value
        for k, v in changes.items():
            data.pop(k, None) if v is None else data.update({k: v})
        return self.post(url, data)

    def url(self, obj):
        return reverse(f'admin:{obj._meta.app_label}_{obj._meta.model_name}_change', args=[obj.pk])

    def test_all_pages_open(self):
        create_order(order_data(), NOON)
        for name in ('product', 'category', 'section', 'collection', 'banner', 'zone', 'pickuppoint', 'order'):
            self.assertEqual(self.client.get(reverse(f'admin:shop_{name}_changelist')).status_code, 200, name)
        self.assertRedirects(self.client.get(reverse('admin:shop_shopsettings_changelist')), self.url(ShopSettings.load()))
        self.assertEqual(self.client.get(self.url(Zone.objects.first())).status_code, 200)

    def test_product_crud(self):
        category = Category.objects.get(name='Мёд')
        self.form(reverse('admin:shop_product_add'), name='Мёд липовый', category=category.pk, price=450, weight_text='500 г')
        p = Product.objects.get(name='Мёд липовый')
        self.assertEqual(self.client.get(p.get_absolute_url()).status_code, 200)
        self.form(self.url(p), price=470, is_visible=None, meat=['beef', 'pork'])
        p.refresh_from_db()
        self.assertEqual((p.price, p.is_visible, p.meat), (470, False, 'beef, pork'))
        self.assertEqual(self.client.get(p.get_absolute_url()).status_code, 404)
        self.post(reverse('admin:shop_product_delete', args=[p.pk]), {'post': 'yes'})
        self.assertFalse(Product.objects.filter(pk=p.pk).exists())

    def test_category_crud(self):
        section = Section.objects.get(title='Сыры')
        self.form(reverse('admin:shop_category_add'), section=section.pk, name='Козьи сыры')
        c = Category.objects.get(name='Козьи сыры')
        self.assertEqual(c.slug, 'kozi-syry')
        self.form(self.url(c), name='Козий сыр')
        self.post(reverse('admin:shop_category_delete', args=[c.pk]), {'post': 'yes'})
        self.assertFalse(Category.objects.filter(pk=c.pk).exists())

    def test_category_with_products_is_not_deleted(self):
        c = Category.objects.get(name='Мёд')
        self.client.post(reverse('admin:shop_category_delete', args=[c.pk]), {'post': 'yes'})
        self.assertTrue(Category.objects.filter(pk=c.pk).exists())

    def test_order_is_processed_from_list(self):
        order = create_order(order_data(), NOON)
        self.post(reverse('admin:shop_order_changelist'), {'action': 'process', '_selected_action': [order.pk]})
        order.refresh_from_db()
        self.assertTrue(order.is_processed)

    def test_weighing(self):
        cut = Product.objects.on_site().filter(sale='weight', weight_choices='', is_available=True, min_grams=None).first()
        order = create_order(order_data(items=[{'id': cut.code, 'qty': 1, 'grams': 500}, {'id': 'p310', 'qty': 9}]), NOON)
        first, second = order.items.all()
        extra = self.p('pv14')
        self.form(self.url(order), **{'items-0-picked_grams': 520, 'status': 'cooking', 'is_processed': 'on'})
        order = Order.objects.get()
        self.assertEqual(order.total, round(cut.price * 0.52) + 900 + order.delivery)
        self.assertTrue(order.is_exact and order.is_processed)
        self.form(self.url(order), **{'items-1-is_missing': 'on', 'items-TOTAL_FORMS': 3, 'items-2-product': extra.pk, 'items-2-qty': 2, 'items-2-price': 0, 'items-2-order': order.pk})
        order = Order.objects.get()
        self.assertEqual(order.total, round(cut.price * 0.52) + 200 + order.delivery)
        self.assertEqual(order.items.last().name, extra.name)
        text = receipt(order)
        self.assertIn('Нет в наличии: ' + second.name, text)
        self.assertIn('520 г', text)
        self.assertNotIn('≈', text)
