import type { Order, S } from "./core";

type Machine = {
  id: string;
  name: string;
  state: "active" | "inactive" | "maintenance" | "unknown";
  jobs: { order: Order; job: S["Job"] }[];
};

const priority = { printing: 0, failed: 1, assigned: 2, queued: 3 };

export function fleet(printers: S["Dashboard"]["printers"], orders: Order[]) {
  const machines = new Map<string, Machine>();
  for (const printer of printers ?? [])
    machines.set(printer.id, { ...printer, jobs: [] });
  for (const order of orders) {
    for (const job of order.jobs ?? []) {
      if (job.state === "cancelled" || job.state === "completed") continue;
      const id = job.printerId ?? "";
      if (!machines.has(id))
        machines.set(id, {
          id,
          name: id ? "Принтер " + id.slice(0, 8) : "Без принтера",
          state: "unknown",
          jobs: [],
        });
      machines.get(id)!.jobs.push({ order, job });
    }
  }
  for (const machine of machines.values()) {
    machine.jobs.sort(
      (a, b) =>
        priority[a.job.state as keyof typeof priority] -
        priority[b.job.state as keyof typeof priority],
    );
  }
  return [...machines.values()];
}

export const jobLink = (order: Order, job: S["Job"]) =>
  "/operator/orders/" + order.id + "/jobs/" + job.id;
export function shiftTasks(d: S["Dashboard"], orders: Order[], at: string) {
  const tasks: {
    id: string;
    title: string;
    action: string;
    href: string;
    late: boolean;
    rank: number;
    due: number;
    context: string;
  }[] = [];
  const now = Date.parse(at);
  const names = new Map(d.printers?.map((p) => [p.id, p.name]));
  for (const o of orders) {
    const due = Date.parse(o.shipAt);
    const href = "/operator/orders/" + o.id;
    const late = due < now;
    const add = (
      rank: number,
      title: string,
      action: string,
      path = href,
      context = "Заказ",
    ) =>
      tasks.push({
        id: o.id,
        title,
        action,
        href: path,
        context,
        rank,
        due,
        late,
      });
    if (o.state === "manual_review") {
      if (!d.payments.includes(o.paymentId))
        add(1, "Заказ требует проверки", "Проверить заказ");
      continue;
    }
    if (o.state === "ready_to_ship") {
      add(2, "Заказ готов к отправке", "К отправке", href + "/shipping");
      continue;
    }
    if (o.state === "quality_control") {
      add(3, "Проверить детали и упаковку", "К контролю", href + "/quality");
      continue;
    }
    if (!["queued", "in_production"].includes(o.state)) continue;
    const jobs = o.paymentState === "succeeded" ? (o.jobs ?? []) : [];
    const job =
      jobs.find((j) => j.state === "failed") ??
      jobs.find((j) => j.state === "assigned") ??
      jobs.find((j) => j.state === "queued");
    if (job) {
      const printer = names.get(job.printerId ?? "");
      const context = printer ? printer + " · Заказ" : "Заказ";
      const path = jobLink(o, job);
      if (job.state === "failed")
        add(0, "Нужна допечатка", "Открыть задание", path, context);
      else if (job.state === "assigned")
        add(4, "Стол назначен", "К запуску", path, context);
      else add(5, "Назначить стол", "К заданию", path, context);
    } else if (late) add(0, "Проверить срок заказа", "Открыть заказ");
  }
  for (const id of d.payments) {
    const order = d.paymentOrders?.[id];
    tasks.push({
      id,
      title: "Проверить платёж",
      context: "Платёж",
      action: "К сверке",
      href: "/operator/payments" + (order ? "?order=" + order : ""),
      late: false,
      rank: 1,
      due: 0,
    });
  }
  for (const id of d.reviews)
    tasks.push({
      id,
      title: "Согласовать расчёт",
      context: "Заявка",
      action: "Рассмотреть",
      href: "/operator/quotes/" + id,
      late: false,
      rank: 6,
      due: 0,
    });
  return tasks.sort(
    (a, b) =>
      Number(b.late) - Number(a.late) ||
      (a.late ? a.due - b.due : 0) ||
      a.rank - b.rank ||
      a.due - b.due,
  );
}
