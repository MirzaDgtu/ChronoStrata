"use client";
import { Verification } from "./security";
import { useCustomerEmail } from "@/shared/account-nav";
import { useState } from "react";
import { get, post } from "@/shared/api";
import {
  date,
  fullNamePattern,
  money,
  short,
  status,
  weight,
  type Offer,
} from "@/shared/core";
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
import {
  DetailTitle,
  PrintScene,
  PrintDetails,
  QuoteDetails,
} from "./customer-details";
import { Batch, batchParts } from "./batch";
import { Plus } from "lucide-react";

import { PostalInput } from "./postal-input";
import { postalError } from "@/shared/postal";
export function Summary({ q }: { q: Offer }) {
  const parts = batchParts(q);
  return (
    <section className="panel batch-panel">
      <div className="panel-title">
        <h2>Состав партии</h2>
        <small>Всего {parts.reduce((sum, p) => sum + p.quantity, 0)} шт.</small>
      </div>
      {q.geometry ? (
        <PrintScene q={q} />
      ) : (
        <small>Просмотр модели недоступен</small>
      )}
      <Batch parts={parts} notes={q.request.requirements} />
      <details>
        <summary>
          Данные заявки и идентификаторы
          <Plus size={18} />
        </summary>
        <p>{q.request.email}</p>
        <p>Версия модели · {q.modelVersionId}</p>
        {q.request.parts.map((p, i) => (
          <p key={p.partId}>
            Часть {i + 1} · {p.partId}
            <br />
            Катушки · {[p.spoolId, ...(p.paint?.spools ?? [])].join(", ")}
          </p>
        ))}
        {q.request.parts.some((p) => p.paint) && (
          <small>Расход по цветам ориентировочный, без продувки.</small>
        )}
      </details>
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
  if (!staff && !checkout)
    return (
      <>
        <DetailTitle>{"Расчёт " + short(id)}</DetailTitle>
        {info}
        {q && <QuoteDetails q={q} />}
      </>
    );
  const link = (staff ? "/operator" : "") + "/orders/";
  return (
    <>
      <Title back={staff ? "/operator/quotes" : "/quotes/" + id}>
        {(staff ? "Проверка " : "Доставка ") + short(id)}
      </Title>
      {info}
      {q && (
        <div className="workspace">
          {staff ? <Summary q={q} /> : <PrintDetails q={q} />}
          <section className={staff ? "panel review-panel" : "panel"}>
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
            {!staff && q.state === "pending_operator" && (
              <p>
                Мастерская проверит раскладку и подтвердит цену. Уведомления
                остаются в локальной почте.
              </p>
            )}
            {staff ? (
              <div className="review-price">
                <Price q={q} />
              </div>
            ) : (
              <Price q={q} />
            )}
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
  const email = useCustomerEmail();
  const [confirmed, setConfirmed] = useState<boolean>();
  const answer = (key: string) =>
    q.request.requirements
      ?.split("\n")
      .find((line) => line.startsWith(key + ": "))
      ?.slice(key.length + 2) ?? "";
  const legacy = answer("Направление");
  const city = answer("Город") || (/^\d{6}$/.test(legacy) ? "" : legacy);
  const code = answer("Индекс") || (/^\d{6}$/.test(legacy) ? legacy : "");
  const [postal, setPostal] = useState(code),
    [street, setStreet] = useState(answer("Улица")),
    [house, setHouse] = useState(answer("Дом")),
    [flat, setFlat] = useState(answer("Квартира")),
    [town, setTown] = useState(city),
    [person, who] = useState(answer("ФИО")),
    [ok, agree] = useState(false);
  const address = [
    postal,
    answer("Страна") || "Россия",
    town.trim(),
    street.trim(),
    house.trim() && "д. " + house.trim(),
    flat.trim() && "кв. / офис " + flat.trim(),
  ]
    .filter(Boolean)
    .join(", ");
  if (email && confirmed !== true)
    return <Verification onVerified={() => setConfirmed(true)} />;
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
        if (postalError(postal)) throw Error(postalError(postal));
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
          deliveryAddress: address,
        });
        go("/orders/" + order.id + "/payment");
      }}
    >
      <p>
        {q.reservationId ? "Есть резерв" : "Потребуется резерв до 15 минут"}.
        Для смены направления нужен пересчёт.
      </p>
      <label>
        ФИО получателя
        <input
          name="recipient"
          required
          pattern={fullNamePattern}
          title="Укажите фамилию, имя и отчество, если есть"
          value={person}
          onChange={(e) => {
            who(e.target.value);
            agree(false);
          }}
        />
      </label>
      <label>
        Страна
        <input value="Россия" readOnly />
      </label>
      <label>
        Город или населённый пункт
        <input
          name="city"
          autoComplete="address-level2"
          value={town}
          required
          readOnly={!!city}
          pattern=".*\S.*"
          onChange={(e) => {
            setTown(e.target.value);
            agree(false);
          }}
        />
      </label>
      {code && !postalError(code) ? (
        <label>
          Почтовый индекс
          <input name="Индекс" value={postal} readOnly />
        </label>
      ) : (
        <PostalInput
          initial={postal}
          onChange={(v) => {
            setPostal(v);
            agree(false);
          }}
        />
      )}
      <label>
        Улица
        <input
          name="street"
          placeholder="Например, ул. Садовая"
          autoComplete="address-line1"
          required
          pattern=".*\S.*"
          value={street}
          onChange={(e) => {
            setStreet(e.target.value);
            agree(false);
          }}
        />
      </label>
      <div className="quote-fields">
        <label>
          Дом и корпус
          <input
            name="house"
            placeholder="12, корп. 2"
            required
            pattern=".*\S.*"
            value={house}
            onChange={(e) => {
              setHouse(e.target.value);
              agree(false);
            }}
          />
        </label>
        <label>
          Квартира или офис <small>если есть</small>
          <input
            name="flat"
            placeholder="15"
            value={flat}
            onChange={(e) => {
              setFlat(e.target.value);
              agree(false);
            }}
          />
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          checked={ok}
          required
          onChange={(e) => agree(e.target.checked)}
        />
        Согласен с составом, ценой, сроками и доставкой · {person}, {address}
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
      <details>
        <summary>
          Раскладка и материалы · столов {p.beds.length}
          <Plus size={18} />
        </summary>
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
      </details>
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
        <details>
          <summary>
            Запросить исправление
            <Plus size={18} />
          </summary>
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
            {reason}
          </Action>
        </details>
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
