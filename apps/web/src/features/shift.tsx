import {
  ArrowRight,
  ChevronRight,
  CircleCheck,
  Plus,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { short, status, type Order, type S } from "@/shared/core";
import { fleet, shiftTasks, jobLink } from "@/shared/shift";
import { ShiftTabs } from "./shift-tabs";
import "./shift.css";
function Printer({ printing }: { printing: boolean }) {
  return (
    <svg
      className="machine-icon"
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.4"
    >
      <path d="M9 53V10Q9 6 13 6H51Q55 6 55 10V53M15 52V12H49V52M10 21H54M5 53H59V59H5Z M12 47H52M44 56H51" />
      <path fill="var(--surface,white)" d="M25 16H39V25H25Z M29 25H35L32 30Z" />
      {printing && (
        <path stroke="var(--accent)" d="M22 44H42M22 40H42M26 36H38M30 32H34" />
      )}
    </svg>
  );
}

function time(value: string) {
  return new Date(value).toLocaleString("ru", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function MachineCard({
  machine,
  partial,
}: {
  machine: ReturnType<typeof fleet>[number];
  partial: boolean;
}) {
  const { name, jobs, state } = machine;
  const current = jobs[0];
  const printing = current?.job.state === "printing";
  const label =
    state === "maintenance"
      ? "На обслуживании"
      : state === "inactive"
        ? "Отключён"
        : state === "unknown"
          ? "Нет данных"
          : printing
            ? "Печатает"
            : current?.job.state === "failed"
              ? "Допечатка"
              : current
                ? status(current.job.state)
                : partial
                  ? "Загрузка неизвестна"
                  : "Нет заданий";
  const rows = jobs.map(({ order, job }) => {
    const total = job.parts?.reduce((n, p) => n + p.quantity, 0);
    const good = job.parts?.reduce((n, p) => n + (p.good ?? 0), 0);
    return (
      <a key={job.id} className="work-row" href={jobLink(order, job)}>
        <span>
          Заказ {short(order.id)}
          <small>
            {job.state === "failed" ? "Допечатка" : status(job.state)}
            {total ? " · Годно " + good + " из " + total : ""}
          </small>
        </span>
        <ChevronRight />
      </a>
    );
  });
  return (
    <article className="panel machine">
      <div className="machine-head">
        <div>
          <span
            className={
              "machine-label " +
              (state !== "active" ? state : (current?.job.state ?? ""))
            }
          >
            {label}
          </span>
          <h3>{name}</h3>
        </div>
        <Printer printing={printing} />
      </div>
      {rows[0]}
      {rows.length > 1 && (
        <details>
          <summary>
            Ещё заданий · {rows.length - 1}
            <Plus />
          </summary>
          {rows.slice(1)}
        </details>
      )}
    </article>
  );
}

function TaskRow({
  task,
  primary = false,
}: {
  task: ReturnType<typeof shiftTasks>[number];
  primary?: boolean;
}) {
  return (
    <div className="work-task">
      <div>
        <strong>{task.title}</strong>
        <small>
          {task.context} {short(task.id)}
          {task.due > 0 && (
            <>
              {" "}
              ·{" "}
              <span className={task.late ? "missed" : ""}>
                {task.late ? "Срок отправки прошёл · " : "Отправить до "}
                {time(new Date(task.due).toISOString())}
              </span>
            </>
          )}
        </small>
      </div>
      <a href={task.href} className={primary ? "primary" : "outlined"}>
        {task.action}
        <ArrowRight />
      </a>
    </div>
  );
}

export function Shift({
  dashboard: d,
  orders,
  at,
  errors,
  children,
}: {
  dashboard: S["Dashboard"];
  orders: Order[];
  at: string;
  errors: string[];
  children: ReactNode;
}) {
  const machines = fleet(d.printers, orders);
  const tasks = shiftTasks(d, orders, at);
  const partial = errors.length > 0;
  return (
    <div className="dispatch">
      {partial && (
        <p role="alert">
          <TriangleAlert /> Сводка неполная. Не удалось загрузить заказы{" "}
          {errors.map(short).join(", ")}. Обновите данные.
        </p>
      )}
      <section className="panel work-now">
        {tasks.length ? (
          <>
            <h2>Требуют внимания · {tasks.length}</h2>
            {tasks.slice(0, 3).map((task, i) => (
              <TaskRow
                key={task.href + task.id}
                task={task}
                primary={i === 0}
              />
            ))}
            {tasks.length > 3 && (
              <details>
                <summary>
                  Остальные задачи · {tasks.length - 3}
                  <Plus />
                </summary>
                {tasks.slice(3).map((task) => (
                  <TaskRow key={task.href + task.id} task={task} />
                ))}
              </details>
            )}
          </>
        ) : (
          <h2 className="line">
            <CircleCheck />
            {partial
              ? "Дождитесь полной сводки"
              : "Задач для оператора пока нет"}
          </h2>
        )}
      </section>
      <ShiftTabs dashboard={d} orders={orders} at={at} partial={partial}>
        <section className="work-section">
          <div className="line">
            <h2>Парк принтеров</h2>
            <a href="/operator/production?focus=all">Очередь печати →</a>
          </div>
          {!d.printers && (
            <p>
              Список принтеров недоступен. Показаны только сведения из заданий.
            </p>
          )}
          {d.printers?.length === 0 && (
            <p>
              Принтеров пока нет.{" "}
              {d.role === "administrator" && (
                <a href="/operator/settings?tab=printers">Добавить принтер</a>
              )}
            </p>
          )}
          {!!machines.length && (
            <div className="machine-list">
              {machines.map((m) => (
                <MachineCard key={m.id} machine={m} partial={partial} />
              ))}
            </div>
          )}
        </section>
      </ShiftTabs>
      {children}
    </div>
  );
}
