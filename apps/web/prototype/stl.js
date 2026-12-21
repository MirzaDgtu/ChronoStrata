const MAX_BYTES = 32 * 1024 * 1024;
const MAX_FACES = 100_000;
const INVALID = "Не удалось прочитать STL. Проверьте файл или экспортируйте модель заново.";
const TOO_MANY = "В модели больше 100 000 треугольников. Упростите сетку.";

// Preview only. The server checks the model independently before confirmation.
export function readSTL(buffer) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) throw new Error(INVALID);
  if (buffer.byteLength > MAX_BYTES) throw new Error("Размер STL превышает 32 МиБ.");

  const view = new DataView(buffer);
  const count = view.byteLength >= 84 ? view.getUint32(80, true) : 0;
  // A binary STL header can also start with "solid".
  const vertices = 84 + 50 * count === view.byteLength
    ? readBinary(view, count)
    : readAscii(new TextDecoder().decode(buffer));

  if (!vertices.length) throw new Error(INVALID);
  for (const value of vertices) {
    if (!Number.isFinite(value) || Math.abs(value) > 1e6) {
      throw new Error("В STL есть недопустимые координаты. Проверьте масштаб модели.");
    }
  }
  return vertices;
}

function readBinary(view, count) {
  if (count > MAX_FACES) throw new Error(TOO_MANY);
  const vertices = new Float32Array(count * 9);
  for (let face = 0; face < count; face++) {
    const start = 84 + 50 * face;
    if (view.getUint16(start + 48, true) !== 0) throw new Error(INVALID);
    // Skip the stored normal, as in the server parser.
    for (let i = 0; i < 9; i++) {
      vertices[face * 9 + i] = view.getFloat32(start + 12 + i * 4, true);
    }
  }
  return vertices;
}

function readAscii(text) {
  const lines = text.matchAll(/[^\r\n]+/g);
  function nextLine() {
    for (let entry = lines.next(); !entry.done; entry = lines.next()) {
      const line = entry.value[0].trim();
      if (line.length > 1024) throw new Error(INVALID);
      if (line) return line;
    }
    return "";
  }

  if (!/^solid(?:\s|$)/.test(nextLine())) throw new Error(INVALID);
  const vertices = [];
  const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  for (let line = nextLine(); !/^endsolid(?:\s|$)/.test(line); line = nextLine()) {
    if (!/^facet\s+normal\s/.test(line) || !/^outer\s+loop$/.test(nextLine())) {
      throw new Error(INVALID);
    }
    if (vertices.length >= MAX_FACES * 9) throw new Error(TOO_MANY);
    for (let i = 0; i < 3; i++) {
      const [label, ...coords] = nextLine().split(/\s+/);
      if (label !== "vertex" || coords.length !== 3 || !coords.every(v => number.test(v))) {
        throw new Error(INVALID);
      }
      vertices.push(Number(coords[0]), Number(coords[1]), Number(coords[2]));
    }
    if (nextLine() !== "endloop" || nextLine() !== "endfacet") throw new Error(INVALID);
  }
  if (nextLine()) throw new Error(INVALID);
  return new Float32Array(vertices);
}
