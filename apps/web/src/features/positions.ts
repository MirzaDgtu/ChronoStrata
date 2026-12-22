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
