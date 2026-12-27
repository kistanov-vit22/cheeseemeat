from django.contrib import admin
from django.urls import include, path

admin.site.site_header = 'Сыры&Колбасы'
admin.site.site_title = 'Сыры&Колбасы'
admin.site.index_title = 'Управление магазином'

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', include('shop.urls')),
]
