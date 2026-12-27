import json

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.templatetags.static import static
from django.utils.cache import patch_cache_control
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe

from . import seo
from .models import Category, Collection, Order, Product, Section, ShopSettings
from .payload import site_data


def page(request, template, title, description, path, ld, js_page=None, **extra):
    shop = extra.pop('shop', None) or ShopSettings.load()
    return render(request, template, {
        'shop': shop, 'title': title, 'description': seo.clip(description), 'canonical': seo.absolute(path),
        'og_image': extra.pop('og_image', None) or seo.absolute(static('banner.jpg')),
        'ld': [seo.ld_script(x) for x in ld], 'js_page': js_page, 'indexing': settings.ALLOW_INDEXING, **extra,
    })


def visible_categories():
    return Category.objects.filter(is_visible=True, section__is_visible=True, products__in=Product.objects.on_site()).select_related('section').distinct()


@require_safe
def home(request):
    shop = ShopSettings.load()
    groups = {}
    for c in visible_categories():
        groups.setdefault(c.section, []).append(c)
    return page(
        request, 'shop/home.html', shop.seo_title or f'{shop.shop_name}: {shop.tagline.lower()} с доставкой, {shop.city}',
        shop.seo_description or f'{shop.tagline} с доставкой на дом, {shop.city}. Цены, фото, заказ на сайте. Магазин: {shop.street}.',
        '/', [seo.store_ld(shop)], shop=shop, groups=groups.items())


def listing(request, obj, name, about, products, crumbs, js_name, siblings=()):
    """Раздел, категория и подборка: одна страница со списком товаров."""
    shop = ShopSettings.load()
    products = list(products)
    prices = [p.price for p in products if p.price]
    default = f'{about or name + " с доставкой, " + shop.city + "."} Товаров: {len(products)}' + (f', цены от {min(prices)} ₽.' if prices else '.')
    crumbs = [('Каталог', '/')] + crumbs + [(name, obj.get_absolute_url())]
    return page(
        request, 'shop/listing.html', obj.seo_title or f'{name}: цены, доставка, {shop.city} | {shop.shop_name}', obj.seo_description or default,
        obj.get_absolute_url(), [seo.crumbs_ld(crumbs)], {'type': 'category', 'name': js_name},
        shop=shop, name=name, about=about, products=products, crumbs=crumbs[:-1], siblings=siblings, current=obj)


@require_safe
def section(request, section):
    obj = get_object_or_404(Section, slug=section, is_visible=True)
    products = Product.objects.on_site().filter(category__section=obj).select_related('category').order_by('category__sort', 'category_id', 'sort', 'pk')
    return listing(request, obj, obj.title, '', products, [], 'sec:' + obj.title, visible_categories().filter(section=obj))


@require_safe
def category(request, section, slug):
    obj = get_object_or_404(Category.objects.select_related('section'), slug=slug, is_visible=True, section__is_visible=True)
    if obj.section.slug != section:  # категорию перенесли в другой раздел
        return redirect(obj, permanent=True)
    return listing(request, obj, obj.name, '', Product.objects.on_site().filter(category=obj).select_related('category'),
                   [(obj.section.title, obj.section.get_absolute_url())], obj.name, visible_categories().filter(section=obj.section))


@require_safe
def collection(request, slug):
    obj = get_object_or_404(Collection, slug=slug, is_visible=True)
    products = Product.objects.on_site().filter(collectionitem__collection=obj, is_available=True).select_related('category').order_by('collectionitem__sort')
    return listing(request, obj, obj.title, obj.text, products, [], 'col:' + obj.slug)


@require_safe
def product(request, slug):
    obj = get_object_or_404(Product.objects.select_related('category__section', 'same_as'), slug=slug)
    if obj.same_as:
        return redirect(obj.same_as, permanent=True)
    on_site = Product.objects.on_site()
    get_object_or_404(on_site, pk=obj.pk)
    shop, cat = ShopSettings.load(), obj.category
    similar = on_site.filter(category=cat, is_available=True).exclude(pk=obj.pk).select_related('category')[:10]
    crumbs = [('Каталог', '/'), (cat.section.title, cat.section.get_absolute_url()), (cat.name, cat.get_absolute_url()), (obj.name, obj.get_absolute_url())]
    price = f' Цена: {obj.price_text}.' if obj.price else ''
    return page(
        request, 'shop/product.html', obj.seo_title or f'{obj.name}: купить с доставкой, {shop.city} | {shop.shop_name}',
        obj.seo_description or f'{obj.description or obj.name}{price} Доставка, {shop.city}.',
        obj.get_absolute_url(), [seo.product_ld(obj), seo.crumbs_ld(crumbs)], {'type': 'product', 'id': obj.code, 'category': cat.name},
        shop=shop, product=obj, similar=similar, crumbs=crumbs[:-1], og_image=seo.absolute(obj.image.url) if obj.image else None)


@require_safe
@never_cache
def order(request, number, token):
    """Страница покупателя: что собрали и сколько стоит. Имя, телефон и адрес не показываем: ссылку могут переслать."""
    obj = get_object_or_404(Order.objects.prefetch_related('items__product'), number=number, token=token)
    return render(request, 'shop/order.html', {'order': obj, 'shop': ShopSettings.load()})


def script(body):
    response = HttpResponse(body, content_type='text/javascript; charset=utf-8')
    patch_cache_control(response, no_cache=True)  # браузер переспросит, и правка из админки видна сразу
    return response


@require_safe
def data_js(request):
    config, data = site_data()
    dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
    return script(f'window.APP_CONFIG={dump(config)};\nwindow.DEMO_DATA={dump(data)};\n')


@require_safe
def service_worker(request):
    response = render(request, 'shop/sw.js', content_type='text/javascript; charset=utf-8')
    patch_cache_control(response, no_cache=True)
    return response


@require_safe
def manifest(request):
    shop = ShopSettings.load()
    icon = lambda name, size, **kw: {'src': static(name), 'sizes': f'{size}x{size}', 'type': 'image/png', **kw}
    return JsonResponse({
        'name': shop.shop_name, 'short_name': shop.shop_name, 'description': shop.tagline, 'lang': 'ru', 'start_url': '/', 'scope': '/',
        'display': 'standalone', 'background_color': '#ffffff', 'theme_color': '#0f6b52',
        'icons': [icon('icon-192.png', 192), icon('icon-512.png', 512), icon('icon-maskable-512.png', 512, purpose='maskable')],
    }, content_type='application/manifest+json')


@require_safe
def robots(request):
    if not settings.ALLOW_INDEXING:
        body = 'User-agent: *\nDisallow: /\n'
    else:
        body = f'User-agent: *\nDisallow: /admin/\nDisallow: /api/\nDisallow: /order/\n\nSitemap: {settings.SITE_URL}/sitemap.xml\n'
    return HttpResponse(body, content_type='text/plain; charset=utf-8')
