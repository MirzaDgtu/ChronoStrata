import test from "node:test";
import assert from "node:assert/strict";
import {
  money,
  weight,
  valid,
  answers,
  operation,
} from "../src/shared/core.ts";
test("units", () => {
  assert.match(money(125, "RUB"), /1,25/);
  assert.match(weight(1520), /1,52 г/);
});
test("parts", () => {
  let p = { partId: "a", quantity: 1, spoolId: "b" };
  assert.ok(valid([p]));
  assert.ok(!valid([p, p]));
  assert.ok(!valid([{ ...p, quantity: 101 }]));
});
test("answers", () => {
  assert.throws(() => answers(new FormData()));
});
test("retry", () => {
  const op = operation();
  assert.equal(op("a"), op("a"));
  assert.notEqual(op("a"), op("b"));
});
test("a reselected file keeps the key only for identical bytes", () => {
  const key = operation();
  const data = Uint8Array.of(1, 2, 3);
  const first = key(data.buffer);
  assert.equal(key(data.slice().buffer), first);
  assert.notEqual(key(Uint8Array.of(1, 3, 2).buffer), first);
});

test("only answers from visible fields go to the workshop", () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    Условия: "комната",
    Назначение: "рамка",
    Направление: "Москва",
    email: "x@example.test",
    Материал: "PLA",
    Комментарий: "   ",
  }))
    f.set(k, v);
  assert.equal(
    answers(f),
    "Условия: комната\nНазначение: рамка\nНаправление: Москва\nМатериал: PLA",
  );
  f.set("Назначение", "   ");
  assert.throws(() => answers(f));
});
test("every selected part needs a spool and a bounded integer", () => {
  const parts = Array.from({ length: 32 }, (_, i) => ({
    partId: String(i),
    quantity: 100,
    spoolId: "a",
  }));
  assert.equal(valid(parts), true);
  assert.equal(valid([...parts, { ...parts[0], partId: "33" }]), false);
  for (const quantity of [0, -1, 2.5, NaN])
    assert.equal(valid([{ ...parts[0], quantity }]), false);
  assert.equal(valid([{ ...parts[0], spoolId: "" }]), false);
  assert.equal(valid([]), false);
});
test("successful operation never reserves a key for a new action", () => {
  assert.notEqual(operation()("{}"), operation()("{}"));
  const retry = operation();
  const initial = retry("{}");
  retry('{"changed":true}');
  assert.notEqual(initial, retry("{}"));
});
