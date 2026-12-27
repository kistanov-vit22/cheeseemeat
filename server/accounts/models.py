from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Сотрудники магазина сейчас, покупатели с личным кабинетом потом."""
    phone = models.CharField('Телефон', max_length=20, unique=True, null=True, blank=True)

    def clean(self):
        super().clean()
        self.phone = self.phone or None  # пустых телефонов может быть много, одинаковых нет
