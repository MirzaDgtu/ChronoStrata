# ChronoStrata

Сервис заказа FDM-печати. В первой итерации работают правила переходов состояний, расчёт стоимости по ручным данным, миграции PostgreSQL и две HTTP-проверки. Клиентские и операторские операции описаны в [черновике OpenAPI](packages/contracts/openapi.yaml). Сервер их пока не обслуживает.

## Структура

- `apps/api` содержит модуль Go, команды запуска и миграций, пакеты домена, расчёта, конфигурации, PostgreSQL и HTTP.
- `apps/web`, `apps/mobile` и `apps/worker` зарезервированы для веб-клиента, мобильного приложения и обработчика моделей.
- [Описание домена](doc/domain.md) фиксирует состояния и правила переходов.
- `scripts/openapi.test.mjs` сверяет контракт с состояниями Go и проверяет права, заголовки, ошибки и числовые типы.

## Локальный запуск

Нужны Go 1.25.1+, Docker с Compose v2, Node.js 22.13+ и npm 10+. Запускайте команды из корня репозитория. Примеры приведены для PowerShell.

```powershell
go -C apps/api mod download
npm ci
docker compose config --quiet
docker compose up -d --wait postgres
go -C apps/api run ./cmd/migrate
go -C apps/api run ./cmd/api
```

По умолчанию PostgreSQL 17 доступен на 127.0.0.1:5432. Локальные база, пользователь и пароль имеют имя `chronostrata`. Если порт занят, перед запуском Compose и команд Go задайте в текущей оболочке

```powershell
$env:POSTGRES_PORT = '55432'
$env:DATABASE_URL = 'postgres://chronostrata:chronostrata@127.0.0.1:55432/chronostrata?sslmode=disable'
```

[Пример окружения](apps/api/config.example.env) содержит адрес и таймауты сервера. Go читает переменные процесса. Файл автоматически не загружается. Для миграций нужны права на создание таблиц и расширения `btree_gist`. Повторный запуск применяет только новые миграции.

В другом терминале проверьте HTTP-ответы.

```powershell
curl.exe -i http://localhost:8080/livez
curl.exe -i http://localhost:8080/readyz
```

`/livez` возвращает 200 независимо от БД. `/readyz` проверяет соединение с PostgreSQL с таймаутом в одну секунду и возвращает 200 или 503. Готовность схемы проверяйте запуском миграций. Для завершения сервера нажмите Ctrl+C.

## Проверки

```powershell
go -C apps/api build ./...
go -C apps/api test ./...
go -C apps/api vet ./...
npm run api:lint
npm run test:api
```

Без `TEST_DATABASE_URL` интеграционные тесты пропускаются. Для локальной базы запустите в оболочке с теми же настройками порта

```powershell
$env:TEST_DATABASE_URL = 'postgres://chronostrata:chronostrata@127.0.0.1:5432/chronostrata?sslmode=disable'
if ($env:POSTGRES_PORT) { $env:TEST_DATABASE_URL = $env:DATABASE_URL }
go -C apps/api test -count=1 ./internal/postgres
```

Каждый тест создаёт и удаляет отдельную схему. Используйте только тестовую базу. Для остановки локальной БД с сохранением данных выполните `docker compose stop postgres`.

Redocly выдаёт предупреждение `info-license`. Лицензия API пока не определена, правило проверки включено.
