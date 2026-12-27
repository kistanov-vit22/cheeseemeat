# Сервер магазина

Django и PostgreSQL в Docker. Отдаёт сайт из базы, принимает заказы, админка на `/admin/`.

## Запуск на своём компьютере

Нужен запущенный Docker. В папке проекта:

```
docker compose up -d --build
```

- Сайт: http://localhost:8080, админка: http://localhost:8080/admin/
- Имя и пароль первого входа: `docker compose logs web`, строка «Вход в админку». Пароль меняется в админке, справа вверху.
- Забыли пароль: `docker compose exec web python manage.py changepassword admin`
- Остановить: `docker compose stop`. База и фото сохраняются. Команда `docker compose down -v` удаляет их навсегда.

## Уведомления

Скопируйте `.env.example` в `.env`, заполните Telegram и почту, затем `docker compose up -d`. Письма и сообщения отправляет контейнер `worker`: при сбое повторяет, заказ при этом не теряется.

## Копия базы

```
docker compose exec -T db pg_dump -U shop -Fc shop -f /tmp/shop.dump
docker compose cp db:/tmp/shop.dump shop.dump
docker compose cp web:/data/media media-copy
```

Вернуть базу: `docker compose cp shop.dump db:/tmp/shop.dump`, затем `docker compose exec db pg_restore -U shop -d shop --clean --if-exists /tmp/shop.dump`. Фото: `docker compose cp media-copy/. web:/data/media`.

## Переезд на сервер

1. Перенесите папку проекта, копию базы и фото. В копии базы есть данные покупателей: она не должна попадать в git.
2. В `.env` заполните раздел «Только при переезде на сервер». Сертификат https Caddy получит сам, когда домен укажет на сервер.
3. `docker compose up -d --build`, верните базу и фото.
4. В «Настройках магазина» проверьте номер следующего заказа.
5. Когда всё проверено, поставьте `ALLOW_INDEXING=1` и добавьте `/sitemap.xml` в Яндекс Вебмастер и Google Search Console.

До открытия для покупателей нужны политика обработки персональных данных и согласие в форме заказа, а также ежедневная копия базы.

## Разработка

- Проверки: `docker compose exec web python manage.py test --noinput` и `node --test tests/*.test.js`
- Каталог на старом сайте поменяли до переезда: `node tools/export-seed.js`, пересоберите и выполните `docker compose exec web python manage.py load_catalog --force`. Правки каталога из админки при этом пропадут, заказы останутся.
- `app.js`, `checkout.js` и стили общие с сайтом на GitHub Pages. Серверные отличия включает `CFG.server`.
