"""Настройки берутся из окружения (.env). Без .env сервер запускается для работы на своём компьютере."""
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get('DATA_DIR', '/data'))
SITE_DIR = Path(os.environ.get('SITE_DIR', '/site'))  # файлы нынешнего сайта: app.js, стили, шрифты, фото


def flag(name):
    return os.environ.get(name, '').lower() in ('1', 'true', 'yes')


SITE_URL = (os.environ.get('SITE_URL') or 'http://localhost:8080').rstrip('/')
_site = urlsplit(SITE_URL)
IS_PUBLIC = _site.hostname not in ('localhost', '127.0.0.1')
ALLOW_INDEXING = flag('ALLOW_INDEXING')
DEBUG = flag('DEBUG')

DB_PASSWORD = os.environ.get('POSTGRES_PASSWORD') or 'local'
if IS_PUBLIC and DB_PASSWORD == 'local':
    raise ImproperlyConfigured('Для сайта в интернете задайте POSTGRES_PASSWORD в файле .env')


def secret_key():
    """Из окружения, а если не задан, создаём один раз и храним рядом с фото."""
    if os.environ.get('DJANGO_SECRET_KEY'):
        return os.environ['DJANGO_SECRET_KEY']
    path = DATA_DIR / 'secret_key'
    try:
        with open(path, 'x', opener=lambda p, f: os.open(p, f, 0o600)) as f:
            f.write(secrets.token_urlsafe(50))
    except FileExistsError:
        pass
    return path.read_text()


SECRET_KEY = secret_key()

ALLOWED_HOSTS = [_site.hostname, 'localhost', '127.0.0.1']
CSRF_TRUSTED_ORIGINS = [SITE_URL]
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = _site.scheme == 'https'

INSTALLED_APPS = [
    'config.admin.ShopAdminConfig',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'whitenoise.runserver_nostatic',
    'django.contrib.staticfiles',
    'django.contrib.sitemaps',
    'accounts',
    'shop',
]
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.middleware.gzip.GZipMiddleware',
    'django.middleware.http.ConditionalGetMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'APP_DIRS': True,
    'OPTIONS': {'context_processors': [
        'django.template.context_processors.request',
        'django.contrib.auth.context_processors.auth',
        'django.contrib.messages.context_processors.messages',
    ]},
}]

DATABASES = {'default': {
    'ENGINE': 'django.db.backends.postgresql',
    'HOST': os.environ.get('POSTGRES_HOST', 'db'),
    'NAME': 'shop',
    'USER': 'shop',
    'PASSWORD': DB_PASSWORD,
    'CONN_MAX_AGE': 60,
    'CONN_HEALTH_CHECKS': True,
}}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Своя модель пользователя с первого дня: сменить её потом, когда появятся покупатели, очень трудно
AUTH_USER_MODEL = 'accounts.User'
AUTH_PASSWORD_VALIDATORS = [{'NAME': 'django.contrib.auth.password_validation.' + n} for n in (
    'UserAttributeSimilarityValidator', 'MinimumLengthValidator', 'CommonPasswordValidator', 'NumericPasswordValidator')]

LANGUAGE_CODE = 'ru'
TIME_ZONE = 'Asia/Krasnoyarsk'
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
STATICFILES_DIRS = [SITE_DIR / 'static']
MEDIA_URL = '/media/'
MEDIA_ROOT = DATA_DIR / 'media'
STORAGES = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage'},
}

TELEGRAM_BOT_TOKEN = os.environ.get('TELEGRAM_BOT_TOKEN', '')
TELEGRAM_CHAT_ID = os.environ.get('TELEGRAM_CHAT_ID', '')
ORDER_EMAIL = os.environ.get('ORDER_EMAIL', '')
EMAIL_HOST = os.environ.get('EMAIL_HOST', '')
EMAIL_PORT = int(os.environ.get('EMAIL_PORT') or 465)
EMAIL_HOST_USER = os.environ.get('EMAIL_USER', '')
EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_PASSWORD', '')
EMAIL_USE_SSL = EMAIL_PORT == 465
EMAIL_USE_TLS = not EMAIL_USE_SSL
EMAIL_TIMEOUT = 20
DEFAULT_FROM_EMAIL = EMAIL_HOST_USER or 'shop@localhost'

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'handlers': {'console': {'class': 'logging.StreamHandler'}},
    'root': {'handlers': ['console'], 'level': 'INFO'},
}
