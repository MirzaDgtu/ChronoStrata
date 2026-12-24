import { useState, type ReactNode } from "react";
import { ArrowRight, Download, RefreshCw } from "lucide-react";
import { get } from "@/shared/api";
import {
  date,
  short,
  status,
  type Order,
  type Offer,
  type S,
} from "@/shared/core";
import { jobLink } from "@/shared/shift";
import { Title, useRead } from "@/shared/ui";
import { OperatorTabs } from "@/shared/operator-tabs";
import { PrintScene, PrintSettings, Costs, Delivery } from "./customer-details";
import { Production, type Task } from "./production";
import "./manufacturing.css";

const tabs = [
  { id: "production", label: "Изготовление" },
  { id: "parts", label: "Состав заказа" },
  { id: "payment", label: "Оплата" },
  { id: "shipping", label: "Доставка" },
  { id: "history", label: "История" },
];

function Files({ o, part }: { o: Order; part: string }) {
  if (
    o.paymentState !== "succeeded" ||
    !["queued", "in_production", "quality_control"].includes(o.state)
  )
    return null;
  const url =
    "/api/v1/operator/orders/" +
    o.id +
    "/model?partId=" +
    encodeURIComponent(part);
  return (
    <div className="part-files">
      <a className="outlined" download="part.3mf" href={url + "&format=3mf"}>
        <Download />
        Скачать 3MF с цветами
      </a>
      <a download="part.stl" href={url}>
        Скачать согласованный STL
      </a>
    </div>
  );
}

function Model({ q, o, job }: { q: Offer; o: Order; job?: S["Job"] }) {
  return (
    <div className="model print-detail">
      <PrintScene q={q} />
      {q.request.parts.map((p, i) => {
        if (job && !job.parts?.some((x) => x.partId === p.partId)) return null;
        const colors = [p.spoolId, ...(p.paint?.spools ?? [])].map(
          (id, k) => k + 1 + ". " + (q.plan.colors?.[id] || "Цвет не сохранён"),
        );
        return (
          <div key={p.partId} className="model-files">
            {q.request.parts.length > 1 && <h3>Деталь {i + 1}</h3>}
            {p.paint && <p>Цвета в 3MF · {colors.join(" / ")}</p>}
            <Files o={o} part={p.partId} />
          </div>
        );
      })}
    </div>
  );
}

const nextAction = {
  queued: "Назначить",
  assigned: "К запуску",
  printing: "К результату",
  failed: "Допечатать",
  completed: "Подробнее",
  cancelled: "Подробнее",
};
function Beds({ o, names }: { o: Order; names: Map<string, string> }) {
  return (
    <section className="bed-list" id="beds" tabIndex={-1}>
      <h2>Задания печати · {o.jobs?.length ?? 0}</h2>
      {!o.jobs?.length && <p className="muted">Заданий пока нет</p>}
      {o.jobs?.map((j, i) => {
        const good = j.parts?.reduce((sum, p) => sum + (p.good ?? 0), 0) ?? 0;
        const total = j.parts?.reduce((sum, p) => sum + p.quantity, 0) ?? 0;
        return (
          <a className="bed-row" key={j.id} href={jobLink(o, j)}>
            <span>
              Стол {i + 1}
              <small>{short(j.id)}</small>
            </span>
            <strong>
              {j.printerId
                ? (names.get(j.printerId) ?? "Принтер " + short(j.printerId))
                : "Без принтера"}
            </strong>
            <span className={"bed-" + j.state}>
              {j.state === "failed" ? "Допечатка" : status(j.state)}
            </span>
            <span>
              Годно {good} из {total}
            </span>
            <span>
              {o.paymentState === "succeeded" &&
              ["queued", "in_production"].includes(o.state)
                ? nextAction[j.state]
                : "Подробнее"}
              <ArrowRight />
            </span>
          </a>
        );
      })}
    </section>
  );
}
export function Manufacturing({
  o,
  job,
  refresh,
  children,
}: Task & { job?: string; children: ReactNode }) {
  const { data: q, info } = useRead(() =>
    get("/operator/quotes/{id}", o.quoteVersionId),
  );
  const { data: d } = useRead(() => get("/operator/dashboard"));
  const names = new Map(d?.printers?.map((p) => [p.id, p.name]));
  const path = "/operator/orders/" + o.id;
  const current = o.jobs?.find((j) => j.id === job);
  const [page, select] = useState("production");
  const selected = tabs.find((t) => t.id === page) ?? tabs[0];
  const shipping = ["ready_to_ship", "shipped"].includes(o.state);
  return (
    <div className="manufacturing">
      <a className="back" href={job ? path : "/operator"}>
        {job ? "← К заказу " + short(o.id) : "← К смене"}
      </a>
      <Title
        extra={
          <button className="outlined" onClick={refresh}>
            <RefreshCw />
            Обновить
          </button>
        }
      >
        {job ? "Задание " + short(job) : "Заказ " + short(o.id)}
      </Title>
      <div className="line order-state">
        <strong>{status(o.state)}</strong>
        <span>Передать до {date(o.shipAt)}</span>
        {page === "production" &&
          !job &&
          !!o.jobs?.length &&
          ["queued", "in_production"].includes(o.state) && (
            <a href="#beds" className="outlined">
              К заданиям · {o.jobs.length}
            </a>
          )}
        {o.state === "quality_control" && (
          <a className="outlined" href={path + "/quality"}>
            Контроль и упаковка
          </a>
        )}
        {shipping && (
          <a className="outlined" href={path + "/shipping"}>
            Отправка
          </a>
        )}
      </div>
      <div className="shift-nav">
        <OperatorTabs
          tabs={tabs}
          label="Разделы заказа"
          selected={selected}
          select={select}
        />
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          tabIndex={0}
          id={"panel-" + tab.id}
          aria-labelledby={"tab-" + tab.id}
          hidden={selected !== tab}
        >
          {tab.id === "production" && (
            <div className="stack">
              <div
                className={
                  current?.state === "printing"
                    ? "workspace recording"
                    : "workspace"
                }
              >
                <div className="stack">
                  {q ? (
                    <Model q={q} o={o} job={current} />
                  ) : (
                    <>
                      {info}
                      {current?.parts?.map((p) => (
                        <Files key={p.partId} o={o} part={p.partId} />
                      ))}
                    </>
                  )}
                </div>
                {job ? (
                  <section className="panel job-panel">
                    <Production
                      key={JSON.stringify(current)}
                      job={job}
                      o={o}
                      refresh={refresh}
                      printer={names.get(current?.printerId ?? "")}
                    />
                    {q && (
                      <div className="customer-details">
                        <PrintSettings q={q} bed={current} />
                      </div>
                    )}
                  </section>
                ) : (
                  <section className="panel customer-details specs">
                    {q && <PrintSettings q={q} />}
                    {q?.machine?.profile && (
                      <p>
                        Профиль · {q.machine.profile}
                        {q.machine.nozzle
                          ? " · Сопло " + q.machine.nozzle + " мм"
                          : ""}
                      </p>
                    )}
                    {children}
                  </section>
                )}
              </div>
              {!job && <Beds o={o} names={names} />}
            </div>
          )}
          {selected === tab && page === "parts" && (
            <section className="panel customer-details">
              <h2>Состав партии</h2>
              {q ? (
                <>
                  <PrintSettings q={q} />
                  {q.request.parts.map((p, i) => (
                    <details key={p.partId}>
                      <summary>Деталь {i + 1} · Идентификаторы</summary>
                      <p>Модель · {q.modelVersionId}</p>
                      <p>Деталь · {p.partId}</p>
                      <p>
                        Катушки ·{" "}
                        {[p.spoolId, ...(p.paint?.spools ?? [])].join(", ")}
                      </p>
                    </details>
                  ))}
                </>
              ) : (
                info
              )}
            </section>
          )}
          {selected === tab && page === "payment" && (
            <section className="panel customer-details">
              <h2>Оплата · {status(o.paymentState)}</h2>
              <Costs total={o.total} refund={o.refunded} />
              <a href={"/operator/payments?order=" + o.id}>Сверка платежа</a>
            </section>
          )}
          {selected === tab && page === "shipping" && (
            <div className="stack">
              <Delivery o={o} />
              {o.trackingNumber && (
                <div className="line">
                  <p>
                    {o.carrier} · {o.trackingNumber}
                  </p>
                  <button
                    className="outlined"
                    onClick={() =>
                      navigator.clipboard.writeText(o.trackingNumber!)
                    }
                  >
                    Скопировать трек
                  </button>
                </div>
              )}
            </div>
          )}
          {selected === tab && page === "history" && (
            <section className="panel">
              <h2>История заказа</h2>
              {o.history.length ? (
                o.history.map((x, i) => (
                  <p key={i}>
                    {date(x.at)} · {status(x.state)}
                  </p>
                ))
              ) : (
                <p>Событий пока нет</p>
              )}
            </section>
          )}
        </div>
      ))}
    </div>
  );
}
