import { expect, test } from "@playwright/test";

for (const theme of ["dark", "light"])
  test("notifications " + theme, async ({ page }) => {
    test.setTimeout(60000);
    await page.addInitScript(
      (t) => localStorage.setItem("chronostrata.theme", t),
      theme,
    );
    await page.route("**/api/v1/orders", (r) =>
      r.fulfill({
        json: { email: "anna@example.org", orders: [], models: [], quotes: [] },
      }),
    );
    let settings = Object.fromEntries(
      ["offer", "paid", "printing", "ready", "tracking", "delay"].map((t) => [
        t,
        { app: true, email: true, push: false },
      ]),
    );
    let read = false;
    await page.route("**/api/v1/customer/notifications/read/42", (r) => {
      read = true;
      return r.fulfill({ status: 204 });
    });
    await page.route("**/api/v1/customer/notifications", (r) => {
      if (r.request().method() === "PUT") {
        settings = r.request().postDataJSON();
        return r.fulfill({ status: 204 });
      }
      return r.fulfill({
        json: {
          settings,
          connected: false,
          publicKey: "",
          items: [
            {
              id: "41",
              topic: "delivered",
              targetId: "completed",
              read: true,
              createdAt: "2026-12-25T10:00:00Z",
            },
            {
              id: "42",
              topic: "delay",
              targetId: "example",
              read,
              createdAt: "2026-12-24T10:00:00Z",
              shipAt: "2026-12-30T10:00:00Z",
            },
          ],
        },
      });
    });
    await page.goto("/account/notifications");
    await expect(page.getByText("История уведомлений")).toBeVisible({
      timeout: 10000,
    });
    await expect(
      page.getByRole("link", { name: /Заказ вручён/ }),
    ).toHaveAttribute("href", "/orders/completed");
    await expect(page.getByRole("checkbox")).toHaveCount(18);
    const mail = page.getByRole("checkbox", { name: "Заказ оплачен, Почта" });
    await mail.uncheck();
    await page.getByRole("button", { name: "Сохранить настройки" }).click();
    await expect(page.getByText("Настройки сохранены")).toBeVisible();
    await page.reload();
    await expect(mail).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "Заказ оплачен, Push" }),
    ).toBeDisabled();
    for (const width of [320, 390, 600, 601, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(width + ".png"),
        fullPage: true,
      });
    }
    await page
      .getByRole("link", { name: /Изменился срок изготовления/ })
      .click();
    await expect.poll(() => read).toBe(true);
    await expect(page).toHaveURL(/orders\/example/);
  });

test("permission denial leaves email and in-app channels usable", async ({
  page,
}) => {
  test.setTimeout(30000);
  await page.addInitScript(() => {
    Object.defineProperty(window, "Notification", {
      value: { permission: "default", requestPermission: async () => "denied" },
    });
  });
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({
      json: { email: "test@example.org", orders: [], models: [], quotes: [] },
    }),
  );
  const settings = Object.fromEntries(
    ["offer", "paid", "printing", "ready", "tracking", "delay"].map((k) => [
      k,
      { email: true, app: true, push: false },
    ]),
  );
  await page.route("**/api/v1/customer/notifications", (r) =>
    r.fulfill({
      json: { connected: false, publicKey: "test", settings, items: [] },
    }),
  );
  await page.goto("/account/notifications");
  await expect(
    page.getByText("Здесь появятся сообщения о расчётах и заказах."),
  ).toBeVisible();
  const push = page.getByRole("checkbox", { name: "Заказ готов, Push" });
  await push.click();
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "Разрешите уведомления",
  );
  await expect(push).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Заказ готов, Почта" }).uncheck();
});

for (const theme of ["dark", "light"])
  test("operator mail " + theme, async ({ page }) => {
    test.setTimeout(20000);
    await page.addInitScript(
      (t) => localStorage.setItem("chronostrata.theme", t),
      theme,
    );
    await page.route("**/api/v1/operator/dashboard", (r) =>
      r.fulfill({
        json: {
          orders: [],
          reviews: [],
          payments: [],
          printers: [],
          dead: 0,
          overdue: 0,
          queue: 0,
          pendingMail: 0,
          mail: ["printing", "ready", "paid"].map((topic) => ({
            topic,
            body: {},
          })),
        },
      }),
    );
    await page.goto("/operator");
    await page.getByText("Локальная почта", { exact: false }).click();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByText("Печать началась · ***")).toBeVisible();
      await expect(page.getByText("Заказ готов · ***")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });

test("device registration and disconnection", async ({ page }) => {
  test.setTimeout(20000);
  await page.addInitScript(() => {
    Object.defineProperty(window, "Notification", {
      value: {
        permission: "granted",
        requestPermission: async () => "granted",
      },
    });
    Object.defineProperty(PushManager.prototype, "getSubscription", {
      value: async () => null,
    });
    Object.defineProperty(PushManager.prototype, "subscribe", {
      value: async () => ({
        endpoint: "https://fcm.googleapis.com/test",
        toJSON: () => ({ keys: { auth: "test", p256dh: "test" } }),
      }),
    });
  });
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({
      json: { email: "test@example.org", orders: [], models: [], quotes: [] },
    }),
  );
  const settings = Object.fromEntries(
    ["offer", "paid", "printing", "ready", "tracking", "delay"].map((k) => [
      k,
      { email: true, app: true, push: false },
    ]),
  );
  await page.route("**/api/v1/customer/notifications", (r) =>
    r.fulfill({
      json: { connected: false, publicKey: "dGVzdA", settings, items: [] },
    }),
  );
  const methods: string[] = [];
  await page.route("**/api/v1/customer/push", (r) => {
    methods.push(r.request().method());
    return r.fulfill({ status: 204 });
  });
  await page.goto("/account/notifications");
  const push = page.getByRole("checkbox", { name: "Заказ готов, Push" });
  await push.click();
  await expect(push).toBeChecked();
  await page.getByRole("button", { name: "Отключить", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Подключить", exact: true }),
  ).toBeVisible();
  expect(methods).toEqual(["PUT", "DELETE"]);
});
