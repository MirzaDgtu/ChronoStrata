import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

test("customer can register and return after losing browser state", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.TEST_CUSTOMER_DB !== "1",
    "Requires an isolated local API database",
  );
  const email = randomUUID() + "@example.test";
  const proof = (purpose: "verify" | "change" | "reset") => {
    const schema = process.env.TEST_POSTGRES_SCHEMA || "public";
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema))
      throw Error("Invalid test schema");
    const query = `SELECT local_proof FROM ${schema}.account_challenges JOIN ${schema}.customer_accounts ON owner_id=principal_id WHERE email='${email}' AND purpose='${purpose}'`;
    const container = process.env.TEST_POSTGRES_CONTAINER;
    return execFileSync(
      container ? "docker" : "psql",
      [
        ...(container ? ["exec", container, "psql", "-U", "chronostrata"] : []),
        "-Atc",
        query,
      ],
      { encoding: "utf8" },
    ).trim();
  };
  const password = randomUUID().slice(0, 8);
  await page.goto("/orders#account");
  const account = page.locator("#account");
  await account.getByText("Регистрация").click();
  await account.locator("[name=email]").fill(email);
  await account.locator("[name=password]").fill(password);
  await account.locator("[name=confirmation]").fill("wrong");
  await account.getByText("Создать аккаунт").click();
  await expect(account.getByRole("alert")).toContainText("Пароли не совпадают");
  await account.locator("[name=confirmation]").fill(password);
  await account.getByText("Создать аккаунт").click();
  await expect(account.getByText(email)).toBeVisible();
  expect(
    (await context.cookies()).some((c) => c.name === "cs_guest" && c.httpOnly),
  ).toBe(true);
  await expect(page.getByText("Доступ и одноразовая ссылка")).toHaveCount(0);
  await account.locator("[name=code]").fill(proof("verify"));
  await account.getByText("Подтвердить почту", { exact: true }).click();
  await expect(account.getByText("Почта подтверждена")).toBeVisible();
  await context.clearCookies();
  await page.reload();
  await account.locator("[name=email]").fill(email);
  await account.locator("[name=password]").fill("wrong");
  await account.getByText("Войти", { exact: true }).click();
  await expect(account.getByRole("alert")).toContainText("Проверьте");
  await account.locator("[name=password]").fill(password);
  await account.getByText("Войти", { exact: true }).click();
  await expect(account.getByText(email)).toBeVisible();
  const session = async () =>
    (await context.cookies()).find((c) => c.name === "cs_guest");
  expect((await session())?.expires).toBe(-1);
  await page.locator(".account-avatar summary").click();
  await page.locator("header").getByText("Выйти").click();
  await account.locator("[name=email]").fill(email);
  await account.locator("[name=password]").fill(password);
  await account.getByRole("checkbox", { name: "Запомнить меня" }).check();
  await account.getByText("Войти", { exact: true }).click();
  await expect(account.getByText(email)).toBeVisible();
  const saved = await session();
  expect(saved?.httpOnly).toBe(true);
  expect(
    Math.abs(saved!.expires - Date.now() / 1000 - 30 * 86400),
  ).toBeLessThan(60);
  await page.goto("/account/settings");
  await account.getByText("Завершить остальные сеансы").click();
  await expect(account.getByText("Завершить остальные сеансы")).toHaveCount(0);
  await account.getByText("Сменить пароль").click();
  await account.getByText("Получить код смены пароля").click();
  await expect(account.getByText(/Проверьте почту/)).toBeVisible();
  await account.locator("[name=code]").fill(proof("change"));
  await expect(
    account.locator('[autocomplete="current-password"]'),
  ).toHaveCount(0);
  const next = randomUUID();
  await account.locator("[name=password]").fill(next);
  await account.locator("[name=confirmation]").fill("wrong");
  await account.getByText("Сохранить пароль").click();
  await expect(account.getByRole("alert")).toContainText("Пароли не совпадают");
  await account.locator("[name=confirmation]").fill(next);
  await account.getByText("Сохранить пароль").click();
  await expect(account.getByText(/Пароль изменён/)).toBeVisible();
  expect((await session())?.expires).toBe(-1);
  expect((await session())?.value).not.toEqual(saved?.value);
  await page.reload();
  await expect(account.getByText(email)).toBeVisible();
  await page.locator(".account-avatar summary").click();
  await page.locator("header").getByText("Выйти").click();
  await account.locator("[name=email]").fill(email);
  await account.locator("[name=password]").fill(password);
  await account.getByText("Войти", { exact: true }).click();
  await expect(account.getByRole("alert")).toContainText("Проверьте");
  await account.locator("[name=password]").fill(next);
  await account.getByText("Войти", { exact: true }).click();
  await expect(account.getByText(email)).toBeVisible();
  await context.clearCookies();
  await page.goto("/account");
  await account.getByText("Забыли пароль?").click();
  await account.getByLabel("Почта для восстановления").fill(email);
  await account.getByText("Получить ссылку").click();
  await expect(account.getByText(/Если аккаунт существует/)).toBeVisible();
  await page.goto("/reset#" + proof("reset"));
  await page.getByLabel("Новый пароль", { exact: true }).fill(password);
  await page.getByLabel("Повторите пароль", { exact: true }).fill(password);
  await page.getByText("Задать новый пароль").click();
  await expect(page.getByText(/Все сеансы завершены/)).toBeVisible();
  await page.getByText("Ко входу").click();
  await account.locator("[name=email]").fill(email);
  await account.locator("[name=password]").fill(password);
  await account.getByText("Войти", { exact: true }).click();
  await expect(account.getByText(email)).toBeVisible();
});

for (const width of [390, 1440])
  for (const theme of ["dark", "light"]) {
    test("account layout " + width + " " + theme, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (t) => localStorage.setItem("chronostrata.theme", t),
        theme,
      );
      await page.route("**/api/v1/orders", (r) =>
        r.fulfill({ status: 401, json: {} }),
      );
      await page.goto("/orders");
      expect(
        await page.locator(".brand").evaluate((el) => el.clientHeight),
      ).toBeLessThanOrEqual(44);
      if (width <= 900)
        await page.getByRole("button", { name: "Меню" }).click();
      await page
        .getByRole("link", { name: "Личный кабинет", exact: true })
        .click();
      const password = page.locator("#account [name=password]");
      await password.fill("demo-password");
      await expect(password).toHaveAttribute("type", "password");
      await page
        .getByRole("button", { name: "Показать пароль", exact: true })
        .click();
      await expect(password).toHaveAttribute("type", "text");
      await page
        .getByRole("button", { name: "Скрыть пароль", exact: true })
        .press("Space");
      await expect(password).toHaveAttribute("type", "password");
      await expect(password).toHaveValue("demo-password");
      const remember = page.getByRole("checkbox", { name: "Запомнить меня" });
      await expect(remember).toBeVisible();
      await expect(remember).not.toBeChecked();
      await page.getByText("Запомнить меня").click();
      await expect(remember).toBeChecked();
      await page
        .locator("#account")
        .screenshot({ path: test.info().outputPath("login.png") });
      await page.getByText("Регистрация").click();
      await expect(page.getByText("От 8 символов")).toBeVisible();
      const account = page.locator("#account");
      await account.locator("[name=email]").fill("buyer@example.test");
      await account.locator("[name=password]").fill("абвгдеж");
      await account.locator("[name=confirmation]").fill("абвгдеж");
      await account
        .getByRole("button", { name: "Показать повтор пароля" })
        .click();
      await expect(account.locator("[name=confirmation]")).toHaveAttribute(
        "type",
        "text",
      );
      await expect(password).toHaveAttribute("type", "password");
      await account
        .getByRole("button", { name: "Скрыть повтор пароля" })
        .click();
      await expect(account.locator("[name=confirmation]")).toHaveValue(
        "абвгдеж",
      );
      await account.getByText("Создать аккаунт").click();
      await expect(account.getByRole("alert")).toContainText(
        "не менее 8 символов",
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath("registration.png"),
        fullPage: true,
      });
      await page.route("**/api/v1/orders", (r) =>
        r.fulfill({ json: { orders: [], email: "buyer@example.test" } }),
      );
      await page.route("**/api/v1/customer/profile", (r) =>
        r.fulfill({
          json: { email: "buyer@example.test", emailVerified: false },
        }),
      );
      await page.route("**/api/v1/customer/devices", (r) =>
        r.fulfill({
          json: {
            items: [true, false].map((current) => ({
              current,
              public_id: randomUUID(),
              device: "Windows Chrome/",
              started_at: "2026-12-25T12:00:00Z",
            })),
          },
        }),
      );
      await page.goto("/account/settings");
      await expect(
        account.getByText("Завершить сеанс", { exact: true }),
      ).toBeVisible();
      await expect(
        account.getByText("Подтвердить почту", { exact: true }),
      ).toBeVisible();
      await account.getByText("Сменить пароль").click();
      await expect(account.getByLabel("Новый пароль")).toBeVisible();
      await expect(account.getByRole("alert")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await account.screenshot({ path: test.info().outputPath("change.png") });
      await account.getByText("Отмена").click();
      await expect(account.locator("[name=password]")).toHaveCount(0);
    });
  }
for (const theme of ["dark", "light"]) {
  test("account navigation " + theme, async ({ page }) => {
    test.setTimeout(60000);
    const email = "anna.petrovna.long-address-for-layout@example.test";
    await page.addInitScript((t) => {
      localStorage.setItem("chronostrata.theme", t);
      sessionStorage.setItem("demo", "{}");
    }, theme);
    await page.route("**/api/v1/orders", (r) =>
      r.fulfill({ json: { email, orders: [], models: [], quotes: [] } }),
    );
    await page.route("**/api/v1/models", (r) =>
      r.fulfill({ json: { models: [] } }),
    );
    await page.route("**/api/v1/customer/profile", (r) =>
      r.fulfill({ json: { email } }),
    );
    await page.goto("/orders#account");
    const avatar = page.locator(".account-avatar summary");
    await expect(page.locator("#account")).toContainText(email);
    await expect(avatar).toHaveText("AP");
    for (const width of [320, 390, 900, 901, 1000, 1001, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await avatar.press("Enter");
      const menu = page.locator(".account-avatar .account-links");
      await expect(menu.getByRole("link")).toHaveCount(8);
      const rect = await menu.boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath("menu-" + width + ".png"),
      });
      await avatar.press("Escape");
      await expect(menu).toBeHidden();
      await page.screenshot({
        path: test.info().outputPath("overview-" + width + ".png"),
      });
    }
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const label of [
        "Мои заказы",
        "Мои расчёты",
        "Мои модели",
        "Черновики",
        "Получатели и адреса",
        "Уведомления",
        "Настройки и безопасность",
        "Обзор",
      ]) {
        await avatar.click();
        await page
          .locator("header")
          .getByRole("link", { name: label, exact: true })
          .click();
        await expect(page.locator("h1")).toHaveText(
          label === "Обзор" ? "Личный кабинет" : label,
        );
        await expect(page.locator("main .panel").first()).toBeVisible();
        if (label === "Черновики")
          await expect(page.getByText("Helical_Gear.stl")).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          label,
        ).toBeLessThanOrEqual(width);
      }
    }
  });
}

test("account links to actionable offers and payments and keeps list filters separate", async ({
  page,
}) => {
  const total = { grandTotal: 99000, currency: "RUB" };
  const later = "2099-01-01T00:00:00Z";
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({
      json: {
        email: "a@example.test",
        orders: ["order"],
        quotes: ["ready", "expired"],
      },
    }),
  );
  await page.route("**/api/v1/orders/order", (r) =>
    r.fulfill({
      json: {
        id: "order",
        state: "awaiting_payment",
        paymentState: "pending",
        shipAt: later,
        total,
      },
    }),
  );
  await page.route("**/api/v1/quotes/*", (r) => {
    const id = r.request().url().split("/").pop();
    return r.fulfill({
      json: {
        id,
        state: "offered",
        expiresAt: id === "ready" ? later : "2020-01-01T00:00:00Z",
        request: { parts: [{ quantity: 1, spoolId: "a" }] },
        plan: {},
        total,
      },
    });
  });
  await page.goto("/account/orders");
  await expect(page.locator(".account-avatar summary")).toHaveText("A");
  await page.getByLabel("Поиск").fill("xxyy");
  await expect(page.getByText("Ничего не найдено")).toBeVisible();
  await page.goto("/account/quotes");
  await expect(page.locator("article")).toHaveCount(2);
  await page.goto("/account/notifications");
  await expect(page.locator("article")).toHaveCount(2);
  await expect(page.getByText("Посмотреть предложение")).toHaveAttribute(
    "href",
    "/quotes/ready",
  );
  await expect(page.getByText("Оплатить", { exact: true })).toHaveAttribute(
    "href",
    "/orders/order/payment",
  );
  for (const [url, back] of [
    ["/orders/missing", "/account/orders"],
    ["/quotes/missing", "/account/quotes"],
  ]) {
    await page.route("**/api/v1" + url, (r) =>
      r.fulfill({ status: 404, json: {} }),
    );
    await page.goto(url);
    await expect(page.locator(".detail-title a")).toHaveAttribute("href", back);
  }
});

test("cancelled external login returns to the account with an explanation", async ({
  page,
}) => {
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({ json: { orders: [], email: "buyer@example.test" } }),
  );
  await page.route("**/api/v1/customer/profile", (r) =>
    r.fulfill({ json: { email: "buyer@example.test", emailVerified: true } }),
  );
  await page.goto("/api/v1/oauth/vk?error=access_denied");
  await expect(page.getByText(/Не удалось завершить вход/)).toBeVisible();
  await expect(page.locator("#account")).toContainText("buyer@example.test");
});
