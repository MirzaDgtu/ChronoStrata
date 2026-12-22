"use client";
import { useState, type ReactNode } from "react";
import { get } from "@/shared/api";
import {
  status,
  short,
  money,
  date,
  type Offer,
  type Order,
  type S,
} from "@/shared/core";
import { Title, useRead, go } from "@/shared/ui";
import { Access } from "./access";
import { Payments } from "./payment";
async function group<T>(
  ids: string[],
  load: (id: string) => Promise<T>,
  errors: string[],
) {
  const items: T[] = [];
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.allSettled(ids.slice(i, i + 4).map(load));
    batch.forEach((r, j) => {
      if (r.status === "fulfilled") items.push(r.value);
      else errors.push(ids[i + j]);
    });
  }
  return items;
}
const titles = {
  guest: "Мои заявки",
  shift: "Смена",
  orders: "Активные заказы",
  quotes: "Согласования",
  production: "Очередь печати",
  payments: "Платежи и возвраты",
};
function Rows({ labels, rows }: { labels: string[]; rows: ReactNode[][] }) {
  return rows.length ? (
    <table>
      <thead>
        <tr>
          {labels.map((x) => (
            <th key={x}>{x}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td data-title={labels[j]} key={j}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <p>Записей нет</p>
  );
}
export function Registry({ mode = "guest" }: { mode?: keyof typeof titles }) {
  const staff = mode !== "guest",
    root = staff ? "/operator" : "",
    shift = mode === "shift";
  const { data, info, refresh } = useRead(async () => {
    const errors: string[] = [];
    const d = staff ? await get("/operator/dashboard") : undefined,
      g = staff ? undefined : await get("/orders");
    const quotes = await group<Offer>(
      shift || !staff || mode === "quotes" ? d?.reviews || g?.quotes || [] : [],
      (id) => get(staff ? "/operator/quotes/{id}" : "/quotes/{id}", id),
      errors,
    );
    const orders = await group<Order>(
      mode === "quotes" || mode === "payments"
        ? []
        : d?.orders || g?.orders || [],
      (id) => get(staff ? "/operator/orders/{id}" : "/orders/{id}", id),
      errors,
    );
    return {
      d,
      g,
      quotes,
      orders: orders.sort(
        (a, b) => Date.parse(a.shipAt) - Date.parse(b.shipAt),
      ),
      errors,
      at: new Date().toISOString(),
    };
  });
  return (
    <>
      <Title back={staff ? "/operator" : "/"}>{titles[mode]}</Title>
      {info}
      {info && !staff && (
        <p>
          Начните с <a href="/">первой модели</a> или откройте одноразовую
          ссылку из действующей сессии.
        </p>
      )}
      {data && (
        <div className="stack">
          <div className="line">
            <button className="outlined" onClick={refresh}>
              Обновить
            </button>
            <small>{date(data.at)}</small>
          </div>
          {data.errors.map((id) => (
            <p key={id}>Не удалось получить {id}. Обновите список.</p>
          ))}
          {data.d && (shift || mode === "payments") && (
            <section className="panel">
              <h2>Сверка · {data.d.payments.length}</h2>
              {data.d.payments.map((id) => (
                <a
                  key={id}
                  href={
                    "/operator/payments?order=" + data.d!.paymentOrders?.[id]
                  }
                >
                  Платёж {id}
                </a>
              ))}
              {mode === "payments" && <Payments />}
            </section>
          )}
          {mode !== "payments" && (
            <Lists
              mode={mode}
              root={root}
              orders={data.orders}
              quotes={data.quotes}
            />
          )}
          {shift && data.d && <Activity d={data.d} />}
          {!staff && (
            <section className="panel">
              <h2>Модели</h2>
              {data.g?.models?.map((id) => (
                <a key={id} href={"/models/" + id}>
                  Продолжить {short(id)}
                </a>
              ))}
              <a href="/">Загрузить модель</a>
              <Access />
            </section>
          )}
        </div>
      )}
    </>
  );
}
function Activity({ d }: { d: S["Dashboard"] }) {
  return (
    <section className="panel">
      <h2>Фоновые сообщения</h2>
      <p>
        В очереди {d.queue} · просрочено {d.overdue} · исчерпаны попытки{" "}
        {d.dead} · ожидают отправки {d.pendingMail}
      </p>
      <details>
        <summary>Локальная почта · {d.mail.length}</summary>
        {d.mail.map((item, i) => {
          const body = item.body as Record<string, string>;
          return (
            <p key={i}>
              {item.topic === "offer" ? (
                <a href={"/quotes/" + body.quoteId}>
                  Предложение {short(body.quoteId)} · нужен вход гостя
                </a>
              ) : item.topic === "tracking" ? (
                "Трек отправлен"
              ) : item.topic === "delay" ? (
                "Перенос"
              ) : (
                "Уведомление"
              )}{" "}
              · ***
            </p>
          );
        })}
      </details>
    </section>
  );
}
function Lists({
  mode,
  orders,
  quotes,
  root,
}: {
  mode: keyof typeof titles;
  orders: Order[];
  quotes: Offer[];
  root: string;
}) {
  const key = "filter" + mode;
  const [text, set] = useState(() => sessionStorage.getItem(key) || ""),
    [filter, choose] = useState(
      () => sessionStorage.getItem(key + "type") || "",
    );
  const [filters, filterOrders] = useState<Record<string, string>>(() =>
    JSON.parse(sessionStorage.getItem(key + "Orders") || "{}"),
  );
  function orderedBy(field: string, value: string) {
    const next = { ...filters, [field]: value };
    filterOrders(next);
    sessionStorage.setItem(key + "Orders", JSON.stringify(next));
  }
  const search = (s: string) =>
    s.toLowerCase().includes(text.trim().toLowerCase());
  const jobs = orders
    .flatMap((o) => (o.jobs || []).map((j) => ({ o, j })))
    .sort((a, b) =>
      (a.j.printerId + a.j.state).localeCompare(b.j.printerId + b.j.state),
    );
  return (
    <section className="panel">
      <div className="line">
        <input
          className="field"
          placeholder="Поиск по ID, статусу, дате"
          aria-label="Поиск"
          value={text}
          onChange={(e) => {
            set(e.target.value);
            sessionStorage.setItem(key, e.target.value);
          }}
        />
        {root && /^[a-f\d-]{36}$/i.test(text) && (
          <button
            className="outlined"
            onClick={() =>
              go(
                root +
                  "/" +
                  (mode === "quotes" ? "quotes" : "orders") +
                  "/" +
                  text,
              )
            }
          >
            Открыть по ID
          </button>
        )}
      </div>
      {["guest", "shift", "quotes"].includes(mode) && (
        <>
          <h2>Расчёты</h2>
          <select
            aria-label="Цветность"
            value={filter}
            onChange={(e) => {
              choose(e.target.value);
              sessionStorage.setItem(key + "type", e.target.value);
            }}
          >
            <option value="">Все цвета</option>
            <option value="one">Один цвет</option>
            <option value="many">Несколько цветов</option>
          </select>
          <Rows
            labels={[
              "Расчёт",
              "Статус",
              "Партия",
              "Сумма",
              "Цена до",
              "Действие",
            ]}
            rows={quotes.flatMap((q) => {
              const n = new Set(
                q.request.parts.map(
                  (p) => q.plan.colors?.[p.spoolId] || p.spoolId,
                ),
              ).size;
              if (
                !search(q.id + status(q.state)) ||
                (filter && filter !== (n === 1 ? "one" : "many"))
              )
                return [];
              return [
                [
                  short(q.id),
                  status(q.state),
                  q.request.parts.reduce((t, x) => t + x.quantity, 0) +
                    " шт. · цветов " +
                    n,
                  (q.state === "pending_operator" ? "Предв. " : "") +
                    money(q.total.grandTotal, q.total.currency),
                  date(q.expiresAt),
                  <a key={q.id} href={root + "/quotes/" + q.id}>
                    {q.state === "offered"
                      ? "Посмотреть предложение"
                      : "Продолжить"}
                  </a>,
                ],
              ];
            })}
          />
        </>
      )}
      {mode !== "production" && mode !== "quotes" && (
        <>
          <h2>Заказы {root && "· заданий " + jobs.length}</h2>
          {root && (
            <div className="line">
              {(["state", "paymentState"] as const).map((field) => (
                <label key={field}>
                  {field === "state" ? "Статус" : "Оплата"}
                  <select
                    value={filters[field] || ""}
                    onChange={(e) => orderedBy(field, e.target.value)}
                  >
                    <option value="">Все</option>
                    {Array.from(new Set(orders.map((o) => o[field]))).map(
                      (v) => (
                        <option key={v} value={v}>
                          {status(v)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              ))}
              <label>
                Передать до{" "}
                <input
                  className="field"
                  type="date"
                  value={filters.day || ""}
                  onChange={(e) => orderedBy("day", e.target.value)}
                />
              </label>
            </div>
          )}
          <Rows
            labels={[
              "Заказ",
              "Статус",
              "Оплата",
              "Партия",
              "Передать до",
              "Действие",
            ]}
            rows={orders
              .filter(
                (o) =>
                  (!filters.state || filters.state === o.state) &&
                  (!filters.paymentState ||
                    filters.paymentState === o.paymentState) &&
                  (!filters.day ||
                    Date.parse(o.shipAt) <=
                      Date.parse(filters.day + "T23:59:59.999")),
              )
              .filter((o) =>
                search(
                  [
                    o.id,
                    status(o.state),
                    status(o.paymentState),
                    date(o.shipAt),
                  ].join(" "),
                ),
              )
              .map((o) => {
                const pay =
                  !root &&
                  o.state === "awaiting_payment" &&
                  o.paymentState === "pending";
                return [
                  short(o.id),
                  status(o.state),
                  status(o.paymentState),
                  money(o.total.grandTotal, o.total.currency),
                  (Date.parse(o.shipAt) < Date.now() &&
                  !["completed", "shipped", "cancelled"].includes(o.state)
                    ? "Просрочено "
                    : "") + date(o.shipAt),
                  <a
                    key={o.id}
                    href={root + "/orders/" + o.id + (pay ? "/payment" : "")}
                  >
                    {pay ? "Оплатить" : "Открыть заказ"}
                  </a>,
                ];
              })}
          />
        </>
      )}
      {mode === "production" && (
        <Rows
          labels={[
            "Принтер",
            "Статус",
            "Заказ",
            "Годно / план",
            "Передать до",
            "Задание",
          ]}
          rows={jobs
            .filter(({ j, o }) => search(o.id + status(j.state) + j.printerId))
            .map(({ j, o }) => [
              j.printerId,
              j.state === "failed"
                ? "Допечатка"
                : j.state === "queued"
                  ? "Не назначено"
                  : status(j.state),
              short(o.id),
              j.parts?.map(
                (x) =>
                  (x.good || 0) +
                  " / " +
                  x.quantity +
                  " · осталось " +
                  (x.quantity - (x.good || 0)),
              ),
              date(o.shipAt),
              <a key={j.id} href={root + "/orders/" + o.id + "/jobs/" + j.id}>
                Открыть
              </a>,
            ])}
        />
      )}
    </section>
  );
}
