import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";

for (const [width, theme] of [
  [320, "dark"],
  [390, "dark"],
  [390, "light"],
  [1440, "light"],
  [1440, "dark"],
] as const) {
  test("saved color and 3MF " + width + " " + theme, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(
      (t) => localStorage.setItem("chronostrata.theme", t),
      theme,
    );
    const id = crypto.randomUUID(),
      versionId = crypto.randomUUID(),
      partId = crypto.randomUUID();
    const spools = ["Оранжевый", "Синий", "Красный"].map((color) => ({
      id: crypto.randomUUID(),
      color,
      material: "PLA",
    }));
    let saved:
      | {
          parts: {
            partId: string;
            spoolId: string;
            paint?: { spools: string[]; faces: string };
          }[];
        }
      | undefined;
    await page.route("**/api/v1/catalog", (r) =>
      r.fulfill({ json: { spools } }),
    );
    await page.route("**/api/v1/models/" + id, (r) =>
      r.fulfill({
        json: {
          id,
          versionId,
          state: "ready",
          printColors: saved && { ...saved, colors: ["Синий", "Красный"] },
          geometry: {
            parts: [{ partId, start: 0, count: 6, sizeMm: [10, 10, 10] }],
            positions: [
              0, 0, 0, 10, 0, 0, 0, 10, 10, 0, 0, 0, 0, 10, 10, 0, 0, 10,
            ],
          },
        },
      }),
    );
    await page.route(
      "**/api/v1/model-versions/" + versionId + "/colors",
      (r) => {
        saved = r.request().postDataJSON();
        return r.fulfill({ status: 204 });
      },
    );
    await page.goto("/models/" + id);
    await page.getByRole("radio", { name: "Синий" }).check();
    await expect(page.getByText("Цвета сохранены в модели")).toBeVisible();
    expect(saved?.parts[0].spoolId).toBe(spools[1].id);
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page.getByRole("radio", { name: "Синий" })).toBeChecked();
    await expect(
      page.getByRole("button", { name: "Результат печати" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .locator(".color-preview")
      .screenshot({ path: test.info().outputPath("colors.png") });
    saved!.parts[0].paint = { spools: [spools[2].id], faces: "AAE=" };
    await page.reload();
    await page.route("**/api/v1/catalog", (r) =>
      r.fulfill({ json: { spools: [] } }),
    );
    await page.reload();
    await expect(
      page.getByText(/Для заказа выберите доступные катушки/),
    ).toBeVisible();
    const save = page.getByRole("button", { name: "Сохранить STL" });
    const dialog = page.getByRole("dialog", { name: "Сохранить модель" });
    await save.click();
    await expect(dialog).toBeVisible();
    await dialog.screenshot({ path: test.info().outputPath("save.png") });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await save.click();
    const stl = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "STL без цвета" }).click();
    expect((await stl).suggestedFilename()).toMatch(/\.stl$/i);
    await expect(dialog).toBeHidden();
    await save.click();
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "3MF с цветом печати" }).click();
    await expect(dialog).toBeHidden();
    const file = await download;
    await file.saveAs(test.info().outputPath("painted.3mf"));
    const xml = strFromU8(
      unzipSync(await readFile(await file.path()))["3D/3dmodel.model"],
    );
    expect(xml).toContain('displaycolor="#3365ce"');
    expect(xml).toContain('displaycolor="#d74546"');
    expect(xml).toContain('pid="1" p1="1"');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}
