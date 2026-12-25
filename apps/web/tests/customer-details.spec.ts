import { test, expect, type Page } from "@playwright/test";

const id = "9e03b59c-1234-4567-89ab-123456789012";
const total = {
  currency: "RUB",
  partyPrice: 46540,
  delivery: 20000,
  grandTotal: 66540,
};
const shipAt = "2035-12-23T16:00:00Z";
const quote = {
  id,
  modelId: "model",
  modelVersionId: "private-version",
  state: "offered",
  total,
  expiresAt: "2035-12-19T12:00:00Z",
  geometry: {
    parts: [
      { partId: "internal-part", sizeMm: [45, 32, 80], start: 0, count: 12 },
    ],
    positions: [
      -1, -1, 0, 1, -1, 0, 0, 0, 2, 1, -1, 0, 1, 1, 0, 0, 0, 2, 1, 1, 0, -1, 1,
      0, 0, 0, 2, -1, 1, 0, -1, -1, 0, 0, 0, 2,
    ],
  },
  request: {
    email: "test@example.com",
    parts: [
      { partId: "internal-part", spoolId: "internal-spool", quantity: 1 },
    ],
    requirements: "Город: Москва\nТолщина слоя: 0,12 мм",
  },
  plan: { shipAt, colors: { "internal-spool": "PLA · Оранжевый" } },
};
async function order(page: Page, fields: Record<string, unknown>) {
  await page.route("**/api/v1/quote-versions/version", (r) =>
    r.fulfill({ json: quote }),
  );
  await page.route("**/api/v1/orders/" + id, (r) =>
    r.fulfill({
      json: {
        id,
        quoteVersionId: "version",
        paymentState: "succeeded",
        total,
        shipAt,
        recipient: "Иван Иванов",
        deliveryAddress: "Москва, улица Строителей, дом 8",
        email: quote.request.email,
        history: [{ state: "queued", at: "2035-12-18T12:00:00Z" }],
        ...fields,
      },
    }),
  );
  await page.goto("/orders/" + id);
}
test("order shows production progress, history and cancellation without internal IDs", async ({
  page,
}) => {
  await order(page, { state: "queued" });
  await expect(page.locator('[aria-current="step"]')).toContainText(
    "В очереди",
  );
  await expect(page.getByText("PLA", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(
    /internal-|private-version|Возвращено/,
  );
  await page.getByText("История заказа").click();
  await expect(
    page.locator("time[datetime='2035-12-18T12:00:00Z']"),
  ).toBeVisible();
  await page.getByText("Отмена заказа").click();
  await expect(
    page.getByRole("button", { name: "Отменить заказ" }),
  ).toBeVisible();
  await page.locator('[name="reason"]').fill("Проверка отмены заказа");
  await page.route("**/api/v1/orders/" + id + "/cancel", async (r) => {
    expect(r.request().postDataJSON()).toEqual({
      reason: "Проверка отмены заказа",
    });
    await page.route("**/api/v1/orders/" + id, (next) =>
      next.fulfill({
        json: {
          id,
          quoteVersionId: "version",
          state: "cancelled",
          total,
          history: [],
          paymentState: "succeeded",
          refunded: total.grandTotal,
        },
      }),
    );
    await r.fulfill({ json: {} });
  });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Отменить заказ" }).click();
  await expect(page.getByRole("heading", { name: "Отменено" })).toBeVisible();
  await expect(page.locator(".order-steps")).toHaveCount(0);
});
test("unpaid order links to payment", async ({ page }) => {
  await order(page, { state: "awaiting_payment", paymentState: "pending" });
  await expect(page.getByRole("link", { name: "Оплатить" })).toHaveAttribute(
    "href",
    "/orders/" + id + "/payment",
  );
});
test("shipped order shows tracking and refund without a future handoff", async ({
  page,
}) => {
  await order(page, {
    state: "shipped",
    trackingNumber: "TEST123",
    carrier: "Тест",
    refunded: 100,
  });
  await expect(page.getByText("Тест · TEST123")).toBeVisible();
  await expect(page.getByText("Возвращено")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(
    /Передать до|Отмена заказа/,
  );
});
test("offer shows price change and stops checkout after expiry", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2035-12-19T11:59:55Z") });
  await page.route("**/api/v1/quotes/" + id, (r) =>
    r.fulfill({
      json: {
        ...quote,
        plan: {
          ...quote.plan,
          previousTotal: { ...total, grandTotal: 60000, delivery: 13460 },
        },
      },
    }),
  );
  await page.goto("/quotes/" + id);
  await expect(page.getByText("К доставке")).toHaveAttribute(
    "href",
    "/checkout/" + id,
  );
  await expect(page.getByText("Прежние условия")).toBeVisible();
  await page.clock.fastForward(6000);
  await expect(page.getByText("К доставке")).toHaveCount(0);
  await expect(page.getByText("Запросить новый расчёт")).toHaveAttribute(
    "href",
    "/models/model",
  );
});

test("review screen shows print settings and a path to the replacement offer", async ({
  page,
}) => {
  let state = "pending_operator";
  await page.route("**/api/v1/quotes/" + id, (r) =>
    r.fulfill({
      json: {
        ...quote,
        state,
        plan: {
          ...quote.plan,
          successor: state === "superseded" ? "next" : undefined,
        },
      },
    }),
  );
  await page.goto("/quotes/" + id);
  await expect(page.getByText("На проверке в мастерской")).toBeVisible();
  await expect(page.getByText("Толщина слоя: 0,12 мм")).toBeVisible();
  await expect(page.getByText("Предварительно")).toBeVisible();
  state = "superseded";
  await expect(page.getByText("Открыть новые условия")).toHaveAttribute(
    "href",
    "/quotes/next",
  );
  await expect(page.getByText("К доставке")).toHaveCount(0);
});

for (const width of [390, 1440])
  for (const theme of ["light", "dark"]) {
    test(
      "checkout verifies customer email " + theme + " " + width,
      async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (t) => localStorage.setItem("chronostrata.theme", t),
          theme,
        );
        const email = "customer@example.org";
        let verified = false;
        await page.route("**/api/v1/orders", (r) =>
          r.fulfill({ json: { orders: [], email } }),
        );
        await page.route("**/api/v1/customer/profile", (r) =>
          r.fulfill({ json: { email, emailVerified: verified } }),
        );
        await page.route("**/api/v1/customer/verify", (r) => {
          verified = r.request().postDataJSON().code === "012345";
          return r.fulfill({ status: verified ? 204 : 400 });
        });
        await page.route("**/api/v1/quote-versions/" + id, (r) =>
          r.fulfill({ json: quote }),
        );
        await page.goto("/checkout/" + id);
        await page.getByLabel("Код подтверждения почты").fill("012345");
        await expect(page.getByLabel("ФИО получателя")).toHaveCount(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.getByRole("button", { name: "Подтвердить почту" }).click();
        await expect(page.getByLabel("ФИО получателя")).toBeVisible();
      },
    );
  }
