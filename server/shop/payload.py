"""Каталог и настройки в том виде, в каком их ждут app.js и checkout.js (см. config.js и demo-data.js)."""
from .models import Banner, Category, Collection, PickupPoint, Product, Section, ShopSettings, Zone


def url(image):
    return image.url if image else ''


def product_row(p):
    row = {
        'id': p.code, 'category': p.category.name, 'name': p.name, 'description': p.description, 'price': p.price, 'weight': p.weight_text,
        'image': url(p.image), 'available': p.is_available, 'badge': p.badge, 'oldPrice': p.old_price, 'searchWords': p.search_words,
        'url': p.get_absolute_url(),
    }
    if p.sale == p.Sale.WEIGHT:
        row |= {'cut': True, 'span': p.span_grams, 'wmin': p.min_grams, 'wstep': p.step_grams, 'wmax': p.max_grams}
        if p.weights:
            row['weights'] = p.weights
    elif p.sale == p.Sale.PIECE:
        row['piece'] = [p.piece_min, p.piece_max]
    if p.meat:
        row['meat'] = p.meat_list
    return {k: v for k, v in row.items() if v not in (None, '')} | {'price': p.price}


def site_data():
    shop = ShopSettings.load()
    categories = list(Category.objects.filter(is_visible=True, section__is_visible=True).select_related('section', 'tile_product'))
    sections = [s for s in Section.objects.filter(is_visible=True).select_related('shelf') if any(c.section_id == s.pk for c in categories)]
    products = list(Product.objects.on_site().select_related('category__section'))
    shown = {p.pk: p.code for p in products}
    copies = Product.objects.filter(same_as__in=shown).select_related('same_as')
    collections = list(Collection.objects.filter(is_visible=True).select_related('cover').prefetch_related('items'))

    config = {
        'server': True, 'currency': '₽', 'API_URL': '', 'ORDER_URL': '/api/', 'dadataToken': '', 'dadataCity': '',
        'shopName': shop.shop_name, 'tagline': shop.tagline, 'supportPhone': shop.phone, 'contactsText': shop.contacts_text,
        'notice': {'title': shop.notice_title, 'items': [x.strip() for x in shop.notice_items.splitlines() if x.strip()]} if shop.notice_title else None,
        'meatGroups': [s.title for s in sections if s.meat_filter],
        'banners': [{
            'title': b.title, 'text': b.text, 'image': url(b.image), 'imageOnly': b.image_only,
            'cat': b.category.name if b.category in categories else '', 'col': b.collection.slug if b.collection in collections else '',
        } for b in Banner.objects.filter(is_visible=True).select_related('category', 'collection')],
        'collections': [{
            'id': c.slug, 'title': c.title, 'text': c.text, 'cover': c.cover.code if c.cover else '', 'fill': c.fill, 'tint': c.tint,
            'items': [shown[i.product_id] for i in c.items.all() if i.product_id in shown], 'url': c.get_absolute_url(),
        } for c in collections],
        'sections': [{
            'title': s.title, 'tint': s.tint, 'shelf': s.shelf.slug if s.shelf else '', 'url': s.get_absolute_url(),
            'cats': [{'name': c.name, 'from': [c.name]} for c in categories if c.section_id == s.pk],
        } for s in sections],
        'tileLook': 'frame', 'tilePhotoGroups': [], 'showEmptyCategories': True,
        'tileProducts': {c.name: c.tile_product.code for c in categories if c.tile_product},
        'eveningOnly': shop.evening_only, 'eveningUntil': shop.evening_until, 'eveningText': shop.evening_text, 'daysAhead': shop.days_ahead,
        'openHour': shop.open_hour, 'closeHour': shop.close_hour, 'leadMinutes': 60, 'slotMinutes': 60, 'asapText': 'в течение 1–2 часов',
    }
    data = {
        'categories': [{'group': c.section.title, 'name': c.name, 'image': url(c.image), 'url': c.get_absolute_url()} for c in categories],
        'catalog': [product_row(p) for p in products] + [{'id': p.code, 'name': p.name, 'sameAs': p.same_as.code} for p in copies],
        'zones': [{'id': z.code, 'name': z.name, 'price': z.price, 'freeFrom': z.free_from, 'minOrder': z.min_order, 'eta': z.eta}
                  for z in Zone.objects.filter(is_active=True)],
        'pickup': [{'id': str(p.pk), 'name': p.name, 'address': p.address, 'hours': p.hours} for p in PickupPoint.objects.filter(is_active=True)],
        'settings': {},
    }
    return config, data
