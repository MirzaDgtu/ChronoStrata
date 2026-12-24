import { useState } from "react";
import { ApiError, get, post } from "@/shared/api";
import { Action, useRead, val } from "@/shared/ui";

export function MaterialSelect() {
  const list = useRead(() => get("/operator/materials"));
  return (
    <>
      {list.info}
      <label>
        Материал
        <select name="material" required defaultValue="">
          <option value="" disabled>
            Выберите материал
          </option>
          {list.data?.materials.map((m) => (
            <option key={m.id} value={m.name}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <a href="?tab=materials">Добавить материал в справочник</a>
    </>
  );
}

const fields = {
  description: "Краткое описание",
  applications: "Применение и примеры деталей",
  properties: "Свойства",
  advantages: "Преимущества",
  limitations: "Ограничения",
} as const;

export function MaterialSettings() {
  const list = useRead(() => get("/operator/materials"));
  const [id, select] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  if (!list.data) return list.info;
  const current = list.data.materials.find((m) => m.id === id);
  return (
    <>
      <h2>Справочник материалов</h2>
      <p>
        После сохранения описание появится на странице «Материалы». Для заказа
        добавьте катушку и профиль печати.
      </p>
      <label>
        Запись справочника
        <select
          value={id}
          disabled={busy}
          onChange={(e) => {
            select(e.target.value);
            setSaved("");
          }}
        >
          <option value="">Новый материал</option>
          {list.data.materials.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <Action
        key={id}
        label={current ? "Сохранить изменения" : "Добавить материал"}
        submit={async (f) => {
          const body = {
            name: val(f, "name"),
            description: val(f, "description"),
            applications: val(f, "applications"),
            properties: val(f, "properties"),
            advantages: val(f, "advantages"),
            limitations: val(f, "limitations"),
          };
          setSaved("");
          setBusy(true);
          try {
            if (current)
              await post("/operator/materials/{id}", body, current.id);
            else await post("/operator/materials", body);
          } catch (error) {
            if (error instanceof ApiError && error.status === 409)
              throw new Error(
                "Материал с таким названием уже есть в справочнике.",
              );
            throw error;
          } finally {
            setBusy(false);
          }
          select("");
          setSaved(body.name);
          list.refresh();
        }}
      >
        <label>
          Название
          <input
            name="name"
            required
            maxLength={80}
            pattern=".*\S.*"
            defaultValue={current?.name}
          />
        </label>
        {current && (
          <p>Новое название также появится в связанных катушках и профилях.</p>
        )}
        {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
          <label key={key}>
            {fields[key]}
            <textarea
              name={key}
              required
              rows={2}
              maxLength={1000}
              defaultValue={current?.[key]}
            />
          </label>
        ))}
      </Action>
      {saved && <p role="status">Сохранено · {saved}</p>}
    </>
  );
}
