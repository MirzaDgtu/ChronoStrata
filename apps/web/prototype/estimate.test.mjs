import assert from "node:assert/strict";
import test from "node:test";
import { estimate } from "./estimate.js";

test("shows the example gear total in kopecks, including delivery once", () => {
  assert.deepEqual(estimate([84, 84, 32], 1), { print: 55240, delivery: 35000, total: 90240 });
  assert.equal(estimate([84, 84, 32], 2).total, 144914);
});

test("uses two beds for six drill parts and rounds dimensions up", () => {
  assert.equal(estimate([45, 45, 10], 6).print, 34635);
  assert.equal(estimate([44.5, 44.5, 9.5], 4).print, 22219);
});

test("requires room for the grid gap and at most thirty days of printing", () => {
  assert.ok(estimate([98, 98, 100], 1));
  assert.equal(estimate([98.01, 98, 100], 1), null);
  assert.equal(estimate([10, 10, 100.1], 1), null);
  assert.equal(estimate([98, 98, 100], 100), null);
  assert.equal(estimate([0, 10, 10], 1), null);
  assert.equal(estimate([10, 10, 10], 101), null);
});
