export async function reduction(file: File, limit: number) {
  if (!/\.stl$/i.test(file.name) || file.size < 84) return null;
  const header = new DataView(await file.slice(80, 84).arrayBuffer());
  const count = header.getUint32(0, true);
  const target = Math.min(500_000, Math.floor((limit - 84) / 50));
  if (84 + 50 * count !== file.size || count <= target || target < 1)
    return null;
  return { count, target };
}

// Merge identical STL vertices without rounding away small gaps. Store
// one-based indices in an open-addressed table to avoid millions of JS objects.
function indexMesh(data: DataView) {
  const n = data.getUint32(80, true) * 3;
  const indices = new Uint32Array(n);
  const positions = new Float32Array(n * 3);
  const bits = new Uint32Array(positions.buffer);
  const table = new Uint32Array(2 ** Math.ceil(Math.log2(n * 1.5)));
  const mask = table.length - 1;
  let used = 0;
  for (let i = 0; i < n; i++) {
    const offset = 96 + Math.floor(i / 3) * 50 + (i % 3) * 12;
    let hash = 0;
    for (let j = 0; j < 3; j++) {
      const value = data.getFloat32(offset + j * 4, true);
      if (!Number.isFinite(value)) throw Error("Некорректная координата STL");
      positions[used * 3 + j] = value || 0;
      hash = Math.imul(hash ^ bits[used * 3 + j], 16777619);
    }
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (table[slot]) {
      const p = (table[slot] - 1) * 3;
      if (
        positions[p] === positions[used * 3] &&
        positions[p + 1] === positions[used * 3 + 1] &&
        positions[p + 2] === positions[used * 3 + 2]
      )
        break;
      slot = (slot + 1) & mask;
    }
    if (!table[slot]) table[slot] = ++used;
    indices[i] = table[slot] - 1;
  }
  return { indices, positions: positions.subarray(0, used * 3) };
}

export async function simplify(buffer: ArrayBuffer, target: number) {
  const { MeshoptSimplifier } = await import("meshoptimizer");
  await MeshoptSimplifier.ready;
  const { indices, positions: p } = indexMesh(new DataView(buffer));
  const [faces] = MeshoptSimplifier.simplify(indices, p, 3, target * 3, 1);
  if (!faces.length || faces.length > target * 3)
    throw Error("Не удалось достичь лимита");
  return binarySTL(p, faces);
}

export function binarySTL(p: Float32Array, faces?: Uint32Array) {
  const count = faces?.length ?? p.length / 3;
  const vertex = (i: number) => (faces ? faces[i] : i) * 3;
  const out = new DataView(new ArrayBuffer(84 + 50 * (count / 3)));
  let offset = 84;
  for (let i = 0; i < count; i += 3) {
    const a = vertex(i),
      b = vertex(i + 1),
      c = vertex(i + 2);
    const ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a],
      vy = p[c + 1] - p[a + 1],
      vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    const length = Math.hypot(x, y, z);
    if (!length) continue;
    out.setFloat32(offset, x / length, true);
    out.setFloat32(offset + 4, y / length, true);
    out.setFloat32(offset + 8, z / length, true);
    for (let j = 0; j < 9; j++)
      out.setFloat32(
        offset + 12 + j * 4,
        p[vertex(i + Math.floor(j / 3)) + (j % 3)],
        true,
      );
    offset += 50;
  }
  if (offset === 84) throw Error("Пустая сетка");
  out.setUint32(80, (offset - 84) / 50, true);
  return offset === out.byteLength ? out.buffer : out.buffer.slice(0, offset);
}
