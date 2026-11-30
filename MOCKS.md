# Контракт моков этапа 1

Бэкенд этапа 2 отдаёт те же пути и поля. Пока `MOCK = true` в `frontend/js/api.js`, модуль читает `frontend/mock/*.json`. Это единственное место с `fetch`.

Просмотр: `cd frontend && python3 -m http.server 8000`. Адреса этапа 1 — файлы: `shop.html`, `catalog.html?slug=`, `product.html?slug=`, `shop.html#admin`. На этапе 2 их заменят `/shop`, `/catalog/<slug>`, `/product/<slug>`, `/admin`.

## Файлы

| Файл | Будущий запрос | Что внутри |
| --- | --- | --- |
| `catalog.json` | `GET /api/catalog` | `categories[]`, `products[]` |
| `delivery.json` | `GET /api/delivery` | зоны, слоты, порог, студии самовывоза |
| `branches.json` | `GET /api/branches` | точки с координатами |
| `site.json` | `GET /api/site` | слайды главной и картинка блока предложений |
| `orders.json` | `GET /api/admin/orders` | четыре вымышленных заказа |

`GET /api/site` наружу отдаёт только `hero_slides`, `offers_image_url`, `offers_image_alt`.

Категория: `id`, `slug`, `name`, `description`, `image_url`, `image_alt`, `position`, `seo_h1`, `seo_title`, `seo_description`, `seo_text`.

Товар: `id`, `slug`, `title`, `category`, `price`, `price_prefix`, `description`, `image_url`, `image_thumb_url`, `image_alt`, `is_new`, `badge`, `flower_types[]`, `size`, `featured`, `showcase`, `hidden`, `no_delivery`, `pickup_branches[]`, `discount_enabled`, `discount_type`, `discount_value`, `discount_start`, `discount_end`, `sale_price`, `discount_active`, `discount_label`, `seo_title`, `seo_description`, `created_at`.

Доставка: `zones[] {id,name,price,sample}`, `surprise_zones[]`, `free_from`, `pickup[]`, `payment_mode`, `slots[] {start,minutes,label}`, `pickup_slots[]`, `booking_days: 60`, `lead_minutes: 60`, `timezone: "Asia/Yekaterinburg"`.

Пустой `pickup_branches` значит «есть во всех студиях». `no_delivery: true` выключает доставку и сюрприз.

Цены — целые рубли. Скидка процентом или фиксированной суммой действует, если сегодня по Екатеринбургу внутри `discount_start`…`discount_end` (пустая граница не ограничивает). Процент считается от цены и округляется до рубля. `sale_price` и `discount_active` пересчитывает API, файловые значения не источник истины.

Строка наличия:

- обычный товар: `Доставка по Сургуту от [мин] ₽, бесплатно от [порог] ₽. Самовывоз из [всех студий | только студии N]`;
- без доставки: `Без доставки — только самовывоз из студии: [адрес]`.

Пока цена зоны и `free_from` равны `null`, на месте чисел стоит `[…]`.

## Заказ

`POST /api/orders`.

Поля: `name`, `phone`, `email`, `address`, `delivery_method` (`delivery` | `surprise` | `pickup`), `delivery_zone`, `pickup_branch`, `delivery_date`, `delivery_slot`, `recipient_phone`, `comment`, `items[] {product_id, quantity}`, `data_consent`, `offer_accepted`, `consent_version`, `privacy_version`, `offer_version`.

Этап 1 дополнительно шлёт и хранит `recipient_self` (boolean) и `address_note` (строка для сюрприза). Этап 2 должен их принять.

Ответ 201: `{success, order_id, test_mode}`. `test_mode` есть только у мока. Номера новых заказов: `K-1005` и дальше.

Проверки, которые UI и мок делают одинаково (`checkWhen`, `validateOrder`):

- телефон от 10 цифр, имя от 2 символов, почта если заполнена;
- доставка: район и адрес; если «Получу сам» снят — телефон получателя;
- сюрприз: район и телефон получателя всегда;
- самовывоз: студия, где есть каждый товар корзины;
- дата внутри 60 дней, включая сегодня; слот из списка способа;
- слот закрыт, если его начало раньше чем через 60 минут по `Asia/Yekaterinburg` (фиксированный UTC+5);
- обе галочки согласия.

Слоты доставки и сюрприза: 09:30–20:30, 11 интервалов. Самовывоз: 09:00–20:00, 11 интервалов. Подпись слота с коротким тире, например `09:30–10:30`.

Корзина в `localStorage` (`kaktus-cart`) хранит только `product_id` и `quantity`. Заказы мока — в `sessionStorage` (`kaktus-orders-v1`). Каталог меняется в памяти вкладки и пропадает при перезагрузке. Наружу ничего не уходит. `payment_mode` сейчас `"mock"`: у доставки и сюрприза цена зоны `null`, поэтому итог с доставкой тоже `null`; у самовывоза доставка 0 и итог равен сумме товаров.

## Админка

`POST /api/admin/session` с `{token}`. Ключ живёт только в памяти страницы. Сравнение постоянное по времени. Дальше заголовок `Authorization: Bearer`.

Пока `MOCK` и `ENV_TOKEN` пустой, любой непустой ключ открывает тестовый режим. Если на этапе 2 токен в окружении пустой, админ-API выключен. Если токен задан, принимается только он.

Остальные пути мока: список и архив заказов, чтение и запись сайта, сброс слайдов, поиск, телеграм (тест честно отвечает, что сообщение не отправлялось), медиа, создание и правка товаров и категорий, флаги товара. Категорию с товарами удалить нельзя. HEIC в браузере не конвертируется: показывается ошибка по-русски, серверная конвертация — этап 2. Загрузка в моке — data URL с адресом `/uploads/mock-<id>.jpg`.

## Что в данных образец, а что с карточки

С карточки Яндекс Карт (организация Кактус, id 1380840091): имя «Кактус», адрес Сургут, проспект Ленина, 18, телефон +7 (922) 775-48-52, часы ежедневно 08:00–21:00, координаты точки 61.247307, 73.405714. Вход текстом на карточке не указан, поэтому в данных `[…]`. Коляска: доступно. Мессенджеры карточки: Telegram, WhatsApp, MAX, Viber. Сайт карточки: http://surgutbuket.ru/. VK на карточке нет.

Зоны, цены, порог бесплатной доставки и список категорий — образец (`sample: true` у зон). Вторая точка `unconfirmed` тоже образец: без координат, все поля `[…]`, на карте её нет. Она нужна только чтобы проверить корзину из разных студий. 18 товаров (один скрытый) — образец, не витрина студии. Заказы в файле названы «Тестовый покупатель», телефоны `+79000000001`–`+79000000004`, почта `test-order-N@example.com`.
