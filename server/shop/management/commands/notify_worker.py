import logging
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from shop.notify import channels, send_pending

log = logging.getLogger(__name__)


class Command(BaseCommand):
    help = 'Следит за новыми заказами и отправляет уведомления.'

    def handle(self, *args, **options):
        log.info('Уведомления: %s', ', '.join(field.split('_')[0] for field, _ in channels()) or 'не настроены, заполните .env')
        while True:
            close_old_connections()
            try:
                send_pending()
            except Exception:
                log.exception('Уведомления: сбой, повторю')
                time.sleep(25)
            time.sleep(5)
