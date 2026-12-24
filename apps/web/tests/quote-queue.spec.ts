import { expect, test } from "@playwright/test";

test("Очередь согласований", async ({ page }, info) => {
  test.setTimeout(45000);
  page.setDefaultTimeout(5000);
  let reviews = ["11111111", "22222222", "33333333"];
  await page.route("**/api/v1/operator/dashboard", (r) =>
    r.fulfill({ json: { reviews } }),
  );
  await page.route("**/api/v1/operator/quotes/*", (r) => {
    const id = r.request().url().split("/").pop()!;
    const n = Number(id[0]);
    return r.fulfill({
      json: {
        id,
        state: "pending_operator",
        expiresAt: "2030-01-0" + (4 - n) + "T12:00:00Z",
        request: {
          requirements:
            "Оставить поверхность матовой и тщательно обработать края",
          parts: [
            {
              partId: "part",
              quantity: n === 2 ? 12 : 1,
              spoolId: "red",
              sizeMm: [21, 30, 40],
              paint: n === 2 ? { spools: ["blue"] } : undefined,
            },
          ],
        },
        plan: { colors: { red: "PLA · Красный", blue: "PETG · Синий" } },
        total: { currency: "RUB", grandTotal: 120000 / n },
      },
    });
  });
  await page.goto("/operator/quotes");
  const first = page.locator(".queue-toggle").first();
  await expect(first).toContainText("33333333");
  const sort = page.getByLabel("Сортировка");
  await sort.selectOption("price");
  await expect(first).toContainText("11111111");
  await sort.selectOption("quantity");
  await expect(first).toContainText("22222222");
  await page.getByRole("tab", { name: /Все/ }).press("End");
  await expect(
    page.getByRole("tab", { name: /Несколько цветов/ }),
  ).toBeFocused();
  await expect(page.locator(".queue-toggle")).toHaveCount(1);
  await first.click();
  await expect(page.locator(".batch-row")).toContainText("PETG · Синий");
  await expect(
    page.getByRole("link", { name: "Проверить расчёт" }),
  ).toHaveAttribute("href", "/operator/quotes/22222222");
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    for (const width of [1440, 901, 900, 761, 760, 601, 600, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        theme + " " + width,
      ).toBeLessThanOrEqual(width);
      if ([1440, 390, 320].includes(width))
        await page.screenshot({
          path: info.outputPath(theme + width + ".png"),
          fullPage: true,
        });
    }
  }
  await first.click();
  await expect(page.getByText(/Часть 1/)).toHaveCount(0);
  const search = page.getByLabel("Поиск");
  await search.fill("синий");
  await page.reload();
  await expect(search).toHaveValue("синий");
  await expect(sort).toHaveValue("quantity");
  await search.fill("нет совпадений");
  await expect(page.getByText(/Совпадений нет/)).toBeVisible();
  await page.getByRole("button", { name: "Сбросить" }).click();
  await expect(page.locator(".queue-toggle")).toHaveCount(3);
  await search.fill("PETG");
  await expect(page.locator(".queue-toggle")).toHaveCount(1);
  reviews = [];
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect(page.getByText("Нет расчётов на проверке.")).toBeVisible();
});

test("Состав партии раскрывает подробности по запросу", async ({
  page,
}, info) => {
  test.setTimeout(30000);
  const id = "12345678-2222-4333-8555-123456789abc";
  const at = "2030-01-01T12:00:00Z";
  const parts = Array.from({ length: 5 }, (_, i) => ({
    partId: id + i,
    quantity: 2,
    spoolId: id,
    sizeMm: [20, 40, 60],
  }));
  await page.route("**/api/v1/operator/quotes/" + id, (r) =>
    r.fulfill({
      json: {
        id,
        state: "pending_operator",
        expiresAt: at,
        modelVersionId: id,
        request: {
          parts,
          requirements: "Без следов опор",
          email: "client@example.test",
        },
        plan: {
          startsAt: at,
          seconds: 3600,
          shipAt: at,
          beds: [parts[0]],
          milligrams: { [id]: 5000 },
          colors: { [id]: "PLA · Красный" },
        },
        machine: {
          name: "Принтер мастерской",
          size: [260, 260, 260],
          nozzle: 0.4,
          profile: "PLA",
        },
        total: {
          currency: "RUB",
          partyPrice: 90000,
          delivery: 10000,
          grandTotal: 100000,
        },
      },
    }),
  );
  await page.route("**/api/v1/operator/dashboard", (r) =>
    r.fulfill({ json: { role: "administrator", reviews: [id] } }),
  );
  await page.goto("/operator/quotes/" + id);
  await expect(page.getByText("Всего 10 шт.")).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".batch-row:visible")).toHaveCount(3);
  await expect(page.getByText("client@example.test")).toBeHidden();
  await expect(page.getByText(/Принтер мастерской/)).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Выдать предложение" }),
  ).toBeVisible();
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    for (const width of [1440, 901, 900, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        theme + " " + width,
      ).toBeLessThanOrEqual(width);
      if (width === 1440 || width === 320)
        await page.screenshot({
          path: info.outputPath("review" + theme + width + ".png"),
          fullPage: true,
        });
    }
  }
  for (const label of [
    "Остальные позиции",
    "Пожелания клиента",
    "Данные заявки",
    "Раскладка и материалы",
    "Запросить исправление",
  ]) {
    await page.locator("summary").filter({ hasText: label }).click();
  }
  await expect(page.locator(".batch-row:visible")).toHaveCount(5);
  await expect(page.getByText("Без следов опор")).toBeVisible();
  await expect(page.getByText("client@example.test")).toBeVisible();
  await expect(page.getByText(/Принтер мастерской/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Отклонить" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
