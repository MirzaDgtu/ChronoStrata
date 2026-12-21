import assert from "node:assert/strict";
import test from "node:test";
import { readSTL } from "./stl.js";

const xyz = [0, 0, 0, 10, -0.5, 0, 0, 20, 3];
const facet = `facet normal 0 0 1
  outer loop
    vertex 0 0 0
    vertex 1e1 -.5 0
    vertex 0 20 3
  endloop
endfacet
`;
const encode = text => new TextEncoder().encode(text).buffer;
const ascii = body => encode(`solid sample\n${body}endsolid sample\n`);

function binary(count) {
  const buffer = new ArrayBuffer(84 + 50 * count);
  const view = new DataView(buffer);
  new Uint8Array(buffer).set(new TextEncoder().encode("solid sample"));
  view.setUint32(80, count, true);
  for (let face = 0; face < count; face++) {
    xyz.forEach((v, i) => view.setFloat32(96 + 50 * face + 4 * i, v, true));
  }
  return buffer;
}

test("reads XYZ from multiple ASCII and binary facets including solid-prefixed headers", () => {
  const expected = new Float32Array([...xyz, ...xyz]);
  assert.deepEqual(readSTL(ascii(facet.repeat(2).replaceAll("\n", "\r\n"))), expected);
  assert.deepEqual(readSTL(binary(2)), expected);
});

test("rejects empty, truncated and malformed files", () => {
  for (const bad of [
    new ArrayBuffer(0), binary(0), binary(1).slice(0, -1),
    encode("unknown"), ascii(""), encode("solid sample\n" + facet),
    ascii(facet.replace("vertex 0 20 3", "")), ascii(facet.replace("endloop", "")),
    ascii(facet.replace("1e1", "0xff")), ascii(facet + "endsolid\n"),
  ]) {
    assert.throws(() => readSTL(bad), /STL/);
  }
});

test("rejects non-finite or out-of-range coordinates", () => {
  for (const value of [Infinity, -Infinity, NaN, 1_000_001]) {
    const raw = binary(1);
    new DataView(raw).setFloat32(96, value, true);
    assert.throws(() => readSTL(raw), /координаты/);
    assert.throws(() => readSTL(ascii(facet.replace("1e1", String(value)))), /STL/);
  }
  assert.throws(() => readSTL(ascii(facet.replace("1e1", "1e400"))), /координаты/);
});

test("enforces file size and triangle limits for local previews", () => {
  assert.throws(() => readSTL(new ArrayBuffer(32 * 1024 * 1024 + 1)), /32 МиБ/);
  assert.equal(readSTL(binary(100_000)).length, 900_000);
  assert.throws(() => readSTL(binary(100_001)), /100 000/);
  assert.throws(() => readSTL(ascii(facet.repeat(100_001))), /100 000/);
});
