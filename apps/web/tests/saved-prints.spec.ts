import { test, expect } from "@playwright/test";
import type { S } from "../src/shared/core";

for (const theme of ["dark", "light"]) {
  test(
    "print settings, draft, tracking and repeat " + theme,
    async ({ page }) => {
      test.setTimeout(55000);
      await page.addInitScript(
        (t) => localStorage.setItem("chronostrata.theme", t),
        theme,
      );
      const id = crypto.randomUUID(),
        versionId = crypto.randomUUID(),
        partId = crypto.randomUUID(),
        email = "buyer@example.test";
      const spool = {
        material: "PLA",
        color: "Оранжевый",
        id: crypto.randomUUID(),
      };
      const geometry = {
        parts: [{ partId, start: 0, count: 6, sizeMm: [10, 10, 10] }],
        positions: [0, 0, 0, 10, 0, 0, 0, 10, 10, 0, 0, 0, 0, 10, 10, 0, 0, 10],
      };
      const prints = new Map<string, S["SavedPrint"]>();
      const routes: Record<string, unknown> = {
        orders: { email, orders: [], quotes: [], models: [id] },
        "customer/profile": {
          email,
          delivery: {
            email,
            fullName: "Иванов Иван",
            phone: "+7 900 123-45-67",
            postalCode: "101000",
            city: "Москва",
            street: "Садовая",
            house: "12",
          },
        },
        quotes: { id: "new" },
        catalog: { spools: [spool] },
        models: {
          models: [
            {
              id,
              versions: [{ id: versionId, version: 1, fileName: "Корпус.stl" }],
            },
          ],
        },
        ["models/" + id]: { id, versionId, state: "ready", geometry },
        ["orders/" + id]: {
          id,
          state: "completed",
          quoteVersionId: id,
          paymentState: "succeeded",
          history: [],
          carrier: "СДЭК",
          trackingNumber: "12345678",
          total: {
            grandTotal: 1000,
            partyPrice: 900,
            delivery: 100,
            currency: "RUB",
          },
        },
        ["quote-versions/" + id]: {
          id,
          modelId: id,
          geometry,
          modelVersionId: versionId,
          plan: { colors: { [spool.id]: "PLA · Оранжевый" } },
          request: {
            requirements: "Толщина слоя: 0,12 мм",
            parts: [{ partId, quantity: 4, spoolId: spool.id }],
          },
        },
      };
      await page.route("**/api/v1/**", (r) => {
        const path = r.request().url().split("/api/v1/")[1];
        if (path === "customer/prints")
          return r.fulfill({
            json: {
              items: [...prints.values()].map(({ version, layer, parts }) => ({
                version,
                layer,
                spoolId: parts[0].spoolId,
              })),
            },
          });
        if (path.startsWith("customer/prints/")) {
          const key = path.split("/").pop()!;
          if (r.request().method() === "GET")
            return r.fulfill({ json: prints.get(key) });
          if (r.request().method() === "PUT")
            prints.set(key, r.request().postDataJSON());
          else prints.delete(key);
          return r.fulfill({ status: 204 });
        }
        return routes[path]
          ? r.fulfill({ json: routes[path] })
          : r.fulfill({ status: 404 });
      });
      async function layout() {
        for (const width of [1440, 390, 320]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width);
        }
      }
      await page.goto("/models/" + id);
      const layer = page.getByLabel("Толщина слоя");
      await layer.selectOption({ label: "0,16 мм" });
      await page.locator("#copies").fill("3");
      await page.getByText("Избранные параметры").click();
      await page.getByText("Сохранить материал, цвет и слой").click();
      await expect(page.getByText("Применить", { exact: true })).toBeVisible();
      await layer.selectOption({ label: "0,28 мм" });
      await page.getByText("Применить", { exact: true }).click();
      await expect(layer).toHaveValue("0,16 мм");
      await layout();
      await page.getByText("Сохранить черновик", { exact: true }).click();
      await expect.poll(() => prints.get(versionId)?.parts[0].quantity).toBe(3);
      await page.evaluate(() => sessionStorage.clear());
      await page.goto("/account/drafts");
      await expect(page.getByText("Продолжить", { exact: true })).toBeVisible();
      await layout();
      await page.getByText("Продолжить", { exact: true }).click();
      await expect(page.locator("#copies")).toHaveValue("3");
      await expect(layer).toHaveValue("0,16 мм");
      await page.goto("/models/" + id + "/request");
      await page.locator('[name="ФИО"]').fill("Иванов Иван");
      await page.locator('[name="Комментарий"]').fill("Корпус");
      await page.getByText("Сохранить черновик", { exact: true }).click();
      await expect
        .poll(() => prints.get(versionId)?.answers?.["ФИО"])
        .toBe("Иванов Иван");
      await layout();
      await page.goto("/orders/" + id);
      await expect(page.getByText("Отследить посылку")).toHaveAttribute(
        "href",
        /order_id=12345678$/,
      );
      await layout();
      let target = versionId;
      if (theme === "light") {
        const copy = crypto.randomUUID();
        target = crypto.randomUUID();
        routes["models/" + id] = {
          id,
          versionId: crypto.randomUUID(),
          state: "ready",
          geometry,
        };
        routes["model-versions/" + versionId + "/copy"] = {
          id: copy,
          versionId: target,
          state: "ready",
        };
        routes["models/" + copy] = {
          id: copy,
          versionId: target,
          state: "ready",
          geometry,
        };
        page.once("dialog", (dialog) => dialog.accept());
      }
      await page.getByText("Повторить заказ", { exact: true }).click();
      await expect(page.locator("#copies")).toHaveValue("4");
      await expect(layer).toHaveValue("0,12 мм");
      await expect(page.locator("#confirm")).not.toBeChecked();
      await page.locator("#confirm").check({ timeout: 10000 });
      await page.locator("#request").click();
      await page.getByRole("checkbox", { name: /Согласен/ }).check();
      const submitted = page.waitForRequest("**/api/v1/quotes", {
        timeout: 7000,
      });
      await page.getByText("Отправить заявку", { exact: true }).click();
      const body = (await submitted).postDataJSON();
      expect(body.modelVersionId).toBe(target);
      expect(body.parts).toEqual([{ partId, spoolId: spool.id, quantity: 4 }]);
      expect(body.requirements).toContain("Толщина слоя: 0,12 мм");
      expect(body).not.toHaveProperty("total");
    },
  );
}
