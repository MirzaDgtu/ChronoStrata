import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

const delivery = {
  fullName: "Иванов Иван",
  email: "buyer@example.test",
  phone: "+7 900 123-45-67",
  postalCode: "101000",
  city: "Москва",
  street: "Садовая",
  house: "12",
  flat: "15",
};
const fields = {
  ФИО: delivery.fullName,
  Телефон: delivery.phone,
  Индекс: delivery.postalCode,
  Город: delivery.city,
  Улица: delivery.street,
  Дом: delivery.house,
  Квартира: delivery.flat,
};

test("customer saves, reuses, edits and removes delivery details", async ({
  page,
}) => {
  test.skip(
    process.env.TEST_CUSTOMER_DB !== "1",
    "Requires an isolated local API database",
  );
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  await page.goto("/orders#account");
  const account = page.locator("#account");
  await account.getByText("Регистрация").click();
  await account.locator("[name=email]").fill(email);
  await account.locator("[name=password]").fill(password);
  await account.locator("[name=confirmation]").fill(password);
  await account.getByText("Создать аккаунт").click();
  await page.locator(".account-avatar summary").click();
  await page.locator("header").getByText("Получатели и адреса").click();
  await expect(page.locator("[name=email]")).toHaveValue(email);
  for (const [name, value] of Object.entries(fields))
    await page.locator('[name="' + name + '"]').fill(value);
  await page.getByText("Сохранить данные").click();
  await expect(page.getByText(delivery.fullName)).toBeVisible();
  await page.reload();
  await page.getByText("Изменить", { exact: true }).click();
  await page.locator('[name="Дом"]').fill("18");
  await page.getByText("Сохранить данные").click();
  await expect(page.getByText(/д\. 18/)).toBeVisible();
  await page.evaluate(() =>
    sessionStorage.setItem(
      "demo",
      JSON.stringify({
        parts: [{ partId: "demo", spoolId: "one", quantity: 1 }],
        excluded: [],
        comment: "",
        confirmed: true,
      }),
    ),
  );
  await page.route("**/api/v1/catalog", (r) =>
    r.fulfill({
      json: { spools: [{ id: "one", material: "PLA", color: "black" }] },
    }),
  );
  await page.goto("/request");
  for (const [name, value] of Object.entries({ ...fields, email, Дом: "18" }))
    await expect(page.locator('[name="' + name + '"]')).toHaveValue(value);
  await expect(
    page.getByRole("checkbox", { name: /Согласен/ }),
  ).not.toBeChecked();
  await page.locator('[name="Дом"]').fill("21");
  await page.reload();
  await expect(page.locator('[name="Дом"]')).toHaveValue("21");
  await page.goto("/profile");
  await expect(page.getByText(/д\. 18/)).toBeVisible();
  await page.goto("/request");
  await page.getByRole("checkbox", { name: /Обновить данные/ }).check();
  await page.getByRole("checkbox", { name: /Согласен/ }).check();
  await page.route("**/api/v1/models", (r) =>
    r.fulfill({ json: { id: "sample", versionId: "v1" } }),
  );
  await page.route("**/api/v1/models/sample", (r) =>
    r.fulfill({
      json: {
        versionId: "v1",
        state: "ready",
        geometry: { parts: [{ partId: "sample" }] },
      },
    }),
  );
  await page.route("**/api/v1/quotes", (r) =>
    r.fulfill({ json: { id: "saved" } }),
  );
  const sent = page.waitForRequest((req) =>
    req.url().endsWith("/api/v1/quotes"),
  );
  await page.getByText("Отправить заявку", { exact: true }).click();
  expect((await sent).postDataJSON().requirements).toContain("Дом: 21");
  await page.waitForURL("**/quotes/saved");
  await page.goto("/profile");
  await expect(page.getByText(/д\. 21/)).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByText("Удалить данные").click();
  await expect(page.locator('[name="Дом"]')).toHaveValue("");
  await page.reload();
  await expect(page.locator('[name="ФИО"]')).toHaveValue("");
});

for (const width of [390, 1440])
  for (const theme of ["dark", "light"]) {
    test("delivery form " + width + " " + theme, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (t) => localStorage.setItem("chronostrata.theme", t),
        theme,
      );
      await page.route("**/api/v1/customer/profile", (r) =>
        r.fulfill({ json: { email: delivery.email, delivery } }),
      );
      await page.goto("/profile");
      await page.getByText("Изменить", { exact: true }).click();
      await expect(page.locator('[name="ФИО"]')).toHaveValue(delivery.fullName);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath("delivery.png"),
        fullPage: true,
      });
    });
  }
