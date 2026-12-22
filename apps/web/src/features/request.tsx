"use client";
import { useState } from "react";
import { get, post } from "@/shared/api";
import { Title, Field, useRead, useAction, go } from "@/shared/ui";
import { answers, valid } from "@/shared/core";
import { readDraft } from "./config";
const more = {
  "Посадка, резьба": "Сопряжение, размер и допуск",
  "Нагрузка, нагрев, улица": "Крепление, усилие, температура и среда",
  "Внешний вид": "Лицевая сторона, шов, поддержки, обработка",
  "Точный цвет или AMS": "Разметка, катушки и возможность замены",
  "Сборка или исправления": "Крепёж, изменения, стык и согласование превью",
  Серия: "Образец и приёмка",
};
export function Request({ id }: { id: string }) {
  const { data: m, info } = useRead(() => get("/models/{id}", id)),
    a = useAction();
  const [summary, set] = useState(""),
    [selection, choose] = useState<boolean>();
  const draft = readDraft(m?.versionId || ""),
    parts = draft.parts.filter((p) => !draft.excluded.includes(p.partId));
  const key = "answers" + m?.versionId,
    values = m ? JSON.parse(sessionStorage.getItem(key) || "{}") : {};
  const auto = selection ?? values["Материал"] === "Доверяю подбор";
  return (
    <>
      <Title back={"/models/" + id}>Заявка на расчёт</Title>
      {info}
      {m &&
        (m.state !== "ready" || !valid(parts) ? (
          <a href={"/models/" + id}>Выберите части и катушки</a>
        ) : (
          <div className="workspace">
            <form
              className="panel"
              onChange={(e) => {
                set("");
                const form = e.currentTarget;
                // React needs to mount or remove the conditional inputs first.
                queueMicrotask(() =>
                  sessionStorage.setItem(
                    key,
                    JSON.stringify(Object.fromEntries(new FormData(form))),
                  ),
                );
              }}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                a.run(async () => {
                  const requirements = answers(f);
                  if (requirements !== summary) {
                    set(requirements);
                    return;
                  }
                  const q = await post("/quotes", {
                    modelVersionId: m.versionId,
                    parts,
                    email: String(f.get("email")),
                    requirements,
                  });
                  go("/quotes/" + q.id);
                });
              }}
            >
              <div>
                {["Назначение", "Условия", "Направление", "email"].map((k) => (
                  <Field
                    key={k}
                    name={k}
                    value={values[k]}
                    label={k === "Направление" ? "Город или индекс" : k}
                    type={k === "email" ? "email" : "text"}
                  />
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={auto}
                    onChange={(e) => choose(e.target.checked)}
                  />
                  Подобрать материал (катушка предварительная)
                </label>
                {auto ? (
                  <input type="hidden" name="Материал" value="Доверяю подбор" />
                ) : (
                  <Field
                    name="Материал"
                    label="Требования к материалу"
                    value={
                      values["Материал"] === "Доверяю подбор"
                        ? ""
                        : values["Материал"]
                    }
                  />
                )}
                <Field
                  name="Желаемая дата"
                  type="date"
                  optional
                  value={values["Желаемая дата"]}
                />
                <Field
                  name="Комментарий"
                  optional
                  value={values["Комментарий"] ?? draft.comment}
                />
              </div>
              <h3>Дополнительные требования</h3>
              {Object.entries(more).map(([k, label]) => (
                <Extra key={k} k={k} label={label} value={values[label]} />
              ))}
              {summary && (
                <section style={{ whiteSpace: "pre-line" }}>{summary}</section>
              )}
              <button className="primary" disabled={a.busy}>
                {summary ? "Отправить заявку" : "Проверить ответы"}
              </button>
              {a.feedback}
            </form>
            <section className="panel">
              <h2>Партия</h2>
              {parts.map((p) => (
                <p key={p.partId}>
                  {m.geometry?.parts
                    ?.find((x) => x.partId === p.partId)
                    ?.sizeMm.join(" × ")}{" "}
                  мм · {p.quantity} шт. · Катушка {p.spoolId}
                </p>
              ))}
              <a href={"/models/" + id}>Изменить параметры</a>
            </section>
          </div>
        ))}
    </>
  );
}
function Extra({
  k,
  label,
  value,
}: {
  k: string;
  label: string;
  value?: string;
}) {
  const [on, set] = useState(!!value);
  return (
    <div>
      <label>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => set(e.target.checked)}
        />
        {k}
      </label>
      {on && <Field name={label} value={value} />}
    </div>
  );
}
