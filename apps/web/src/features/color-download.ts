import { strToU8, zipSync } from "fflate";
import { Color } from "three";
import type { Part, S } from "@/shared/core";
import { decodePositions, scalePart } from "./positions";

// Meshes share a base-material palette. Vertex indexing preserves triangle order.
export function colorFile(
  name: string,
  geometry: S["Geometry"],
  rows: Part[],
  color: (id: string) => string,
  original = false,
) {
  const xyz = geometry.positionsF32
    ? decodePositions(geometry.positionsF32)
    : new Float32Array(geometry.positions ?? []);
  const palette: string[] = [];
  const slot = (value: string) => {
    const hex = "#" + new Color(value).getHexString();
    if (!palette.includes(hex)) palette.push(hex);
    return palette.indexOf(hex);
  };
  const objects: string[] = [],
    items: string[] = [];
  for (const part of geometry.parts ?? []) {
    const row = rows.find((r) => r.partId === part.partId);
    if (!row) continue;
    if (!original) scalePart(xyz, part, row.sizeMm);
    const base = slot(
      original ? (part.color?.slice(0, 7) ?? "#c3c9ce") : color(row.spoolId),
    );
    const extra =
      (original
        ? geometry.faceColors?.map((c) => c.slice(0, 7))
        : row.paint?.spools.map(color)
      )?.map(slot) ?? [];
    const faces = atob(
      (original ? geometry.faceSlots : row.paint?.faces) ?? "",
    );
    const vertices: string[] = [],
      triangles: string[] = [];
    const index = new Map<string, number>();
    const vertex = (offset: number) => {
      const key = `${xyz[offset]},${xyz[offset + 1]},${xyz[offset + 2]}`;
      const existing = index.get(key);
      if (existing !== undefined) return existing;
      const id = vertices.length;
      index.set(key, id);
      vertices.push(
        `<vertex x="${xyz[offset]}" y="${xyz[offset + 1]}" z="${xyz[offset + 2]}"/>`,
      );
      return id;
    };
    for (let i = 0; i < part.count; i += 3) {
      const j = (part.start + i) * 3;
      const ink = extra[faces.charCodeAt(i / 3) - 1];
      triangles.push(
        `<triangle v1="${vertex(j)}" v2="${vertex(j + 3)}" v3="${vertex(j + 6)}"${ink === undefined ? "" : ` pid="1" p1="${ink}"`}/>`,
      );
    }
    const id = objects.length + 2;
    objects.push(
      `<object id="${id}" type="model" pid="1" pindex="${base}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${triangles.join("")}</triangles></mesh></object>`,
    );
    items.push(`<item objectid="${id}"/>`);
  }
  const materials = palette
    .map((c) => `<base name="${c}" displaycolor="${c}"/>`)
    .join("");
  const xml = `<model unit="millimeter" xml:lang="ru-RU" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${materials}</basematerials>${objects.join("")}</resources><build>${items.join("")}</build></model>`;
  const archive = zipSync(
    {
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      "3D/3dmodel.model": strToU8(xml),
    },
    { level: 1 },
  );
  return new File(
    [new Uint8Array(archive)],
    name.replace(/\.(stl|3mf)$/i, "") + "-print.3mf",
    { type: "model/3mf" },
  );
}
