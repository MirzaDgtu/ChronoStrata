import { test } from "node:test";
import assert from "node:assert/strict";
import { fleet, shiftTasks } from "../src/shared/shift.ts";

test("Просроченная отправка идёт первой, закрытые заказы не требуют действий", () => {
  const d = {
    reviews: ["review"],
    payments: ["payment"],
    paymentOrders: { payment: "check" },
  };
  const tasks = shiftTasks(
    d,
    [
      { id: "check", paymentId: "payment", state: "manual_review" },
      { id: "qc", state: "quality_control", shipAt: "2027-01-02" },
      { id: "done", state: "shipped", shipAt: "2026-01-01" },
      { id: "late", state: "ready_to_ship", shipAt: "2026-01-01" },
    ],
    "2026-12-01",
  );
  assert.deepEqual(
    tasks.map((t) => t.href),
    [
      "/operator/orders/late/shipping",
      "/operator/payments?order=check",
      "/operator/orders/qc/quality",
      "/operator/quotes/review",
    ],
  );
});

const printers = [
  { id: "a", name: "A", state: "active" },
  { id: "b", name: "B", state: "maintenance" },
];
test("Смена показывает печать перед допечаткой и сохраняет машины без заданий", () => {
  const machines = fleet(printers, [
    {
      jobs: ["completed", "queued", "cancelled", "failed", "printing"].map(
        (state) => ({ printerId: "a", state }),
      ),
    },
  ]);
  assert.deepEqual(
    machines.map((m) => m.jobs.map((x) => x.job.state)),
    [["printing", "failed", "queued"], []],
  );
  assert.equal(machines[1].state, "maintenance");
});
test("Задания без справочника и без принтера остаются доступны", () => {
  assert.deepEqual(
    fleet(undefined, [
      { jobs: [{ printerId: "x", state: "assigned" }, { state: "queued" }] },
    ]).map((m) => m.id),
    ["x", ""],
  );
});
