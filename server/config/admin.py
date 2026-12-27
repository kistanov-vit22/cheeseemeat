from django.contrib.admin import AdminSite
from django.contrib.admin.apps import AdminConfig

ORDER = ['Order', 'Product', 'Category', 'Section', 'Collection', 'Banner', 'Zone', 'PickupPoint', 'ShopSettings']


class ShopAdminConfig(AdminConfig):
    default_site = 'config.admin.ShopAdminSite'


class ShopAdminSite(AdminSite):
    site_header = site_title = 'Сыры&Колбасы'
    index_title = 'Управление магазином'

    def get_app_list(self, request, app_label=None):
        """Сверху то, что нужно каждый день: заказы и товары."""
        apps = sorted(super().get_app_list(request, app_label), key=lambda a: a['app_label'] != 'shop')
        for app in apps:
            app['models'].sort(key=lambda m: ORDER.index(m['object_name']) if m['object_name'] in ORDER else len(ORDER))
        return apps
