from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.sitemaps import Sitemap
from django.db.models import Max
from django.utils.html import json_script
from django.utils.safestring import mark_safe
from django.utils.text import Truncator

from .models import Category, Collection, Product, Section


def absolute(path):
    return settings.SITE_URL + path


def clip(text, limit=160):
    return Truncator(' '.join(text.split())).chars(limit)


def ld_script(data):
    """JSON-LD с экранированием: описание товара не может закрыть тег script."""
    return mark_safe(json_script(data).replace('type="application/json"', 'type="application/ld+json"'))


def store_ld(shop):
    data = {
        '@context': 'https://schema.org', '@type': 'GroceryStore', 'name': shop.shop_name, 'url': absolute('/'), 'image': absolute('/static/icon-512.png'),
        'address': {'@type': 'PostalAddress', 'addressCountry': 'RU', 'addressLocality': shop.city, 'streetAddress': shop.street},
        'openingHours': f'Mo-Su {shop.open_hour:02}:00-{shop.close_hour:02}:00',
    }
    if shop.phone:
        data['telephone'] = shop.phone
    return data


def crumbs_ld(crumbs):
    return {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i, 'name': name, 'item': absolute(url)} for i, (name, url) in enumerate(crumbs, 1)]}


def product_ld(p):
    data = {'@context': 'https://schema.org', '@type': 'Product', 'name': p.name, 'sku': p.code, 'category': p.category.name, 'url': absolute(p.get_absolute_url())}
    if p.description:
        data['description'] = p.description
    if p.image:
        data['image'] = absolute(p.image.url)
    if p.price:
        offer = {'@type': 'Offer', 'price': p.price, 'priceCurrency': 'RUB', 'url': data['url'],
                 'availability': 'https://schema.org/' + ('InStock' if p.can_order else 'OutOfStock')}
        if p.by_weight:  # цена за килограмм
            offer['priceSpecification'] = {'@type': 'UnitPriceSpecification', 'price': p.price, 'priceCurrency': 'RUB',
                                           'referenceQuantity': {'@type': 'QuantitativeValue', 'value': 1, 'unitCode': 'KGM'}}
        data['offers'] = offer
    return data


class ShopSitemap(Sitemap):
    def get_urls(self, page=1, site=None, protocol=None):
        """Адрес сайта берём из настроек, а не из таблицы django.contrib.sites."""
        parts = urlsplit(settings.SITE_URL)
        return super().get_urls(page, type('Site', (), {'domain': parts.netloc, 'name': parts.netloc}), parts.scheme)


class HomeMap(ShopSitemap):
    def items(self):
        return ['/']

    def location(self, item):
        return item


class SectionMap(ShopSitemap):
    def items(self):
        return Section.objects.filter(is_visible=True, categories__is_visible=True, categories__products__in=Product.objects.on_site()).distinct()


class CategoryMap(ShopSitemap):
    def items(self):
        return Category.objects.filter(products__in=Product.objects.on_site()).select_related('section').annotate(changed=Max('products__updated_at')).order_by('pk')

    def lastmod(self, item):
        return item.changed


class CollectionMap(ShopSitemap):
    def items(self):
        return Collection.objects.filter(is_visible=True, products__in=Product.objects.on_site()).distinct()


class ProductMap(ShopSitemap):
    def items(self):
        return Product.objects.on_site().order_by('pk')

    def lastmod(self, item):
        return item.updated_at


SITEMAPS = {'home': HomeMap, 'sections': SectionMap, 'categories': CategoryMap, 'collections': CollectionMap, 'products': ProductMap}
