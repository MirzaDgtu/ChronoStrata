import type { S, Part } from "@/shared/core";
import { decodePositions, scalePart } from "./positions";
import { binarySTL } from "./stl";

export function download(file: File) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(file);
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function saveModel(name: string, geometry: S["Geometry"], rows: Part[]) {
  const points = geometry.positionsF32
    ? decodePositions(geometry.positionsF32)
    : new Float32Array(geometry.positions ?? []);
  let length = 0;
  for (const part of geometry.parts ?? []) {
    const row = rows.find((r) => r.partId === part.partId);
    if (row) length += part.count * 3;
  }
  const selected = new Float32Array(length);
  let offset = 0;
  for (const part of geometry.parts ?? []) {
    const row = rows.find((r) => r.partId === part.partId);
    if (!row) continue;
    scalePart(points, part, row.sizeMm);
    selected.set(
      points.subarray(part.start * 3, (part.start + part.count) * 3),
      offset,
    );
    offset += part.count * 3;
  }
  const filename = name.replace(/\.(stl|3mf)$/i, "") + "-print.stl";
  download(new File([binarySTL(selected)], filename, { type: "model/stl" }));
}
