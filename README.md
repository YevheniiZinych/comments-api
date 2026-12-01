# Comments SPA — Backend

Backend часть SPA-приложения для комментариев с вложенными ответами. Реализована на NestJS, TypeScript, Sequelize и PostgreSQL.

## API host url

- base URL - [https://comments-api-m5oh.onrender.com]

## SWAGGER url

- URL - [https://comments-api-m5oh.onrender.com/api/docs]

## Возможности

- Создание комментариев и ответов любой глубины вложенности.
- Хранение пользователей, комментариев и метаданных вложений в PostgreSQL. Сами файлы хранятся в Cloudflare R2.
- Получение корневых комментариев вместе с деревом ответов.
- Пагинация корневых комментариев — по 25 записей на страницу.
- Сортировка по имени пользователя, email и дате создания; направления `ASC` и `DESC`.
- CAPTCHA: генерация изображения, проверка ответа, срок действия 5 минут и одноразовое использование.
- Загрузка файлов:
  - изображения JPG, PNG и GIF;
  - текстовые файлы TXT;
  - изображения пропорционально уменьшаются до максимального размера 320×240;
  - размер TXT — не более 100 KB.
- Проверка и очистка HTML в тексте комментария. Разрешённые теги: `a`, `code`, `i`, `strong`.
- Валидация входных данных на сервере.
- WebSocket-уведомление о создании нового комментария.
- Swagger UI для просмотра и ручного тестирования API.

## Технологии

- Node.js
- NestJS
- TypeScript
- PostgreSQL
- Docker
- Sequelize / sequelize-typescript
- class-validator / class-transformer
- Swagger (`@nestjs/swagger`)
- WebSocket через `@nestjs/platform-ws`
- Multer и Sharp для загрузки и обработки файлов
- Cloudflare R2 - хранение файлов и изображений
- `sanitize-html` и `htmlparser2` для обработки HTML
- `svg-captcha` для CAPTCHA

## Структура данных

В базе используются три основные таблицы:

### `users`

Хранит данные автора комментария:

- `id`
- `username`
- `email`
- `homepage`
- `createdAt`
- `updatedAt`

### `comments`

Хранит комментарии и ответы:

- `id`
- `userId` — автор комментария;
- `parentId` — родительский комментарий; `NULL` для корневого комментария;
- `text`
- `createdAt`
- `updatedAt`

Связь `comments.parentId → comments.id` позволяет строить вложенные ответы любой глубины.

### `attachments`

Хранит метаданные прикреплённых файлов:

- `id`
- `commentId`
- `originalName`
- `filename`
- `mimeType`
- `size`
- `path` — ключ объекта в бакете R2, например `comments/<uuid>.png`

ER-диаграмма модели базы данных находится в файле `comments_spa.mwb`. PostgreSQL остаётся основной СУБД проекта; файл `.mwb` подготовлен для визуализации структуры в MySQL Workbench.

## Установка и запуск

Дальше нужен один из двух способов. Одновременно их запускать не стоит: оба слушают порт `5555`.

### 1. Клонирование репозитория

```bash
git clone https://github.com/YevheniiZinych/comments-api.git
```

### 2. Настройка переменных окружения

Скопируйте пример и заполните значения:

```bash
cp .env.example .env
```

```text
PORT=5555
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_USER=youruser
POSTGRES_PASSWORD=yourpassword
POSTGRES_DB=comments
R2_ACCOUNT_ID=your_cloudflare_account_id
R2_ACCESS_KEY_ID=your_r2_access_key_id
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
R2_BUCKET=comments-uploads
```

`POSTGRES_HOST=localhost` нужен для запуска приложения на своей машине: порт PostgreSQL проброшен наружу. Контейнер API это значение не использует. В `docker-compose.yml` для него задано `POSTGRES_HOST=postgres`. Базу создавать вручную не нужно: контейнер PostgreSQL создаёт её из `POSTGRES_DB`.

### 3. Запуск всего окружения в Docker

Образ API и PostgreSQL описаны в `docker-compose.yml`.

```bash
docker compose up --build -d
```

API доступен на `http://localhost:5555/api/docs`, WebSocket — на `ws://localhost:5555/ws`.

Остановка без удаления данных базы:

```bash
docker compose down
```

### 4. Запуск для разработки

Поднимается только база. Приложение запускается на машине и читает `.env`, поэтому подключается к `localhost:5432`.

```bash
docker compose up -d postgres
npm install
npm run dev
```

## API

Глобальный префикс API: `/api`.

| Метод | Endpoint | Назначение |
|---|---|---|
| `GET` | `/api/captcha` | Сгенерировать CAPTCHA |
| `GET` | `/api/comments` | Получить корневые комментарии с ответами |
| `POST` | `/api/comments` | Создать комментарий или ответ; запрос `multipart/form-data`, файл передаётся в поле `file` |
| `GET` | `/api/uploads/:id` | Получить загруженный файл |

### Получение комментариев

Пример запроса:

```http
GET /api/comments?page=1&sortBy=createdAt&order=DESC
```

Параметры:

| Параметр | Значения | По умолчанию |
|---|---|---|
| `page` | целое число от 1 | `1` |
| `sortBy` | `username`, `email`, `createdAt` | `createdAt` |
| `order` | `ASC`, `DESC` | `DESC` |

На каждой странице возвращается до 25 корневых комментариев. Ответы включаются во вложенную структуру комментария и не занимают отдельные места в пагинации.

Пример общей формы ответа:

```json
{
  "data": [
    {
      "id": "comment-uuid",
      "userId": "user-uuid",
      "parentId": null,
      "text": "Comment text",
      "createdAt": "2026-01-01T10:00:00.000Z",
      "updatedAt": "2026-01-01T10:00:00.000Z",
      "author": {
        "id": "user-uuid",
        "username": "Alex01",
        "email": "alex@example.com",
        "homepage": "https://example.com"
      },
      "replies": [],
      "attachments": []
    }
  ],
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 25,
    "totalPages": 1
  }
}
```

### CAPTCHA

Сначала запросите CAPTCHA:

```http
GET /api/captcha
```

Ответ содержит `captchaId` и изображение в формате Data URL. При создании комментария передайте `captchaId` и введённый пользователем `captchaText`.

### Создание комментария

`POST /api/comments` принимает `multipart/form-data`.

Основные поля:

- `username` — обязательное имя пользователя; латинские буквы и цифры;
- `email` — обязательный email;
- `homepage` — необязательный URL;
- `text` — обязательный текст комментария;
- `captchaId` и `captchaText` — данные CAPTCHA;
- `parentId` — необязательный UUID родительского комментария для ответа;
- `file` — необязательное вложение.

Точные ограничения и сообщения валидации определяются DTO и сервисами backend.

### Получение файла

```http
GET /api/uploads/:id
```

Файл ищется по ID вложения, из path берётся ключ объекта, содержимое читается из бакета R2 и возвращается потоком.

## Swagger

После запуска backend откройте:

```text
http://localhost:<APP_PORT>/api/docs
```

Замените `<APP_PORT>` на порт, заданный в `.env`.

Swagger позволяет просматривать схемы запросов и ответов и выполнять API-запросы из браузера.

## WebSocket

 - подключение: ws://localhost:<PORT>/ws, на Render — wss://comments-api-m5oh.onrender.com/ws;
 - сервер шлёт comment.created после сохранения комментария;
 - сервер шлёт presence.updated со списком открытых подключений;
 - клиент может отправить { "event": "presence.join", "data": { "username": "Alex01" } }, чтобы подписать свою сессию.

