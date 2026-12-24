import { test, expect } from "@playwright/test";

const dashboard = {
  orders: [],
  reviews: [],
  payments: [],
  mail: [],
  printers: [],
};
test("Выход после истечения сеанса", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });
  await page.route("**/api/v1/operator/dashboard", (r) =>
    r.fulfill({ json: dashboard }),
  );
  await page.route("**/api/v1/operator/sessions", (r) =>
    r.fulfill({ status: 401 }),
  );
  await page.goto("/operator");
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/operator\/login$/, { timeout: 3000 });
  expect(dialogs).toEqual([]);
});
test("Повторный вход возвращает оператора к выборке заказов", async ({
  page,
}) => {
  let signedIn = false,
    attempt = 0;
  await page.route("**/api/v1/operator/dashboard", (r) =>
    r.fulfill(signedIn ? { json: dashboard } : { status: 401 }),
  );
  await page.route("**/api/v1/operator/sessions", (r) => {
    signedIn = ++attempt === 2;
    return r.fulfill(signedIn ? { json: {} } : { status: 401 });
  });
  const target = "/operator/orders?focus=ready_to_ship";
  await page.goto(target);
  await expect(page).toHaveURL(/\/operator\/login\?next=/, { timeout: 3000 });
  await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
  await page.locator("[name=email]").fill("test@example.test");
  await page.locator("[name=password]").fill("example-password");
  const login = page.getByRole("button", { name: "Войти" });
  await login.click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Проверьте электронную почту и пароль.",
    { timeout: 3000 },
  );
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["dark", "light"]) {
      await page.evaluate(
        (t) => (document.documentElement.dataset.theme = t),
        theme,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  await login.click();
  await expect(page).toHaveURL(target, { timeout: 4000 });
});
