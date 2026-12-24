"use client";
import { useState } from "react";
import { post } from "@/shared/api";
import { short, status, date, type Order } from "@/shared/core";
import { Action, Field, check, reason, val, go } from "@/shared/ui";
export type Task = { o: Order; refresh: () => void };
export function Jobs({ o }: { o: Order }) {
  return (
    <>
      <h3>Задания · {o.jobs?.length || 0}</h3>
      {o.jobs?.map((j) => (
        <a key={j.id} href={"/operator/orders/" + o.id + "/jobs/" + j.id}>
          Стол {short(j.id)} · {status(j.state)} ·{" "}
          {j.parts?.map((p) => "годно " + (p.good || 0) + " из " + p.quantity)}
        </a>
      ))}
    </>
  );
}
export function Production({
  o,
  refresh,
  job,
  printer,
}: { job: string; printer?: string } & Task) {
  const j = o.jobs?.find((x) => x.id === job),
    p = j?.parts?.[0];
  const [failed, set] = useState(false);
  if (!j || !p) return <p>Задание недоступно</p>;
  const left = p.quantity - (p.good || 0),
    active =
      o.paymentState === "succeeded" &&
      ["queued", "in_production"].includes(o.state);
  return (
    <>
      <div>
        <h2>
          {printer ||
            (j.printerId
              ? "Принтер " + short(j.printerId)
              : "Принтер не назначен")}
        </h2>
        <p className="muted">
          Стол {short(j.id)} ·{" "}
          {j.state === "failed" ? "Допечатка" : status(j.state)}
        </p>
      </div>
      <dl className="bed-progress">
        {[
          ["План", p.quantity],
          ["Годно", p.good || 0],
          ["Осталось", left],
        ].map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      {active && j.state === "queued" && (
        <small>
          Перед назначением проверьте совместимость принтера, профиля и
          материала.
        </small>
      )}
      {active && ["assigned", "failed"].includes(j.state) && (
        <small>
          Проверьте цвета и катушки в слайсере. Запустите печать в программе
          принтера, затем зафиксируйте запуск здесь.
        </small>
      )}
      {active && j.state === "printing" && (
        <small>
          После печати укажите результат для {left} шт. Годные детали и брак
          должны в сумме дать это количество.
        </small>
      )}
      {active && j.state === "queued" && (
        <Action
          refresh={refresh}
          label="Назначить стол"
          submit={async () => {
            const out = await post("/operator/jobs", {
              orderId: o.id,
              printerId: j.printerId!,
              parts: [{ partId: p.partId, quantity: p.quantity }],
            });
            if (out.id !== job)
              go("/operator/orders/" + o.id + "/jobs/" + out.id);
          }}
        >
          Сервер назначит первый подходящий стол на этой машине.
          {check("Совместимость проверена")}
        </Action>
      )}
      {active && ["assigned", "failed"].includes(j.state) && (
        <Action
          refresh={refresh}
          label="Зафиксировать запуск"
          submit={() =>
            post(
              "/operator/jobs/{id}/attempts",
              { state: "running", parts: [] },
              job,
            )
          }
        >
          {check("Подтверждаю запуск на " + left + " шт.")}
        </Action>
      )}
      {active && j.state === "printing" && (
        <Action
          refresh={refresh}
          label="Завершить попытку"
          submit={(f) => {
            const good = +val(f, "good"),
              defective = +val(f, "defective");
            if (good + defective !== left || (failed && good))
              throw Error(
                "Сумма должна равняться остатку. При полном сбое годных нет.",
              );
            return post(
              "/operator/jobs/{id}/attempts",
              {
                state: failed ? "failed" : "succeeded",
                parts: [{ partId: p.partId, good, defective }],
                reason: val(f, "reason"),
              },
              job,
            );
          }}
        >
          <Field name="good" label="Годные" type="number" min={0} max={left} />
          <Field
            name="defective"
            label="Брак"
            type="number"
            min={0}
            max={left}
          />
          <label>
            <input type="checkbox" onChange={(e) => set(e.target.checked)} />
            Полный сбой
          </label>
          <Field name="reason" label="Причина" optional={!failed} />
        </Action>
      )}
      {!!j.attempts?.length && <h3>Попытки</h3>}
      {j.attempts?.map((x, i) => (
        <p key={i}>
          {date(x.at!)} · {status(x.state!)} · годные {x.good}, брак{" "}
          {x.defective} {x.reason}
        </p>
      ))}
    </>
  );
}
export function Quality({ o, refresh }: Task) {
  const complete = o.jobs?.every((j) =>
    j.parts?.every((p) => p.good === p.quantity),
  );
  return (
    <>
      <Jobs o={o} />
      {o.state === "quality_control" && complete ? (
        <>
          <Action
            label="Подтвердить качество"
            refresh={refresh}
            submit={(f) =>
              post(
                "/operator/orders/{id}/quality",
                {
                  approved: true,
                  dimensionsOK: true,
                  colorsOK: true,
                  packed: true,
                  reason: val(f, "reason"),
                },
                o.id,
              )
            }
          >
            {[
              "Размеры верны",
              "Цвета совпадают",
              "Упаковано",
              "Вся партия принята",
            ].map((s) => (
              <div key={s}>{check(s)}</div>
            ))}
            {reason}
          </Action>
          <Action
            label="Оставить на контроле"
            danger="Заказ останется на контроле до разбора. Допечатка не создаётся."
            refresh={refresh}
            submit={(f) =>
              post(
                "/operator/orders/{id}/quality",
                {
                  approved: false,
                  dimensionsOK: false,
                  colorsOK: false,
                  packed: false,
                  reason: val(f, "reason"),
                },
                o.id,
              )
            }
          >
            {reason}
          </Action>
        </>
      ) : (
        <p>Проверка доступна при полной партии на этапе контроля.</p>
      )}
    </>
  );
}
