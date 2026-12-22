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
export function Production({ o, refresh, job }: { job: string } & Task) {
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
      <h2>
        Стол {short(j.id)} · {status(j.state)}
      </h2>
      <p>
        Принтер {j.printerId} · деталь {p.partId}
      </p>
      <p>
        План {p.quantity} · годно {p.good || 0} · осталось {left}
      </p>
      <a
        download="part.3mf"
        href={
          "/api/v1/operator/orders/" +
          o.id +
          "/model?partId=" +
          p.partId +
          "&format=3mf"
        }
      >
        Скачать 3MF с цветами
      </a>
      <small>
        Перед запуском проверьте раскраску и назначение катушек в слайсере. STL
        содержит только геометрию.
      </small>
      <a
        download="part.stl"
        href={"/api/v1/operator/orders/" + o.id + "/model?partId=" + p.partId}
      >
        Скачать согласованный STL
      </a>
      <p>
        Физический запуск выполняет человек в штатном ПО со своим профилем.
        Здесь регистрируются попытки. Допечатка покрывает только остаток, цена
        клиента не меняется.
      </p>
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
      <h3>Попытки</h3>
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
