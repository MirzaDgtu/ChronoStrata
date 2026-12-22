import {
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
  result.setSize(160, 160, false);
  return result;
}

function geometryFor(quote, geometry) {
  const model = quote.geometry;
  const points = model.positionsF32
    ? decodePositions(model.positionsF32)
    : new Float32Array(model.positions);
  geometry.setAttribute("position", new BufferAttribute(points, 3));
  const colors = new BufferAttribute(new Uint8Array(points.length), 3, true);
  geometry.setAttribute("color", colors);
  const ink = (id) =>
    new Color(tint(quote.plan.colors?.[id]?.split(" · ").at(-1) || "серый"));
  const parts = model.parts?.length
    ? model.parts
    : [{ start: 0, count: points.length / 3, sizeMm: [] }];
  for (const part of parts) {
    const request =
      quote.request.parts.find((p) => p.partId === part.partId) ??
      quote.request.parts[0];
    scalePart(points, part, request?.sizeMm);
    const paint = request?.paint;
    const palette = [ink(request?.spoolId), ...(paint?.spools || []).map(ink)];
    const faces = paint && atob(paint.faces);
    for (let i = part.start; i < part.start + part.count; i += 3) {
      const c = palette[faces?.charCodeAt((i - part.start) / 3)] ?? palette[0];
      for (let j = i; j < i + 3; j++) colors.setXYZ(j, c.r, c.g, c.b);
    }
  }
  // Z is up. Tilt the front view slightly to show depth, then fit the projection.
  geometry.rotateZ(-0.26);
  geometry.rotateX(-Math.PI / 2 + 0.18);
  geometry.center();
  return geometry.boundingBox.getSize(new Vector3());
}

// One offscreen context for the list. Only the finished PNG survives each draw.
/** @param {import("@/shared/core").Offer} quote */
export function thumbnail(quote) {
  if (snapshots.has(quote)) return snapshots.get(quote);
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
    const size = geometryFor(quote, geometry);
    const radius = Math.max(size.x, size.y) * 0.55;
    if (!(radius > 0)) return;
    const camera = new OrthographicCamera(
      -radius,
      radius,
      radius,
      -radius,
      0,
      2 * (size.z + radius),
    );
    camera.position.z = size.z + radius;
    const key = new DirectionalLight(0xfff7ec, 2.5);
    key.position.set(-4, 6, 5);
    const rim = new DirectionalLight(0xe0efff, 2);
    rim.position.set(4, 3, -3);
    scene.add(
      new Mesh(geometry, material),
      key,
      rim,
      new HemisphereLight(0xffffff, 0xc1ccdf, 1.15),
    );
    renderer.render(scene, camera);
    const src = renderer.domElement.toDataURL();
    snapshots.set(quote, src);
    return src;
  } finally {
    geometry.dispose();
    material.dispose();
  }
}
