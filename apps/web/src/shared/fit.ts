import type { Part, S } from "./core";

export function resizeBatch(all: Part[], included: Part[], sizes: number[][]) {
  const changes = new Map(included.map((p, i) => [p.partId, sizes[i]]));
  return {
    parts: all.map((p) =>
      changes.has(p.partId) ? { ...p, sizeMm: changes.get(p.partId) } : p,
    ),
    beforeFit: all.map(({ partId, sizeMm }) => ({ partId, sizeMm })),
    printView: true,
    confirmed: false,
  };
}

export function undoFit(
  all: Part[],
  before: Pick<Part, "partId" | "sizeMm">[],
) {
  return {
    parts: all.map((p) => ({
      ...p,
      sizeMm: before.find((b) => b.partId === p.partId)?.sizeMm,
    })),
    beforeFit: undefined,
    confirmed: false,
  };
}

export type Adjustment = {
  bed?: number[];
  scale?: number;
  sizes?: number[][];
};

// Layout can rotate each part in XY, but all parts need the same printer.
export function fit(
  parts: number[][],
  beds?: number[][],
): Adjustment | undefined {
  if (!beds || !parts.length) return;
  let best = 0;
  let bed: number[] | undefined;
  for (const candidate of beds) {
    const [width, depth, height] = candidate;
    let scale = 1;
    for (const [x, y, z] of parts) {
      const xy = Math.max(
        Math.min(width / x, depth / y),
        Math.min(width / y, depth / x),
      );
      scale = Math.min(scale, xy, height / z);
    }
    if (scale === 1) return;
    if (scale > best) {
      bed = candidate;
      best = scale;
    }
  }
  if (!bed) return {};
  const sizes = parts.map((part) =>
    part.map((mm) => Number((mm * best).toFixed(3))),
  );
  if (sizes.some((part) => part.some((mm) => mm < 0.001 || mm > 2000)))
    return { bed };
  return { bed, scale: best, sizes };
}

export function checkBatch(
  parts: Part[],
  originals: { partId: string; sizeMm: number[] }[],
  spools: S["AvailableSpool"][],
) {
  const selected = parts.map((p) => spools.find((s) => s.id === p.spoolId));
  const first = selected[0];
  if (!first) return;
  if (selected.some((s) => s?.material !== first.material))
    return { mixed: true };
  const sizes = parts.map(
    (p) => p.sizeMm ?? originals.find((o) => o.partId === p.partId)?.sizeMm,
  );
  const dimensions = sizes.filter((s): s is number[] => !!s);
  if (dimensions.length !== parts.length) return;
  const adjustment = fit(dimensions, first.usableSizesMm);
  if (adjustment) return { adjustment, dimensions, material: first.material };
}
