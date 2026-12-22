import { ExtrudeGeometry, Group, Mesh, Path, Shape } from "three";

const tau = 2 * Math.PI;
const teeth = 22;

function circle(radius, x = 0, y = 0) {
  return new Path().absarc(x, y, radius, 0, tau);
}

// Each tooth is twisted gradually along Z. The bore and bolt holes stay straight.
function rim() {
  const shape = new Shape();
  const profile = [
    [-0.5, 34.9],
    [-0.4, 34.9],
    [-0.35, 35.1],
    [-0.31, 35.6],
    [-0.265, 37.8],
    [-0.215, 39.5],
    [-0.146, 41.4],
    [0, 41.4],
    [0.146, 41.4],
    [0.215, 39.5],
    [0.265, 37.8],
    [0.31, 35.6],
    [0.35, 35.1],
    [0.4, 34.9],
  ];
  for (let i = 0; i < teeth; i++) {
    for (const [offset, r] of profile) {
      const a = ((i + offset) * tau) / teeth;
      const x = Math.cos(a) * r,
        y = Math.sin(a) * r;
      if (i === 0 && offset === profile[0][0]) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
  }
  shape.closePath();
  shape.holes.push(circle(31.5));
  const geometry = extrude(shape, -12, 12, 16);
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      y = vertices.getY(i);
    const a = vertices.getZ(i) * 0.013;
    vertices.setXY(
      i,
      x * Math.cos(a) - y * Math.sin(a),
      x * Math.sin(a) + y * Math.cos(a),
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

function extrude(shape, bottom, top, steps = 1) {
  const bevel = 0.6;
  return new ExtrudeGeometry(shape, {
    depth: top - bottom - 2 * bevel,
    steps,
    curveSegments: 64,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
  }).translate(0, 0, bottom + bevel);
}

function web() {
  const disc = new Shape().absarc(0, 0, 31.4, 0, tau);
  disc.holes.push(circle(13.8));
  for (let i = 0; i < 6; i++) {
    const a = (tau * i) / 6;
    disc.holes.push(circle(6.15, Math.cos(a) * 22.5, Math.sin(a) * 22.5));
  }
  return extrude(disc, -8, 6);
}

function hub() {
  const boss = new Shape().absarc(0, 0, 13.8, 0, tau);
  const angle = Math.asin(2.9 / 8.1);
  const bore = new Path().absarc(0, 0, 8.1, angle, tau - angle);
  bore.lineTo(10.7, -2.9);
  bore.lineTo(10.7, 2.9);
  bore.closePath();
  boss.holes.push(bore);
  return extrude(boss, -12, 20);
}

export function exampleGear(material) {
  const part = new Group();
  for (const shape of [rim(), web(), hub()]) {
    part.add(new Mesh(shape, material));
  }
  part.position.z = 0;
  return part;
}
