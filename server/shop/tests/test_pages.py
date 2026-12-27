import json
import re

from django.test import override_settings

from shop.models import Category, Collection, Product

from .base import CatalogTestCase


class PagesTest(CatalogTestCase):
    def html(self, url, status=200):
        response = self.client.get(url)
        self.assertEqual(response.status_code, status, url)
        return response.content.decode()

    def test_every_kind_of_page_is_ready_for_search(self):
        titles = set()
        for obj, h1 in [(Product.objects.get(code='p310'), None), (Category.objects.get(name='Рассольные'), None),
                        (Category.objects.get(name='Мёд').section, None), (Collection.objects.first(), None), ('/', 'Сыры, колбасы и деликатесы с доставкой, Красноярск')]:
            url = obj if h1 else obj.get_absolute_url()
            html = self.html(url)
            with self.subTest(url=url):
                self.assertEqual(re.findall(r'<h1[^>]*>(.*?)</h1>', html), [h1 or str(obj)])
                self.assertIn(f'<link rel="canonical" href="http://localhost:8080{url}">', html)
                self.assertGreater(len(re.search(r'name="description" content="([^"]*)"', html)[1]), 40)
                titles.add(re.search('<title>(.*?)</title>', html)[1])
                for block in re.findall(r'ld\+json">(.*?)</script>', html):
                    self.assertEqual(json.loads(block)['@context'], 'https://schema.org')
        self.assertEqual(len(titles), 5)

    def test_product_markup(self):
        p = Product.objects.on_site().filter(sale='weight').first()
        p.description = 'Опасно </script><script>alert(1)</script>'
        p.save()
        html = self.html(p.get_absolute_url())
        self.assertNotIn('<script>alert', html)
        ld = json.loads(re.search(r'ld\+json">(.*?)</script>', html)[1])
        self.assertEqual((ld['@type'], ld['offers']['price'], ld['offers']['priceCurrency']), ('Product', p.price, 'RUB'))

    def test_links_from_home_reach_every_product(self):
        found = set()
        for url in set(re.findall(r'href="(/catalog/[^"]+)"', self.html('/'))):
            found |= set(re.findall(r'href="(/product/[^"]+)"', self.html(url)))
        self.assertEqual(found, {p.get_absolute_url() for p in Product.objects.on_site()})

    def test_hidden_and_duplicate(self):
        self.html(Product.objects.filter(is_visible=False).first().get_absolute_url(), 404)
        self.assertRedirects(self.client.get(self.p('p44').get_absolute_url()), self.p('p310').get_absolute_url(), status_code=301)

    def test_moved_category_redirects(self):
        c = Category.objects.get(name='Мёд')
        self.assertRedirects(self.client.get(f'/catalog/syry/{c.slug}/'), c.get_absolute_url(), status_code=301)

    def test_robots_and_sitemap(self):
        self.assertIn('Disallow: /\n', self.html('/robots.txt'))
        self.assertIn('name="robots" content="noindex"', self.html('/'))
        with override_settings(ALLOW_INDEXING=True):
            self.assertIn('Sitemap: http://localhost:8080/sitemap.xml', self.html('/robots.txt'))
            self.assertNotIn('noindex', self.html('/'))
        urls = re.findall('<loc>(.*?)</loc>', self.html('/sitemap.xml'))
        self.assertEqual(len(urls), len(set(urls)))
        self.assertEqual(sum('/product/' in u for u in urls), 412)
        self.assertEqual(sum('/catalog/' in u for u in urls), 8 + Category.objects.filter(products__in=Product.objects.on_site()).distinct().count())

    def test_data_changes_at_once(self):
        first = self.client.get('/data.js')
        self.assertEqual(self.client.get('/data.js', headers={'if-none-match': first['ETag']}).status_code, 304)
        Product.objects.filter(code='p310').update(price=123)
        second = self.client.get('/data.js', headers={'if-none-match': first['ETag']})
        self.assertIn('"price":123', second.content.decode())
        self.html('/sw.js'), self.html('/manifest.webmanifest')
