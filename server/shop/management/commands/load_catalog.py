import json
from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.core.management.base import BaseCommand
from django.db import transaction

from shop.models import Banner, Category, Collection, CollectionItem, PickupPoint, Product, Section, ShopSettings, Zone
from shop.text import make_slug

SEED = Path(__file__).resolve().parents[2] / 'seed' / 'catalog.json'


class Command(BaseCommand):
    help = 'Переносит каталог нынешнего сайта. Непустую базу не трогает.'

    def add_arguments(self, parser):
        parser.add_argument('--force', action='store_true', help='Заменить каталог в базе данными сайта. Правки из админки пропадут, заказы останутся.')

    @transaction.atomic
    def handle(self, *args, force=False, **options):
        if Section.objects.exists():
            if not force:
                self.stdout.write('Каталог уже в базе, пропускаю.')
                return
            for model in (Banner, CollectionItem, Collection, Product, Category, Section, Zone, PickupPoint):
                model.objects.all().delete()
        data = json.loads(SEED.read_text())

        categories = {}
        for i, s in enumerate(data['sections'], 1):
            section = Section.objects.create(title=s['title'], tint=s['tint'], meat_filter=s['meat'], is_visible=s['visible'], sort=i * 10)
            for j, c in enumerate(s['cats'], 1):
                categories[c['name']] = Category.objects.create(
                    section=section, name=c['name'], image=self.photo(c['image'], c['name']), is_visible=c['visible'], sort=j * 10)

        products = {}
        for i, p in enumerate(data['products'], 1):
            lo, hi = p['piece'] or (None, None)
            products[p['code']] = Product.objects.create(
                code=p['code'], name=p['name'], category=categories[p['category']], description=p['description'],
                image=self.photo(p['image'], p['code']), is_available=p['available'], is_visible=p['visible'], sale=p['sale'],
                price=p['price'], old_price=p['old_price'], badge=p['badge'], weight_text=p['weight'],
                weight_choices=', '.join(map(str, p['weights'])), min_grams=p['min'], max_grams=p['max'], step_grams=p['step'], span_grams=p['span'],
                piece_min=lo, piece_max=hi, meat=', '.join(p['meat']), search_words=p['search'], sort=i * 10)
        for p in data['products']:
            if p['same_as']:
                Product.objects.filter(code=p['code']).update(same_as=products[p['same_as']])

        collections = {}
        for i, c in enumerate(data['collections'], 1):
            col = collections[c['id']] = Collection.objects.create(
                slug=make_slug(c['title']), title=c['title'], text=c['text'], cover=products[c['cover']], fill=c.get('fill', False), tint=c['tint'], sort=i * 10)
            CollectionItem.objects.bulk_create(
                CollectionItem(collection=col, product=products[code], sort=j * 10) for j, code in enumerate(c['items'], 1))
        for s in data['sections']:
            if s['shelf']:
                Section.objects.filter(title=s['title']).update(shelf=collections[s['shelf']])
            for c in s['cats']:
                if c['tileProduct']:
                    Category.objects.filter(name=c['name']).update(tile_product=products[c['tileProduct']])
        for i, b in enumerate(data['banners'], 1):
            Banner.objects.create(title=b['title'], text=b.get('text', ''), image=self.photo(b['image'], 'banner'), image_only=b.get('imageOnly', False),
                                  category=categories.get(b.get('cat')), collection=collections.get(b.get('col')), sort=i * 10)
        for i, z in enumerate(data['zones'], 1):
            Zone.objects.create(code=z['id'], name=z['name'], price=z['price'], free_from=z['freeFrom'], min_order=z['minOrder'], eta=z['eta'], sort=i * 10)
        for p in data['pickup']:
            PickupPoint.objects.create(name=p['name'], address=p['address'], hours=p['hours'])
        ShopSettings.objects.update_or_create(pk=1, defaults=data['settings'])
        self.stdout.write(f'Перенесено: товаров {len(products)}, категорий {len(categories)}.')

    def photo(self, path, name):
        """Кладёт фото сайта в хранилище без пересжатия, имя файла только латиницей."""
        if not path:
            return ''
        source, field = settings.SITE_DIR / 'photos' / path, Product._meta.get_field('image')
        target = path if path.startswith('img/') and path.isascii() else f'img/products/{make_slug(name)}{source.suffix.lower()}'
        if not field.storage.exists(target):
            with source.open('rb') as f:
                field.storage.save(target, File(f))
        return target
