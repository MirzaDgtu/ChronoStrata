"use client";
import { get, post, guest } from "@/shared/api";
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
export function tint(s: string) {
  const i = labels.findIndex((x) => x.toLowerCase() === s.toLowerCase());
  return palette[i] || (/^(#[a-f\d]{6}|[a-z]+)$/i.test(s) ? s : "#aaa");
}
export function Help({
  url,
  spools,
  choose,
}: {
  url: string;
  spools: Spool[];
  choose?: (s: Spool) => void;
}) {
  return url === "/materials" ? (
    <>
      <p>
        Оттенок на экране может отличаться. Для одной партии выберите один
        материал. Возможность многоцветной печати проверит мастерская.
      </p>
      {!spools.length && <p>Нет доступных катушек. Обновите каталог позже.</p>}
      {Array.from(new Set(spools.map((s) => s.material))).map((m) => (
        <section key={m}>
          <h3>{m}</h3>
          {spools
            .filter((s) => s.material === m)
            .map((s) => (
              <div key={s.id} className="line notice">
                <span
                  className="swatch"
                  style={{ background: tint(s.color) }}
                />
                {s.color} · {s.id.slice(0, 8)}
                {choose && (
                  <button className="outlined" onClick={() => choose(s)}>
                    Выбрать
                  </button>
                )}
              </div>
            ))}
        </section>
      ))}
    </>
  ) : (
    <>
      <ol>
        <li>
          Загрузите STL в миллиметрах или 3MF с отдельными сетками и
          применёнными преобразованиями. Проверьте размеры.
        </li>
        <li>
          Выберите катушки и количество. Мастерская проверит модель, цену и срок
          передачи.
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
