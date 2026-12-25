import { test, expect } from "@playwright/test";
import { Mesh, SphereGeometry } from "three";
import { readFile } from "node:fs/promises";
import { STLExporter } from "three/addons/exporters/STLExporter.js";

test("simplification requires consent and uploads only the reduced STL", async ({
  page,
}) => {
  const data = new STLExporter().parse(
    new Mesh(new SphereGeometry(10, 512, 512)),
    { binary: true },
  );
  const file = {
    name: "detail.stl",
    mimeType: "model/stl",
    buffer: Buffer.from(data.buffer),
  };
  let uploads = 0;
  await page.route("**/api/v1/**", (route) => {
    if (route.request().url().endsWith("/models")) uploads++;
    return route.fulfill({ json: { spools: [] } });
  });
  await page.goto("/");
  const input = page.locator("input[type=file]");
  await input.setInputFiles(file);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 5000 });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (let i = 0; i < 2; i++) {
      await expect(
        dialog.getByRole("button", { name: "Отмена" }),
      ).toBeInViewport();
      expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
        true,
      );
      await dialog.screenshot({
        path: "test-results/reduce-" + width + "-" + i + ".png",
      });
      await dialog.getByRole("button", { name: "Отмена" }).click();
      await expect(page.locator("#pick")).toBeEnabled();
      await page
        .getByRole("button", { name: /Светлая тема|Тёмная тема/ })
        .click();
      await input.setInputFiles(file);
      await expect(dialog).toBeVisible();
    }
  }
  expect(uploads).toBe(0);
  const saved = page.waitForEvent("download", { timeout: 15000 });
  await dialog.getByRole("button", { name: "Упростить и скачать STL" }).click();
  const copy = await saved;
  expect(copy.suggestedFilename()).toBe("detail-simplified.stl");
  const local = await readFile(await copy.path());
  expect(uploads).toBe(0);
  await input.setInputFiles(file);
  const uploaded = page.waitForRequest("**/api/v1/models", { timeout: 15000 });
  await dialog.getByRole("button", { name: "Упростить и загрузить" }).click();
  const bytes = (await uploaded).postDataBuffer()!;
  expect(local.equals(bytes)).toBe(true);
  expect(bytes.length).toBeLessThanOrEqual(25000084);
  expect(bytes.readUInt32LE(80) * 50 + 84).toBe(bytes.length);
});

test("download STL with edited print dimensions", async ({ page }) => {
  const id = crypto.randomUUID();
  await page.route("**/api/v1/catalog", (r) =>
    r.fulfill({ json: { spools: [] } }),
  );
  await page.route("**/api/v1/models/" + id, (r) =>
    r.fulfill({
      json: {
        id,
        versionId: crypto.randomUUID(),
        state: "ready",
        geometry: {
          parts: [
            {
              partId: crypto.randomUUID(),
              start: 0,
              count: 3,
              sizeMm: [10, 10, 10],
            },
          ],
          positionsF32: Buffer.from(
            new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 10]).buffer,
          ).toString("base64"),
        },
      },
    }),
  );
  await page.goto("/models/" + id);
  await page
    .getByRole("button", { name: "Изменить габариты" })
    .click({ timeout: 5000 });
  await page.getByLabel("X, мм").fill("20");
  await page.getByRole("button", { name: "Применить" }).click();
  const head = page.locator(".stage-head");
  const button = head.getByRole("button", {
    name: "Сохранить STL",
    exact: true,
  });
  for (const width of [
    1440, 1131, 1130, 901, 900, 691, 690, 401, 400, 390, 320,
  ]) {
    await page.setViewportSize({ width, height: 900 });
    for (let i = 0; i < 2; i++) {
      await expect(button).toBeVisible({ timeout: 3000 });
      const upload = (await head.locator("#pick").boundingBox())!;
      const save = (await button.boundingBox())!;
      expect(save.y).toBeCloseTo(upload.y);
      expect(save.x).toBeGreaterThan(upload.x + upload.width);
      expect(
        await head.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      expect(
        await head.locator(".file strong").evaluate((el) => el.clientWidth),
      ).toBeGreaterThan(30);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page
        .getByRole("button", { name: /Светлая тема|Тёмная тема/ })
        .click();
    }
  }
  const saved = page.waitForEvent("download", { timeout: 5000 });
  await button.click();
  const bytes = await readFile(await (await saved).path());
  expect(bytes.length).toBe(134);
  expect(bytes.readFloatLE(108) - bytes.readFloatLE(96)).toBe(20);
});
