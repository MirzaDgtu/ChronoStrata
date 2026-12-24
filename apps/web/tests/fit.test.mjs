import test from "node:test";
import assert from "node:assert/strict";
import { fit, checkBatch, resizeBatch, undoFit } from "../src/shared/fit.ts";

test("changing material rechecks its own profiles", () => {
  const originals = [{ partId: "a", sizeMm: [110, 30, 20] }];
  const spools = [
    { id: "1", material: "PLA", usableSizesMm: [[98, 98, 100]] },
    { id: "2", material: "ABS", usableSizesMm: [[120, 120, 120]] },
  ];
  const parts = [{ partId: "a", spoolId: "1" }];
  assert.ok(checkBatch(parts, originals, spools).adjustment.sizes);
  parts[0].spoolId = "2";
  assert.equal(checkBatch(parts, originals, spools), undefined);
});

test("fit and undo preserve paint, excluded parts and subsequent quantity edits", () => {
  const all = [
    {
      partId: "a",
      paint: { faces: "AQ==" },
      sizeMm: [120, 30, 20],
      quantity: 1,
    },
    { partId: "b", sizeMm: [300, 20, 20] },
  ];
  const adjusted = resizeBatch(all, [all[0]], [[60, 15, 10]]);
  assert.equal(adjusted.confirmed, false);
  assert.equal(adjusted.parts[1], all[1]);
  adjusted.parts[0].quantity = 3;
  const restored = undoFit(adjusted.parts, adjusted.beforeFit);
  assert.deepEqual(restored.parts, [{ ...all[0], quantity: 3 }, all[1]]);
});

test("Moon fits after proportional reduction within usable dimensions", () => {
  const beds = [[98, 98, 100]];
  const result = fit([[106.0225067, 99.707092, 89.60876]], beds);
  assert.equal(result.sizes[0][0], 98);
  assert.ok(Math.abs(result.scale - 0.92433) < 0.0001);
  assert.equal(fit(result.sizes, beds), undefined);
});
test("rotation on the bed needs no resize, Z stays vertical", () => {
  assert.equal(fit([[60, 98, 100]], [[98, 60, 100]]), undefined);
  assert.equal(fit([[60, 98, 101]], [[98, 60, 100]]).scale, 100 / 101);
});
test("all parts must share a real profile and a common scale", () => {
  const result = fit(
    [
      [100, 100, 50],
      [40, 40, 100],
    ],
    [
      [100, 100, 50],
      [80, 80, 100],
    ],
  );
  assert.deepEqual(result.sizes, [
    [80, 80, 40],
    [32, 32, 80],
  ]);
});
test("no profile or unprintably small result cannot be applied", () => {
  assert.equal(fit([[20, 30, 40]], []).sizes, undefined);
  assert.equal(fit([[0.001, 200, 40]], [[98, 98, 100]]).sizes, undefined);
  assert.equal(fit([[20, 30, 40]], undefined), undefined);
});
