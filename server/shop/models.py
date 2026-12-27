import secrets

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.urls import reverse

from .images import shrink
from .text import digits, half_up, rub, unique_slug


class Seo(models.Model):
    slug = models.SlugField('Адрес страницы', max_length=100, unique=True, blank=True,
                            help_text='Заполнится сам из названия. Если поменять, старые ссылки перестанут открываться.')
    seo_title = models.CharField('Заголовок для поиска', max_length=120, blank=True, help_text='Пусто: соберём из названия.')
    seo_description = models.CharField('Описание для поиска', max_length=250, blank=True, help_text='Пусто: соберём сами.')

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = unique_slug(type(self), str(self), self.pk)
        super().save(*args, **kwargs)


class Section(Seo):
    title = models.CharField('Название', max_length=80, unique=True)
    tint = models.CharField('Цвет', max_length=7, default='#f3efe8',
                            validators=[RegexValidator(r'^#[0-9a-fA-F]{6}$', 'Цвет в виде #f3efe8')])
    shelf = models.ForeignKey('Collection', models.SET_NULL, null=True, blank=True, verbose_name='Подборка под плитками')
    meat_filter = models.BooleanField('Фильтр по виду мяса', default=False)
    is_visible = models.BooleanField('Показывать', default=True)
    sort = models.PositiveIntegerField('Порядок', default=100)

    class Meta:
        verbose_name, verbose_name_plural = 'раздел', 'разделы'
        ordering = ['sort', 'pk']

    def __str__(self):
        return self.title

    def get_absolute_url(self):
        return reverse('section', args=[self.slug])


class Category(Seo):
    section = models.ForeignKey(Section, models.PROTECT, related_name='categories', verbose_name='Раздел')
    name = models.CharField('Название', max_length=80, unique=True)
    image = models.ImageField('Фото на плитке', upload_to='categories/', max_length=250, blank=True)
    tile_product = models.ForeignKey('Product', models.SET_NULL, null=True, blank=True, related_name='+', verbose_name='Товар на полоске «Дальше»',
                                     help_text='Не указан: первый товар категории с фото.')
    is_visible = models.BooleanField('Показывать', default=True)
    sort = models.PositiveIntegerField('Порядок', default=100)

    class Meta:
        verbose_name, verbose_name_plural = 'категория', 'категории'
        ordering = ['section__sort', 'section_id', 'sort', 'pk']

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        shrink(self.image)
        super().save(*args, **kwargs)

    def get_absolute_url(self):
        return reverse('category', args=[self.section.slug, self.slug])


def parse_weights(text):
    try:
        return sorted({int(x) for x in text.replace(' ', '').split(',') if x})
    except ValueError:
        raise ValidationError('Впишите граммы через запятую, например: 500, 1000, 1500')


class ProductQuerySet(models.QuerySet):
    def on_site(self):
        return self.filter(is_visible=True, same_as=None, category__is_visible=True, category__section__is_visible=True)


class Product(Seo):
    class Sale(models.TextChoices):
        UNIT = 'unit', 'Поштучно, цена за штуку'
        WEIGHT = 'weight', 'На развес, цена за кг'
        PIECE = 'piece', 'Целым куском, цена за кг'

    MEAT = [('pork', 'свинина'), ('beef', 'говядина'), ('lamb', 'баранина'), ('horse', 'конина'), ('poultry', 'птица')]

    # Значения сайта, если у товара они не указаны (app.js: W_MIN, W_MAX, W_STEP, W_SPAN)
    MIN, MAX, STEP, SPAN = 200, 3000, 100, 50

    code = models.CharField('Код', max_length=30, unique=True, blank=True, editable=False)  # по нему корзина покупателя узнаёт товар
    name = models.CharField('Название', max_length=150)
    category = models.ForeignKey(Category, models.PROTECT, related_name='products', verbose_name='Категория')
    description = models.TextField('Описание', blank=True)
    image = models.ImageField('Фото', upload_to='products/', max_length=250, blank=True)
    is_available = models.BooleanField('Есть в наличии', default=True)
    is_visible = models.BooleanField('Показывать на сайте', default=True)
    sale = models.CharField('Как продаём', max_length=10, choices=Sale.choices, default=Sale.UNIT)
    price = models.PositiveIntegerField('Цена, ₽', null=True, blank=True, help_text='За штуку или за кг, смотря как продаём. Пусто: «Цена уточняется», заказать нельзя.')
    old_price = models.PositiveIntegerField('Старая цена, ₽', null=True, blank=True, help_text='Покажем зачёркнутой, если она выше новой.')
    badge = models.CharField('Метка на фото', max_length=20, blank=True, help_text='Например: Новинка')
    weight_text = models.CharField('Вес или объём', max_length=40, blank=True, help_text='Для поштучных: 250 г, 0,5 л')
    weight_choices = models.CharField('Веса на выбор, г', max_length=200, blank=True, validators=[parse_weights],
                                      help_text='Через запятую: 500, 1000, 1500. Пусто: покупатель выбирает диапазон.')
    min_grams = models.PositiveIntegerField('От, г', null=True, blank=True, validators=[MinValueValidator(1)], help_text=f'Обычно {MIN}')
    max_grams = models.PositiveIntegerField('До, г', null=True, blank=True, help_text=f'Обычно {MAX}')
    step_grams = models.PositiveIntegerField('Шаг, г', null=True, blank=True, validators=[MinValueValidator(1)], help_text=f'Обычно {STEP}')
    span_grams = models.PositiveIntegerField('Разброс, г', null=True, blank=True, help_text=f'Обычно {SPAN}: покупатель видит «200–250 г»')
    piece_min = models.PositiveIntegerField('Вес куска от, г', null=True, blank=True)
    piece_max = models.PositiveIntegerField('Вес куска до, г', null=True, blank=True)
    meat = models.CharField('Вид мяса', max_length=60, blank=True,
                            help_text='Для фильтра: pork, beef, lamb, horse, poultry через запятую. Пусто: сайт определит по названию и описанию.')
    search_words = models.CharField('Слова для поиска', max_length=250, blank=True, help_text='Другие названия, по которым товар должен находиться.')
    same_as = models.ForeignKey('self', models.SET_NULL, null=True, blank=True, related_name='copies', verbose_name='Повтор товара',
                                help_text='Карточка скрыта, а старые корзины и заказы ведут на основной товар.')
    sort = models.PositiveIntegerField('Порядок', default=1000)
    updated_at = models.DateTimeField('Изменён', auto_now=True)

    objects = ProductQuerySet.as_manager()

    class Meta:
        verbose_name, verbose_name_plural = 'товар', 'товары'
        ordering = ['sort', 'pk']

    def __str__(self):
        return self.name

    def clean(self):
        errors = {}
        if self.sale == self.Sale.PIECE and not (self.piece_min and self.piece_max and self.piece_min <= self.piece_max):
            errors['piece_min'] = 'Укажите примерный вес куска: от и до'
        if self.sale == self.Sale.WEIGHT and not self.weight_choices and (self.min_grams or self.MIN) > (self.max_grams or self.MAX):
            errors['min_grams'] = 'Наименьший вес больше наибольшего'
        if self.same_as_id and self.same_as_id == self.pk:
            errors['same_as'] = 'Товар не может быть повтором самого себя'
        elif self.same_as and self.same_as.same_as_id:
            errors['same_as'] = 'Выберите основную карточку, а не другой повтор'
        known = {k for k, _ in self.MEAT}
        if set(self.meat_list) - known:
            errors['meat'] = 'Можно указать только: ' + ', '.join(k for k, _ in self.MEAT)
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = 'n' + secrets.token_hex(5)
        shrink(self.image)
        super().save(*args, **kwargs)

    def get_absolute_url(self):
        return reverse('product', args=[self.slug])

    # ---- цена и вес: те же правила, что в app.js ----
    @property
    def meat_list(self):
        return [x.strip() for x in self.meat.split(',') if x.strip()]

    @property
    def weights(self):
        return parse_weights(self.weight_choices)

    @property
    def span(self):
        return self.span_grams or self.SPAN

    @property
    def by_weight(self):
        return self.sale != self.Sale.UNIT

    @property
    def can_order(self):
        return bool(self.is_available and self.price and self.is_visible and self.category.is_visible and self.category.section.is_visible)

    def valid_grams(self, grams):
        if self.sale != self.Sale.WEIGHT:
            return grams == 0
        if self.weights:
            return grams in self.weights
        return (self.min_grams or self.MIN) <= grams <= (self.max_grams or self.MAX)

    def unit_price(self, grams=0):
        """Примерная цена одной позиции: у веса и кусков считаем по середине диапазона."""
        if self.sale == self.Sale.PIECE:
            return half_up(self.price * (self.piece_min + self.piece_max), 2000)
        if self.sale == self.Sale.WEIGHT:
            return half_up(self.price * grams, 1000) if self.weights else half_up(self.price * (2 * grams + self.span), 2000)
        return self.price

    def grams_label(self, grams):
        if not grams:
            return ''
        if self.weights:
            return f'{grams / 1000:g}'.replace('.', ',') + ' кг' if grams >= 500 and grams % 500 == 0 else f'{grams} г'
        return f'{grams}–{grams + self.span} г'

    @property
    def per_100(self):
        return self.by_weight and not (self.weights and self.weights[0] >= 500)

    @property
    def price_text(self):
        if not self.price:
            return 'Цена уточняется'
        if self.per_100:
            rubles, tenth = divmod(self.price, 10)
            return digits(rubles) + (f',{tenth}' if tenth else '') + '\u00a0₽ / 100 г'
        return rub(self.price) + (' / кг' if self.by_weight else '')

    @property
    def meta_text(self):
        if self.sale == self.Sale.PIECE:
            lo, hi = self.piece_min, self.piece_max
            return f'1 шт ≈ {lo} г' if lo == hi else f'1 шт ≈ {lo}–{hi} г'
        return 'Развесной' if self.sale == self.Sale.WEIGHT else self.weight_text


class Collection(Seo):
    title = models.CharField('Название', max_length=60)
    text = models.CharField('Подпись', max_length=200, blank=True)
    cover = models.ForeignKey(Product, models.SET_NULL, null=True, blank=True, related_name='+', verbose_name='Чьё фото в кружке')
    fill = models.BooleanField('Фото на весь кружок', default=False)
    tint = models.CharField('Цвет', max_length=7, default='#f3efe8',
                            validators=[RegexValidator(r'^#[0-9a-fA-F]{6}$', 'Цвет в виде #f3efe8')])
    products = models.ManyToManyField(Product, through='CollectionItem', related_name='collections')
    is_visible = models.BooleanField('Показывать', default=True)
    sort = models.PositiveIntegerField('Порядок', default=100)

    class Meta:
        verbose_name, verbose_name_plural = 'подборка', 'подборки (кружки)'
        ordering = ['sort', 'pk']

    def __str__(self):
        return self.title

    def get_absolute_url(self):
        return reverse('collection', args=[self.slug])


class CollectionItem(models.Model):
    collection = models.ForeignKey(Collection, models.CASCADE, related_name='items')
    product = models.ForeignKey(Product, models.CASCADE, verbose_name='Товар')
    sort = models.PositiveIntegerField('Порядок', default=100)

    class Meta:
        verbose_name, verbose_name_plural = 'товар подборки', 'товары подборки'
        ordering = ['sort', 'pk']
        constraints = [models.UniqueConstraint(fields=['collection', 'product'], name='one_product_in_collection')]

    def __str__(self):
        return str(self.product)


class Banner(models.Model):
    title = models.CharField('Заголовок', max_length=80)
    text = models.CharField('Подпись', max_length=120, blank=True)
    image = models.ImageField('Картинка', upload_to='banners/', max_length=250)
    image_only = models.BooleanField('Текст уже есть на картинке', default=False)
    category = models.ForeignKey(Category, models.SET_NULL, null=True, blank=True, verbose_name='Открывает категорию')
    collection = models.ForeignKey(Collection, models.SET_NULL, null=True, blank=True, verbose_name='Открывает подборку')
    is_visible = models.BooleanField('Показывать', default=True)
    sort = models.PositiveIntegerField('Порядок', default=100)

    class Meta:
        verbose_name, verbose_name_plural = 'баннер', 'баннеры'
        ordering = ['sort', 'pk']

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        shrink(self.image, 1600)
        super().save(*args, **kwargs)


class Zone(models.Model):
    code = models.SlugField('Код', max_length=40, unique=True, blank=True, editable=False)
    name = models.CharField('Район', max_length=80, unique=True)
    price = models.PositiveIntegerField('Доставка, ₽', default=0)
    free_from = models.PositiveIntegerField('Бесплатно от, ₽', default=0, help_text='0: бесплатной доставки за сумму нет')
    min_order = models.PositiveIntegerField('Минимальный заказ, ₽', default=0)
    eta = models.CharField('Время доставки', max_length=40, blank=True, help_text='Видно, только если выключена доставка вечером.')
    is_active = models.BooleanField('Возим', default=True)
    sort = models.PositiveIntegerField('Порядок', default=100)

    class Meta:
        verbose_name, verbose_name_plural = 'район доставки', 'районы доставки'
        ordering = ['sort', 'pk']

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = 'z' + secrets.token_hex(4)
        super().save(*args, **kwargs)

    def fee(self, subtotal):
        return 0 if self.free_from and subtotal >= self.free_from else self.price


class PickupPoint(models.Model):
    name = models.CharField('Название', max_length=80)
    address = models.CharField('Адрес', max_length=200)
    hours = models.CharField('Часы работы', max_length=80, blank=True)
    is_active = models.BooleanField('Работает', default=True)

    class Meta:
        verbose_name, verbose_name_plural = 'точка самовывоза', 'точки самовывоза'
        ordering = ['pk']

    def __str__(self):
        return self.name


class ShopSettings(models.Model):
    """Одна строка с pk=1."""
    shop_name = models.CharField('Название магазина', max_length=60, default='Сыры&Колбасы')
    tagline = models.CharField('Подпись под названием', max_length=120, blank=True, default='Сыры, колбасы и деликатесы')
    city = models.CharField('Город', max_length=60, default='Красноярск')
    street = models.CharField('Улица и дом', max_length=120, blank=True, default='ул. 9 Мая, 58/3')
    open_hour = models.PositiveSmallIntegerField('Открываемся, час', default=9, validators=[MaxValueValidator(23)])
    close_hour = models.PositiveSmallIntegerField('Закрываемся, час', default=20, validators=[MaxValueValidator(24)])
    contacts_text = models.TextField('Контакты в меню', blank=True)
    phone = models.CharField('Телефон', max_length=30, blank=True, help_text='Пусто: на сайте телефона нет.')
    notice_title = models.CharField('Заголовок условий в корзине', max_length=80, blank=True)
    notice_items = models.TextField('Условия в корзине', blank=True, help_text='Каждый пункт с новой строки.')
    evening_only = models.BooleanField('Возим только вечером', default=True, help_text='Выключите, чтобы покупатель выбирал час.')
    evening_until = models.PositiveSmallIntegerField('Заказ на сегодня до, час', default=18, validators=[MaxValueValidator(24)])
    evening_text = models.CharField('Пояснение про вечер', max_length=200, blank=True)
    days_ahead = models.PositiveSmallIntegerField('На сколько дней вперёд, считая сегодня', default=3, validators=[MinValueValidator(1), MaxValueValidator(14)])
    seo_title = models.CharField('Главная: заголовок для поиска', max_length=120, blank=True)
    seo_description = models.CharField('Главная: описание для поиска', max_length=250, blank=True)
    next_order_number = models.PositiveIntegerField('Номер следующего заказа', default=1007)

    class Meta:
        verbose_name = verbose_name_plural = 'настройки магазина'

    def __str__(self):
        return 'Настройки магазина'

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        return cls.objects.get_or_create(pk=1)[0]


class Order(models.Model):
    class Status(models.TextChoices):  # подписи совпадают со статусами в checkout.js
        NEW = 'new', 'Новый'
        COOKING = 'cooking', 'Готовится'
        ON_WAY = 'on_way', 'В пути'
        READY = 'ready', 'Готов к выдаче'
        DONE = 'done', 'Выполнен'
        CANCELLED = 'cancelled', 'Отменён'

    class Mode(models.TextChoices):
        DELIVERY = 'delivery', 'Доставка'
        PICKUP = 'pickup', 'Самовывоз'

    number = models.PositiveIntegerField('Номер', unique=True, editable=False)
    token = models.CharField(max_length=32, editable=False)  # секретная часть ссылки покупателя
    client_key = models.CharField(max_length=40, unique=True, null=True, editable=False)  # повторная отправка не создаёт второй заказ
    created_at = models.DateTimeField('Создан', auto_now_add=True, db_index=True)
    status = models.CharField('Статус', max_length=10, choices=Status.choices, default=Status.NEW, db_index=True)
    is_processed = models.BooleanField('Обработан', default=False, db_index=True)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, models.SET_NULL, null=True, blank=True, related_name='orders', verbose_name='Покупатель')
    name = models.CharField('Имя', max_length=60)
    phone = models.CharField('Телефон', max_length=25)
    mode = models.CharField('Способ', max_length=10, choices=Mode.choices, default=Mode.DELIVERY)
    zone = models.ForeignKey(Zone, models.SET_NULL, null=True, blank=True, verbose_name='Район')
    address = models.CharField('Куда', max_length=300)
    date = models.DateField('День')
    slot = models.CharField('Время', max_length=40)
    comment = models.TextField('Комментарий покупателя', blank=True)
    note = models.TextField('Заметка магазина', blank=True, help_text='Покупатель её не видит.')
    delivery = models.PositiveIntegerField('Доставка, ₽', default=0)
    ordered_total = models.PositiveIntegerField('Сумма при заказе, ₽', default=0, editable=False)
    total = models.PositiveIntegerField('Итого, ₽', default=0, editable=False)
    telegram_sent_at = models.DateTimeField('Отправлен в Telegram', null=True, editable=False)
    email_sent_at = models.DateTimeField('Отправлен на почту', null=True, editable=False)

    class Meta:
        verbose_name, verbose_name_plural = 'заказ', 'заказы'
        ordering = ['-number']

    def __str__(self):
        return f'Заказ №{self.number}'

    def get_absolute_url(self):
        return reverse('order', args=[self.number, self.token])

    @property
    def is_exact(self):
        """Все весовые позиции взвешены: сумма уже не примерная."""
        return not any(i.needs_weighing for i in self.items.all())

    def recount(self):
        self.total = sum(i.sum for i in self.items.all()) + self.delivery
        self.save(update_fields=['total'])


class OrderItem(models.Model):
    """Название и цена записаны на момент заказа: правки каталога старые заказы не меняют."""
    order = models.ForeignKey(Order, models.CASCADE, related_name='items')
    product = models.ForeignKey(Product, models.SET_NULL, null=True, blank=True, verbose_name='Товар')
    name = models.CharField('Название', max_length=200, blank=True)
    qty = models.PositiveIntegerField('Кол-во', default=1, validators=[MinValueValidator(1)])
    grams = models.PositiveIntegerField('Заказано, г', default=0, editable=False)
    price = models.PositiveIntegerField('Цена, ₽', blank=True, default=0)
    per_kg = models.BooleanField('Цена за кг', default=False, editable=False)
    estimate = models.PositiveIntegerField(default=0, editable=False)  # примерная сумма, пока товар не взвесили
    picked_grams = models.PositiveIntegerField('Вес на весах, г', null=True, blank=True)
    is_missing = models.BooleanField('Нет в наличии', default=False)

    class Meta:
        verbose_name, verbose_name_plural = 'позиция', 'состав заказа'
        ordering = ['pk']

    def __str__(self):
        return self.name

    def fill_from(self, product, grams=0):
        label = product.grams_label(grams)
        self.product, self.grams = product, grams
        self.name = product.name + (f', {label}' if label else '')
        self.price, self.per_kg = product.price or 0, product.by_weight
        self.estimate = product.unit_price(grams) * self.qty if product.price and (grams or product.sale != Product.Sale.WEIGHT) else 0
        return self

    @property
    def needs_weighing(self):
        return self.per_kg and self.picked_grams is None and not self.is_missing

    @property
    def sum(self):
        if self.is_missing:
            return 0
        if not self.per_kg:
            return self.price * self.qty
        return self.estimate if self.picked_grams is None else half_up(self.price * self.picked_grams, 1000)
