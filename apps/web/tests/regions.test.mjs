import test from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { buildRegions } from "../src/features/regions.js";

function fixture(z) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        1,
        0,
        1,
        0,
        0,
        1,
        1,
        0,
        0,
        1,
        0,
        1,
        1,
        0,
        1,
        0,
        0,
        2,
        0,
        z,
        2,
        0,
        z,
        3,
        0,
        z,
        3,
        1,
        z,
      ],
      3,
    ),
  );
  geometry.computeVertexNormals();
  return buildRegions(geometry);
}

test("relief wraps convex edges and stops at inward seams from either side", () => {
  const fill = fixture(0.2);
  assert.deepEqual(fill(0, 6), new Set([0, 1]));
  assert.deepEqual(fill(2, 6), new Set([2]));
  assert.deepEqual(fill(0, 15), new Set([0, 1, 2]));
  assert.deepEqual(fixture(-0.2)(0, 6), new Set([0, 1, 2]));
});
test("part and color fills require a shared edge", () => {
  const fill = fixture(1);
  assert.deepEqual(fill(0, 180), new Set([0, 1, 2]));
  assert.deepEqual(fill(0, 180, "aaba"), new Set([0, 1]));
  assert.deepEqual(fill(2, 180, "aaba"), new Set([2]));
});
