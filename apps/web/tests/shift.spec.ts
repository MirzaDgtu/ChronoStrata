import { test, expect } from "@playwright/test";
test("Диспетчерская смены", async ({ page }, testInfo) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(5000);
  const id = "abc01234-2222-4333-8555-123456789abc";
  let empty = false,
    partial = false;
  const printers = [
    "Bambu Lab X1 Carbon",
    "Creality K1",
    "Prusa MK4",
    "Принтер с очень длинным названием для проверки переноса",
  ].map((name, i) => ({
    id: String(i),
    name,
    state: i === 2 ? "maintenance" : "active",
  }));
  await page.route("**/api/v1/operator/dashboard", (r) =>
    r.fulfill({
      json: {
        role: "administrator",
        orders: empty ? [] : [id, "shipped"],
        printers: empty ? [] : printers,
        reviews: empty ? [] : ["12345678-2222-4333-8555-123456789abc"],
        payments: [],
        dead: 0,
        overdue: 0,
        queue: 0,
        pendingMail: 0,
        mail: [],
      },
    }),
  );
  await page.route("**/api/v1/operator/orders/" + id, (r) =>
    r.fulfill({
      status: partial ? 404 : 200,
      json: {
        id,
        shipAt: "2026-01-01T12:00:00Z",
        state: "in_production",
        paymentState: "succeeded",
        jobs: ["printing", "queued", "failed"].map((state, i) => ({
          id: String(i),
          state,
          printerId: i === 2 ? "1" : "0",
          parts: [{ partId: "p", quantity: 3, good: 1 }],
        })),
      },
    }),
  );
  await page.route("**/api/v1/operator/orders/shipped", (r) =>
    r.fulfill({
      json: {
        id: "shipped",
        state: "shipped",
        shipAt: "2026-01-01T12:00:00Z",
        trackingNumber: "TRACK123",
        carrier: "Почта",
      },
    }),
  );
  await page.goto("/operator");
  await expect(
    page.getByRole("heading", { name: "Bambu Lab X1 Carbon" }),
  ).toBeVisible({
    timeout: 8000,
  });
  await expect(page.locator(".dispatch a.primary")).toHaveAttribute(
    "href",
    "/operator/orders/" + id + "/jobs/2",
    { timeout: 2000 },
  );
  await expect(page.getByRole("link", { name: "Рассмотреть" })).toHaveAttribute(
    "href",
    "/operator/quotes/12345678-2222-4333-8555-123456789abc",
  );
  await expect(page.locator(".machine a").first()).toHaveAttribute(
    "href",
    "/operator/orders/" + id + "/jobs/0",
  );
  await expect(page.getByText(/Срок отправки прошёл/).first()).toBeVisible();
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(3, { timeout: 1500 });
  const panel = page.getByRole("tabpanel");
  async function checkLayout(prefix = "") {
    for (const width of [
      1440, 961, 960, 761, 760, 601, 600, 390, 361, 360, 320,
    ]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ["dark", "light"]) {
        await page.evaluate(
          (t) => (document.documentElement.dataset.theme = t),
          theme,
        );
        await page.evaluate(() => document.fonts.ready);
        if (prefix)
          expect(
            await panel.getByRole("searchbox").evaluate((el) => el.clientWidth),
          ).toBeGreaterThan(200);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          theme + " " + width,
        ).toBeLessThanOrEqual(width);
        if (!empty && [1440, 390].includes(width))
          await page.screenshot({
            path: testInfo.outputPath(prefix + theme + width + ".png"),
            fullPage: true,
          });
      }
    }
  }
  await checkLayout();
  await tabs.first().press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused({ timeout: 2000 });
  await expect(panel).toContainText("Заявка", { timeout: 2000 });
  await checkLayout("orders-");
  await panel.getByRole("searchbox").fill("abc01234");
  await expect(panel).not.toContainText("Заявка", { timeout: 2000 });
  await tabs.last().click();
  await expect(panel).toContainText("TRACK123", { timeout: 2000 });
  await expect(page.locator(".work-now")).toBeVisible();
  await checkLayout("delivery-");
  await panel.getByRole("combobox").selectOption("Просрочено");
  await expect(panel).not.toContainText("TRACK123", { timeout: 2000 });
  await tabs.nth(1).click();
  await page.reload();
  await expect(panel.getByRole("searchbox")).toHaveValue("abc01234", {
    timeout: 5000,
  });
  await tabs.nth(1).press("End");
  await expect(panel.getByRole("combobox")).toHaveValue("Просрочено", {
    timeout: 2000,
  });
  await panel.getByRole("button", { name: "Сбросить" }).click();
  await expect(panel).toContainText("TRACK123", { timeout: 2000 });
  await tabs.first().click();
  await expect(page.locator(".machine")).toHaveCount(4, { timeout: 5000 });
  partial = true;
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect(page.getByText(/Сводка неполная/)).toBeVisible();
  await expect(page.getByText("Нет заданий")).toHaveCount(0);
  empty = true;
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect(page.getByText(/Принтеров пока нет/)).toBeVisible();
  await expect(page.getByText("Задач для оператора пока нет")).toBeVisible();
  await checkLayout();
  await page.goto("/operator/settings");
  await expect(
    page.getByRole("heading", { name: "Фоновые сообщения" }),
  ).toBeVisible({ timeout: 5000 });
  await checkLayout();
});
