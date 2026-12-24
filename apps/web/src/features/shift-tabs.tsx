import { OperatorTabs } from "@/shared/operator-tabs";
import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { short, status, type Order, type S } from "@/shared/core";

function usePreference(key: string, initial = "") {
  const name = "chronostrata.shift." + key;
  const [value, set] = useState(() => {
    try {
      return sessionStorage.getItem(name) ?? initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next: string) => {
      set(next);
      try {
        sessionStorage.setItem(name, next);
      } catch {
        /* Storage may be disabled. */
      }
    },
  ] as const;
}

type Row = {
  title: string;
  stage: string;
  detail: string;
  id: string;
  href: string;
  late: boolean;
};

function orderRow(o: Order, at: string, delivery: boolean): Row {
  const shipped = o.state === "shipped";
  const late =
    !shipped &&
    o.state !== "awaiting_payment" &&
    o.state !== "manual_review" &&
    Date.parse(o.shipAt) < Date.parse(at);
  const target =
    o.state === "quality_control"
      ? "/quality"
      : delivery && (shipped || o.state === "ready_to_ship")
        ? "/shipping"
        : "";
  return {
    title: "Заказ",
    stage: status(o.state),
    id: o.id,
    href: "/operator/orders/" + o.id + target,
    late,
    detail: shipped
      ? [o.carrier, o.trackingNumber].filter(Boolean).join(" · ") ||
        "Трек не указан"
      : (late ? "Просрочено · " : "До ") +
        new Date(o.shipAt).toLocaleString("ru", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }),
  };
}

function Register({
  rows,
  section,
  empty,
}: {
  rows: Row[];
  section: string;
  empty: string;
}) {
  const [search, changeSearch] = usePreference(section + ".search");
  const [filter, changeFilter] = usePreference(section + ".stage");
  const stages = Array.from(new Set(rows.map((row) => row.stage)));
  const needle = search.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!filter ||
        (filter === "Просрочено" ? row.late : row.stage === filter)) &&
      [row.id, row.title, row.stage, row.detail]
        .join(" ")
        .toLowerCase()
        .includes(needle),
  );
  const active = filter || search;
  return (
    <>
      <div className="shift-tools">
        <input
          className="field"
          type="search"
          aria-label="Поиск"
          placeholder={
            section === "delivery"
              ? "Номер заказа или трек"
              : "Номер заявки, заказа или статус"
          }
          value={search}
          onChange={(e) => changeSearch(e.target.value)}
        />
        <select
          aria-label="Статус"
          value={filter}
          onChange={(e) => changeFilter(e.target.value)}
        >
          <option value="">Все статусы</option>
          <option>Просрочено</option>
          {filter && filter !== "Просрочено" && !stages.includes(filter) && (
            <option>{filter}</option>
          )}
          {stages.map((stage) => (
            <option key={stage}>{stage}</option>
          ))}
        </select>
        {active && (
          <button
            className="outlined"
            onClick={() => {
              changeSearch("");
              changeFilter("");
            }}
          >
            Сбросить
          </button>
        )}
      </div>
      {visible.length ? (
        visible.map((row) => (
          <a className="work-row shipment" key={row.href} href={row.href}>
            <span>
              {row.title} {short(row.id)}
            </span>
            <span>{row.stage}</span>
            <span className={row.late ? "missed" : ""}>{row.detail}</span>
            <ChevronRight />
          </a>
        ))
      ) : (
        <small>
          {rows.length ? "По заданным условиям ничего не найдено" : empty}
        </small>
      )}
    </>
  );
}

export function ShiftTabs({
  dashboard: d,
  orders,
  at,
  partial,
  children,
}: {
  dashboard: S["Dashboard"];
  orders: Order[];
  at: string;
  partial: boolean;
  children: ReactNode;
}) {
  const [saved, select] = usePreference("tab", "printers");
  const delivery = orders
    .filter((o) =>
      ["quality_control", "ready_to_ship", "shipped"].includes(o.state),
    )
    .sort(
      (a, b) => Number(a.state === "shipped") - Number(b.state === "shipped"),
    );
  const tabs = [
    { id: "printers", label: "Принтеры", count: d.printers?.length ?? "—" },
    {
      id: "orders",
      label: "Заказы",
      count: d.orders.length + d.reviews.length,
    },
    {
      id: "delivery",
      label: "Доставка",
      count: partial ? "—" : delivery.length,
    },
  ];
  const selected = tabs.find((t) => t.id === saved) ?? tabs[0];
  const reviews = d.reviews.map((id) => ({
    title: "Заявка",
    id,
    stage: "На согласовании",
    detail: "Рассмотреть",
    href: "/operator/quotes/" + id,
    late: false,
  }));
  return (
    <div className="shift-pages">
      <div className="shift-nav">
        <OperatorTabs
          label="Разделы смены"
          tabs={tabs}
          selected={selected}
          select={select}
        />
        <small aria-live="polite">
          Обновлено в {new Date(at).toLocaleTimeString("ru")}
        </small>
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          tabIndex={0}
          hidden={tab !== selected}
          id={"panel-" + tab.id}
          aria-labelledby={"tab-" + tab.id}
        >
          {tab === selected &&
            (tab.id === "printers" ? (
              children
            ) : tab.id === "orders" ? (
              <Register
                section="orders"
                rows={[
                  ...reviews,
                  ...orders.map((o) => orderRow(o, at, false)),
                ]}
                empty={
                  partial
                    ? "Данные неполные"
                    : "Заявок и активных заказов пока нет"
                }
              />
            ) : (
              <Register
                section="delivery"
                rows={delivery.map((o) => orderRow(o, at, true))}
                empty={partial ? "Данные неполные" : "Отправок пока нет"}
              />
            ))}
        </div>
      ))}
    </div>
  );
}
