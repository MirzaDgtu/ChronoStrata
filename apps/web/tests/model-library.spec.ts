import { test, expect } from "@playwright/test";

for (const width of [390, 1440])
  for (const theme of ["dark", "light"]) {
    test("model library " + width + " " + theme, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (t) => localStorage.setItem("chronostrata.theme", t),
        theme,
      );
      const views = await page.evaluate(() =>
        [0, 1, 2].map((i) => {
          const c = document.createElement("canvas");
          c.width = c.height = 256;
          const ctx = c.getContext("2d")!;
          ctx.strokeStyle = "#fff";
          for (let j = 0; j < 16; j++) {
            ctx.beginPath();
            ctx.ellipse(
              128,
              128 + j * 2 - 15,
              94,
              80 - 28 * i,
              0,
              0,
              2 * Math.PI,
            );
            ctx.stroke();
          }
          return c.toDataURL().split(",")[1];
        }),
      );
      const current = {
        id: "new",
        version: 2,
        state: "ready",
        createdAt: "2026-08-20T08:11:00Z",
        sizeBytes: 524288,
        fileName: "Втулка.stl",
        parts: [{ sizeMm: [32, 32, 18] }],
        views,
      };
      const older = {
        ...current,
        version: 1,
        id: "old",
        fileName: "Образец.stl",
      };
      await page.route("**/api/v1/models", (r) =>
        r.fulfill({
          json: {
            models: [
              { id: "001", versions: [current, older] },
              {
                id: "002",
                versions: [
                  {
                    ...current,
                    fileName: "Набор колец.3mf",
                    parts: [...current.parts, ...current.parts],
                  },
                ],
              },
              {
                id: "003",
                versions: [
                  {
                    ...older,
                    fileName: "",
                    state: "rejected",
                    views: [],
                    parts: [],
                  },
                ],
              },
            ],
          },
        }),
      );
      await page.goto("/models");
      const first = page.locator("article").first();
      await expect(first.getByText("Втулка.stl")).toBeVisible();
      await expect(first.getByText("32 × 32 × 18 мм")).toBeVisible();
      await expect(first.locator("img")).toHaveAttribute(
        "src",
        "data:image/png;base64," + views[1],
      );
      await first.getByText("Сверху").click();
      await expect(first.locator("img")).toHaveAttribute(
        "src",
        "data:image/png;base64," + views[0],
      );
      await expect(page.getByText("Нет превью")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath("library.png"),
        fullPage: true,
      });
      await first.locator("select").selectOption("old");
      await expect(first.getByText("Образец.stl")).toBeVisible();
      await expect(first.getByText("Открыть текущую версию")).toHaveAttribute(
        "href",
        "/models/001",
      );
      await page.getByRole("searchbox").fill("КОЛЕЦ");
      await expect(page.locator("article")).toHaveCount(1);
      await page.getByRole("searchbox").fill("нет совпадений");
      await page.getByText("Сбросить поиск").click();
      await expect(page.locator("article")).toHaveCount(3);
    });
  }

for (const state of ["ready", "awaiting_confirmation"])
  test(
    "dense library mesh has solid projections: " + state,
    async ({ page }) => {
      const positions: number[] = [];
      // Two triangles per cell on a sloping surface.
      for (let i = 0; i < 100; i++)
        for (let j = 0; j < 100; j++) {
          for (const [x, y] of [
            [i, j],
            [i + 1, j],
            [i, j + 1],
            [i + 1, j],
            [i + 1, j + 1],
            [i, j + 1],
          ])
            positions.push(x, y, x * 0.4 + y * 0.6);
        }
      const views = Array(3).fill(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      );
      const v = {
        id: "current",
        state,
        version: 2,
        views,
        createdAt: "2026-06-20",
        sizeBytes: 1000000,
        colors: ["Оранжевый"],
      };
      await page.route("**/api/v1/models", (r) =>
        r.fulfill({
          json: {
            models: [
              { id: "mesh", versions: [v, { ...v, id: "old", version: 1 }] },
            ],
          },
        }),
      );
      let reads = 0;
      await page.route("**/api/v1/models/mesh", (r) => {
        reads++;
        return r.fulfill({
          json: {
            id: "mesh",
            versionId: v.id,
            state,
            printColors: {
              parts: [{ partId: "a", spoolId: "red" }],
              colors: v.colors,
            },
            geometry: {
              ...(state === "ready"
                ? { positions }
                : {
                    positionsF32: Buffer.from(
                      new Float32Array(positions).buffer,
                    ).toString("base64"),
                  }),
              parts: [
                {
                  partId: "a",
                  start: 0,
                  count: positions.length / 3,
                  sizeMm: [100, 100, 100],
                },
              ],
            },
          },
        });
      });
      await page.goto("/models");
      const preview = page.locator(".library-view img.solid");
      await expect(preview).toBeVisible({ timeout: 7000 });
      await expect(page.getByRole("button", { name: "3D" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      if (state === "awaiting_confirmation")
        await expect(page.getByText("Проверьте размеры")).toBeVisible();
      for (const label of ["Сверху", "Спереди", "Сбоку"]) {
        await page.getByRole("button", { name: label }).click();
        await expect(preview).toHaveAttribute("alt", new RegExp(label));
        expect(
          await preview.evaluate(async (img: HTMLImageElement) => {
            await img.decode();
            const c = document.createElement("canvas");
            c.width = c.height = 64;
            const ctx = c.getContext("2d")!;
            ctx.drawImage(img, 0, 0, 64, 64);
            const data = ctx.getImageData(0, 0, 64, 64).data;
            let pixels = 0;
            for (let i = 0; i < data.length; i += 4)
              if (data[i + 3] === 255 && data[i] > data[i + 1] * 1.4) pixels++;
            return pixels;
          }),
        ).toBeGreaterThan(500);
      }
      expect(reads).toBe(1);
      await page.locator("article select").selectOption("old");
      await expect(preview).toHaveCount(0);
    },
  );
