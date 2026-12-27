#!/bin/sh
# Первый запуск: таблицы, перенос каталога, вход в админку. При следующих запусках данные не трогаем.
set -e
if [ "$1" = "gunicorn" ]; then
  python manage.py migrate --noinput
  python manage.py load_catalog
  python manage.py ensure_admin
fi
exec "$@"
