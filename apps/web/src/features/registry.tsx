"use client";
import { AuthNotice } from "./security";
import { AccountFrame, sections } from "@/shared/account-nav";
import { Overview, Drafts } from "./account";
import { CustomerAccount } from "./customer-account";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, get } from "@/shared/api";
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
import { MyRequests } from "./my-requests";
import { Payments } from "./payment";
import { QuoteQueue } from "./quote-queue";
import { Shift } from "./shift";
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
export function Registry({
  mode = "guest",
  section,
}: {
  mode?: keyof typeof titles;
  section?:
    "overview" | "orders" | "quotes" | "drafts" | "settings" | "notifications";
}) {
  const staff = mode !== "guest",
    root = staff ? "/operator" : "",
    shift = mode === "shift";
  const { data, info, refresh } = useRead(async () => {
    const errors: string[] = [];
    const d = staff ? await get("/operator/dashboard") : undefined,
      g = staff
        ? undefined
        : await get("/orders").catch((error) => {
            if (error instanceof ApiError && error.status === 401) return null;
            throw error;
          });
    const skipDetails =
      !staff &&
      (section
        ? !g?.email || !["orders", "quotes", "notifications"].includes(section)
        : !!g?.email);
    const quotes = await group<Offer>(
      !skipDetails && (!staff || mode === "quotes")
        ? d?.reviews || g?.quotes || []
        : [],
      (id) => get(staff ? "/operator/quotes/{id}" : "/quotes/{id}", id),
      errors,
    );
    const orders = await group<Order>(
      skipDetails ||
        section === "quotes" ||
        mode === "quotes" ||
        mode === "payments"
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
  const g = data?.g;
  useEffect(() => {
    if (staff || section) return;
    if (location.hash === "#account") location.replace("/account");
    else if (g?.email) location.replace("/account/orders");
  }, [staff, section, g]);
  if (shift)
    return (
      <>
        <Title
          extra={
            <button className="outlined" onClick={refresh}>
              Обновить
            </button>
          }
        >
          Смена
        </Title>
        {info}
        {data?.d && (
          <Shift
            dashboard={data.d}
            orders={data.orders}
            at={data.at}
            errors={data.errors}
          >
            <Activity d={data.d} />
          </Shift>
        )}
      </>
    );
  if (!staff) {
    const models = g?.models ?? [],
      orders = g?.orders ?? [],
      quotes = g?.quotes ?? [];
    const title = !section
      ? titles.guest
      : !g?.email || section === "overview"
        ? "Личный кабинет"
        : sections.find(([path]) => path === "/account/" + section)![1];
    const list =
      section === "orders" ||
      section === "quotes" ||
      section === "notifications";
    const requests = data && (
      <MyRequests
        orders={data.orders}
        quotes={data.quotes}
        models={models}
        section={list ? section : undefined}
        signedIn={!!g}
        errors={data.errors}
        at={data.at}
      />
    );
    return (
      <>
        <Title
          extra={
            g &&
            (!section || list) && (
              <button className="outlined" onClick={refresh}>
                Обновить
              </button>
            )
          }
        >
          {title}
        </Title>
        {info}
        {section && <AuthNotice />}
        {data &&
          (!section ? (
            !g?.email && requests
          ) : !g?.email ? (
            <div className="account-login stack">
              <CustomerAccount
                hasHistory={!!(models.length + orders.length + quotes.length)}
              />
              <a className="back" href="/orders">
                Мои гостевые заявки
              </a>
            </div>
          ) : (
            <AccountFrame>
              {section === "overview" && (
                <Overview
                  email={g.email}
                  orders={orders.length}
                  quotes={quotes.length}
                  models={models.length}
                />
              )}
              {section === "settings" && (
                <CustomerAccount email={g.email} hasHistory={false} />
              )}
              {section === "drafts" && <Drafts />}
              {list && requests}
            </AccountFrame>
          ))}
      </>
    );
  }
  return (
    <>
      <Title back="/operator">{titles[mode]}</Title>
      {info}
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
          {data.d && mode === "payments" && (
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
              <Payments />
            </section>
          )}
          {mode === "quotes" ? (
            <QuoteQueue
              quotes={data.quotes}
              incomplete={!!data.errors.length}
            />
          ) : (
            mode !== "payments" && (
              <Lists mode={mode} root={root} orders={data.orders} />
            )
          )}
        </div>
      )}
    </>
  );
}
function Activity({ d }: { d: S["Dashboard"] }) {
  return (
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
            ) : item.topic === "printing" ? (
              "Печать началась"
            ) : item.topic === "ready" ? (
              "Заказ готов"
            ) : item.topic === "paid" ? (
              "Заказ оплачен"
            ) : (
              "Уведомление"
            )}{" "}
            · ***
          </p>
        );
      })}
    </details>
  );
}
function Lists({
  mode,
  orders,
  root,
}: {
  mode: keyof typeof titles;
  orders: Order[];
  root: string;
}) {
  const key = "filter" + mode;
  const focus = new URLSearchParams(location.search).get("focus");
  const [text, set] = useState(() =>
    focus ? "" : sessionStorage.getItem(key) || "",
  );
  const [filters, filterOrders] = useState((): Record<string, string> => {
    if (focus === "ready_to_ship") return { state: focus };
    if (focus) return {};
    return JSON.parse(sessionStorage.getItem(key + "Orders") || "{}");
  });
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
            onClick={() => go(root + "/orders/" + text)}
          >
            Открыть по ID
          </button>
        )}
      </div>
      {mode !== "production" && (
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
                    {Array.from(
                      new Set([
                        ...orders.map((o) => o[field]),
                        ...(filters[field] ? [filters[field]] : []),
                      ]),
                    ).map((v) => (
                      <option key={v} value={v}>
                        {status(v)}
                      </option>
                    ))}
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
                return [
                  short(o.id),
                  status(o.state),
                  status(o.paymentState),
                  money(o.total.grandTotal, o.total.currency),
                  (Date.parse(o.shipAt) < Date.now() &&
                  !["completed", "shipped", "cancelled"].includes(o.state)
                    ? "Просрочено "
                    : "") + date(o.shipAt),
                  <a key={o.id} href={root + "/orders/" + o.id}>
                    Открыть заказ
                  </a>,
                ];
              })}
          />
        </>
      )}
      {mode === "production" && (
        <>
          {focus === "printing" && (
            <p>
              Только задания в печати ·{" "}
              <a href="/operator/production?focus=all">Показать все</a>
            </p>
          )}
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
              .filter(
                ({ j, o }) =>
                  (focus !== "printing" || j.state === "printing") &&
                  search(o.id + status(j.state) + j.printerId),
              )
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
        </>
      )}
    </section>
  );
}
