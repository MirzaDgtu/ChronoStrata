import { usePathname } from "next/navigation";
import { useCustomerEmail } from "@/shared/account-nav";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Truck,
  Box,
  CircleCheck,
} from "lucide-react";
import { money, status, type Offer, type Order } from "@/shared/core";
import { Title, useAction } from "@/shared/ui";
import { formatSize } from "./dimensions";
import { tint } from "./help";
import { Scene } from "./model";
import { Access } from "./access";
import "./customer-details.css";

const when = (iso: string) =>
  new Date(iso).toLocaleString("ru", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const spool = (q: Offer, id: string) => q.plan.colors?.[id]?.split(" · ") ?? [];
export function DetailTitle({ children }: { children: string }) {
  const registered = useCustomerEmail();
  const quote = usePathname().startsWith("/quotes/");
  return (
    <div className="detail-title">
      <a
        href={
          registered
            ? quote
              ? "/account/quotes"
              : "/account/orders"
            : "/orders"
        }
        className="back"
      >
        ← {!registered ? "Мои заявки" : quote ? "Мои расчёты" : "Мои заказы"}
      </a>
      <Title>{children}</Title>
    </div>
  );
}

export function PrintScene({ q }: { q: Offer }) {
  const color = (id: string) => tint(spool(q, id)[1] || "серый");
  return (
    <Scene
      geometry={q.geometry}
      sizes={q.request.parts}
      inks={q.request.parts[0]?.paint?.spools.map(color)}
      colors={
        q.geometry?.parts?.map((p) =>
          color(
            q.request.parts.find((x) => x.partId === p.partId)?.spoolId || "",
          ),
        ) || []
      }
    />
  );
}

export function PrintDetails({
  q,
  order = false,
}: {
  q: Offer;
  order?: boolean;
}) {
  return (
    <section className="model print-detail customer-details">
      <PrintScene q={q} />
      <PrintSettings q={q} order={order} />
    </section>
  );
}
export function PrintSettings({
  q,
  order = true,
  bed,
}: {
  q: Offer;
  order?: boolean;
  bed?: NonNullable<Order["jobs"]>[number];
}) {
  const lines = q.request.requirements?.split("\n") ?? [];
  const layer = lines.find((line) => line.startsWith("Толщина слоя:"));
  const notes = lines
    .filter((line) => line !== layer)
    .filter(
      (line) =>
        !order ||
        !/^(ФИО|Телефон|Страна|Город|Улица|Дом|Квартира|Индекс|Направление):/.test(
          line,
        ),
    );
  return (
    <div className="print-settings stack">
      <h2 className="line">
        <Box />
        Параметры печати
      </h2>
      {q.request.parts.map((p, i) => {
        const item = bed?.parts?.find((part) => part.partId === p.partId);
        if (bed && !item) return null;
        const size =
          p.sizeMm ??
          q.geometry?.parts?.find((x) => x.partId === p.partId)?.sizeMm;
        return (
          <div key={p.partId}>
            {q.request.parts.length > 1 && <h3>Деталь {i + 1}</h3>}
            <dl className="print-specs">
              <div>
                <dt>Материал</dt>
                <dd>{spool(q, p.spoolId)[0] || "Не указан"}</dd>
              </div>
              <div>
                <dt>Цвет</dt>
                <dd>
                  {[p.spoolId, ...(p.paint?.spools ?? [])].map((id) => {
                    const name = spool(q, id)[1];
                    return (
                      <span className="print-color" key={id}>
                        {name && <i style={{ backgroundColor: tint(name) }} />}
                        {name || "Не указан"}
                      </span>
                    );
                  })}
                </dd>
              </div>
              <div>
                <dt>{bed ? "На столе" : "Количество"}</dt>
                <dd>{item?.quantity ?? p.quantity} шт.</dd>
              </div>
              {size?.length === 3 && (
                <div>
                  <dt>Размеры</dt>
                  <dd>{formatSize(size)} мм</dd>
                </div>
              )}
            </dl>
          </div>
        );
      })}
      {layer && <p>{layer}</p>}
      {(!!notes.length || !order) && (
        <details>
          <summary>
            {order ? "Пожелания к печати" : "Данные заявки"}
            <ChevronDown />
          </summary>
          {notes.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {!order && <p>{q.request.email}</p>}
        </details>
      )}
    </div>
  );
}

export function Costs({
  total,
  estimate = false,
  refund,
}: {
  total: Order["total"];
  estimate?: boolean;
  refund?: number;
}) {
  const fmt = (n: number) => money(n, total.currency);
  return (
    <dl className="detail-costs">
      <div>
        <dt>Печать</dt>
        <dd>{fmt(total.partyPrice)}</dd>
      </div>
      <div>
        <dt>Доставка</dt>
        <dd>{fmt(total.delivery)}</dd>
      </div>
      <div className="detail-total">
        <dt>{estimate ? "Предварительно" : "Итого"}</dt>
        <dd>{fmt(total.grandTotal)}</dd>
      </div>
      {!!refund && (
        <div>
          <dt>Возвращено</dt>
          <dd>{fmt(refund)}</dd>
        </div>
      )}
    </dl>
  );
}
function Handoff({ at }: { at: string }) {
  return (
    <div className="detail-handoff">
      <Truck />
      <div>
        <strong>
          {Date.parse(at) < Date.now()
            ? "Срок передачи прошёл · "
            : "Передать до "}
          {when(at)}
        </strong>
        <small>Срок передачи перевозчику без учёта времени в пути.</small>
      </div>
    </div>
  );
}

export function QuoteDetails({ q }: { q: Offer }) {
  const [now, setNow] = useState(Date.now);
  const expires = Date.parse(q.expiresAt);
  const priced = q.state === "offered" || q.state === "accepted";
  const expired =
    q.state === "expired" || (priced && expires <= now && !q.orderId);
  const pending = ["pending_operator", "draft"].includes(q.state);
  const ready = priced && expires > now && !q.orderId && !q.plan.successor;
  useEffect(() => {
    if (!ready) return;
    const sync = () => setNow(Date.now());
    const timer = setTimeout(
      sync,
      Math.min(60000, Math.max(0, expires - Date.now())),
    );
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ready, expires, now]);
  const previous = q.plan.previousTotal;
  return (
    <div className="workspace customer-details">
      <div className="stack detail-side">
        <section className="panel">
          <h2 className="detail-heading" aria-live="polite">
            {ready ? <CircleCheck /> : <Clock3 />}
            {expired
              ? "Срок цены истёк"
              : q.state === "offered"
                ? "Предложение готово"
                : status(q.state)}
          </h2>
          {pending && (
            <p className="muted">
              Мастерская проверит модель и уточнит стоимость печати. Когда
              расчёт будет готов, здесь появится предложение.
            </p>
          )}
          {q.plan.rejection && (
            <div>
              <strong>Причина отказа</strong>
              <p className="error">{q.plan.rejection}</p>
            </div>
          )}
          {expired && (
            <p>
              Запросите новый расчёт, чтобы узнать актуальную цену и срок
              печати.
            </p>
          )}
          {previous && (
            <details open={previous.grandTotal !== q.total.grandTotal}>
              <summary>
                Прежние условия
                <ChevronDown />
              </summary>
              <Costs total={previous} />
              {q.plan.previousExpiry && (
                <small>Цена действовала до {when(q.plan.previousExpiry)}</small>
              )}
            </details>
          )}
          <Costs total={q.total} estimate={pending} />
          {(ready || pending) && <Handoff at={q.plan.shipAt} />}
          {ready && (
            <p>
              Цена действует до <strong>{when(q.expiresAt)}</strong>
            </p>
          )}
          {q.orderId ? (
            <a className="primary" href={"/orders/" + q.orderId}>
              Открыть заказ
              <ArrowRight />
            </a>
          ) : q.plan.successor ? (
            <a className="primary" href={"/quotes/" + q.plan.successor}>
              Открыть новые условия
              <ArrowRight />
            </a>
          ) : (
            <>
              {ready && (
                <a className="primary" href={"/checkout/" + q.id}>
                  К доставке
                  <ArrowRight />
                </a>
              )}
              {q.modelId && (
                <a
                  className={
                    expired || q.state === "rejected" ? "primary" : "outlined"
                  }
                  href={"/models/" + q.modelId}
                >
                  {expired ? "Запросить новый расчёт" : "Изменить параметры"}
                </a>
              )}
            </>
          )}
        </section>
        <section className="panel detail-access">
          <Access />
        </section>
      </div>
      <PrintDetails q={q} />
    </div>
  );
}

const stages = [
  ["created", "Заказ оформлен"],
  ["awaiting_payment", "Оплата"],
  ["queued", "В очереди"],
  ["in_production", "Печать"],
  ["quality_control", "Контроль качества"],
  ["ready_to_ship", "Готов к отправке"],
  ["shipped", "Передача перевозчику"],
  ["completed", "Получение"],
];
export function OrderProgress({ o }: { o: Order }) {
  const copy = useAction();
  const track = o.trackingNumber;
  const carrier = o.carrier?.trim().toLowerCase();
  const tracking =
    track &&
    (/^(сдэк|сдек|cdek)$/.test(carrier ?? "")
      ? "https://www.cdek.ru/ru/tracking?order_id=" + encodeURIComponent(track)
      : /^(почта россии|почта|russian post)$/.test(carrier ?? "")
        ? "https://www.pochta.ru/tracking?barcode=" + encodeURIComponent(track)
        : undefined);
  const current = stages.findIndex(([state]) => state === o.state);
  const paid = o.paymentState === "succeeded";
  const pay = o.state === "awaiting_payment" && o.paymentState === "pending";
  return (
    <section className="panel">
      <h2 aria-live="polite">{status(o.state)}</h2>
      {pay && (
        <a className="primary" href={"/orders/" + o.id + "/payment"}>
          Оплатить
          <ArrowRight />
        </a>
      )}
      {track && (
        <div className="line">
          <strong>{[o.carrier, track].filter(Boolean).join(" · ")}</strong>
          <button
            className="outlined"
            disabled={copy.busy}
            onClick={() => copy.run(() => navigator.clipboard.writeText(track))}
          >
            <Copy />
            Скопировать трек
          </button>
          {tracking && (
            <a
              className="outlined"
              href={tracking}
              target="_blank"
              rel="noopener noreferrer"
            >
              Отследить посылку
            </a>
          )}
          {copy.feedback}
        </div>
      )}
      {current >= 0 && (
        <ol className="order-steps" aria-label="Этапы заказа">
          {stages.map(([key, label], i) => {
            const done = i < current || o.state === "completed";
            return (
              <li
                key={key}
                aria-current={i === current ? "step" : undefined}
                className={done ? "finished" : undefined}
              >
                <span>{done && <Check />}</span>
                {label}
              </li>
            );
          })}
        </ol>
      )}
      {current >= 0 && !["shipped", "completed"].includes(o.state) && (
        <Handoff at={o.shipAt} />
      )}
      <Costs total={o.total} refund={o.refunded} />
      {!pay &&
        o.state !== "manual_review" &&
        !(o.state === "cancelled" && !paid) && (
          <strong className="line">
            {paid && <CircleCheck />}
            {
              {
                succeeded: "Оплачено",
                failed: "Платёж не прошёл",
                cancelled: "Платёж отменён",
                requires_review: "Проверяем платёж",
                pending: "Оплата ожидается",
              }[o.paymentState]
            }
          </strong>
        )}
      {!!o.history.length && (
        <details>
          <summary>
            История заказа
            <ChevronDown />
          </summary>
          {o.history.map((x, i) => (
            <p className="detail-event" key={i}>
              {status(x.state)}
              <time dateTime={x.at}>{when(x.at)}</time>
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
export function Delivery({ o }: { o: Order }) {
  return (
    <section className="panel">
      <h2 className="line">
        <Truck />
        Доставка
      </h2>
      <div>
        <strong>{o.recipient}</strong>
        <p>{o.deliveryAddress}</p>
        <p className="muted">{o.email}</p>
      </div>
    </section>
  );
}
