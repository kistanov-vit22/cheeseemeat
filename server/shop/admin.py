from django import forms
from django.contrib import admin, messages
from django.db import models
from django.db.models import Count, Q
from django.http import HttpResponseRedirect
from django.urls import reverse
from django.utils.html import format_html

from .models import Banner, Category, Collection, CollectionItem, Order, OrderItem, PickupPoint, Product, Section, ShopSettings, Zone
from .text import rub

SEO = ('Для поисковиков', {'classes': ['collapse'], 'fields': ['slug', 'seo_title', 'seo_description']})


def photo(image, size=52):
    return format_html('<img src="{}" loading="lazy" style="width:{}px;height:{}px;object-fit:contain">', image.url, size, size) if image else '—'


class ColorForm(forms.ModelForm):
    class Meta:
        widgets = {'tint': forms.TextInput(attrs={'type': 'color'})}


class SeesOnSite:
    """Кнопка «Смотреть на сайте» у скрытого вела бы на пустую страницу."""

    def view_on_site(self, obj):
        return obj.get_absolute_url() if getattr(obj, 'is_visible', True) else None


@admin.register(Section)
class SectionAdmin(SeesOnSite, admin.ModelAdmin):
    form = ColorForm
    list_display = ['title', 'sort', 'is_visible', 'meat_filter', 'categories_count']
    list_editable = ['sort', 'is_visible']
    fieldsets = [(None, {'fields': ['title', 'tint', 'shelf', 'meat_filter', 'is_visible', 'sort']}), SEO]

    def get_queryset(self, request):
        return super().get_queryset(request).annotate(n=Count('categories'))

    @admin.display(description='Категорий')
    def categories_count(self, obj):
        return obj.n


@admin.register(Category)
class CategoryAdmin(SeesOnSite, admin.ModelAdmin):
    list_display = ['picture', 'name', 'section', 'sort', 'is_visible', 'products_count']
    list_display_links = ['picture', 'name']
    list_editable = ['sort', 'is_visible']
    list_filter = ['section', 'is_visible']
    list_select_related = ['section']
    search_fields = ['name']
    autocomplete_fields = ['tile_product']
    fieldsets = [(None, {'fields': ['section', 'name', 'image', 'tile_product', 'is_visible', 'sort']}), SEO]

    def get_queryset(self, request):
        return super().get_queryset(request).annotate(n=Count('products', filter=Q(products__is_visible=True, products__same_as=None)))

    @admin.display(description='Фото')
    def picture(self, obj):
        return photo(obj.image)

    @admin.display(description='Товаров')
    def products_count(self, obj):
        return format_html('<a href="{}?category__id__exact={}">{}</a>', reverse('admin:shop_product_changelist'), obj.pk, obj.n)


class ProductForm(forms.ModelForm):
    meat = forms.MultipleChoiceField(label='Вид мяса', choices=Product.MEAT, required=False, widget=forms.CheckboxSelectMultiple,
                                     help_text='Для фильтра. Ничего не отмечено: сайт определит по названию и описанию.')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.initial['meat'] = self.instance.meat_list

    def clean_meat(self):
        return ', '.join(self.cleaned_data['meat'])


@admin.register(Product)
class ProductAdmin(SeesOnSite, admin.ModelAdmin):
    form = ProductForm
    list_display = ['picture', 'name', 'category', 'price', 'unit', 'is_available', 'is_visible']
    list_display_links = ['picture', 'name']
    list_editable = ['price', 'is_available', 'is_visible']
    list_filter = ['is_available', 'is_visible', ('same_as', admin.EmptyFieldListFilter), 'sale', 'category__section', 'category']
    list_select_related = ['category']
    list_per_page = 50
    search_fields = ['name', 'description', 'search_words', 'code']
    autocomplete_fields = ['category', 'same_as']
    actions = ['mark_available', 'mark_gone', 'show', 'hide']
    save_on_top = True
    readonly_fields = ['picture_big']
    fieldsets = [
        (None, {'fields': ['name', 'category', 'description', ('image', 'picture_big'), ('is_available', 'is_visible')]}),
        ('Цена', {'fields': ['sale', ('price', 'old_price'), 'weight_text', 'badge']}),
        ('Товар на развес', {'classes': ['sale-weight'], 'fields': ['weight_choices', ('min_grams', 'max_grams', 'step_grams', 'span_grams')]}),
        ('Товар целым куском', {'classes': ['sale-piece'], 'fields': [('piece_min', 'piece_max')]}),
        ('Дополнительно', {'classes': ['collapse'], 'fields': ['meat', 'search_words', 'same_as', 'sort']}),
        SEO,
    ]

    class Media:
        js = ['shop/admin/product.js']

    @admin.display(description='Фото')
    def picture(self, obj):
        return photo(obj.image)

    @admin.display(description='Сейчас')
    def picture_big(self, obj):
        return photo(obj.image, 160)

    @admin.display(description='за')
    def unit(self, obj):
        return 'кг' if obj.by_weight else 'шт'

    def _set(self, request, queryset, text, **values):
        self.message_user(request, f'{text}: {queryset.update(**values)}', messages.SUCCESS)

    @admin.action(description='Есть в наличии')
    def mark_available(self, request, queryset):
        self._set(request, queryset, 'Теперь в наличии', is_available=True)

    @admin.action(description='Нет в наличии')
    def mark_gone(self, request, queryset):
        self._set(request, queryset, 'Теперь нет в наличии', is_available=False)

    @admin.action(description='Показать на сайте')
    def show(self, request, queryset):
        self._set(request, queryset, 'Показаны', is_visible=True)

    @admin.action(description='Скрыть с сайта')
    def hide(self, request, queryset):
        self._set(request, queryset, 'Скрыты', is_visible=False)


class CollectionItemInline(admin.TabularInline):
    model = CollectionItem
    autocomplete_fields = ['product']
    extra = 1


@admin.register(Collection)
class CollectionAdmin(SeesOnSite, admin.ModelAdmin):
    form = ColorForm
    list_display = ['title', 'sort', 'is_visible']
    list_editable = ['sort', 'is_visible']
    autocomplete_fields = ['cover']
    inlines = [CollectionItemInline]
    fieldsets = [(None, {'fields': ['title', 'text', 'cover', 'fill', 'tint', 'is_visible', 'sort']}), SEO]


@admin.register(Banner)
class BannerAdmin(admin.ModelAdmin):
    list_display = ['picture', 'title', 'sort', 'is_visible']
    list_display_links = ['picture', 'title']
    list_editable = ['sort', 'is_visible']

    @admin.display(description='Картинка')
    def picture(self, obj):
        return photo(obj.image, 90)


@admin.register(Zone)
class ZoneAdmin(admin.ModelAdmin):
    list_display = ['name', 'price', 'free_from', 'min_order', 'is_active', 'sort']
    list_editable = ['price', 'free_from', 'min_order', 'is_active', 'sort']


@admin.register(PickupPoint)
class PickupPointAdmin(admin.ModelAdmin):
    list_display = ['name', 'address', 'hours', 'is_active']


@admin.register(ShopSettings)
class ShopSettingsAdmin(admin.ModelAdmin):
    fieldsets = [
        ('Магазин', {'fields': ['shop_name', 'tagline', ('city', 'street'), ('open_hour', 'close_hour'), 'phone', 'contacts_text']}),
        ('Доставка', {'fields': ['evening_only', 'evening_until', 'evening_text', 'days_ahead']}),
        ('Условия в корзине', {'fields': ['notice_title', 'notice_items']}),
        ('Для поисковиков', {'fields': ['seo_title', 'seo_description']}),
        ('Служебное', {'classes': ['collapse'], 'fields': ['next_order_number']}),
    ]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):  # строка одна, список не нужен
        return HttpResponseRedirect(reverse('admin:shop_shopsettings_change', args=[ShopSettings.load().pk]))


class ProductName(forms.HiddenInput):
    """У заказанной позиции товар не меняют: показываем название, как его видел покупатель."""

    def __init__(self, name):
        super().__init__()
        self.name = name
        self.input_type = 'hidden'

    is_hidden = False

    def render(self, *args, **kwargs):
        return format_html('{}<b class="item-name">{}</b>', super().render(*args, **kwargs), self.name)


class OrderItemForm(forms.ModelForm):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        product = self.fields['product']
        if self.instance.pk:
            product.widget = ProductName(self.instance.name)
        else:
            product.required = True
            widget = product.widget
            widget.can_add_related = widget.can_change_related = widget.can_delete_related = widget.can_view_related = False
            self.fields['price'].help_text = 'Пусто: из каталога'


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    form = OrderItemForm
    extra = 0
    autocomplete_fields = ['product']
    fields = ['product', 'ordered', 'qty', 'price', 'picked_grams', 'is_missing', 'line_sum']
    readonly_fields = ['ordered', 'line_sum']

    @admin.display(description='Заказано')
    def ordered(self, obj):
        if not obj.pk:
            return '—'
        if obj.per_kg:
            return f'{obj.grams} г' if obj.grams else f'{obj.qty} шт'
        return f'{obj.qty} шт'

    @admin.display(description='Сумма')
    def line_sum(self, obj):
        if not obj.pk:
            return '—'
        return format_html('<b class="line-sum" data-kg="{}" data-estimate="{}">{}{}</b>', int(obj.per_kg), obj.estimate, '≈ ' if obj.needs_weighing else '', rub(obj.sum))


def receipt(order):
    """Чек для пересылки покупателю."""
    lines, missing = [], []
    for i in order.items.all():
        if i.is_missing:
            missing.append(i.name)
        elif i.per_kg:
            lines.append(f'{i.name} — {"≈ " if i.needs_weighing else str(i.picked_grams) + " г — "}{rub(i.sum)}')
        else:
            lines.append(f'{i.name} — {i.qty} шт — {rub(i.sum)}')
    if order.delivery:
        lines.append(f'Доставка — {rub(order.delivery)}')
    text = f'Ваш заказ №{order.number} собран:\n' + '\n'.join(lines)
    if missing:
        text += '\n\nНет в наличии: ' + ', '.join(missing)
    return f'{text}\n\nИтого: {"" if order.is_exact else "≈ "}{rub(order.total)}'


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ['number', 'created_at', 'is_processed', 'status', 'total_text', 'name', 'phone', 'address', 'date']
    list_display_links = ['number', 'created_at']
    list_editable = ['is_processed', 'status']
    list_filter = ['is_processed', 'status', 'date', 'zone', 'mode']
    search_fields = ['=number', 'name', 'phone', 'address']
    date_hierarchy = 'created_at'
    list_per_page = 50
    save_on_top = True
    inlines = [OrderItemInline]
    actions = ['process', 'unprocess']
    raw_id_fields = ['customer']
    formfield_overrides = {models.TextField: {'widget': forms.Textarea(attrs={'rows': 2, 'cols': 80})}}
    readonly_fields = ['number', 'created_at', 'ordered_text', 'total_text', 'receipt_text', 'client_link', 'telegram_sent_at', 'email_sent_at']
    fieldsets = [
        (None, {'fields': [('is_processed', 'status'), ('total_text', 'ordered_text', 'delivery'), 'note']}),
        ('Покупатель и доставка', {'fields': [('name', 'phone'), ('mode', 'zone'), 'address', ('date', 'slot'), 'comment']}),
        ('Для покупателя', {'fields': ['receipt_text', 'client_link']}),
        ('Служебное', {'classes': ['collapse'], 'fields': ['number', 'created_at', 'customer', 'telegram_sent_at', 'email_sent_at']}),
    ]

    class Media:
        js = ['shop/admin/order.js']
        css = {'all': ['shop/admin/order.css']}

    def get_queryset(self, request):
        return super().get_queryset(request).prefetch_related('items')

    def has_add_permission(self, request):  # заказы приходят с сайта: там считаются номер, цены и доставка
        return False

    @admin.display(description='Итого', ordering='total')
    def total_text(self, obj):
        return format_html('<b class="order-total">{}{}</b>', '' if obj.is_exact else '≈ ', rub(obj.total))

    @admin.display(description='Было при заказе')
    def ordered_text(self, obj):
        return rub(obj.ordered_total)

    @admin.display(description='Чек текстом')
    def receipt_text(self, obj):
        return format_html('<textarea class="receipt" readonly rows="8" cols="70">{}</textarea><br><button type="button" class="button" data-copy>Скопировать чек</button>', receipt(obj))

    @admin.display(description='Ссылка для покупателя')
    def client_link(self, obj):
        return format_html('<a href="{0}" target="_blank">Открыть страницу заказа</a> <button type="button" class="button" data-copy="{0}">Скопировать ссылку</button>', obj.get_absolute_url())

    def save_formset(self, request, form, formset, change):
        for item in formset.save(commit=False):
            if not item.pk and item.product:  # добавили при сборке: название и цену берём из каталога
                price = item.price
                item.fill_from(item.product)
                item.price = price or item.price
            item.save()
        for item in formset.deleted_objects:
            item.delete()

    def save_related(self, request, form, formsets, change):
        super().save_related(request, form, formsets, change)
        Order.objects.get(pk=form.instance.pk).recount()

    @admin.action(description='Отметить обработанными')
    def process(self, request, queryset):
        self.message_user(request, f'Отмечено заказов: {queryset.update(is_processed=True)}', messages.SUCCESS)

    @admin.action(description='Снять отметку «обработан»')
    def unprocess(self, request, queryset):
        self.message_user(request, f'Отметка снята: {queryset.update(is_processed=False)}', messages.SUCCESS)
