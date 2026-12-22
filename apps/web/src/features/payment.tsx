"use client";
import { useState } from "react";
import { get, post } from "@/shared/api";
import { status, money, type Order, support } from "@/shared/core";
import { Action, Field, reason, val, useRead } from "@/shared/ui";
export function Payment({ o, refresh }: { o: Order; refresh: () => void }) {
  return (
    <>
      <p>Списания нет. После подтверждения вернитесь к заказу.</p>
      {o.paymentState === "pending" &&
      o.state === "awaiting_payment" &&
      /^\/api\/v1\/sandbox\/pay#[a-f\d-]{36}$/i.test(o.paymentUrl || "") ? (
        <a
          className="primary"
          href={o.paymentUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Перейти к тестовой оплате
        </a>
      ) : (
        <p>
          {status(o.paymentState)} · {support}
        </p>
      )}
      <button className="outlined" onClick={refresh}>
        Проверить оплату
      </button>
      <a href={"/orders/" + o.id}>К заказу</a>
    </>
  );
}
export function Payments() {
  const id = new URLSearchParams(location.search).get("order");
  return id ? (
    <Reconcile id={id} />
  ) : (
    <p>Выберите расхождение или откройте платёж из карточки заказа.</p>
  );
}
function Reconcile({ id }: { id: string }) {
  const {
    data: o,
    info,
    refresh,
  } = useRead(() => get("/operator/orders/{id}", id));
  const [checked, set] = useState(false),
    [amount, sum] = useState(0),
    [blocked, block] = useState(false);
  if (!o) return info;
  const left = o.total.grandTotal - (o.refunded || 0),
    fmt = (n: number) => money(n, o.total.currency);
  return (
    <>
      <a href={"/operator/orders/" + id}>
        Заказ {id} · {status(o.state)}
      </a>
      <p>
        Платёж {o.paymentId} · {status(o.paymentState)} ·{" "}
        {fmt(o.total.grandTotal)}. Возвращено {fmt(o.refunded || 0)}. Остаток{" "}
        {fmt(left)}
      </p>
      {(["check", "reserve_again", "refund"] as const).map((action) =>
        action === "check" || (checked && o.state === "manual_review") ? (
          <Action
            key={action}
            refresh={refresh}
            label={
              {
                check: "Сверить платёж",
                reserve_again: "Повторить резерв",
                refund: "Отменить и вернуть",
              }[action]
            }
            danger={
              action === "refund"
                ? "Отменить " + id + " и вернуть " + fmt(left) + "?"
                : undefined
            }
            submit={async (f) => {
              await post(
                "/operator/payments/{id}/reconcile",
                { action, reason: val(f, "reason") },
                o.paymentId,
              );
              set(true);
            }}
          >
            {reason}
          </Action>
        ) : null,
      )}
      {checked &&
        left > 0 &&
        o.paymentState === "succeeded" &&
        ["shipped", "completed"].includes(o.state) && (
          <Action
            label="Вернуть сумму"
            disabled={blocked}
            refresh={refresh}
            danger={"Вернуть " + fmt(amount) + " по " + o.paymentId + "?"}
            submit={async (f) => {
              block(true);
              await post(
                "/operator/payments/{id}/refunds",
                {
                  amount,
                  currency: o.total.currency,
                  reason: val(f, "reason"),
                },
                o.paymentId,
              );
              set(false);
              block(false);
            }}
          >
            <label>
              Сумма, ₽
              <input
                type="number"
                min=".01"
                step=".01"
                required
                max={left / 100}
                onChange={(e) => sum(Math.round(+e.target.value * 100))}
              />
            </label>
            {reason}
          </Action>
        )}
      <p>
        Проверьте фактическую сумму после обновления. При потере ответа не
        повторяйте возврат.
      </p>
    </>
  );
}
