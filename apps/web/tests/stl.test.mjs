import test from "node:test";
import assert from "node:assert/strict";
import { Mesh, SphereGeometry } from "three";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { reduction, simplify } from "../src/features/stl.ts";

function fixture(count, size = 84 + 50 * count, name = "part.stl") {
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(80, count, true);
  return new File([bytes], name);
}

test("only offer reduction for exact binary STL exceeding either limit", async () => {
  const limit = 32 * 1048576;
  assert.equal(await reduction(fixture(500000), limit), null);
  assert.deepEqual(await reduction(fixture(500001), limit), {
    count: 500001,
    target: 500000,
  });
  assert.deepEqual(await reduction(fixture(20), 1083), {
    count: 20,
    target: 19,
  });
  assert.equal(await reduction(fixture(20, 1083), 900), null);
  assert.equal(await reduction(fixture(20, 1084, "part.3mf"), 900), null);
});

test("produce a smaller binary STL with finite coordinates and unit normals", async () => {
  const mesh = new Mesh(new SphereGeometry(10, 60, 40));
  const data = new STLExporter().parse(mesh, { binary: true });
  const result = new DataView(await simplify(data.buffer, 1200));
  const count = result.getUint32(80, true);
  assert.ok(count > 0 && count <= 1200);
  assert.equal(result.byteLength, 84 + 50 * count);
  for (let i = 84; i < result.byteLength; i += 50) {
    const f = Array.from({ length: 12 }, (_, j) =>
      result.getFloat32(i + j * 4, true),
    );
    assert.ok(f.every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...f.slice(0, 3)) - 1) < 1e-5);
  }
  data.setFloat32(96, NaN, true);
  await assert.rejects(simplify(data.buffer, 1200));
});
