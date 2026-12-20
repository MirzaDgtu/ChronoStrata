# ChronoStrata

Сервис заказа FDM-печати. В первой итерации работают правила переходов состояний, расчёт стоимости по ручным данным, миграции PostgreSQL и две HTTP-проверки. Клиентские и операторские операции описаны в [черновике OpenAPI](packages/contracts/openapi.yaml). Сервер их пока не обслуживает.

## Структура

- `apps/api` содержит модуль Go, команды запуска и миграций, пакеты домена, расчёта, конфигурации, PostgreSQL и HTTP.
- `apps/web`, `apps/mobile` и `apps/worker` зарезервированы для веб-клиента, мобильного приложения и обработчика моделей.
- [Описание домена](doc/domain.md) фиксирует состояния и правила переходов.
- `scripts/openapi.test.mjs` сверяет контракт с состояниями Go и проверяет права, заголовки, ошибки и числовые типы.

## Локальный запуск

Нужны Go 1.27.5+, Docker с Compose v2, Node.js 22.13+ и npm 10+. Запускайте команды из корня репозитория. Примеры приведены для PowerShell.

```powershell
go -C apps/api mod download
npm ci
docker compose config --quiet
docker compose up -d --wait postgres
docker compose up -d s3-init
docker compose logs s3-init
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

## Хранилище и фоновые задания

MinIO слушает `127.0.0.1:59000` (порт меняет `S3_PORT`). Сервис `s3-init` создаёт приватный бакет `models` и включает версионирование. Проверьте код выхода 0 через `docker compose ps -a s3-init` и ответ 403 на `curl.exe -i http://127.0.0.1:59000/models/`. Для локальной разработки Compose задаёт `MINIO_ROOT_USER=chronostrata` и `MINIO_ROOT_PASSWORD=chronostrata-local`. Не используйте эти данные вне локальной среды. Остановка с сохранением томов выполняется командой `docker compose stop postgres s3`.

В [пакете postgres](apps/api/internal/postgres/queue.go) задания и исходящие события хранятся в таблице `messages` с отдельными каналами `Jobs` и `Outbox`. Для атомарной записи передайте в `Enqueue` ту же транзакцию `pgx.Tx`, что и для изменения заказа. Счётчик попыток включает первую выдачу. `Claim` резервирует сообщение на указанный срок и возвращает `pgx.ErrNoRows`, если работы нет. Обработчик вызывает `Ack` после успеха или `Retry` с задержкой после ошибки.

После сбоя следующий `Claim` повторно выдаёт просроченное задание или переводит его в `dead`, если попытки исчерпаны. Запоздалое подтверждение возвращает `ErrLeaseLost`. Обработчики должны исключать повторный эффект по ID сообщения. Доставка внешним провайдерам и процесс слайсинга пока не подключены.

## Общий клиент

Фабрика `createApiClient` в [packages/api-client](packages/api-client/index.ts) использует `/api/v1` в браузере. Для Node и мобильного приложения передайте абсолютный `baseUrl` с этим префиксом. Тело загрузки модели имеет тип `ArrayBuffer`. После изменения OpenAPI выполните `npm run api:generate` и сохраните обновлённый `schema.d.ts` вместе с контрактом.

## Проверки

```powershell
go -C apps/api build ./...
go -C apps/api test ./...
go -C apps/api vet ./...
npm run api:lint
npm run test:api
npm run api:check
npm run test:client
```

Без `TEST_DATABASE_URL` интеграционные тесты пропускаются. Для локальной базы запустите в оболочке с теми же настройками порта

```powershell
$env:TEST_DATABASE_URL = 'postgres://chronostrata:chronostrata@127.0.0.1:5432/chronostrata?sslmode=disable'
if ($env:POSTGRES_PORT) { $env:TEST_DATABASE_URL = $env:DATABASE_URL }
go -C apps/api test -count=1 ./internal/postgres
go -C apps/api test -count=1 -v -run 'TestQueueWorkerExit|TestQueueRecovery|TestTransactionalOutbox' ./internal/postgres
```

Каждый интеграционный тест создаёт и удаляет отдельную схему. Используйте только тестовую базу. В `TestQueueWorkerExit` дочерний процесс получает задание и завершается без подтверждения. После истечения срока резервирования родительский процесс повторно получает и завершает задание.

[CI](.github/workflows/ci.yml) запускает тесты Go с `-race`, проверяет контракт, клиент и зависимости. Для локального сканирования с Go 1.27.5 в PATH выполните `go -C apps/api run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...`.

Redocly выдаёт предупреждение `info-license`. Лицензия API пока не определена, правило проверки включено.
