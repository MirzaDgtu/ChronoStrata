import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { decodePositions, scalePart } from "./positions";
import { tint } from "./help";

const snapshots = new WeakMap();
let renderer;

function createRenderer() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return null;
  const result = new WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
  });

  return result;
}

function geometryFor(model, geometry, requests, colorsById) {
  const points = model.positionsF32
    ? decodePositions(model.positionsF32)
    : new Float32Array(model.positions);
  geometry.setAttribute("position", new BufferAttribute(points, 3));
  const colors = new BufferAttribute(new Uint8Array(points.length), 3, true);
  geometry.setAttribute("color", colors);
  const ink = (id) =>
    new Color(tint(colorsById?.[id]?.split(" · ").at(-1) || "серый"));
  const parts = model.parts?.length
    ? model.parts
    : [{ start: 0, count: points.length / 3, sizeMm: [] }];
  for (const part of parts) {
    const request =
      requests?.find((p) => p.partId === part.partId) ?? requests?.[0];
    scalePart(points, part, request?.sizeMm);
    const paint = request?.paint;
    const palette = request
      ? [ink(request.spoolId), ...(paint?.spools || []).map(ink)]
      : [
          part.color ? new Color(part.color.slice(0, 7)) : ink(),
          ...(model.faceColors || []).map((c) => new Color(c.slice(0, 7))),
        ];
    const slots = request ? paint?.faces : model.faceSlots;
    const faces = slots && atob(slots);
    for (let i = part.start; i < part.start + part.count; i += 3) {
      const c = palette[faces?.charCodeAt((i - part.start) / 3)] ?? palette[0];
      for (let j = i; j < i + 3; j++) colors.setXYZ(j, c.r, c.g, c.b);
    }
  }
  geometry.center();
}

/** @param {import("@/shared/core").Offer} quote */
export function thumbnail(quote) {
  if (!snapshots.has(quote)) {
    const result = render(
      quote.geometry,
      quote.request.parts,
      quote.plan.colors,
      false,
    );
    if (result) snapshots.set(quote, result[0]);
  }
  return snapshots.get(quote);
}

/** @param {import("@/shared/core").S["Model"]} model */
export function modelThumbnails(model) {
  const print = model.printColors;
  const ids = new Set(
    print?.parts.flatMap((p) => [p.spoolId, ...(p.paint?.spools ?? [])]),
  );
  const palette = Object.fromEntries(
    [...ids].map((id, i) => [id, print?.colors?.[i]]),
  );
  return render(model.geometry, print?.parts, palette, true);
}

// Keep one offscreen renderer. Only the finished PNGs survive each draw.
function render(model, requests, colors, library) {
  if (!model?.positions?.length && !model?.positionsF32) return;
  if (renderer === undefined) renderer = createRenderer();
  if (!renderer || renderer.getContext().isContextLost()) return;
  const scene = new Scene();
  const geometry = new BufferGeometry();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    side: DoubleSide,
    roughness: 0.54,
  });
  try {
    geometryFor(model, geometry, requests, colors);
    const mesh = new Mesh(geometry, material);
    const pixels = library ? 384 : 160;
    if (renderer.domElement.width !== pixels)
      renderer.setSize(pixels, pixels, false);
    const key = new DirectionalLight(0xfff7ec, 2.5);
    key.position.set(-4, 6, 5);
    const rim = new DirectionalLight(0xe0efff, 2);
    rim.position.set(4, 3, -3);
    scene.add(mesh, key, rim, new HemisphereLight(0xffffff, 0xc1ccdf, 1.15));
    // Z is up. Preserve the server's XY, XZ, YZ ordering, followed by a tilted view.
    const front = -Math.PI / 2;
    const tilted = [front + 0.32, -0.4];
    const views = library
      ? [[0, 0], [front, 0], [front, front], tilted]
      : [[front + 0.18, -0.26]];
    return views.map(([x, z]) => {
      mesh.rotation.set(x, 0, z);
      const box = new Box3().setFromObject(mesh, true);
      const size = box.getSize(new Vector3());
      const center = box.getCenter(new Vector3());
      const radius = Math.max(size.x, size.y) * 0.55;
      if (!(radius > 0)) return;
      const camera = new OrthographicCamera(
        -radius,
        radius,
        radius,
        -radius,
        0,
        size.z + 2 * radius,
      );
      camera.position.set(center.x, center.y, box.max.z + radius);
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL();
    });
  } finally {
    geometry.dispose();
    material.dispose();
  }
}
