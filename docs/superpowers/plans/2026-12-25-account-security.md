# Account Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox tracking.

**Goal** Implement customer recovery, verification, password confirmation, session controls and federated login.

**Architecture** Keep customer identity and session issuance in access. Enforce eligibility inside shop checkout and expose typed operations through the existing web proxy.

**Tech Stack** Go 1.27.5+, PostgreSQL, OpenAPI, Node 22.13+, Next.js, Playwright.

**Spec** [Согласованный вариант А](../specs/2026-12-25-account-security.md)

## Global Constraints

Preserve guest checkout, staff access, existing accounts and order history. Preserve both themes at 390 and 1440 px. Keep provider secrets server-side. Use isolated test services.

## Review Focus

- Old guest credentials must stop working on registration.
- Expired, reused and wrong-purpose proofs must fail, including concurrent submissions.
- A failed mail delivery must allow retry without losing account data.
- Session IDs must never allow cross-account revocation.
- Provider email collisions must never silently merge accounts.

### 1. Mail and recovery

- [x] Add tests in apps/api/internal/access/security_test.go for identical recovery responses, expiry, concurrent redemption, old password and session invalidation, failed delivery and retry. Run go -C apps/api test ./internal/access with TEST_DATABASE_URL.
- [x] Add apps/api/internal/postgres/migrations/00012_security.sql for nullable verification timestamp and expiring challenges. Implement purpose-bound single-use proofs in apps/api/internal/access/security.go. Queue delivery with the business transaction, protect queued secrets, delete delivered payloads. Configure local and TLS SMTP transports in apps/api/internal/access/mail.go and apps/api/config.example.env.
- [x] Register POST /customer/recovery and /customer/reset in apps/api/internal/access/service.go. Consume the link only on password submission. Add recovery forms to apps/web/src/features/customer-account.tsx. Verify a fresh login succeeds only with the new password.

### 2. Verification and checkout

- [x] Test guest, unverified, verified and existing customers in apps/api/internal/access/order_test.go. Check guest credentials after registration in customer_test.go.
- [x] Queue verification on registration in sessions.go, add resend and confirm endpoints in security.go and expose emailVerified in profile.go. Reject unverified customer checkout before writes in apps/api/internal/shop/orders.go.
- [x] Add a verification prompt and resend action to apps/web/src/features/customer-account.tsx and offers.tsx. Verify checkout succeeds after confirmation and old orders remain readable.

### 3. Password change

- [x] Extend apps/api/internal/access/change_password_test.go with missing, wrong, expired, reused and cross-session code cases.
- [x] Require a six-digit code tied to the current session in sessions.go. Limit guesses and resend frequency. Preserve replacement session semantics. Add request and confirmation controls in customer-account.tsx. Verify old sessions are rejected.

### 4. Devices

- [x] Add two-owner tests to security_test.go for list, individual revocation and revoke-others.
- [x] Store a public session UUID, creation time and bounded device description in access_sessions. Forward User-Agent in apps/web/src/app/api/v1/[...path]/route.ts. List only live owned sessions in security.go. Verify current marker, push cleanup and revocation from the cabinet.

### 5. Provider login

- [x] Test callbacks against local provider doubles in apps/api/internal/access/oauth_test.go. Reject mismatched state, replay and implicit linking by email.
- [x] Implement configured Yandex and VK ID flows in apps/api/internal/access/oauth.go and web callback routes. Bind state to browser and intent, use provider-supported PKCE, fixed redirect URLs and unique provider subject IDs. Issue standard customer sessions. Hide unconfigured providers.
- [x] Verify first login, explicit linking, repeat login and cancellation. Document required redirect URLs and credentials in doc/backend.md.

### Contract and verification for each increment

- [x] Update packages/contracts/openapi.yaml, run npm run api:generate, api:lint, api:check, test:api and test:client. Include packages/api-client/schema.d.ts.
- [x] Run gofmt on changed Go sources and go -C apps/api build ./..., test ./... and vet ./... with isolated PostgreSQL. Run npm --prefix apps/web run typecheck and web tests. Exercise apps/web/tests/customer-account.spec.ts at both widths and themes.
- [x] Run graphify update . after code changes and inspect git diff without overwriting unrelated work.

## Проверка реализации

- Проверены API с PostgreSQL, клиент, типы, форматирование, браузерные сценарии кабинета и подтверждения при оформлении. Схема теста браузера изолирована от основных данных.
- Для локальной почты тесты читают local_proof из account_challenges. В режиме SMTP очередь хранит идентификатор и проверочное значение. Проверена повторная постановка при ошибке транспорта.
- Проверены локальные имитации провайдеров и отмена входа в браузере. Реальная авторизация и отправка писем требуют конфигурации из doc/backend.md.
- После независимой проверки добавлены блокировка сеанса во время привязки, очистка данных предыдущего входа и сообщения при отмене. Добавлены тесты конкурирующего сброса, исчерпания попыток, истечения срока и отказа в отзыве чужого устройства.
