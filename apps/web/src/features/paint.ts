import type { S } from "@/shared/core";

export type Paint = S["FacePaint"];
export type FillMode = "relief" | "part" | "color";
export type Brush = {
  radius: number;
  fill?: { mode: FillMode; angle: number };
  color: string;
  apply: (faces: Set<number>) => void;
};

export function stroke(
  previous: Paint | undefined,
  count: number,
  faces: Set<number>,
  spool: string,
): Paint | undefined {
  const ids = ["", ...(previous?.spools ?? [])];
  if (!ids.includes(spool)) ids.push(spool);
  if (ids.length > 4) throw Error("Заняты все четыре слота");
  const slot = ids.indexOf(spool);
  const raw = previous ? atob(previous.faces) : "";
  const map = new Uint8Array(count);
  const used = new Set<number>();
  for (let i = 0; i < count; i++) {
    const value = faces.has(i) ? slot : raw.charCodeAt(i) || 0;
    map[i] = value;
    if (value) used.add(value);
  }
  if (!used.size) return undefined;
  const slots = [0, ...[...used].sort()];
  const remap = ids.map((_, i) => slots.indexOf(i));
  for (let i = 0; i < count; i++) map[i] = remap[map[i]];
  let binary = "";
  for (let i = 0; i < count; i += 8192)
    binary += String.fromCharCode(...map.subarray(i, i + 8192));
  return { spools: slots.slice(1).map((i) => ids[i]), faces: btoa(binary) };
}
