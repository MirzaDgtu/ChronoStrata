"use client";
import { useState } from "react";
import { get, post } from "@/shared/api";
import { date, money, short, status, weight, type Offer } from "@/shared/core";
import {
  Title,
  Action,
  Field,
  check,
  reason,
  val,
  go,
  useRead,
} from "@/shared/ui";
import { Access } from "./access";
import { Scene } from "./model";
import { tint } from "./help";
export function Summary({ q }: { q: Offer }) {
  const color = (id: string) => q.plan.colors?.[id] || "Цвет не сохранён";
  return (
    <section className="panel">
      <h2>Состав партии</h2>
      <small>Версия {q.modelVersionId}</small>
      <Scene
        geometry={q.geometry}
        colors={
          q.geometry?.parts?.map((p) =>
            tint(
              color(
                q.request.parts.find((x) => x.partId === p.partId)?.spoolId ||
                  "",
              ).split(" · ")[1] || "серый",
            ),
          ) || []
        }
      />
      {q.request.parts.map((p, i) => (
        <p key={p.partId}>
          Часть {i + 1} ·{" "}
          {q.geometry?.parts
            ?.find((x) => x.partId === p.partId)
            ?.sizeMm.join(" × ")}{" "}
          мм · {p.quantity} шт. · {color(p.spoolId)}
          <br />
          <small>
            {p.partId} → {p.spoolId}
          </small>
        </p>
      ))}
      <p style={{ whiteSpace: "pre-line" }}>{q.request.requirements}</p>
      <p>{q.request.email}</p>
    </section>
  );
}
function Price({ q }: { q: Offer }) {
  const t = q.total,
    fmt = (n: number) => money(n, t.currency);
  return (
    <>
      <h2>
        {["pending_operator", "draft"].includes(q.state)
          ? "Предварительно"
          : "Итого"}{" "}
        · {fmt(t.grandTotal)}
      </h2>
      <p>
        Печать {fmt(t.partyPrice)} · доставка {fmt(t.delivery)}
      </p>
      <p>
        Передача перевозчику {date(q.plan.shipAt)}
        <br />
        Срок в пути уточняется
      </p>
      <p>Цена до {date(q.expiresAt)}</p>
    </>
  );
}
export function OfferPage({
  id,
  staff = false,
  checkout = false,
}: {
  id: string;
  staff?: boolean;
  checkout?: boolean;
}) {
  const {
    data: q,
    refresh,
    info,
  } = useRead(
    async () => {
      if (staff) return get("/operator/quotes/{id}", id);
      if (!checkout) return get("/quotes/{id}", id);
      return get("/quote-versions/{id}", id);
    },
    (q) => !staff && q.state === "pending_operator",
  );
  const link = (staff ? "/operator" : "") + "/orders/";
  return (
    <>
      <Title
        back={
          staff ? "/operator/quotes" : checkout ? "/quotes/" + id : "/orders"
        }
      >
        {(checkout ? "Доставка " : staff ? "Проверка " : "Расчёт ") + short(id)}
      </Title>
      {info}
      {q && (
        <div className="workspace">
          <Summary q={q} />
          <section className="panel">
            <h2>{status(q.state)}</h2>
            <button className="outlined" onClick={refresh}>
              Обновить
            </button>
            {q.plan.successor && (
              <a
                href={
                  (staff ? "/operator" : "") + "/quotes/" + q.plan.successor
                }
              >
                Открыть новые условия
              </a>
            )}
            {q.plan.rejection && <p>Причина отказа · {q.plan.rejection}</p>}
            {q.state === "pending_operator" && (
              <p>
                Мастерская проверит раскладку и подтвердит цену. Уведомления
                остаются в локальной почте.
              </p>
            )}
            <Price q={q} />
            {q.plan.previousTotal && (
              <details
                open={q.plan.previousTotal.grandTotal !== q.total.grandTotal}
              >
                <summary>Прежние условия</summary>
                <p>
                  Печать{" "}
                  {money(q.plan.previousTotal.partyPrice, q.total.currency)} ·
                  доставка{" "}
                  {money(q.plan.previousTotal.delivery, q.total.currency)} ·
                  всего{" "}
                  {money(q.plan.previousTotal.grandTotal, q.total.currency)}
                  {q.plan.previousExpiry &&
                    " до " + date(q.plan.previousExpiry)}
                </p>
              </details>
            )}
            {!q.orderId &&
              q.state === "accepted" &&
              Date.parse(q.expiresAt) <= Date.now() && (
                <p>Срок цены истёк. Запросите пересчёт.</p>
              )}
            {q.orderId ? (
              <a className="primary" href={link + q.orderId}>
                Открыть заказ
              </a>
            ) : staff ? (
              <Review q={q} refresh={refresh} />
            ) : (
              <>
                {["offered", "accepted"].includes(q.state) &&
                Date.parse(q.expiresAt) > Date.now() ? (
                  checkout ? (
                    <Checkout
                      key={
                        JSON.stringify(q.total) +
                        q.expiresAt +
                        q.state +
                        q.reservationId
                      }
                      q={q}
                      refresh={refresh}
                    />
                  ) : (
                    <a className="primary" href={"/checkout/" + id}>
                      К доставке
                    </a>
                  )
                ) : null}
                <a href={"/models/" + q.modelId}>
                  Изменить параметры или запросить пересчёт
                </a>
              </>
            )}
            {!staff && <Access />}
          </section>
        </div>
      )}
    </>
  );
}
function Checkout({ q, refresh }: { q: Offer; refresh: () => void }) {
  const [address, set] = useState(""),
    [person, who] = useState(""),
    [ok, agree] = useState(false);
  const destination =
    q.request.requirements
      ?.split("\n")
      .find((x) => x.startsWith("Направление: "))
      ?.slice(13) || "";
  return (
    <Action
      label={
        q.state === "accepted" && !q.reservationId
          ? "Повторно зарезервировать и оформить"
          : "Оформить заказ"
      }
      disabled={!ok}
      refresh={refresh}
      submit={async () => {
        agree(false);
        const fresh = await get("/quote-versions/{id}", q.id);
        if (fresh.orderId) return go("/orders/" + fresh.orderId);
        if (
          fresh.state !== q.state ||
          fresh.reservationId !== q.reservationId ||
          JSON.stringify(fresh.total) !== JSON.stringify(q.total)
        )
          throw Error("Условия изменились. Проверьте сводку заново.");
        if (fresh.state !== "accepted" || !fresh.reservationId)
          await post(
            "/quote-versions/{id}/accept",
            fresh.reservationId ? { reservationId: fresh.reservationId } : {},
            q.id,
          );
        const order = await post("/checkout", {
          quoteVersionId: q.id,
          confirmedTotal: q.total,
          recipient: person.trim(),
          deliveryAddress: [destination, address.trim()]
            .filter(Boolean)
            .join(", "),
        });
        go("/orders/" + order.id + "/payment");
      }}
    >
      <p>
        {q.reservationId ? "Есть резерв" : "Потребуется резерв до 15 минут"}.
        Для смены направления нужен пересчёт.
      </p>
      <label>
        Получатель
        <input
          name="recipient"
          required
          pattern=".*\S.*"
          value={person}
          onChange={(e) => {
            who(e.target.value);
            agree(false);
          }}
        />
      </label>
      <label>
        Адрес в направлении «{destination}»
        <input
          name="deliveryAddress"
          required
          pattern=".*\S.*"
          value={address}
          onChange={(e) => {
            set(e.target.value);
            agree(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={ok}
          required
          onChange={(e) => agree(e.target.checked)}
        />
        Согласен с составом, ценой, сроками и доставкой · {person},{" "}
        {destination} {address}
      </label>
    </Action>
  );
}
function Review({ q, refresh }: { q: Offer; refresh: () => void }) {
  const [party, set] = useState(q.total.partyPrice),
    [delivery, fee] = useState(q.total.delivery);
  const p = q.plan,
    offered = q.state === "offered",
    end = new Date(Date.parse(p.startsAt) + p.seconds * 1000)
      .toISOString()
      .replace(/\.\d+Z$/, p.startsAt.match(/\.\d+Z$/)?.[0] || "Z");
  if (!["pending_operator", "offered"].includes(q.state)) return null;
  return (
    <>
      <h3>Тестовая раскладка · {p.beds.length} столов</h3>
      <p>
        {q.machine?.name} · {q.machine?.size?.join(" × ")} мм ·{" "}
        {q.machine?.profile} · сопло {q.machine?.nozzle} мм
      </p>
      <small>
        Принтер {p.printerId}
        <br />
        Профиль {p.profileId}
        <br />
        Тариф {q.tariffProfileId}
      </small>
      <p>
        {date(p.startsAt)} — {date(end)} · {p.seconds} с (
        {(p.seconds / 3600).toFixed(2)} ч)
      </p>
      {p.beds.map((b, i) => (
        <p key={i}>
          Стол {i + 1} · {b.partId} × {b.quantity}
        </p>
      ))}
      {Object.entries(p.milligrams).map(([id, n]) => (
        <p key={id}>
          Катушка {id} · {weight(n)} · остаток {q.machine?.stock?.[id] ?? "—"}{" "}
          мг до резервов
        </p>
      ))}
      <Action
        label={offered ? "Заменить предложение" : "Выдать предложение"}
        refresh={refresh}
        submit={async (f) => {
          const out = await post(
            offered
              ? "/operator/quotes/{id}/versions"
              : "/operator/quotes/{id}/review",
            {
              tariffProfileId: q.tariffProfileId,
              total: {
                currency: q.total.currency,
                partyPrice: party,
                delivery,
                grandTotal: party + delivery,
              },
              expiresAt: new Date(val(f, "expires")).toISOString(),
              reason: val(f, "reason"),
            },
            q.id,
          );
          if (out.id !== q.id) go("/operator/quotes/" + out.id);
        }}
      >
        <label>
          Партия, ₽
          <input
            type="number"
            step=".01"
            required
            min=".01"
            defaultValue={party / 100}
            onChange={(e) => set(Math.round(+e.target.value * 100))}
          />
        </label>
        <label>
          Доставка, ₽
          <input
            type="number"
            step=".01"
            required
            min="0"
            defaultValue={delivery / 100}
            onChange={(e) => fee(Math.round(+e.target.value * 100))}
          />
        </label>
        <p>Новый итог {money(party + delivery, q.total.currency)}</p>
        <Field
          type="datetime-local"
          name="expires"
          label="Цена до (местное время)"
          value={new Date(
            Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000,
          )
            .toISOString()
            .slice(0, 16)}
        />
        {reason}
        {check("Сверены детали, катушки, остатки, профиль и совместимость AMS")}
      </Action>
      {!offered ? (
        <Action
          label="Отклонить"
          danger={"Отказать по заявке " + q.id + "? Причину увидит клиент."}
          refresh={refresh}
          submit={(f) =>
            post(
              "/operator/quotes/{id}/reject",
              { reason: val(f, "reason") },
              q.id,
            )
          }
        >
          <h3>Запросить исправление</h3>
          {reason}
        </Action>
      ) : q.reservationId ? (
        <Action
          label="Освободить резерв"
          danger={"Освободить материалы и машину по " + q.reservationId + "?"}
          refresh={refresh}
          submit={(f) =>
            post(
              "/operator/reservations/{id}/release",
              { reason: val(f, "reason") },
              q.reservationId,
            )
          }
        >
          {reason}
        </Action>
      ) : (
        <Action
          label="Зарезервировать на 10 минут"
          refresh={refresh}
          submit={() =>
            post("/operator/reservations", {
              quoteVersionId: q.id,
              expiresAt: new Date(
                Math.min(Date.now() + 600000, Date.parse(q.expiresAt)),
              ).toISOString(),
              slots: Object.entries(p.milligrams).map(
                ([spoolId, milligrams]) => ({
                  printerId: p.printerId,
                  spoolId,
                  milligrams,
                  startsAt: p.startsAt,
                  endsAt: end,
                }),
              ),
            })
          }
        />
      )}
    </>
  );
}
