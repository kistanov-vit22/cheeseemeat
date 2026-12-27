import os
import secrets

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Создаёт первый вход в админку, если ни одного ещё нет.'

    def handle(self, *args, **options):
        users = get_user_model().objects
        if users.filter(is_superuser=True).exists():
            return
        name = os.environ.get('ADMIN_USER') or 'admin'
        given = os.environ.get('ADMIN_PASSWORD')
        password = given or secrets.token_urlsafe(9)
        users.create_superuser(name, password=password)
        self.stdout.write(f'Вход в админку: {name}, пароль ' + ('из файла .env' if given else password))
