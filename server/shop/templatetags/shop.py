from django import template

from shop.text import rub

register = template.Library()
register.filter('rub', rub)
