import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Box,
  Calculator,
  Package,
  Plus,
  Search,
  Link2,
} from "lucide-react";
import { money, short, status, type Offer, type Order } from "@/shared/core";

import { Access } from "./access";
import "./my-requests.css";
import { Notifications } from "./notifications";

const when = (value: string) =>
  new Date(value).toLocaleString("ru", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const payment = {
  pending: "Ожидаем оплату",
  succeeded: "Оплачено",
  failed: "Платёж не прошёл",
  cancelled: "Платёж отменён",
  requires_review: "Проверяем платёж",
};
const plurals = new Intl.PluralRules("ru");
function batch(q: Offer) {
  const parts = q.request.parts;
  const colors = new Set(
    parts.map((p) => q.plan.colors?.[p.spoolId] || p.spoolId),
  ).size;
  return {
    colors,
    description:
      parts.reduce((sum, p) => sum + p.quantity, 0) +
      " шт. · " +
      colors +
      " " +
      (plurals.select(colors) === "one"
        ? "цвет"
        : plurals.select(colors) === "few"
          ? "цвета"
          : "цветов"),
  };
}

function frontView(quote?: Offer) {
  // The geometry parser emits XY (top), XZ (front), then YZ (side).
  const views = quote?.geometry?.views;
  return views?.[1] || views?.[0];
}

function quoteRow(q: Offer) {
  const { colors, description } = batch(q);
  const offered = q.state === "offered";
  const preliminary = ["pending_operator", "draft"].includes(q.state);
  return {
    id: q.id,
    quote: q,
    colors,
    description,
    state: offered ? "Предложение готово" : status(q.state),
    price:
      (preliminary ? "Предварительно " : "") +
      money(q.total.grandTotal, q.total.currency),
    deadline: offered ? "Цена действует до " + when(q.expiresAt) : "",
    href: "/quotes/" + q.id,
    action: offered
      ? "Посмотреть предложение"
      : q.state === "draft"
        ? "Продолжить"
        : "Открыть расчёт",
    attention: offered,
  };
}
function orderRow(o: Order, quote?: Offer) {
  const pay = o.state === "awaiting_payment" && o.paymentState === "pending";
  const closed = ["completed", "cancelled", "shipped"].includes(o.state);
  return {
    id: o.id,
    quote,
    description: [
      quote && batch(quote).description,
      !pay &&
        payment[o.paymentState] !== status(o.state) &&
        payment[o.paymentState],
    ]
      .filter(Boolean)
      .join(" · "),
    state: status(o.state),
    price: money(o.total.grandTotal, o.total.currency),
    deadline: closed
      ? ""
      : (Date.parse(o.shipAt) < Date.now()
          ? "Срок передачи прошёл · "
          : "Передача до ") + when(o.shipAt),
    href: "/orders/" + o.id + (pay ? "/payment" : ""),
    action: pay ? "Оплатить" : "Открыть заказ",
    attention: pay,
  };
}

function ModelThumbnail({ quote }: { quote?: Offer }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [snapshot, setSnapshot] = useState<{ quote: Offer; src?: string }>();
  const [failed, setFailed] = useState<string>();
  const model = quote?.geometry;
  const hasMesh = !!(model?.positions?.length || model?.positionsF32);
  useEffect(() => {
    if (!quote || !hasMesh) return;
    let cancelled = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      import("./thumbnail")
        .then(({ thumbnail }) => {
          if (cancelled) return;
          setSnapshot({ quote, src: thumbnail(quote) });
        })
        .catch(() => {
          if (!cancelled) setSnapshot({ quote });
        });
    });
    observer.observe(ref.current!);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [quote, hasMesh]);
  const preview =
    snapshot && snapshot.quote === quote ? snapshot.src : undefined;
  const view =
    !hasMesh || snapshot?.quote === quote ? frontView(quote) : undefined;
  const src = preview || (view && "data:image/png;base64," + view);
  return (
    <span className="request-thumbnail" ref={ref} aria-hidden="true">
      {src && src !== failed ? (
        <img
          className={preview ? "solid" : "wireframe"}
          loading="lazy"
          alt=""
          src={src}
          onError={() => setFailed(src)}
        />
      ) : (
        <Box />
      )}
    </span>
  );
}

function RequestRow({ item }: { item: ReturnType<typeof orderRow> }) {
  return (
    <article className="request-row">
      <ModelThumbnail quote={item.quote} />
      <div>
        <h3>{short(item.id)}</h3>
        <small>{item.description}</small>
      </div>
      <div>
        <strong className={item.attention ? "request-next" : undefined}>
          {item.state}
        </strong>
        {item.deadline && <small>{item.deadline}</small>}
      </div>
      <div>
        <strong>{item.price}</strong>
        <a href={item.href}>
          {item.action} <ArrowRight size={16} />
        </a>
      </div>
    </article>
  );
}

export function MyRequests({
  quotes,
  orders,
  models,
  section,
  signedIn,
  errors,
  at,
}: {
  quotes: Offer[];
  orders: Order[];
  models: string[];
  section?: "orders" | "quotes" | "notifications";
  signedIn: boolean;
  errors: string[];
  at: string;
}) {
  const [tab, setPage] = useState(() => {
    const saved = sessionStorage.getItem("requestsPage");
    return saved === "quotes" || saved === "orders"
      ? saved
      : orders.length || !quotes.length
        ? "orders"
        : "quotes";
  });
  const page = section ?? tab;
  const showOrders = page === "orders";
  function selectPage(next: string) {
    if (section) {
      location.assign("/account/" + next);
      return;
    }
    setPage(next);
    sessionStorage.setItem("requestsPage", next);
  }
  const searchKey = section ? "filter:" + section : "filterguest";
  const [text, setText] = useState(
    () => sessionStorage.getItem(searchKey) || "",
  );
  const [filter, setFilter] = useState(
    () => sessionStorage.getItem("filterguesttype") || "",
  );
  function change(query: string, color: string) {
    setText(query);
    setFilter(color);
    sessionStorage.setItem(searchKey, query);
    sessionStorage.setItem("filterguesttype", color);
  }
  const matches = (item: ReturnType<typeof orderRow>) =>
    [
      item.id,
      short(item.id),
      item.state,
      item.description,
      item.deadline,
      item.price,
    ]
      .join(" ")
      .toLowerCase()
      .includes(text.trim().toLowerCase());
  const byOrder = new Map(quotes.map((q) => [q.orderId, q]));
  const allOrders = orders.map((o) => orderRow(o, byOrder.get(o.id)));
  const purchases = allOrders.filter(matches);
  const allQuotes = quotes.map(quoteRow);
  const estimates = allQuotes.filter(
    (item) =>
      matches(item) &&
      (!filter || filter === (item.colors === 1 ? "one" : "many")),
  );
  const hasRows = orders.length + quotes.length > 0;
  const rows = showOrders ? purchases : estimates;
  const filtered = !!text || (!showOrders && !!filter);
  const upload = (
    <a href="/" className="primary">
      <Plus size={20} />
      Загрузить модель
    </a>
  );
  const restore = (
    <div className="stack">
      <h2 className="line">
        <Link2 size={22} />
        Заявки не видны?
      </h2>
      <p>
        Откройте сохранённую одноразовую ссылку. Если её нет, создайте новую на
        устройстве, где видны ваши заявки.
      </p>
      <a href="/resume">Восстановить доступ</a>
    </div>
  );
  const tabs = [
    { id: "orders", title: "Заказы", Icon: Package, count: orders.length },
    { id: "quotes", title: "Расчёты", Icon: Calculator, count: quotes.length },
  ];
  const alerts =
    section === "notifications"
      ? [
          ...allOrders.filter((item) => item.attention),
          ...allQuotes.filter(
            ({ attention, quote: q }) =>
              attention &&
              !q.orderId &&
              !q.plan.successor &&
              Date.parse(q.expiresAt) > Date.now(),
          ),
        ]
      : [];
  const content =
    section === "notifications" ? (
      <>
        <section className="panel">
          <h2>Требуют внимания</h2>
          {alerts.map((item) => (
            <RequestRow key={item.href} item={item} />
          ))}
          {!alerts.length && !errors.length && (
            <p>Нет новых предложений или заказов к оплате.</p>
          )}
        </section>
        <Notifications key={at} />
      </>
    ) : (
      <>
        {!hasRows && !errors.length && (
          <section className="panel request-start">
            <Box size={42} strokeWidth={1.5} />
            <h2>
              {!signedIn
                ? "Начните с модели"
                : showOrders
                  ? "Заказов пока нет"
                  : "Расчётов пока нет"}
            </h2>
            <p>
              {models.length
                ? "Выберите загруженную модель или добавьте новую, чтобы запросить расчёт."
                : "Загрузите 3D-модель и выберите параметры печати. Здесь появятся расчёт стоимости и статус заказа."}
            </p>
            {upload}
          </section>
        )}
        {hasRows && !(showOrders ? orders.length : quotes.length) && (
          <section className="panel">
            <h2>{showOrders ? "Заказов пока нет" : "Расчётов пока нет"}</h2>
            <p>
              {showOrders
                ? "Когда вы примете предложение мастерской, заказ появится здесь."
                : "Чтобы получить расчёт, загрузите модель и выберите параметры печати."}
            </p>
            {showOrders && (
              <button className="outlined" onClick={() => selectPage("quotes")}>
                Перейти к расчётам
              </button>
            )}
          </section>
        )}
        {(showOrders ? orders.length : quotes.length) > 0 && (
          <section className="panel">
            <div className="line request-search">
              <label>
                <Search size={18} />
                <input
                  type="search"
                  className="field"
                  aria-label="Поиск"
                  placeholder="Номер, статус или дата"
                  value={text}
                  onChange={(e) => change(e.target.value, filter)}
                />
              </label>
              {!showOrders && (
                <select
                  aria-label="Цветность"
                  value={filter}
                  onChange={(e) => change(text, e.target.value)}
                >
                  <option value="">Все цвета</option>
                  <option value="one">Один цвет</option>
                  <option value="many">Несколько цветов</option>
                </select>
              )}
            </div>
            {filtered && (
              <div className="line" role="status">
                {!rows.length && "Ничего не найдено"}
                <button
                  className="outlined"
                  onClick={() => change("", showOrders ? filter : "")}
                >
                  Сбросить фильтры
                </button>
              </div>
            )}
            {rows.map((item) => (
              <RequestRow key={item.id} item={item} />
            ))}
            <small>Обновлено {when(at)}</small>
          </section>
        )}
      </>
    );
  return (
    <div className={section ? "stack" : "my-requests"}>
      <div className="stack">
        {errors.length > 0 && (
          <p role="alert">
            Не удалось загрузить заявки {errors.map(short).join(", ")}. Обновите
            список.
          </p>
        )}
        {signedIn && !section ? (
          <>
            <div
              className="request-tabs"
              role="tablist"
              aria-label="Мои заявки"
            >
              {tabs.map(({ id, title, Icon, count }) => (
                <button
                  key={id}
                  id={"tab-" + id}
                  role="tab"
                  aria-controls={"list-" + id}
                  aria-selected={page === id}
                  tabIndex={page === id ? 0 : -1}
                  onClick={() => selectPage(id)}
                  onKeyDown={(e) => {
                    if (
                      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                        e.key,
                      )
                    )
                      return;
                    e.preventDefault();
                    const next =
                      e.key === "Home"
                        ? "orders"
                        : e.key === "End"
                          ? "quotes"
                          : showOrders
                            ? "quotes"
                            : "orders";
                    selectPage(next);
                    document.getElementById("tab-" + next)?.focus();
                  }}
                >
                  <Icon />
                  {title}
                  <span>{count}</span>
                </button>
              ))}
            </div>

            {tabs.map(({ id }) => (
              <div
                key={id}
                hidden={id !== page}
                role="tabpanel"
                id={"list-" + id}
                aria-labelledby={"tab-" + id}
              >
                {id === page && content}
              </div>
            ))}
          </>
        ) : (
          content
        )}
      </div>
      {!section && (
        <aside className="stack">
          <a className="outlined" href="/account">
            Войти в личный кабинет
          </a>
          {signedIn && (
            <section className="panel">
              {(models.length > 0 || hasRows || errors.length > 0) && (
                <h2 className="line">
                  <Box size={22} />
                  Мои модели
                </h2>
              )}
              {(hasRows || !!errors.length) && upload}
              {models.length > 0 && (
                <a className="request-model" href="/models">
                  Библиотека моделей ({models.length}) <ArrowRight size={18} />
                </a>
              )}
              {models.slice(0, 3).map((id) => (
                <a className="request-model" key={id} href={"/models/" + id}>
                  Модель {short(id)} <ArrowRight size={18} />
                </a>
              ))}
              <Access guestSession />
            </section>
          )}
          {!hasRows && !errors.length && (
            <section className="panel">{restore}</section>
          )}
        </aside>
      )}
    </div>
  );
}
