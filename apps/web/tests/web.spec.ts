import { test, expect, type Page } from "@playwright/test";
async function respectLimit(p: Page) {
  await p.route("**/api/v1/**", async (route) => {
    const response = await route.fetch();
    if (response.status() !== 429) return route.fulfill({ response });
    await new Promise((resolve) => setTimeout(resolve, 61000));
    await route.continue();
  });
}
const recipient = {
  ФИО: "Иванов Иван Иванович",
  Телефон: "+7 900 123-45-67",
  Улица: "Садовая",
  Дом: "12, корп. 2",
  Квартира: "15",
};
const consent = (p: Page) =>
  p.getByLabel("Согласен на обработку персональных данных");
const file = Buffer.from(`solid fixture
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 45 0 0
vertex 0 45 10
endloop
endfacet
endsolid fixture`);
const upload = (p: Page, buffer = file) =>
  p.locator("input[type=file]").setInputFiles({
    name: "Длинное_название_детали_для_проверки_габаритов.stl",
    mimeType: "application/octet-stream",
    buffer,
  });
async function sizes(p: Page, name: string) {
  if (await p.locator("canvas").count())
    await expect(p.locator("canvas[data-ready=true]")).toBeVisible();
  for (const width of [1440, 390, 320, 900, 901]) {
    await p.setViewportSize({ width, height: 900 });
    for (const theme of ["dark", "light"]) {
      await p.evaluate(() => document.fonts.ready.then(() => true));
      await p
        .waitForFunction(
          () => document.documentElement.scrollWidth <= innerWidth,
          undefined,
          { timeout: 2000 },
        )
        .catch(() => {});
      expect
        .soft(
          await p.evaluate(() => document.documentElement.scrollWidth),
          name + " " + theme + " " + width,
        )
        .toBeLessThanOrEqual(width);
      if (width === 1440 || width === 390)
        await p.screenshot({
          path: "test-results/screens/" + name + theme + width + ".png",
          fullPage: true,
        });
      await p.getByRole("button", { name: /Светлая тема|Тёмная тема/ }).click();
    }
  }
}
test("material, unique colors and layer follow the uploaded model", async ({
  page: p,
}) => {
  await respectLimit(p);
  const spools = [
    ["PLA", "Синий"],
    ["PLA", "Синий"],
    ["PETG", "Синий"],
    ["PETG", "Белый"],
  ].map(([material, color]) => ({ id: crypto.randomUUID(), material, color }));
  await p.route("**/api/v1/catalog", (route) =>
    route.fulfill({ json: { spools } }),
  );
  await p.goto("/");
  await expect(p.locator("#swatches input")).toHaveCount(1);
  await p.locator(".material").click();
  const dialog = p.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Синий" })).toHaveCount(1);
  await dialog.getByLabel("Тип пластика").selectOption("PETG");
  await dialog.getByRole("button", { name: "Белый" }).click();
  await expect(dialog).not.toBeVisible();
  await p.getByLabel("Толщина слоя").selectOption("0,16 мм");
  await p.setViewportSize({ width: 390, height: 844 });
  const request = p.getByRole("button", { name: "Запросить расчёт" });
  await p.evaluate(() => window.scrollTo(0, 0));
  await expect(request).toBeInViewport({ ratio: 1, timeout: 3000 });
  await expect(request).toBeEnabled();
  const chooser = p.waitForEvent("filechooser");
  await p.locator("#pick").click();
  await (
    await chooser
  ).setFiles({
    name: "part.stl",
    mimeType: "application/octet-stream",
    buffer: file,
  });
  await p.waitForURL("**/models/*");
  await expect(
    p.getByRole("button", { name: "Запросить расчёт" }),
  ).toBeDisabled();
  await p.locator("#confirm").click();
  await expect(p.getByText("Размеры подтверждены")).toBeVisible();
  await expect(p.getByLabel("Белый", { exact: true })).toBeChecked();
  await click(p, "Изменить габариты");
  await p.getByLabel("X, мм").fill("90");
  await expect(p.getByLabel("Z, мм")).toHaveValue("20");
  await click(p, "Применить");
  await expect(p.locator("#confirm")).not.toBeChecked();
  await p.locator("#confirm").check();
  await request.click();
  await expect(p).toHaveURL(/\/models\/[^/]+\/request$/);
  await expect(p.getByText(/90 × 90 × 20 мм/)).toBeVisible();
  await click(p, "Изменить габариты");
  await p.getByLabel("X, мм").fill("135");
  await click(p, "Применить");
  await p.getByLabel("Подтверждаю габариты печати").check();
  await click(p, "На одну больше");
  await expect(p.getByLabel("Количество")).toHaveValue("2");
  await expect(p.getByLabel("Подтверждаю габариты печати")).toBeChecked();
  const material = p.getByRole("combobox", { name: "Материал" });
  await expect(material).toHaveValue("PETG");
  await expect(p.getByRole("button", { name: "Белый" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await material.selectOption("PLA");
  await expect(p.getByRole("button", { name: "Белый" })).toHaveCount(0);
  await material.selectOption("PETG");
  await click(p, "Белый");
  await fill(p, {
    email: "test@example.test",
    ...recipient,
    Телефон: "123",
    Город: "Москва",
    Индекс: "999999",
  });
  const submit = p.getByRole("button", { name: "Отправить заявку" });
  await expect(submit).toBeDisabled();
  await consent(p).check();
  await expect(submit).toBeEnabled();
  await click(p, "Отправить заявку");
  await expect(p.getByText(/Индекс не найден/)).toBeVisible();
  await expect(p.getByText(/Введите [ +]*7/)).toBeVisible();
  await fill(p, { Телефон: "+7 900 123-45-67", Индекс: "101000" });
  await expect(p.getByText(/Индекс найден · Москва/)).toBeVisible();
  await consent(p).uncheck();
  await expect(submit).toBeDisabled();
  await expect(p.locator("input[type=date]")).toHaveValue(
    await p.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      return new Intl.DateTimeFormat("sv-SE").format(d);
    }),
  );
  const deadline = p.getByRole("textbox", { name: "К какой дате нужен заказ" });
  await expect(deadline).toHaveValue(/^\d{2}\.\d{2}\.\d{4}$/);
  await p.locator("input[type=date]").fill("2099-01-12");
  await expect(deadline).toHaveValue("12.01.2099");
  for (const invalid of ["31.02.2099", "01.01.2000", "13.01"]) {
    await deadline.fill(invalid);
    expect(
      await deadline.evaluate((el: HTMLInputElement) => el.validity.valid),
    ).toBe(false);
  }
  await deadline.fill("");
  expect(
    await deadline.evaluate((el: HTMLInputElement) => el.validity.valid),
  ).toBe(true);
  await deadline.fill("13012099");
  await expect(deadline).toHaveValue("13.01.2099");
  await expect(p.locator("input[type=date]")).toHaveValue("2099-01-13");
  await expect(p.locator("canvas")).toHaveCount(0);
  const requestUrl = p.url();
  await click(p, "Просмотр");
  const preview = p.getByRole("dialog", { name: "Предпросмотр заявки" });
  await expect(preview.locator("canvas[data-ready=true]")).toBeVisible();
  await expect(p).toHaveURL(requestUrl);
  for (const text of [
    "PETG · Белый",
    "135 × 135 × 30 мм · 2 шт.",
    "Иванов Иван Иванович",
    "Садовая",
    "13.01.2099",
  ])
    await expect(preview).toContainText(text);
  await p.keyboard.press("Escape");
  await expect(preview).not.toBeVisible();
  await expect(p.getByRole("button", { name: "Просмотр" })).toBeFocused();
  await expect(p).toHaveURL(requestUrl);
  await click(p, "Синий");
  await consent(p).check();
  await p.reload();
  await expect(consent(p)).not.toBeChecked();
  await expect(submit).toBeDisabled();
  await expect(p.locator("input[type=date]")).toHaveValue("2099-01-13");
  await expect(deadline).toHaveValue("13.01.2099");
  await expect(p.getByLabel("Количество")).toHaveValue("2");
  await expect(p.getByText("135 × 135 × 30 мм")).toBeVisible();
  await expect(p.getByRole("button", { name: "Синий" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(p.getByText(/Толщина слоя.*0,16 мм/)).toBeVisible();
  await p.getByLabel("Подтверждаю габариты печати").check();
  await consent(p).check();
  await p.route("**/api/v1/quotes", (route) => route.fulfill({ status: 422 }));
  const sent = p.waitForRequest("**/api/v1/quotes");
  await submit.click();
  expect((await sent).postDataJSON().parts).toMatchObject([
    { quantity: 2, sizeMm: [135, 135, 30] },
  ]);
});
test("request edits apply only to the selected part", async ({ page: p }) => {
  await p.goto("/");
  await p.locator("input[type=file]").setInputFiles("tests/pair.3mf");
  await p.waitForURL("**/models/*");
  await p.locator("#confirm").click();
  await expect(p.getByText("Размеры подтверждены")).toBeVisible();
  await click(p, "Запросить расчёт");
  const [first, second] = [1, 2].map((i) =>
    p.getByRole("group", { name: "Деталь " + i, exact: true }),
  );
  const count = second.getByLabel("Количество");
  await count.fill("101");
  await expect(p.getByRole("button", { name: "Просмотр" })).toBeDisabled();
  await count.fill("4");
  await second.getByRole("button", { name: "Изменить габариты" }).click();
  await p.getByLabel("Сохранять пропорции").uncheck();
  await p.getByLabel("X, мм").fill("77");
  await click(p, "Применить");
  await expect(second).toContainText("77 ×");
  await expect(first).not.toContainText("77 ×");
  await expect(first.getByLabel("Количество")).toHaveValue("1");
  await p.getByRole("link", { name: "Вернуться в конфигуратор" }).click();
  await p.getByRole("button", { name: /Часть 2/ }).click();
  await expect(p.locator("#copies")).toHaveValue("4");
  await expect(p.locator("#size")).toContainText("77 ×");
});
test("file and replacement", async ({ page: p }) => {
  await respectLimit(p);
  p.on("pageerror", (e) => console.error(e.message));
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  await p.goto("/");
  await expect(p.locator("canvas[data-ready=true]")).toBeVisible();
  const sizesConfirmed = p.getByLabel("Размеры верны");
  await expect(sizesConfirmed).toBeEnabled({ timeout: 3000 });
  await sizesConfirmed.check();
  await expect(sizesConfirmed).toBeChecked();
  await expect(
    p.getByRole("button", { name: "Запросить расчёт" }),
  ).toBeEnabled();
  await sizes(p, "home");
  await p.locator("input[type=file]").evaluate((input: HTMLInputElement) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(32 * 1024 * 1024 + 1)], "large.stl"));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(p.getByText(/Выберите один STL или 3MF/)).toBeVisible();
  await upload(p, Buffer.from("broken"));
  await expect(p.getByText("Отклонено")).toBeVisible();
  await expect(sizesConfirmed).not.toBeChecked();
  await upload(p);
  await expect(p.locator("#confirm")).toBeEnabled();
  await p.locator("#confirm").click();
  await expect(p.getByText("Размеры подтверждены")).toBeVisible();
  await p.reload();
  await expect(p.locator("#confirm")).toBeChecked();
  await p.locator("input[type=file]").setInputFiles("tests/face-color.3mf");
  await expect(p.getByText("Отклонено")).toBeVisible();
  await expect(p.locator("#confirm")).toBeDisabled();
  await upload(p);
  await expect(p.locator("#confirm")).toBeEnabled();
  await expect(p.locator("#confirm")).not.toBeChecked();
});

const fill = async (p: Page, values: Record<string, string | undefined>) => {
  for (const [name, v] of Object.entries(values))
    if (name === "material")
      await p.locator('select[name="material"]').selectOption(v!);
    else
      await p
        .locator('[name="' + name + '"]')
        .first()
        .fill(v!);
};
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).first().click();

test("retry a lost upload and keep input during a catalog outage", async ({
  page: p,
}) => {
  await respectLimit(p);
  await p.goto("/");
  await expect(p.locator("#pick")).toBeVisible();
  const keys: string[] = [];
  await p.route("**/api/v1/models", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    let result = await route.fetch();
    if (result.status() === 429) {
      await new Promise((resolve) => setTimeout(resolve, 61000));
      result = await route.fetch();
    }
    expect(result.status()).toBe(202);
    if (keys.length === 1) return route.abort();
    return route.fulfill({ response: result });
  });
  await upload(p);
  await expect(p.locator("main [role=alert]")).toBeVisible();
  await p.route("**/api/v1/catalog", (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await upload(p);
  await p.waitForURL("**/models/*");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  await expect(p.getByText(/Приём заказов приостановлен/)).toBeVisible();
  await p.locator("#copies").fill("7");
  await expect(
    p.getByRole("button", { name: "Запросить расчёт" }),
  ).toBeDisabled();
  await p.unroute("**/api/v1/catalog");
  await click(p, "Обновить каталог");
  await expect(p.getByText(/Приём заказов приостановлен/)).toHaveCount(0);
  await expect(p.locator("#copies")).toHaveValue("7");
  await p.goto("/orders");
  await expect(p.locator('a[href^="/models/"]')).toHaveCount(1);
});
async function login(p: Page) {
  await p.goto("/operator/login");
  await fill(p, {
    email: process.env.ADMIN_EMAIL!,
    password: process.env.ADMIN_PASSWORD!,
  });
  await click(p, "Войти");
  await expect(p.getByRole("heading", { name: "Смена" })).toBeVisible();
}
test("pilot", async ({ page: p, browser }) => {
  test.skip(!process.env.ADMIN_PASSWORD, "Requires isolated test service");
  const op = await browser.newPage(),
    other = await browser.newPage();
  for (const tab of [p, op, other]) {
    await respectLimit(tab);
    tab.on("pageerror", (e) => console.error(e.message));
    tab.on("response", (r) => {
      if (r.status() >= 400) console.log(r.status(), r.url());
    });
  }
  await login(op);
  for (const [tab, data] of Object.entries({
    printers: {
      name: "Тест " + Date.now(),
      x: "100",
      y: "100",
      z: "100",
      nozzle: "0.4",
    },
    profiles: { name: "PLA " + Date.now(), material: "PLA", nozzle: "0.4" },
    spools: { material: "PLA", color: "Оранжевый", grams: "1000" },
    tariffs: {
      pricePerKilogram: "1000",
      machineHourlyRate: "100",
      laborHourlyRate: "120",
      packaging: "5",
      minimumPartyPrice: "10",
      fixedPaymentFee: "0",
      defectBasisPoints: "1",
      marginBasisPoints: "10",
      paymentBasisPoints: "0",
      taxBasisPoints: "0",
    },
  })) {
    await op.goto("/operator/settings?tab=" + tab);
    await fill(op, data);
    await click(op, "Создать");
    await expect(op.getByText(/Создано/)).toBeVisible();
  }
  await p.goto("/");
  await upload(p);
  await p.waitForURL("**/models/*", { timeout: 85000 });
  await click(p, "Изменить габариты");
  await p.getByLabel("Сохранять пропорции").uncheck();
  await p.getByLabel("Z, мм").fill("12");
  await click(p, "Применить");
  await p.locator("#confirm").click();
  await expect(p.getByText("Размеры подтверждены")).toBeVisible();
  await sizes(p, "model");
  await p.locator("#copies").fill("6");
  await click(p, "Запросить расчёт");
  await fill(p, {
    ...recipient,
    Город: "Москва",
    Индекс: "101000",
    email: "test@example.test",
  });
  await consent(p).check();
  await sizes(p, "request");
  await click(p, "Отправить заявку");
  await expect(
    p.getByText("На проверке в мастерской", { exact: true }),
  ).toBeVisible();
  const quote = new URL(p.url()).pathname;
  await other.goto("/");
  await expect(other.locator("#pick")).toBeVisible();
  await other.goto(quote);
  await expect(other.locator("main").getByRole("alert")).toBeVisible();
  await other.goto("about:blank");
  await op.goto("/operator" + quote);
  await fill(op, { reason: "Проверено" });
  await op.locator("input[type=checkbox]").check();
  await sizes(op, "review");
  await click(op, "Выдать предложение");
  await expect(
    op.getByText("Цена согласована мастерской", { exact: true }),
  ).toBeVisible();
  await p.reload();
  await expect(p.getByText("К доставке")).toBeVisible();
  await sizes(p, "offer");
  await p.getByText("К доставке").click();
  await expect(p.locator('[name="Индекс"]')).toHaveValue("101000");
  for (const [name, value] of Object.entries({
    recipient: recipient.ФИО,
    street: recipient.Улица,
    house: recipient.Дом,
    flat: recipient.Квартира,
  }))
    await expect(p.locator('[name="' + name + '"]')).toHaveValue(value);
  await p.locator("input[type=checkbox]").check();
  await sizes(p, "checkout");
  await p.getByRole("button", { name: "Оформить заказ" }).dblclick();
  await expect(p.getByText("Перейти к тестовой оплате")).toBeVisible();
  const path = new URL(p.url()).pathname.replace("/payment", "");
  await sizes(p, "payment");
  const sandbox = p.waitForEvent("popup");
  await p.getByText("Перейти к тестовой оплате").click();
  const provider = await sandbox;
  await click(provider, "Подтвердить тестовую оплату");
  await expect(provider.getByText(/оплата подтверждена/)).toBeVisible();
  await provider.close();
  await op.goto("/operator" + path);
  await expect(
    op.getByText("В очереди", { exact: true }).first(),
  ).toBeVisible();
  op.on("dialog", (dialog) => dialog.accept());
  const link = "/operator" + path;
  const jobs = await op
    .locator('a[href*="/jobs/"]')
    .evaluateAll((a) => a.map((x) => x.getAttribute("href")!));
  expect(jobs).toHaveLength(2);
  await sizes(op, "card");
  for (const [idx, good, bad] of [
    [0, 0, 4],
    [0, 3, 1],
    [1, 2, 0],
    [0, 1, 0],
  ]) {
    await op.goto(jobs[idx]);
    if (good === 0) {
      const url = await op
        .getByText("Скачать согласованный STL")
        .getAttribute("href");
      let response = await op.request.get(url!);
      if (response.status() === 429) {
        await new Promise((resolve) => setTimeout(resolve, 61000));
        response = await op.request.get(url!);
      }
      expect(response.ok()).toBeTruthy();
      const stl = await response.body();
      expect(stl.readUInt32LE(80)).toBe(1);
      for (const [axis, mm] of [45, 45, 12].entries()) {
        const values = [0, 1, 2].map((v) =>
          stl.readFloatLE(96 + v * 12 + axis * 4),
        );
        expect(Math.max(...values) - Math.min(...values)).toBe(mm);
      }
    }
    if (good === 0 || idx === 1) {
      await op.locator("input[type=checkbox]").check();
      await click(op, "Назначить стол");
    }
    await expect(op.getByText(/Подтверждаю запуск/)).toBeVisible();
    await op.locator("input[type=checkbox]").check();
    await click(op, "Зафиксировать запуск");
    await fill(op, { good: String(good), defective: String(bad) });
    if (bad) {
      await expect(op.locator("[name=reason]")).toHaveAttribute("required", "");
      await fill(op, { reason: "Отслоение" });
      if (good) await sizes(op, "job");
    }
    await click(op, "Завершить попытку");
    await expect(op.locator("[name=good]")).toHaveCount(0);
  }
  await op.goto(link + "/quality");
  await expect(op.locator("input[type=checkbox]")).toHaveCount(4);
  for (const input of await op.locator("input[type=checkbox]").all())
    await input.check();
  await fill(op, { reason: "Комплект" });
  await sizes(op, "quality");
  await click(op, "Подтвердить качество");
  await op.getByRole("link", { name: "Отправка" }).click();
  await op.locator("input[type=checkbox]").check();
  await click(op, "Создать отправление");
  await expect(op.locator("[name=carrier]")).toBeVisible();
  await op.reload();
  const trackingNumber = "WEB-" + Date.now();
  await fill(op, { carrier: "Тест", trackingNumber });
  await sizes(op, "shipping");
  await click(op, "Передать перевозчику");
  await expect(op.getByText("Тест · " + trackingNumber)).toBeVisible();
  await p.goto(path);
  await expect(p.getByText("Тест · " + trackingNumber)).toBeVisible();
  await fill(op, { reason: "Получено" });
  await click(op, "Подтвердить получение");
  await expect(op.getByRole("heading", { name: "Завершено" })).toBeVisible();
  await p.reload();
  await expect(p.getByRole("heading", { name: "Завершено" })).toBeVisible();
  await sizes(p, "completed");
  await op.goto("/operator/payments?order=" + path.split("/").pop());
  await fill(op, { reason: "Сверка" });
  await click(op, "Сверить платёж");
  await op.locator("input[type=number]").fill("1");
  await op
    .locator("form")
    .last()
    .locator("[name=reason]")
    .fill("Частичный возврат");
  await click(op, "Вернуть сумму");
  await expect(op.getByText(/Возвращено 1,00/)).toBeVisible();
  await p.goto("/orders");
  await expect(p.getByText("Открыть заказ")).toHaveCount(1);
  await sizes(p, "mine");
  await p.locator("summary").click();
  await click(p, "Создать ссылку");
  const url = await p.getByLabel("Ссылка").inputValue();
  await other.goto(url);
  await expect(other.getByText("Открыть заказ")).toHaveCount(1);
  await other.goto(url);
  await expect(other.locator("main").getByRole("alert")).toBeVisible();
  await op.close();
  await other.close();
});

test("example opens the request and uses edited dimensions", async ({
  page: p,
}) => {
  await respectLimit(p);
  await p.goto("/");
  await expect(p.locator("canvas[data-ready=true]")).toBeVisible();
  let chooser = false;
  p.on("filechooser", () => {
    chooser = true;
  });
  await click(p, "Изменить габариты");
  await p.getByLabel("X, мм").fill("0");
  await expect(p.getByRole("button", { name: "Применить" })).toBeDisabled();
  await click(p, "Вернуть исходные размеры");
  await p.getByLabel("X, мм").fill("42");
  await expect(p.getByLabel("Y, мм")).toHaveValue("42");
  await expect(p.getByLabel("Z, мм")).toHaveValue("16");
  await p.getByLabel("Сохранять пропорции").uncheck();
  await p.getByLabel("Z, мм").fill("12");
  await click(p, "Применить");
  await expect(p.locator("#size")).toHaveText("42 × 42 × 12 мм");
  await click(p, "Запросить расчёт");
  await expect(
    p.getByRole("heading", { name: "Заявка на расчёт" }),
  ).toBeVisible();
  expect(chooser).toBe(false);
  await expect(p.getByText(/42 × 42 × 12 мм/)).toBeVisible();
  const requestUrl = p.url();
  const preview = p.getByRole("dialog", { name: "Предпросмотр заявки" });
  await p.locator('[name="ФИО"]').fill(recipient.ФИО);
  await click(p, "Просмотр");
  await expect(preview).toContainText(recipient.ФИО);
  await expect(p).toHaveURL(requestUrl);
  await p.goBack();
  await expect(preview).not.toBeVisible();
  await expect(p).toHaveURL(requestUrl);
  await expect(p.locator('[name="ФИО"]')).toHaveValue(recipient.ФИО);
  await p.goForward();
  await expect(preview).toBeVisible();
  await click(p, "Вернуться к заявке");
  await expect(preview).not.toBeVisible();
  await expect(p).toHaveURL(requestUrl);
  await p.getByRole("link", { name: "Вернуться в конфигуратор" }).click();
  await expect(p.locator("#size")).toHaveText("42 × 42 × 12 мм");
  if (!process.env.ADMIN_PASSWORD) return;
  await expect(p.locator("#swatches input:checked")).toHaveCount(1);
  await click(p, "Запросить расчёт");
  await fill(p, {
    ...recipient,
    Город: "Москва",
    Индекс: "101000",
    email: "gear@example.test",
  });
  await p.getByLabel("Подтверждаю габариты печати").check();
  await consent(p).check();
  await click(p, "Отправить заявку");
  await expect(
    p.getByText("На проверке в мастерской", { exact: true }),
  ).toBeVisible();
  await expect(p.getByText(/42 × 42 × 12 мм/)).toBeVisible();
});
test("two meshes and rejection", async ({ browser, page: p }) => {
  test.skip(!process.env.ADMIN_PASSWORD, "Requires isolated test service");
  const op = await browser.newPage();
  await respectLimit(op);
  await respectLimit(p);
  await login(op);
  await op.goto("/operator/settings?tab=spools");
  await fill(op, { material: "PLA", color: "Синий", grams: "400" });
  await click(op, "Создать");
  await expect(op.getByText(/Создано/)).toBeVisible();
  await p.goto("/");
  await p.locator("input[type=file]").setInputFiles("tests/pair.3mf");
  await p.waitForURL("**/models/*");
  await p.locator("#confirm").click();
  await expect(p.getByText("Размеры подтверждены")).toBeVisible();
  await p.getByLabel("Оранжевый", { exact: true }).first().check();
  await p.getByRole("button", { name: /Часть 2/ }).click();
  await p.getByLabel("Синий", { exact: true }).first().check();
  await p.locator("#copies").fill("2");
  await p.getByLabel("Толщина слоя").selectOption("0,12 мм");
  await click(p, "Запросить расчёт");
  const first = p.getByRole("group", { name: "Цвет детали 1" });
  const second = p.getByRole("group", { name: "Цвет детали 2" });
  await second.getByRole("button", { name: "Оранжевый" }).click();
  await second.getByRole("button", { name: "Синий" }).click();
  await expect(
    first.getByRole("button", { name: "Оранжевый" }),
  ).toHaveAttribute("aria-pressed", "true");
  await fill(p, {
    ...recipient,
    Город: "Москва",
    Индекс: "101000",
    email: "test@example.test",
  });
  await consent(p).check();
  await click(p, "Отправить заявку");
  await expect(p.getByText(/Толщина слоя: 0,12 мм/)).toBeVisible();
  await expect(
    p.getByText("На проверке в мастерской", { exact: true }),
  ).toBeVisible();
  await op.goto("/operator" + new URL(p.url()).pathname);
  await expect(op.getByText(/Толщина слоя: 0,12 мм/)).toBeVisible();
  await expect(op.getByText(/1 шт. · PLA · Оранжевый/)).toBeVisible();
  await expect(op.getByText(/2 шт. · PLA · Синий/)).toBeVisible();
  await op
    .locator("form")
    .last()
    .locator("[name=reason]")
    .fill("Исправьте стык");
  op.on("dialog", (d) => d.accept());
  await click(op, "Отклонить");
  await expect(op.getByText(/Причина отказа/)).toBeVisible();
  await p.reload();
  await expect(p.getByText(/Исправьте стык/)).toBeVisible();
  await expect(p.getByText("К доставке")).toHaveCount(0);
  await op.close();
});
test("navigation and registries", async ({ page: p }) => {
  await respectLimit(p);
  await p.goto("/");
  await p.locator("#copies").fill("3");
  const help = p.getByRole("link", { name: "Как это работает" });
  await help.click();
  await expect(p.getByRole("dialog")).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(help).toBeFocused();
  await expect(p.locator("#copies")).toHaveValue("3");
  for (const name of [
    "materials",
    "how-it-works",
    "resume",
    "operator/login",
  ]) {
    await p.goto("/" + name);
    await expect(p.locator("h1")).toBeVisible();
    await sizes(p, name.replace("/", "-"));
  }
  if (!process.env.ADMIN_PASSWORD) return;
  await login(p);
  for (const name of [
    "",
    "/settings",
    "/quotes",
    "/orders",
    "/production",
    "/payments",
  ]) {
    await p.goto("/operator" + name);
    await expect(p.locator("main .panel").first()).toBeVisible();
    await sizes(p, "staff" + name.replace("/", "-"));
  }
});

test("no WebGL, theme, guest links and logout", async ({
  page: p,
  browser,
}) => {
  await respectLimit(p);
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (type: string, ...args: unknown[]) {
        if (type.startsWith("webgl")) return null;
        return Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await p.goto("/");
  await click(p, "Светлая тема");
  await upload(p);
  await expect(p.getByAltText("Вид 1")).toBeVisible();
  await expect(p.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(p.locator("#confirm")).toBeEnabled();
  const model = p.url();
  await p.goto("/orders");
  await p.locator("summary").click();
  await click(p, "Создать ссылку");
  const url = await p.getByLabel("Ссылка").inputValue();
  await click(p, "Отозвать все ссылки");
  await expect(p.getByLabel("Ссылка")).toHaveCount(0);
  const stranger = await browser.newPage();
  await respectLimit(stranger);
  await stranger.goto(url);
  await expect(stranger.locator("main").getByRole("alert")).toBeVisible();
  await stranger.close();
  p.on("dialog", (d) => d.accept());
  await click(p, "Выйти");
  await p.waitForURL("**/resume");
  await p.goto(model);
  await expect(p.locator("main").getByRole("alert")).toBeVisible();
});

test("staff permissions", async ({ page: p, browser }) => {
  test.skip(!process.env.ADMIN_PASSWORD, "Requires isolated test service");
  await respectLimit(p);
  await login(p);
  await p.goto("/operator/settings?tab=staff");
  const email = "worker" + Date.now() + "@example.test",
    password = crypto.randomUUID();
  await fill(p, { email, password });
  await click(p, "Создать");
  await expect(p.getByText(/Создано/)).toBeVisible();
  await expect(p.locator("[name=password]")).toHaveValue("");
  const worker = await browser.newPage();
  await respectLimit(worker);
  await worker.goto("/operator/login");
  await fill(worker, { email, password });
  await click(worker, "Войти");
  await expect(worker.getByRole("heading", { name: "Смена" })).toBeVisible();
  await worker.goto("/operator/settings");
  await expect(worker.getByText("Нет доступа")).toBeVisible();
  const status = await worker.evaluate(
    async () =>
      (
        await fetch("/api/v1/operator/staff", {
          method: "POST",
          headers: {
            "Idempotency-Key": crypto.randomUUID(),
            "Content-Type": "application/json",
          },
          body: "{}",
        })
      ).status,
  );
  expect(status).toBe(403);
  await click(worker, "Выйти");
  await expect(
    worker.getByRole("heading", { name: "Вход в мастерскую" }),
  ).toBeVisible();
  await worker.close();
});

test("replacement, lost checkout response and deferred payment", async ({
  page: p,
  browser,
}) => {
  test.skip(
    !process.env.ADMIN_PASSWORD,
    "Requires isolated configured test service",
  );
  const op = await browser.newPage();
  await respectLimit(p);
  await respectLimit(op);
  await login(op);
  await p.goto("/");
  await upload(p);
  await p.waitForURL("**/models/*");
  await p.locator("#confirm").click();
  await click(p, "Запросить расчёт");
  await fill(p, {
    ...recipient,
    Город: "Москва",
    Индекс: "101000",
    email: "retry@example.test",
  });
  await consent(p).check();
  await click(p, "Отправить заявку");
  await expect(
    p.getByText("На проверке в мастерской", { exact: true }),
  ).toBeVisible();
  const old = new URL(p.url()).pathname;
  await op.goto("/operator" + old);
  await fill(op, { reason: "Первое предложение" });
  await op.locator("input[type=checkbox]").check();
  await click(op, "Выдать предложение");
  await expect(
    op.getByText("Цена согласована мастерской", { exact: true }),
  ).toBeVisible();
  await op.locator("input[type=number]").last().fill("400");
  await fill(op, { reason: "Доставка изменилась" });
  await op.locator("input[type=checkbox]").check();
  await click(op, "Заменить предложение");
  await op.waitForURL((url) => url.pathname !== "/operator" + old);
  await p.reload();
  await expect(p.getByText("К доставке")).toHaveCount(0);
  await p.getByText("Открыть новые условия").click();
  await p.getByText("К доставке").click();
  await fill(p, { house: "2" });
  await p.locator("input[type=checkbox]").check();
  await p.route(
    "**/api/v1/checkout",
    async (route) => {
      const res = await route.fetch();
      if (res.status() === 429) {
        await new Promise((resolve) => setTimeout(resolve, 61000));
        expect((await route.fetch()).status()).toBe(201);
      } else expect(res.status()).toBe(201);
      await route.abort();
    },
    { times: 1 },
  );
  await click(p, "Оформить заказ");
  await expect(p.getByText("Открыть заказ")).toBeVisible();
  await p.reload();
  await p.getByText("Открыть заказ").click();
  await expect(p.getByText("Оплатить")).toBeVisible();
  const order = new URL(p.url()).pathname;
  const paymentId = await p.evaluate(async (order) => {
    const data = await (await fetch("/api/v1" + order)).json();
    const charge = await fetch("/api/v1/sandbox/payments/" + data.paymentId, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({ deferWebhook: true }),
    });
    if (!charge.ok) throw Error("deferred charge");
    return data.paymentId;
  }, order);
  await op.goto("/operator/payments");
  await op.getByText("Платёж " + paymentId).click();
  for (let i = 0; i < 2; i++) {
    await fill(op, { reason: "Проверка" });
    await click(op, "Сверить платёж");
    await expect(op.getByText("Готово")).toBeVisible();
  }
  await op.goto("/operator" + order);
  await expect(op.locator('a[href*="/jobs/"]')).toHaveCount(1);
  await op.getByText("Перенести срок").click();
  await fill(op, {
    contact: "test@example.test",
    shipAt: "2035-02-10T14:00",
    reason: "Проверка",
  });
  await click(op, "Сообщить о переносе");
  await expect(op.getByText(/Передать до.*2035/)).toBeVisible();
  await p.reload();
  await expect(p.getByText(/Передать до.*2035/)).toBeVisible();
  await p.getByText("Отмена заказа").click();
  await fill(p, { reason: "Отмена тестового заказа" });
  p.on("dialog", (d) => d.accept());
  await click(p, "Отменить заказ");
  await expect(p.getByRole("heading", { name: "Отменено" })).toBeVisible();
  await op.close();
});

test("original colors and print choices stay independent", async ({
  page: p,
}) => {
  const spools = ["Оранжевый", "Белый"].map((color) => ({
    id: crypto.randomUUID(),
    material: "PLA",
    color,
  }));
  await p.route("**/api/v1/catalog", (route) =>
    route.fulfill({ json: { spools } }),
  );
  await p.goto("/");
  await p.locator("input[type=file]").setInputFiles("tests/pair.3mf");
  await p.waitForURL("**/models/*");
  await expect(p.locator("canvas[data-ready=true]")).toBeVisible();
  const original = p.getByRole("button", { name: "Оригинал", exact: true });
  const print = p.getByRole("button", {
    name: "Результат печати",
    exact: true,
  });
  await expect(original).toHaveAttribute("aria-pressed", "true", {
    timeout: 3000,
  });
  await expect(p.getByText("#3365ce", { exact: true })).toBeVisible();
  const canvas = p.locator("canvas");
  const rect = await canvas.boundingBox();
  if (!rect) throw Error("No model canvas");
  // Project the centre of the right-hand triangle in tests/pair.3mf.
  const offset = Math.min(rect.width * 0.64, rect.height * 0.79) * 0.16;
  await canvas.click({
    position: { x: rect.width / 2 + offset, y: rect.height / 2 + offset },
  });
  await expect(p.getByRole("button", { name: /Часть 2/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await p.getByRole("radio", { name: "Белый" }).check();
  await expect(print).toHaveAttribute("aria-pressed", "true");
  await original.click();
  await expect(p.getByRole("radio", { name: "Белый" })).toBeChecked();
  await print.click();
  await p.getByRole("button", { name: /Часть 1/ }).click();
  await expect(p.getByRole("radio", { name: "Оранжевый" })).toBeChecked();
  await upload(p);
  await expect(p.getByText(/В файле нет цвета/)).toBeVisible();
  await expect(original).toHaveAttribute("aria-pressed", "true");
});

test("brush only paints the visible face and undo restores the base", async ({
  page: p,
}) => {
  const spools = ["Оранжевый", "Синий"].map((color) => ({
    id: crypto.randomUUID(),
    material: "PLA",
    color,
  }));
  await p.route("**/api/v1/catalog", (route) =>
    route.fulfill({ json: { spools } }),
  );
  await p.goto("/");
  // Check viewer initialization before replacing the demo with the uploaded mesh.
  await expect(p.locator("canvas[data-ready=true]")).toBeVisible();
  // Two parallel triangles. At the centre of the canvas the upper one hides the lower one.
  const mesh = Buffer.alloc(184);
  mesh.writeUInt32LE(2, 80);
  for (const z of [0, 1]) {
    [-30, -30, z, 30, -30, z, 0, 30, z].forEach((x, i) =>
      mesh.writeFloatLE(x, 96 + z * 50 + i * 4),
    );
  }
  await upload(p, mesh);
  await p.waitForURL("**/models/*");
  const panel = p.locator(".paint-panel");
  await expect(p.locator("canvas[data-ready=true]")).toBeVisible();
  await p.getByRole("button", { name: "Развернуть", exact: true }).click();
  await expect(p.locator(":fullscreen .paint-panel")).toBeVisible({
    timeout: 3000,
  });
  await panel.getByRole("button", { name: "Палитра и размер кисти" }).click();
  await panel
    .getByRole("group", { name: "Цвет кисти" })
    .getByRole("button", { name: "Синий" })
    .click();
  const canvas = p.locator("canvas");
  for (let i = 0; i < 16; i++) await canvas.press("+");
  await expect(p.locator(".zoom-level")).toHaveText("16×");
  await panel.getByRole("button", { name: "Перемещение", exact: true }).click();
  const box = await canvas.boundingBox();
  if (!box) throw Error("No canvas");
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2);
  await p.mouse.up();
  await panel.getByRole("button", { name: "Кисть", exact: true }).click();
  await canvas.click();
  await expect(panel).toContainText("2 из 4");
  const faces = await p.evaluate(() => {
    for (let i = 0; i < sessionStorage.length; i++) {
      const raw = sessionStorage.getItem(sessionStorage.key(i)!)!;
      if (raw.includes('"paint"'))
        return Array.from(atob(JSON.parse(raw).parts[0].paint.faces), (x) =>
          x.charCodeAt(0),
        );
    }
  });
  expect(faces).toEqual([0, 1]);
  await panel.getByRole("button", { name: "Ластик" }).click();
  await p.locator("canvas").click();
  await expect(panel).toContainText("1 из 4");
  await panel.getByRole("button", { name: "Отменить" }).click();
  await expect(panel).toContainText("2 из 4");
  await panel.getByRole("button", { name: "Отменить" }).click();
  await expect(panel).toContainText("1 из 4");
  const fill = panel.getByRole("button", { name: "Заливка", exact: true });
  await fill.click();
  await panel
    .getByRole("button", { name: "Палитра и настройки заливки" })
    .click();
  await expect(panel.getByRole("slider")).toHaveValue("6");
  await panel.getByRole("combobox").selectOption("part");
  await panel
    .getByRole("group", { name: "Цвет заливки" })
    .getByRole("button", { name: "Синий" })
    .click();
  await expect(fill).toHaveAttribute("aria-pressed", "true");
  await canvas.hover();
  await expect(panel).toContainText("1 из 4");
  await canvas.click();
  await expect(panel).toContainText("2 из 4");
  await panel.getByRole("button", { name: "Отменить" }).click();
  await expect(panel).toContainText("1 из 4");
});

test("production shows paint slots and separate 3MF and STL downloads", async ({
  page: p,
}) => {
  const printerId = crypto.randomUUID();
  await p.route("**/api/v1/operator/dashboard", (r) =>
    r.fulfill({
      json: {
        printers: [{ id: printerId, name: "Bambu Lab A1", state: "active" }],
      },
    }),
  );
  const id = crypto.randomUUID(),
    job = crypto.randomUUID(),
    partId = crypto.randomUUID(),
    quoteVersionId = crypto.randomUUID();
  const part = {
    partId,
    quantity: 1,
    spoolId: "orange",
    paint: { spools: ["blue"], faces: "AAEAAQ==" },
  };
  await p.route("**/api/v1/operator/orders/" + id, (r) =>
    r.fulfill({
      json: {
        id,
        quoteVersionId,
        shipAt: new Date().toISOString(),
        total: {
          currency: "RUB",
          grandTotal: 12000,
          partyPrice: 10000,
          delivery: 2000,
        },
        recipient: "Иван Петров",
        deliveryAddress: "Москва",
        paymentState: "succeeded",
        state: "queued",
        history: [],
        jobs: [
          {
            id: job,
            state: "queued",
            printerId,
            parts: [part],
          },
        ],
      },
    }),
  );
  await p.route("**/api/v1/operator/quotes/" + quoteVersionId, (r) =>
    r.fulfill({
      json: {
        modelVersionId: crypto.randomUUID(),
        request: { parts: [part] },
        plan: { colors: { orange: "PLA · Оранжевый", blue: "PLA · Синий" } },
        geometry: {
          parts: [{ partId, start: 0, count: 12, sizeMm: [10, 10, 10] }],
          positions: [
            0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 0, 0, 0, 10, 10, 0, 0, 0, 0, 0,
            0, 10, 0, 0, 0, 10, 10, 0, 0, 0, 0, 10, 0, 10, 0,
          ],
        },
      },
    }),
  );
  await p.goto("/operator/orders/" + id);
  const tabs = p.getByRole("tab");
  await expect(tabs).toHaveCount(5, { timeout: 3000 });
  await expect(p.getByRole("tablist")).toHaveCSS("display", "flex", {
    timeout: 2000,
  });
  await expect(tabs.first()).toHaveCSS("border-bottom-width", "3px", {
    timeout: 2000,
  });
  await expect(p.getByText("Bambu Lab A1", { exact: true })).toBeVisible({
    timeout: 3000,
  });
  await expect(p.getByText("Иван Петров")).toHaveCount(0);
  await sizes(p, "production-order");
  for (const [index, text] of [
    "Состав партии",
    "Сверка платежа",
    "Иван Петров",
    "История заказа",
  ].entries()) {
    await tabs.nth(index + 1).click();
    await expect(p.getByRole("tabpanel")).toContainText(text, {
      timeout: 3000,
    });
  }
  await tabs.last().press("Home");
  await p.locator('a[href*="/jobs/"]').click();
  await expect(p.getByText(/2. PLA · Синий/)).toBeVisible();
  await expect(p.locator('a[download="part.3mf"]')).toHaveAttribute(
    "href",
    "/api/v1/operator/orders/" + id + "/model?partId=" + partId + "&format=3mf",
  );
  await expect(p.locator('a[download="part.stl"]')).toHaveAttribute(
    "href",
    "/api/v1/operator/orders/" + id + "/model?partId=" + partId,
  );
  await sizes(p, "paint-job");
  let state = "queued";
  await p.route("**/api/v1/operator/orders/" + id, (r) =>
    r.fulfill({
      json: {
        id,
        quoteVersionId,
        shipAt: "2035-01-01T10:00:00Z",
        state: state === "completed" ? "quality_control" : "in_production",
        paymentState: "succeeded",
        history: [],
        jobs: [
          {
            id: job,
            state,
            printerId,
            parts: [{ ...part, good: state === "completed" ? 1 : 0 }],
          },
        ],
      },
    }),
  );
  await p.route("**/api/v1/operator/jobs", (r) => {
    state = "assigned";
    return r.fulfill({ json: { id: job } });
  });
  await p.route("**/api/v1/operator/jobs/" + job + "/attempts", (r) => {
    state =
      r.request().postDataJSON().state === "running" ? "printing" : "completed";
    return r.fulfill({ json: { id: job } });
  });
  await p.getByRole("checkbox").check({ timeout: 3000 });
  await p.getByRole("button", { name: "Назначить стол" }).click();
  await p.getByText(/Подтверждаю запуск/).click({ timeout: 3000 });
  await p
    .getByRole("button", { name: "Зафиксировать запуск" })
    .click({ timeout: 3000 });
  await p.locator("[name=good]").fill("1", { timeout: 4000 });
  await p.locator("[name=defective]").fill("0");
  await tabs.last().click();
  await tabs.first().click();
  await expect(p.locator("[name=good]")).toHaveValue("1", { timeout: 2000 });
  await sizes(p, "printing-result");
  await p.getByRole("button", { name: "Завершить попытку" }).click();
  await expect(
    p.getByRole("link", { name: "Контроль и упаковка" }),
  ).toBeVisible({ timeout: 4000 });
});

test("pending model shows loading until processing finishes", async ({
  page: p,
}) => {
  const id = crypto.randomUUID(),
    versionId = crypto.randomUUID();
  let state = "uploaded";
  await p.route("**/api/v1/catalog", (route) =>
    route.fulfill({ json: { spools: [] } }),
  );
  await p.route("**/api/v1/models/" + id, (route) =>
    route.fulfill({ json: { id, versionId, state } }),
  );
  await p.goto("/models/" + id);
  const status = p.locator(".stage [role=status]");
  await expect(status).toHaveText("Загружаем модель…", { timeout: 3000 });
  await expect(p.getByText("Просмотр недоступен")).toHaveCount(0);
  state = "processing";
  await p.getByRole("button", { name: "Обновить модель" }).click();
  await expect(p.getByText("Проверяем модель", { exact: true })).toBeVisible();
  await expect(status).toHaveText("Загружаем модель…");
  await sizes(p, "model-loading");
  state = "rejected";
  await p.getByRole("button", { name: "Обновить модель" }).click();
  await expect(p.getByText("Просмотр недоступен")).toBeVisible({
    timeout: 5000,
  });
  await expect(status).toHaveCount(0);
});
