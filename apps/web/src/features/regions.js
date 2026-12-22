// One directed edge per vertex of the non-indexed triangle soup.
// Hash buckets avoid allocating a string or an object per edge on large STLs.
export function buildRegions(geometry) {
  const { position, normal } = geometry.attributes;
  const count = position.count;
  const heads = new Int32Array(count).fill(-1);
  const next = new Int32Array(count);
  const neighbor = new Int32Array(count).fill(-1);
  const crease = new Float32Array(count);
  const p = position.array,
    n = normal.array;
  const bits = new Uint32Array(p.buffer, p.byteOffset, p.length);
  function hash(i) {
    let h = 0;
    for (let k = i * 3; k < i * 3 + 3; k++)
      h = Math.imul(h ^ (p[k] === 0 ? 0 : bits[k]), 16777619);
    // Fold high bits into the bucket index for regular, integer-valued grids.
    return h ^ (h >>> 16);
  }
  function same(a, b) {
    return (
      p[a * 3] === p[b * 3] &&
      p[a * 3 + 1] === p[b * 3 + 1] &&
      p[a * 3 + 2] === p[b * 3 + 2]
    );
  }
  function end(i) {
    return i % 3 === 2 ? i - 2 : i + 1;
  }
  for (let i = 0; i < count; i++) {
    const j = end(i);
    const bucket = ((hash(i) + hash(j)) >>> 0) % count;
    for (let other = heads[bucket]; other !== -1; other = next[other]) {
      if (neighbor[other] !== -1 || !same(i, end(other)) || !same(j, other))
        continue;
      neighbor[i] = Math.floor(other / 3);
      neighbor[other] = Math.floor(i / 3);
      // A vertex above the opposite triangle's plane marks an inward fold.
      // Convex bends stay traversable so the fill wraps around rounded parts.
      let height = 0,
        dot = 0;
      const tip = end(j);
      for (let k = 0; k < 3; k++) {
        height += (p[tip * 3 + k] - p[i * 3 + k]) * n[other * 3 + k];
        dot += n[i * 3 + k] * n[other * 3 + k];
      }
      if (height > 0) crease[i] = crease[other] = 1 - dot;
      break;
    }
    next[i] = heads[bucket];
    heads[bucket] = i;
  }
  return flood(neighbor, crease);
}

function flood(neighbor, crease) {
  return (seed, angle, colors) => {
    const limit = 1 - Math.cos((angle * Math.PI) / 180);
    const faces = new Set([seed]);
    // Set iteration also visits faces appended during traversal.
    for (const face of faces) {
      for (let i = face * 3; i < face * 3 + 3; i++) {
        const other = neighbor[i];
        if (
          other < 0 ||
          (angle < 180 && crease[i] > limit) ||
          colors?.[other] !== colors?.[seed]
        )
          continue;
        faces.add(other);
      }
    }
    return faces;
  };
}
