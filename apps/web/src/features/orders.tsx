"use client";
import { get, post } from "@/shared/api";
import { status, date, short, money, support } from "@/shared/core";
import { Action, Field, reason, val, Title, useRead } from "@/shared/ui";
import { Summary } from "./offers";
import { Payment } from "./payment";
import { Jobs, Production, Quality } from "./production";
import { Shipping } from "./shipping";
const titles = {
  guest: "Заказ",
  payment: "Оплата",
  staff: "Карточка заказа",
  quality: "Контроль и упаковка",
  shipping: "Отправка",
  job: "Задание",
};
export function Details({
  id,
  mode = "guest",
  job,
}: {
  id: string;
  mode?: keyof typeof titles;
  job?: string;
}) {
  const staff = !["guest", "payment"].includes(mode),
    root = (staff ? "/operator" : "") + "/orders",
    path = root + "/" + id;
  const {
    data: o,
    info,
    refresh,
  } = useRead(
    () => get(staff ? "/operator/orders/{id}" : "/orders/{id}", id),
    (o) =>
      !staff &&
      !["cancelled", "completed", "manual_review"].includes(o.state) &&
      (mode !== "payment" || o.paymentState === "pending"),
  );
  return (
    <>
      <Title back={["staff", "guest"].includes(mode) ? root : path}>
        {titles[mode] + " " + short(id)}
      </Title>
      {info}
      {o && (
        <div className="workspace">
          <section className="panel">
            <h2>{status(o.state)}</h2>
            <p>Передать до {date(o.shipAt)} · Срок в пути уточняется</p>
            <h3>Итого {money(o.total.grandTotal, o.total.currency)}</h3>
            <p>Оплата · {status(o.paymentState)}</p>
            <p>Возвращено {money(o.refunded || 0, o.total.currency)}</p>
            {o.trackingNumber && (
              <p>
                {o.carrier} · {o.trackingNumber}
                <button
                  className="outlined"
                  onClick={() =>
                    navigator.clipboard.writeText(o.trackingNumber!)
                  }
                >
                  Скопировать трек
                </button>
              </p>
            )}
            {mode === "payment" ? (
              <Payment o={o} refresh={refresh} />
            ) : (
              <>
                <button className="outlined" onClick={refresh}>
                  Обновить
                </button>
                {mode === "guest" &&
                  o.paymentState === "pending" &&
                  o.state === "awaiting_payment" && (
                    <a className="primary" href={path + "/payment"}>
                      Оплатить
                    </a>
                  )}
                <p>
                  {o.recipient} · {o.deliveryAddress} · {o.email}
                </p>
                {staff && (
                  <a href={"/operator/payments?order=" + id}>Сверка платежа</a>
                )}
                {mode === "staff" && <Jobs o={o} />}
                {mode === "job" && (
                  <Production
                    key={JSON.stringify(o.jobs)}
                    job={job!}
                    o={o}
                    refresh={refresh}
                  />
                )}
                {mode === "quality" && <Quality o={o} refresh={refresh} />}
                {mode === "shipping" && <Shipping o={o} refresh={refresh} />}
                {staff &&
                  o.state === "quality_control" &&
                  mode !== "quality" && (
                    <a className="primary" href={path + "/quality"}>
                      Контроль и упаковка
                    </a>
                  )}
                {staff &&
                  ["ready_to_ship", "shipped"].includes(o.state) &&
                  mode !== "shipping" && (
                    <a className="primary" href={path + "/shipping"}>
                      Отправка
                    </a>
                  )}
                {mode === "staff" &&
                  ["queued", "in_production", "quality_control"].includes(
                    o.state,
                  ) && (
                    <details>
                      <summary>Перенести срок</summary>
                      <Action
                        label="Сообщить о переносе"
                        refresh={refresh}
                        submit={(f) =>
                          post(
                            "/operator/orders/{id}/delay",
                            {
                              shipAt: new Date(val(f, "shipAt")).toISOString(),
                              contact: val(f, "contact"),
                              reason: val(f, "reason"),
                            },
                            id,
                          )
                        }
                      >
                        <Field
                          name="shipAt"
                          label="Новый срок (местное время)"
                          type="datetime-local"
                        />
                        <Field name="contact" label="Контакт" />
                        {reason}
                      </Action>
                    </details>
                  )}
                <h3>История</h3>
                {o.history.map((x, i) => (
                  <p key={i}>
                    {date(x.at)} · {status(x.state)}
                  </p>
                ))}
                {["awaiting_payment", "queued"].includes(o.state) ? (
                  <details>
                    <summary>Отмена заказа</summary>
                    <Action
                      label="Отменить заказ"
                      danger={
                        "Отменить " +
                        id +
                        " и освободить резерв? При оплате возвращается остаток до " +
                        money(
                          o.total.grandTotal - (o.refunded || 0),
                          o.total.currency,
                        )
                      }
                      refresh={refresh}
                      submit={(f) =>
                        post(
                          staff
                            ? "/operator/orders/{id}/cancel"
                            : "/orders/{id}/cancel",
                          { reason: val(f, "reason") },
                          id,
                        )
                      }
                    >
                      {reason}
                    </Action>
                  </details>
                ) : (
                  <p>Самостоятельная отмена недоступна. {support}</p>
                )}
              </>
            )}
          </section>
          <Composition id={o.quoteVersionId} staff={staff} />
        </div>
      )}
    </>
  );
}
function Composition({ id, staff }: { id: string; staff: boolean }) {
  const { data, info } = useRead(() =>
    get(staff ? "/operator/quotes/{id}" : "/quote-versions/{id}", id),
  );
  return data ? <Summary q={data} /> : info;
}
