import { test, expect } from "@playwright/test";
import { Mesh, SphereGeometry } from "three";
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
      await page.locator("header .icon").first().click();
      await input.setInputFiles(file);
      await expect(dialog).toBeVisible();
    }
  }
  expect(uploads).toBe(0);
  const uploaded = page.waitForRequest("**/api/v1/models", { timeout: 15000 });
  await dialog.getByRole("button", { name: "Упростить и загрузить" }).click();
  const bytes = (await uploaded).postDataBuffer()!;
  expect(bytes.length).toBeLessThanOrEqual(25000084);
  expect(bytes.readUInt32LE(80) * 50 + 84).toBe(bytes.length);
});
