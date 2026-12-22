"use client";
import { useState } from "react";
import { get, guest } from "@/shared/api";
import { Title, useRead } from "@/shared/ui";
import { support, type S } from "@/shared/core";
export type Spool = S["AvailableSpool"];
export const palette = [
  "#fafafa",
  "#343538",
  "#a8aaaf",
  "#ff621e",
  "#3365ce",
  "#37936a",
  "#d74546",
];
export const labels = [
  "Белый",
  "Чёрный",
  "Серый",
  "Оранжевый",
  "Синий",
  "Зелёный",
  "Красный",
];
function colorKey(s: string) {
  const name = s.trim().toLowerCase().replaceAll("ё", "е");
  const i = labels.findIndex(
    (x) => x.toLowerCase().replaceAll("ё", "е") === name,
  );
  return palette[i] || name;
}
export function colorsFor(spools: Spool[], material: string, selected?: Spool) {
  const unique = new Map<string, Spool>();
  for (const spool of spools) {
    if (spool.material !== material) continue;
    const key = colorKey(spool.color);
    if (!unique.has(key) || spool.id === selected?.id) unique.set(key, spool);
  }
  return [...unique.values()];
}
export function tint(color: string) {
  const s = colorKey(color);
  return /^(#[a-f\d]{6}|[a-z]+)$/i.test(s) ? s : "#aaa";
}
export function Help({
  url,
  spools,
  choose,
  selected,
}: {
  url: string;
  spools: Spool[];
  selected?: Spool;
  choose?: (s: Spool) => void;
}) {
  const types = [...new Set(spools.map((s) => s.material))].sort();
  const [type, setType] = useState(selected?.material || "");
  const material = types.includes(type) ? type : types[0];
  return url === "/materials" ? (
    <>
      {!spools.length ? (
        <p>Нет доступных катушек. Обновите каталог позже.</p>
      ) : (
        <div className="stack plastic-picker">
          <label>
            Тип пластика
            <select value={material} onChange={(e) => setType(e.target.value)}>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <div>
            <h3>Цвет</h3>
            <div className="plastic-colors">
              {colorsFor(spools, material, selected).map((s) => {
                const content = (
                  <>
                    <span
                      className="swatch"
                      style={{ background: tint(s.color) }}
                    />
                    {s.color}
                  </>
                );
                return choose ? (
                  <button
                    key={s.id}
                    className="outlined"
                    aria-pressed={s.id === selected?.id}
                    onClick={() => choose(s)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="line" key={s.id}>
                    {content}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <p>
        Для всей партии используется один тип пластика. Оттенок на экране может
        отличаться. Возможность многоцветной печати проверит мастерская.
      </p>
    </>
  ) : (
    <>
      <ol>
        <li>
          Используйте шестерню из примера или загрузите STL в миллиметрах либо
          3MF с отдельными сетками и применёнными преобразованиями. Нажмите на
          размеры под моделью, чтобы изменить габариты печати.
        </li>
        <li>
          Выберите пластик, цвет, толщину слоя и количество. Отметьте «Размеры
          верны» и нажмите «Запросить расчёт». Мастерская проверит модель, цену
          и срок передачи.
        </li>
        <li>
          Подтвердите доставку и итог. Тестовая оплата без списания. После
          печати и контроля появится трек.
        </li>
      </ol>
      <h3>Как изменить файл?</h3>
      <p>
        Замените модель и согласуйте размеры заново. Оформленный заказ сохраняет
        свою версию.
      </p>
      <h3>Как отменить заказ или сообщить о дефекте?</h3>
      <p>
        До печати проверьте доступность отмены в заказе. При дефекте сообщите
        номер и приложите фото. {support}
      </p>
      <h3>Кто видит файл?</h3>
      <p>
        Доступ есть у владельца и мастерской. Сохраните приватную одноразовую
        ссылку в «Моих заявках» для другого устройства. Здесь же появится трек.
      </p>
    </>
  );
}
export function InfoPage({ url }: { url: string }) {
  const c = useRead(async () => {
    if (url !== "/materials") return [];
    await guest();
    return (await get("/catalog")).spools;
  });
  return (
    <>
      <Title back="/">
        {url === "/materials" ? "Материалы" : "Как это работает"}
      </Title>
      <section className="panel">
        {c.info}
        <Help url={url} spools={c.data || []} />
        <a href="/">Загрузить модель</a>
      </section>
    </>
  );
}
