from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from django.contrib.auth.models import Group

from .models import User


admin.site.unregister(Group)  # права по группам магазину не нужны


@admin.register(User)
class ShopUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (('Контакты', {'fields': ('phone',)}),)
    list_display = ('username', 'first_name', 'last_name', 'phone', 'is_staff')
    search_fields = UserAdmin.search_fields + ('phone',)
