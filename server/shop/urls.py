from django.contrib.sitemaps.views import sitemap
from django.urls import path

from . import views
from .api import api
from .seo import SITEMAPS

urlpatterns = [
    path('', views.home, name='home'),
    path('catalog/<slug:section>/', views.section, name='section'),
    path('catalog/<slug:section>/<slug:slug>/', views.category, name='category'),
    path('product/<slug:slug>/', views.product, name='product'),
    path('podborka/<slug:slug>/', views.collection, name='collection'),
    path('order/<int:number>/<slug:token>/', views.order, name='order'),
    path('api/', api, name='api'),
    path('data.js', views.data_js, name='data'),
    path('sw.js', views.service_worker, name='sw'),
    path('manifest.webmanifest', views.manifest, name='manifest'),
    path('robots.txt', views.robots, name='robots'),
    path('sitemap.xml', sitemap, {'sitemaps': SITEMAPS}, name='sitemap'),
]
