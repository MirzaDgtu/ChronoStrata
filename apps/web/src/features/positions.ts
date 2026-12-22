// STL stores XYZ as little-endian float32 triples, three per triangle.
export function decodePositions(encoded: string) {
  const raw = atob(encoded);
  if (!raw.length || raw.length % 36) throw Error("Invalid STL coordinates");
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const values = new Float32Array(bytes.buffer);
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < values.length; i++)
      values[i] = view.getFloat32(i * 4, true);
  }
  return values;
}

// Both the viewer and STL export resize each part around its own bounding box.
export function scalePart(
  points: Float32Array,
  { start, count, sizeMm }: { start: number; count: number; sizeMm: number[] },
  target?: number[],
) {
  if (!target || target === sizeMm) return;
  for (let axis = 0; axis < 3; axis++) {
    if (!sizeMm[axis] || sizeMm[axis] === target[axis]) continue;
    let min = Infinity,
      max = -Infinity;
    const end = (start + count) * 3;
    for (let i = start * 3 + axis; i < end; i += 3) {
      min = Math.min(min, points[i]);
      max = Math.max(max, points[i]);
    }
    const center = (min + max) / 2;
    for (let i = start * 3 + axis; i < end; i += 3)
      points[i] = center + ((points[i] - center) * target[axis]) / sizeMm[axis];
  }
}
