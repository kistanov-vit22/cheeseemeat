FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY server/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Файлы нынешнего сайта: стили и скрипты отдаём как есть, фото переезжают в базу при первом запуске
COPY *.js *.css icon-*.png apple-touch-icon.png banner.jpg /site/static/
COPY fonts /site/static/fonts
COPY *.png *.jpg /site/photos/
COPY img /site/photos/img
COPY server .
RUN DJANGO_SECRET_KEY=build python manage.py collectstatic --noinput \
 && useradd --create-home app && mkdir -p /data/media && chown -R app:app /data
USER app
EXPOSE 8000
ENTRYPOINT ["sh", "entrypoint.sh"]
CMD ["gunicorn", "config.wsgi", "--bind", "0.0.0.0:8000", "--workers", "3", "--access-logfile", "-"]
