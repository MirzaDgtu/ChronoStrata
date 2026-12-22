import test from "node:test";
import assert from "node:assert/strict";
import { decodePositions } from "../src/features/positions.ts";

test("binary STL coordinates preserve vertex order and precision", () => {
  const bytes = Buffer.alloc(36);
  const expected = [1, 2, -3, 0, 0.25, 1, 0, 1, 0];
  expected.forEach((x, i) => bytes.writeFloatLE(x, 4 * i));
  assert.deepEqual([...decodePositions(bytes.toString("base64"))], expected);
  assert.throws(() => decodePositions("AAAA"));
});
