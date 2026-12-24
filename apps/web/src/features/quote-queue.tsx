import { Fragment, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { date, money, short, status, type Offer } from "@/shared/core";
import { OperatorTabs } from "@/shared/operator-tabs";
import { Batch, batchParts } from "./batch";
import "./quote-queue.css";

function describe(q: Offer) {
  const parts = batchParts(q);
  const colors = new Set(parts.flatMap((part) => part.colors));
  return {
    q,
    parts,
    colors: colors.size,
    quantity: q.request.parts.reduce((sum, p) => sum + p.quantity, 0),
    search: [
      q.id,
      short(q.id),
      status(q.state),
      date(q.expiresAt),
      ...parts.map((p) =>
        [p.label, p.quantity + " шт.", p.size, p.palette].join(" "),
      ),
    ]
      .join(" ")
      .toLowerCase(),
  };
}

function usePreference(key: string, initial: string) {
  const [value, set] = useState(() => {
    try {
      return new URLSearchParams(location.search).has("focus")
        ? initial
        : (sessionStorage.getItem(key) ?? initial);
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next: string) => {
      set(next);
      try {
        sessionStorage.setItem(key, next);
      } catch {
        /* Storage may be disabled. */
      }
    },
  ] as const;
}

export function QuoteQueue({
  quotes,
  incomplete,
}: {
  quotes: Offer[];
  incomplete: boolean;
}) {
  const [text, setText] = usePreference("filterquotes", "");
  const [filter, select] = usePreference("filterquotestype", "all");
  const [sort, order] = usePreference("filterquotesSort", "deadline");
  const [expanded, expand] = useState("");
  const query = text.trim().toLowerCase();
  const rows = quotes.map(describe).filter((row) => row.search.includes(query));
  const one = rows.filter((row) => row.colors === 1).length;
  const tabs = [
    { id: "all", label: "Все", count: rows.length },
    { id: "one", label: "Один цвет", count: one },
    { id: "many", label: "Несколько цветов", count: rows.length - one },
  ];
  const selected = tabs.find((tab) => tab.id === filter) ?? tabs[0];
  const visible = rows
    .filter(
      (row) =>
        selected.id === "all" ||
        (row.colors === 1 ? "one" : "many") === selected.id,
    )
    .sort((a, b) => {
      if (sort === "price") return b.q.total.grandTotal - a.q.total.grandTotal;
      if (sort === "quantity") return b.quantity - a.quantity;
      return Date.parse(a.q.expiresAt) - Date.parse(b.q.expiresAt);
    });
  return (
    <section className="panel quote-queue" aria-label="Расчёты">
      <div className="shift-nav">
        <OperatorTabs
          tabs={tabs}
          selected={selected}
          select={select}
          label="Цветность"
        />
      </div>
      <div className="line">
        <label className="queue-search">
          <Search size={18} aria-hidden="true" />
          <input
            className="field"
            type="search"
            aria-label="Поиск"
            placeholder="ID, цвет, материал, дата"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {/^[a-f\d-]{36}$/i.test(query) && (
          <a href={"/operator/quotes/" + query}>Открыть по ID</a>
        )}
        <select
          aria-label="Сортировка"
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          <option value="deadline">Ближайший срок</option>
          <option value="price">Сначала дорогие</option>
          <option value="quantity">Сначала крупные партии</option>
        </select>
        <button
          className="outlined"
          disabled={!text && selected.id === "all" && sort === "deadline"}
          onClick={() => {
            setText("");
            select("all");
            order("deadline");
          }}
        >
          Сбросить
        </button>
      </div>
      <div
        role="tabpanel"
        id={"panel-" + selected.id}
        aria-labelledby={"tab-" + selected.id}
      >
        <p role="status">
          {visible.length
            ? "Показано " + visible.length + " из " + quotes.length
            : quotes.length
              ? "Совпадений нет. Измените поиск или сбросьте фильтры."
              : incomplete
                ? "Не удалось загрузить расчёты."
                : "Нет расчётов на проверке."}
        </p>
        {!!visible.length && (
          <table>
            <thead>
              <tr>
                {[
                  "Расчёт",
                  "Статус",
                  "Партия",
                  "Сумма",
                  "Цена до",
                  "Действие",
                ].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map(({ q, parts, quantity, colors }) => {
                const open = expanded === q.id;
                return (
                  <Fragment key={q.id}>
                    <tr className={open ? "queue-open" : undefined}>
                      <td>
                        <button
                          className="queue-toggle"
                          aria-expanded={open}
                          aria-label={"Состав партии " + short(q.id)}
                          onClick={() => expand(open ? "" : q.id)}
                        >
                          <ChevronDown size={18} aria-hidden="true" />
                          {short(q.id)}
                        </button>
                      </td>
                      <td data-title="Статус">{status(q.state)}</td>
                      <td data-title="Партия">
                        {quantity} шт. · цветов {colors}
                      </td>
                      <td data-title="Сумма">
                        {q.state === "pending_operator" && "Предв. "}
                        {money(q.total.grandTotal, q.total.currency)}
                      </td>
                      <td data-title="Цена до">{date(q.expiresAt)}</td>
                      <td>
                        <a href={"/operator/quotes/" + q.id}>
                          {q.state === "offered"
                            ? "Посмотреть предложение"
                            : "Проверить расчёт"}
                        </a>
                      </td>
                    </tr>
                    {open && (
                      <tr className="queue-open">
                        <td colSpan={6}>
                          <strong>Состав партии</strong>
                          <Batch parts={parts} notes={q.request.requirements} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
