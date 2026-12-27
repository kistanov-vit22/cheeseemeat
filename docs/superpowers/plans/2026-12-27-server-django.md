# Сервер магазина: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Django отдаёт нынешний сайт из базы, принимает заказы и даёт админку.

**Architecture:** Контейнеры `db` (PostgreSQL), `web` (gunicorn), `worker` (уведомления из очереди в базе), `proxy` (Caddy: https и фото). Сайт получает те же объекты `APP_CONFIG` и `DEMO_DATA`, но из `/data.js`; заказ уходит на `/api/` в прежнем формате.

**Tech Stack:** Django 5.2 LTS, PostgreSQL 17, psycopg 3, gunicorn, WhiteNoise, Pillow, Caddy 2.

**Spec:** docs/superpowers/specs/2026-12-27-server-django-design.md

## Global Constraints
- Код сервера в `server/`; общие файлы сайта остаются в корне и копируются в образ.
- Цена строки — как `unitPrice` в `app.js`, округление половины вверх.
- Часовой пояс `Asia/Krasnoyarsk`, язык админки русский.
- Без `ALLOW_INDEXING=1` сайт закрыт от поисковиков.

## Review Focus
- Повторная отправка заказа после обрыва связи: один заказ, а не два.
- Товар сняли с продажи, пока он лежал в корзине: понятная ошибка с названием, заказ не теряет позиции молча.
- Два заказа одновременно: разные номера.
- Telegram недоступен: заказ принят, уведомление уйдёт позже.
- Переименование или удаление товара не меняет старые заказы.

## Task 1: Основа
**Files:** `server/{Dockerfile,entrypoint.sh,requirements.txt,manage.py,config/*}`, `compose.yaml`, `Caddyfile`, `.env.example`, `accounts/models.py`
**Produces:** `accounts.User` (AbstractUser + `phone`), настройки из окружения.
- [ ] `docker compose up` поднимает все контейнеры без `.env`; `/admin/` отвечает.

## Task 2: Каталог и перенос
**Files:** `server/shop/models.py`, `tools/export-seed.js`, `server/shop/seed/catalog.json`, `management/commands/load_catalog.py`, `tests/test_catalog.py`
**Produces:** `Section, Category, Product, Zone, PickupPoint, Banner, Collection, CollectionItem, ShopSettings`; `Product.unit_price(grams: int) -> int`; `Product.valid_grams(grams: int) -> bool`.
- [ ] Тест: 412 видимых товаров, 7 повторов, 26 скрытых; цена всех весов равна образцу `prices.json`, посчитанному кодом `app.js`.
- [ ] `load_catalog` не трогает непустую базу без `--force`.

## Task 3: Заказы
**Files:** `server/shop/orders.py`, `api.py`, `tests/test_orders.py`
**Produces:** `create_order(data: dict, now=None) -> Order`, `OrderError(str)`; `POST /api/ {action:'order'}`, `GET /api/?action=status&id=&token=`; `Order`, `OrderItem`.
- [ ] Тесты: сумма с разным весом одного товара; доставка и минимум по району; недоступный товар; повтор с тем же `key`; сегодня после 18:00; неверный token; удалённый товар.

## Task 4: Админка
**Files:** `server/shop/admin.py`, `static/shop/admin/*`, `tests/test_admin.py`
- [ ] Тесты: товар создаётся, меняется, скрывается, удаляется; заказ отмечается обработанным; граммы пересчитывают итог; «нет в наличии» убирает строку из итога.

## Task 5: Уведомления
**Files:** `server/shop/notify.py`, `management/commands/notify_worker.py`, `tests/test_notify.py`
**Produces:** `order_text(order) -> str`, `send_pending() -> int`.
- [ ] Тесты: сбой Telegram не мешает почте и повторяется; отправленное не уходит дважды.

## Task 6: Страницы сайта
**Files:** `server/shop/{views,payload,seo}.py`, `templates/shop/*`, правки `app.js`, `checkout.js`, `fresh.css`
**Produces:** `/`, `/catalog/<section>/`, `/catalog/<section>/<category>/`, `/product/<slug>/`, `/podborka/<slug>/`, `/order/<number>/<token>/`, `/data.js`, `/sitemap.xml`, `/robots.txt`.
- [ ] Тесты: h1, title, description, canonical, JSON-LD; скрытый товар 404; карта сайта без скрытых.

## Task 7: Сквозная проверка
- [ ] Браузером: каталог с сервера совпадает с нынешним; заказ с телефона и компьютера доходит до админки; прежний сайт без сервера работает; `node --test tests/*.test.js`.
