import test from "node:test";
import assert from "node:assert/strict";
import {
  money,
  weight,
  valid,
  answers,
  operation,
  phoneError,
  consentField,
  localDay,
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
    ФИО: "Иванов Иван",
    Страна: "Россия",
    Улица: "Садовая",
    Дом: "12",
    [consentField]: "Да",
    Город: "Москва",
    Индекс: "101000",
    Телефон: "+79001234567",
    email: "x@example.test",
    Комментарий: " ",
  }))
    f.set(k, v);
  assert.match(answers(f), /Телефон: [+]79001234567/);
  assert.doesNotMatch(answers(f), /Комментарий|email/);
  for (const field of ["Телефон", "ФИО", "Улица", "Дом", consentField]) {
    const saved = f.get(field);
    f.delete(field);
    assert.throws(() => answers(f));
    f.set(field, saved);
  }
  f.set("ФИО", "Иванов");
  assert.throws(() => answers(f));
});
test("a week from today uses the local calendar", () => {
  assert.equal(localDay(7, new Date(2026, 11, 29, 23, 59)), "2027-01-05");
  assert.equal(localDay(7, new Date(2028, 1, 22)), "2028-02-29");
});
import { postalRegion, postalError } from "../src/shared/postal.ts";
test("postal codes must exist and accept delivery", () => {
  assert.equal(postalRegion("101000"), "Москва");
  assert.equal(postalRegion("367000"), "Республика Дагестан");
  for (const code of ["", "123", "abcdef", "999999", "101300"])
    assert.ok(postalError(code));
});
test("required phone accepts Russian formats", () => {
  for (const phone of ["+7 (900) 123-45-67", "89001234567"])
    assert.equal(phoneError(phone), "");
  for (const phone of ["", "123", "89001234567x", "9001234567"])
    assert.ok(phoneError(phone));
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
