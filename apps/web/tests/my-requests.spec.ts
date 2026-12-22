import { expect, test } from "@playwright/test";

test("first visit offers upload and recovery without a retry error", async ({
  page,
}) => {
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({ status: 401, json: {} }),
  );
  await page.goto("/orders");
  const main = page.locator("main");
  await expect(
    main.getByRole("link", { name: "Загрузить модель" }),
  ).toHaveAttribute("href", "/");
  await expect(main.getByText("Восстановить доступ")).toHaveAttribute(
    "href",
    "/resume",
  );
  await expect(main.getByRole("alert")).toHaveCount(0);
});

test("a saved model remains accessible before the first quote", async ({
  page,
}) => {
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({ json: { models: ["12345678"], orders: [], quotes: [] } }),
  );
  await page.goto("/orders");
  await expect(page.getByText("Заказов пока нет")).toBeVisible();
  await expect(page.locator('a[href^="/models/"]')).toHaveAttribute(
    "href",
    "/models/12345678",
  );
  await page.locator("summary").click();
  await expect(
    page.getByRole("button", { name: "Создать ссылку" }),
  ).toBeVisible();
});

test("guest can find an offer and payment link even when another request fails", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, canvas, args) {
        return args[0] === "webgl2"
          ? null
          : Reflect.apply(target, canvas, args);
      },
    });
  });
  const total = { currency: "RUB", grandTotal: 158000 };
  const deadline = "2035-12-15T12:00:00Z";
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({
      json: {
        orders: ["12345678", "87654321"],
        quotes: ["abcdefgh", "ijklmnop"],
        models: ["01234567"],
      },
    }),
  );
  await page.route("**/api/v1/orders/87654321", (r) =>
    r.fulfill({ status: 503, json: {} }),
  );
  await page.route("**/api/v1/orders/12345678", (r) =>
    r.fulfill({
      json: {
        id: "12345678",
        state: "awaiting_payment",
        paymentState: "pending",
        shipAt: deadline,
        total,
      },
    }),
  );
  const front =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  const top =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  await page.route("**/api/v1/quotes/*", (r) => {
    const id = r.request().url().split("/").pop();
    return r.fulfill({
      json: {
        id,
        orderId: id === "abcdefgh" ? "12345678" : undefined,
        geometry:
          id === "abcdefgh"
            ? {
                views: [top, front],
                positions: [0, 0, 0, 1, 0, 0, 0, 0, 1],
              }
            : undefined,
        state: id === "abcdefgh" ? "offered" : "pending_operator",
        request: { parts: [{ quantity: 3, spoolId: "a" }] },
        plan: {},
        expiresAt: deadline,
        total,
      },
    });
  });
  await page.goto("/orders");
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "87654321",
  );
  await expect(page.getByText("Оплатить", { exact: true })).toHaveAttribute(
    "href",
    "/orders/12345678/payment",
  );
  const orders = page.getByRole("tab", { name: /Заказы/ });
  const quotes = page.getByRole("tab", { name: /Расчёты/ });
  await expect(orders).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("article img")).toHaveAttribute(
    "src",
    "data:image/png;base64," + front,
  );
  await expect(page.locator("article img")).toHaveJSProperty("naturalWidth", 1);
  await expect(page.getByText("Посмотреть предложение")).toHaveCount(0);
  await orders.press("ArrowRight");
  await expect(quotes).toBeFocused();
  await expect(page.locator("article img")).toHaveAttribute(
    "src",
    "data:image/png;base64," + front,
  );
  await expect(page.locator("article img")).toHaveJSProperty("naturalWidth", 1);
  await expect(page.locator(".request-thumbnail svg")).toHaveCount(1);
  await expect(page.getByText("Посмотреть предложение")).toHaveAttribute(
    "href",
    "/quotes/abcdefgh",
  );
  await page.getByLabel("Поиск").fill("1234");
  await expect(page.getByText("Посмотреть предложение")).toHaveCount(0);
  await page.getByLabel("Поиск").fill("xyz");
  await expect(page.getByText("Ничего не найдено")).toBeVisible();
  await page.getByText("Сбросить фильтры").click();
  await expect(page.getByText("Посмотреть предложение")).toBeVisible();
  await page.getByLabel("Цветность").selectOption("many");
  await expect(page.getByText("Ничего не найдено")).toBeVisible();
  await page.getByText("Сбросить фильтры").click();
  await page.reload();
  await expect(quotes).toHaveAttribute("aria-selected", "true");
  await orders.click();
  await expect(page.getByText("Оплатить", { exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({ json: { orders: [], quotes: ["ijklmnop"] } }),
  );
  await page.reload();
  await expect(quotes).toHaveAttribute("aria-selected", "true");
  await orders.click();
  await page.getByRole("button", { name: "Перейти к расчётам" }).click();
  await expect(page.getByText("Открыть расчёт")).toBeVisible();
});
test("both tabs show a shaded model in the selected plastic", async ({
  page,
}) => {
  const total = { currency: "RUB", grandTotal: 158000 };
  await page.route("**/api/v1/orders", (r) =>
    r.fulfill({ json: { orders: ["order"], quotes: ["quote"] } }),
  );
  await page.route("**/api/v1/orders/order", (r) =>
    r.fulfill({
      json: {
        id: "order",
        state: "queued",
        paymentState: "succeeded",
        shipAt: "2035-12-15T12:00:00Z",
        total,
      },
    }),
  );
  const positions = [
    -1, -1, 0, 1, -1, 0, 0, 0, 2, 1, -1, 0, 1, 1, 0, 0, 0, 2, 1, 1, 0, -1, 1, 0,
    0, 0, 2, -1, 1, 0, -1, -1, 0, 0, 0, 2,
  ];
  await page.route("**/api/v1/quotes/quote", (r) =>
    r.fulfill({
      json: {
        id: "quote",
        orderId: "order",
        state: "accepted",
        total,
        geometry: {
          positions,
          parts: [{ partId: "p", start: 0, count: 12, sizeMm: [2, 2, 2] }],
        },
        request: { parts: [{ partId: "p", quantity: 1, spoolId: "a" }] },
        plan: { colors: { a: "PLA · Оранжевый" } },
      },
    }),
  );
  await page.goto("/orders");
  const image = page.locator("article img");
  await expect(image).toBeVisible({ timeout: 10000 });
  const pixels = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, 64, 64);
    const data = ctx.getImageData(0, 0, 64, 64).data;
    const reds = [];
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] === 255 && data[i] > data[i + 1] * 1.5)
        reds.push(data[i]);
    return {
      corner: data[3],
      fill: reds.length,
      contrast: Math.max(...reds) - Math.min(...reds),
    };
  });
  expect(pixels.corner).toBe(0);
  expect(pixels.fill).toBeGreaterThan(600);
  expect(pixels.contrast).toBeGreaterThan(20);
  const src = await image.getAttribute("src");
  await page.getByRole("tab", { name: /Расчёты/ }).click();
  await expect(image).toHaveAttribute("src", src!);
});
