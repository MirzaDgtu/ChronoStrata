import { expect, test, type Page } from "@playwright/test";

async function openProject(page: Page, warning: string) {
  const id = crypto.randomUUID();
  const geometry = {
    warnings: [warning],
    parts: [
      { partId: crypto.randomUUID(), start: 0, count: 3, sizeMm: [10, 10, 4] },
      { partId: crypto.randomUUID(), start: 3, count: 3, sizeMm: [12, 10, 4] },
    ],
    positionsF32: Buffer.from(
      new Float32Array([
        0, 0, 0, 10, 0, 0, 0, 10, 4, 25, 0, 0, 37, 0, 0, 25, 10, 4,
      ]).buffer,
    ).toString("base64"),
  };
  await page.route("**/api/v1/catalog", (r) =>
    r.fulfill({ json: { spools: [] } }),
  );
  await page.route("**/api/v1/models/" + id, (r) =>
    r.fulfill({
      json: {
        id,
        versionId: crypto.randomUUID(),
        fileName: "Раскладка с несколькими экземплярами.3mf",
        state: "awaiting_confirmation",
        geometry,
      },
    }),
  );
  await page.goto("/models/" + id);
}

for (const width of [390, 1440])
  for (const theme of ["dark", "light"]) {
    test("3MF layout preview " + width + " " + theme, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (t) => localStorage.setItem("chronostrata.theme", t),
        theme,
      );
      await openProject(page, "3mf_preview_only");
      await expect(
        page.getByRole("heading", { name: "Только просмотр" }),
      ).toBeVisible();
      await expect(page.locator("canvas[data-ready=true]")).toBeVisible();
      await expect(page.getByText("Модель 1 из 2")).toBeVisible();
      await expect(page.getByText("10 × 10 × 4 мм")).toBeVisible();
      await page
        .getByRole("combobox", { name: "Модель на столе" })
        .selectOption("1");
      await expect(page.getByText("12 × 10 × 4 мм")).toBeVisible();
      await page.getByRole("button", { name: "Повернуть" }).click();
      await page.getByRole("button", { name: "Увеличить" }).click();
      await expect(page.getByText("1.2×")).toBeVisible();
      await page.getByRole("button", { name: "Вид сверху" }).click();
      await expect(page.getByText("1.2×")).toBeHidden();
      await expect(page.locator("#pick")).toBeEnabled();
      await expect(
        page.locator("#request, #confirm, .paint-panel"),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Сохранить STL" }),
      ).toHaveCount(0);
      await expect(page.getByText(/Единицы STL/)).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    });
  }

test("3MF with unsupported slicer paint keeps the full geometry workflow", async ({
  page,
}) => {
  await openProject(page, "3mf_paint_ignored");
  await expect(
    page.getByText(/Раскраска слайсера не перенесена/),
  ).toBeVisible();
  await expect(page.locator("#confirm")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Сохранить STL" }),
  ).toBeVisible();
  await expect(page.getByText(/Единицы STL/)).toHaveCount(0);
});

test("model library identifies a preview-only 3MF", async ({ page }) => {
  const version = {
    id: crypto.randomUUID(),
    version: 1,
    fileName: "Раскладка.3mf",
    state: "awaiting_confirmation",
    sizeBytes: 1024,
    createdAt: "2026-08-20T08:11:00Z",
    warnings: ["3mf_paint_ignored", "3mf_preview_only"],
  };
  await page.route("**/api/v1/models", (r) =>
    r.fulfill({
      json: { models: [{ id: crypto.randomUUID(), versions: [version] }] },
    }),
  );
  await page.goto("/models");
  const card = page.locator("article");
  await expect(card.getByText("Только просмотр")).toBeVisible();
  await expect(card.getByText("Проверьте размеры")).toHaveCount(0);
  await expect(
    card.getByRole("link", { name: "Открыть модель" }),
  ).toBeVisible();
});
