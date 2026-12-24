import { expect, test } from "@playwright/test";

test("Администратор добавляет материал и меняет его описание", async ({
  page,
}) => {
  test.setTimeout(30000);
  const id = crypto.randomUUID();
  let materials: Record<string, string>[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/dashboard"))
      return route.fulfill({ json: { role: "administrator" } });
    if (req.method() === "POST" && path.includes("/operator/materials")) {
      expect(path).toBe(
        "/api/v1/operator/materials" + (materials.length ? "/" + id : ""),
      );
      materials = [{ id, ...req.postDataJSON() }];
      return route.fulfill({ json: { id } });
    }
    await route.fulfill({ json: { materials, spools: [] } });
  });
  await page.goto("/operator/settings?tab=materials");
  await page.getByLabel("Название").fill("PA");
  await page.getByLabel("Краткое описание").fill("Нейлон");
  await page.getByLabel("Применение и примеры деталей").fill("Втулки");
  await page.getByLabel("Свойства").fill("Вязкий");
  await page.getByLabel("Преимущества").fill("Износостойкость");
  await page.getByLabel("Ограничения").fill("Впитывает влагу");
  await page.getByRole("button", { name: "Добавить материал" }).click();
  await page.getByLabel("Запись справочника").selectOption({ label: "PA" });
  await expect(page.getByLabel("Свойства")).toHaveValue("Вязкий");
  await page.getByLabel("Применение и примеры деталей").fill("Шестерни");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByText("Сохранено · PA")).toBeVisible();
  for (const tab of ["profiles", "spools"]) {
    await page.goto("/operator/settings?tab=" + tab);
    await page
      .getByRole("combobox", { name: "Материал", exact: true })
      .selectOption("PA");
  }
  await page.goto("/materials");
  await expect(page.getByText("Шестерни")).toBeVisible();
  await expect(page.getByText("Сейчас нет доступных катушек")).toBeVisible();
});

test("Справочник открывается отдельно от выбора пластика и цвета", async ({
  page,
}) => {
  test.setTimeout(45000);
  const spools = ["PLA", "PETG"].map((material) => ({
    material,
    color: "Белый",
    id: crypto.randomUUID(),
  }));
  const materials = [
    {
      id: crypto.randomUUID(),
      name: "PA",
      description: "Нейлон",
      applications: "Втулка",
      properties: "Вязкий",
      advantages: "Износостойкий",
      limitations: "Впитывает влагу",
    },
  ];
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/catalog")
        ? { spools, materials }
        : {},
    }),
  );
  await page.goto("/");
  await expect(page.locator(".material")).toContainText("PLA");
  await page.locator("#copies").fill("3");
  await page.getByRole("link", { name: "Материалы" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Втулка/)).toBeVisible();
  await expect(dialog.getByLabel("Тип пластика")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.locator("#copies")).toHaveValue("3");
  await page.locator(".material").click();
  await dialog.getByLabel("Тип пластика").selectOption("PETG");
  await dialog.getByRole("button", { name: "Белый" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".material")).toContainText("PETG");
  await page.goto("/materials");
  await expect(page.getByText(/PETG, PLA/)).toBeVisible();
  await expect(page.getByText(/Впитывает влагу/)).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
});
