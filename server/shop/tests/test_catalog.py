import json
from io import BytesIO, StringIO
from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from PIL import Image

from shop.models import Category, Product, Section
from shop.payload import site_data

from .base import CatalogTestCase

PRICES = json.loads((Path(__file__).parents[1] / 'seed' / 'prices.json').read_text())


class CatalogTest(CatalogTestCase):
    def test_everything_moved(self):
        self.assertEqual(Product.objects.on_site().count(), 412)
        self.assertEqual(Product.objects.exclude(same_as=None).count(), 7)
        self.assertEqual(Product.objects.filter(is_visible=False).count(), 26)
        self.assertEqual(Section.objects.filter(is_visible=True).count(), 8)

    def test_prices_match_site(self):
        products = {p.code: p for p in Product.objects.all()}
        for code, grams, price, price_text, label in PRICES:
            p = products[code]
            with self.subTest(code=code, grams=grams):
                self.assertTrue(p.valid_grams(grams))
                self.assertEqual((p.unit_price(grams), p.price_text, p.grams_label(grams)), (price, price_text, label))

    def test_second_load_keeps_edits(self):
        Product.objects.filter(code='p310').update(price=777)
        call_command('load_catalog', stdout=StringIO())
        self.assertEqual(self.p('p310').price, 777)

    def test_force_replaces_catalog(self):
        Product.objects.filter(code='p310').update(price=777)
        call_command('load_catalog', force=True, stdout=StringIO())
        self.assertEqual(self.p('p310').price, 100)
        self.assertEqual(Product.objects.on_site().count(), 412)

    def test_hidden_not_in_payload(self):
        category = Category.objects.get(name='Пельмени')
        category.is_visible = False
        category.save()
        config, data = site_data()
        self.assertNotIn('Пельмени', json.dumps([config['sections'], data['categories']], ensure_ascii=False))
        self.assertFalse([p for p in data['catalog'] if p.get('category') == 'Пельмени'])
        self.assertNotIn('Мармелад', json.dumps(data, ensure_ascii=False))

    def test_new_product_gets_address_and_code(self):
        category = Category.objects.get(name='Мёд')
        a, b = (Product.objects.create(name='Мёд «Щедрый» 1 кг', category=category, price=500) for _ in range(2))
        self.assertEqual((a.slug, b.slug), ('med-schedryy-1-kg', 'med-schedryy-1-kg-2'))
        self.assertNotEqual(a.code, b.code)

    def test_big_photo_is_shrunk(self):
        raw = BytesIO()
        Image.new('RGB', (3000, 2000), 'red').save(raw, 'JPEG')
        p = self.p('p310')
        p.image = SimpleUploadedFile('Фото.jpg', raw.getvalue())
        p.save()
        self.assertTrue(p.image.name.endswith('.webp'))
        self.assertEqual(Image.open(p.image).size, (1200, 800))

    def test_wrong_fields_are_explained(self):
        for values, field in [({'sale': 'piece'}, 'piece_min'), ({'sale': 'weight', 'weight_choices': 'пятьсот'}, 'weight_choices'), ({'meat': 'fish'}, 'meat')]:
            p = self.p('p310')
            for k, v in values.items():
                setattr(p, k, v)
            with self.subTest(field=field), self.assertRaises(ValidationError) as e:
                p.full_clean()
            self.assertIn(field, e.exception.message_dict)
