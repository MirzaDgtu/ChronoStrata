import test from "node:test";
import assert from "node:assert/strict";
import { stroke } from "../src/features/paint.ts";
test("brush compacts unused slots and preserves triangle IDs", () => {
  let p = stroke(undefined, 500000, new Set([0, 499999]), "blue");
  p = stroke(p, 500000, new Set([1]), "red");
  p = stroke(p, 500000, new Set([0, 499999]), "");
  assert.deepEqual(p.spools, ["red"]);
  assert.equal(atob(p.faces).slice(0, 3), "\0\x01\0");
  assert.equal(stroke(p, 500000, new Set([1]), ""), undefined);
});
test("base plus three colors occupy all four slots", () => {
  let p;
  for (let i = 0; i < 3; i++) p = stroke(p, 5, new Set([i]), String(i));
  assert.throws(() => stroke(p, 5, new Set([4]), "extra"));
});
