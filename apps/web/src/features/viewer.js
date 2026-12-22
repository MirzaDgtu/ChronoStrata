import { buildRegions } from "./regions.js";
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  VSMShadowMap,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { facePicker } from "./face-picker.js";
import { exampleGear } from "./gear.js";

// Fine layer lines and contact shading give the demo part a matte, printed finish.
function filament(demo) {
  const material = new MeshStandardMaterial({
    roughness: 0.43,
    side: DoubleSide,
  });
  material.customProgramCacheKey = () => String(demo);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 part;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\npart = position;",
      );
    shader.fragmentShader =
      "varying vec3 part;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float pitch = part.z * 14.95;
        float lines = cos(pitch) * (1.0 - smoothstep(1.2, 4.0, fwidth(pitch)));
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453);
        diffuseColor.rgb *= 0.90 + grain * 0.17 + lines * 0.12;
        ${
          demo
            ? `
          float r = length(part.xy);
          float gap = min(31.0-r, r-14.4);
          float pocket = 1.0 - smoothstep(6.0,12.0,abs(part.z));
          float ao = 1.0 - 0.38 * pocket * exp(-abs(gap)*0.66);
          float a = mod(atan(part.y,part.x) + 0.523599, 1.047198) - 0.523599;
          float hole = length(r * vec2(cos(a),sin(a)) - vec2(22.5,0.0));
          if (hole < 5.9) ao *= 0.33 + 0.67 * smoothstep(-1.0,6.0,abs(part.z));
          if (r < 10.5) ao *= 0.36 + 0.64 * smoothstep(6.0,16.0,abs(part.z-4.0));
          if (r > 34.0) ao *= 0.65 + 0.35 * smoothstep(34.0,38.0,r);
          ao *= (0.94 - 0.004 * part.x + 0.003 * part.y);
          diffuseColor.rgb *= vec3(ao, ao * ao, ao * ao);
        `
            : ""
        }`,
      );
  };
  return material;
}

export function createViewer(canvas, onZoom = (value) => {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new Scene();
  const camera = new OrthographicCamera(-60, 60, 60, -60, 1, 650);
  camera.up.set(0, 0, 1);
  const sun = new DirectionalLight(0xfff8ee, 2.4);
  sun.position.set(-68, -92, 120);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 12;
  sun.shadow.blurSamples = 16;
  Object.assign(sun.shadow.camera, {
    left: -70,
    right: 70,
    top: 70,
    bottom: -70,
    far: 300,
  });
  sun.shadow.normalBias = 0.07;
  sun.shadow.bias = -0.00015;
  const edge = new DirectionalLight(0xfff8f1, 2.15);
  edge.position.set(54, 90, 56);
  scene.add(sun, edge, new HemisphereLight(0xffffff, 0xdad9e2, 1.16));

  const picker = facePicker(renderer, scene, camera);
  let brush, selectPart, panMode;
  let drag, regions, preview, rawColors, savedInks;
  const axes = Array.from(document.querySelectorAll("#axes g"));
  const origin = { yaw: 0.69, elevation: 0.56, zoom: 1, x: 0, y: 0 };
  let view = { ...origin };
  let width, height, part, material, frame;
  const color = new Color();

  function draw() {
    frame = null;
    const { yaw, elevation, zoom } = view;
    const planar = 240 * Math.cos(elevation);
    camera.position.set(
      planar * Math.sin(yaw),
      -planar * Math.cos(yaw),
      240 * Math.sin(elevation),
    );
    camera.lookAt(0, 0, 0);
    camera.translateX(view.x);
    camera.translateY(view.y);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    axes.forEach((axis, index) => {
      const unit = new Vector3()
        .setComponent(index, 1)
        .applyQuaternion(camera.quaternion.clone().invert());
      const x = 27 * unit.x,
        y = -27 * unit.y;
      axis.querySelector("line").setAttribute("x2", x);
      axis.querySelector("line").setAttribute("y2", y);
      axis
        .querySelector("text")
        .setAttribute("transform", `translate(${x * 1.39} ${y * 1.39})`);
    });
  }

  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function resize() {
    clearPreview();
    picker.reset();
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(2, Math.max(1.8, window.devicePixelRatio)));
    renderer.setSize(width, height, false);
    const diameter = Math.min(
      width * (width < 560 ? 0.73 : 0.64),
      height * 0.79,
    );
    const scale = 42 / diameter;
    Object.assign(camera, {
      left: -width * scale,
      right: width * scale,
      top: height * scale,
      bottom: -height * scale,
    });
    invalidate();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function setPart(positions, parts = [], dimensions) {
    clearPreview();
    picker.reset();
    regions = undefined;
    if (part && positions) {
      scene.remove(part);
      part.geometry.dispose();
      if (Array.isArray(part.material))
        part.material.forEach((m) => m.dispose());
      material.dispose();
      part = undefined;
    }
    if (!part) {
      material = filament(!positions);
      material.color.copy(color);
    }
    if (positions) {
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(positions, 3),
      );
      const points = geometry.attributes.position;
      parts.forEach(({ start, count, sizeMm }, i) => {
        const target = dimensions?.[i];
        if (!target || target === sizeMm) return;
        for (let axis = 0; axis < 3; axis++) {
          let min = Infinity,
            max = -Infinity;
          for (let j = start; j < start + count; j++) {
            const value = points.getComponent(j, axis);
            min = Math.min(min, value);
            max = Math.max(max, value);
          }
          const center = (min + max) / 2;
          for (let j = start; j < start + count; j++) {
            points.setComponent(
              j,
              axis,
              center +
                ((points.getComponent(j, axis) - center) * target[axis]) /
                  sizeMm[axis],
            );
          }
        }
      });
      geometry.center();
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      part = new Mesh(geometry, material);
      if (parts.length) {
        parts.forEach(({ start, count }, i) =>
          geometry.addGroup(start, count, i),
        );
        part.material = parts.map(() => filament(false));
      }
      part.scale.setScalar(41 / geometry.boundingSphere.radius);
    } else {
      part ??= exampleGear(material);
      if (dimensions) {
        const [x, y, z] = dimensions[0];
        const fit = 84 / Math.max(x, y, z);
        part.scale.set((x / 84) * fit, (y / 84) * fit, (z / 32) * fit);
      }
    }
    part.traverse((obj) => {
      obj.castShadow = obj.receiveShadow = true;
    });
    scene.add(part);
    renderer.shadowMap.needsUpdate = true;
    invalidate();
  }

  function rotate(dx, dy) {
    clearPreview();
    picker.reset();
    view.yaw -= dx * 0.009;
    view.elevation = Math.max(
      -1.57,
      Math.min(1.57, view.elevation + dy * 0.009),
    );
    invalidate();
  }
  function reset() {
    clearPreview();
    picker.reset();
    view = { ...origin };
    onZoom(1);
    invalidate();
  }
  // Offsets are camera-plane world units, independent of pixel ratio.
  function shift(dx, dy) {
    clearPreview();
    picker.reset();
    const scale = (camera.right - camera.left) / width;
    view.x = Math.max(-41, Math.min(41, view.x + dx * scale));
    view.y = Math.max(-41, Math.min(41, view.y - dy * scale));
    invalidate();
  }
  function zoom(factor, x = 0, y = 0) {
    const before = view.zoom;
    view.zoom = Math.min(16, Math.max(0.55, before * factor));
    // Keep the surface under the pointer fixed while zooming.
    const delta = 1 / before - 1 / view.zoom;
    shift(x * delta, y * delta);
    onZoom(view.zoom);
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (drag?.brush) return;
    zoom(
      e.deltaY < 0 ? 1.15 : 1 / 1.15,
      e.offsetX - width / 2,
      e.offsetY - height / 2,
    );
  };
  const controls = new AbortController();
  function listen(name, fn) {
    canvas.addEventListener(name, fn, { signal: controls.signal });
  }
  function showRegion(faces, ink) {
    const attr = part.geometry.attributes.color;
    for (const face of faces) {
      const c = ink ?? savedInks[rawColors.charCodeAt(face)] ?? savedInks[0];
      for (let j = 0; j < 3; j++) attr.setXYZ(face * 3 + j, c.r, c.g, c.b);
    }
    attr.needsUpdate = true;
    invalidate();
  }
  function clearPreview() {
    if (!preview) return;
    showRegion(preview);
    preview = undefined;
  }
  function previewFill(event, tool) {
    const rect = canvas.getBoundingClientRect(),
      hits = new Set();
    picker.sample(event.clientX - rect.left, event.clientY - rect.top, 0, hits);
    const seed = hits.values().next().value;
    if (preview?.has(seed)) return;
    clearPreview();
    if (seed === undefined) return;
    regions ??= buildRegions(part.geometry);
    const { mode, angle } = tool.fill;
    preview = regions(
      seed,
      mode === "relief" ? angle : 180,
      mode === "color" ? rawColors : undefined,
    );
    showRegion(preview, new Color(tool.color).lerp(new Color(0xffffff), 0.22));
  }
  listen("pointerleave", () => {
    if (!drag) clearPreview();
  });

  function mark(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX,
      y = event.clientY;
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(x - drag.x, y - drag.y) / drag.brush.radius),
    );
    const hits = new Set();
    for (let i = 1; i <= n; i++)
      picker.sample(
        drag.x + ((x - drag.x) * i) / n - rect.left,
        drag.y + ((y - drag.y) * i) / n - rect.top,
        drag.brush.radius,
        hits,
      );
    const attr = part.geometry.attributes.color;
    const ink = new Color(drag.brush.color);
    for (const face of hits) {
      drag.faces.add(face);
      for (let j = 0; j < 3; j++)
        attr.setXYZ(face * 3 + j, ink.r, ink.g, ink.b);
    }
    if (hits.size) {
      attr.needsUpdate = true;
      invalidate();
    }
  }

  listen("pointerdown", (event) => {
    if (!event.isPrimary || ![0, 1].includes(event.button)) return;
    const move = panMode || event.button === 1 || event.shiftKey;
    canvas.setPointerCapture(event.pointerId);
    drag = {
      x: event.clientX,
      y: event.clientY,
      move,
      brush: move ? undefined : brush,
      faces: new Set(),
      moved: false,
    };
    if (drag.brush?.fill) previewFill(event, drag.brush);
    else if (drag.brush) mark(event);
  });
  listen("pointermove", (event) => {
    if (
      !drag &&
      brush?.fill &&
      event.isPrimary &&
      event.pointerType !== "touch"
    ) {
      previewFill(event, brush);
      return;
    }
    if (!drag || !canvas.hasPointerCapture(event.pointerId)) return;
    if (drag.brush?.fill) previewFill(event, drag.brush);
    else if (drag.brush) mark(event);
    else {
      if (
        !drag.moved &&
        Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4
      )
        return;
      drag.moved = true;
      if (drag.move)
        shift(
          (drag.x - event.clientX) / view.zoom,
          (drag.y - event.clientY) / view.zoom,
        );
      else rotate(event.clientX - drag.x, event.clientY - drag.y);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  listen("pointerup", (event) => {
    if (!drag || !event.isPrimary) return;
    if (drag.brush?.fill) {
      previewFill(event, drag.brush);
      const faces = preview;
      clearPreview();
      if (faces) drag.brush.apply(faces);
      return;
    }
    if (!drag.move && !drag.brush && !drag.moved && selectPart) {
      const rect = canvas.getBoundingClientRect(),
        hits = new Set();
      picker.sample(
        event.clientX - rect.left,
        event.clientY - rect.top,
        0,
        hits,
      );
      const id = hits.values().next().value;
      const group = part.geometry.groups.find(
        (g) => id * 3 >= g.start && id * 3 < g.start + g.count,
      );
      if (group) selectPart(group.materialIndex);
    }
  });
  listen("lostpointercapture", () => {
    clearPreview();
    if (drag?.brush && drag.faces.size) drag.brush.apply(drag.faces);
    drag = null;
  });
  listen("keydown", (event) => {
    const actions = {
      ArrowLeft: () => rotate(-20, 0),
      ArrowRight: () => rotate(20, 0),
      ArrowUp: () => rotate(0, 20),
      ArrowDown: () => rotate(0, -20),
      "+": () => zoom(1.2),
      "-": () => zoom(1 / 1.2),
      Home: reset,
    };
    if (Object.hasOwn(actions, event.key)) {
      event.preventDefault();
      actions[event.key]();
    }
  });
  return {
    setPart,
    reset,
    zoom,
    rotate,
    edit(tool, select, pan) {
      if (
        brush?.fill &&
        (brush.fill.mode !== tool?.fill?.mode ||
          brush.fill.angle !== tool?.fill?.angle ||
          brush.color !== tool?.color)
      )
        clearPreview();
      panMode = pan;
      brush = tool;
      selectPart = select;
      if (tool?.fill) {
        canvas.style.cursor = "crosshair";
        return;
      }
      if (!tool) {
        canvas.style.cursor = pan ? "move" : "";
        return;
      }
      const center = tool.radius + 2,
        size = center * 2;
      const ring = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g fill="none" stroke="black" stroke-width="3"><circle cx="${center}" cy="${center}" r="${tool.radius}"/><circle cx="${center}" cy="${center}" r="${tool.radius}" stroke="white" stroke-width="1"/></g></svg>`;
      canvas.style.cursor = `url("data:image/svg+xml,${encodeURIComponent(ring)}") ${center} ${center},crosshair`;
    },
    paint(colors, index, faces, palette, editing) {
      preview = undefined;
      if (Array.isArray(part.material) && part.material.length === 1) {
        const m = part.material[0],
          g = part.geometry;
        const enabled = !!(faces || editing);
        if (enabled !== m.vertexColors) {
          m.vertexColors = enabled;
          m.needsUpdate = true;
        }
        if (enabled) {
          const raw = faces ? atob(faces) : "";
          const inks = [colors[0], ...(palette || [])].map((c) => new Color(c));
          rawColors = raw;
          savedInks = inks;
          if (!g.attributes.color)
            g.setAttribute(
              "color",
              new Float32BufferAttribute(
                new Float32Array(g.attributes.position.count * 3),
                3,
              ),
            );
          const attr = g.attributes.color;
          for (let i = 0; i < attr.count; i += 3) {
            const ink = inks[raw.charCodeAt(i / 3)] || inks[0];
            for (let j = 0; j < 3; j++) attr.setXYZ(i + j, ink.r, ink.g, ink.b);
          }
          attr.needsUpdate = true;
          m.color.set(0xffffff);
          invalidate();
          return;
        }
      }
      if (Array.isArray(part.material))
        part.material.forEach((m, i) => {
          m.color.set(colors[i] || "#ff7138");
          m.emissive.set(
            i === index && colors.length > 1 ? "#432010" : "#000000",
          );
        });
      invalidate();
    },
    dispose() {
      picker.dispose();
      controls.abort();
      canvas.onwheel = null;
      observer.disconnect();
      cancelAnimationFrame(frame);
      part?.traverse((o) => {
        o.geometry?.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      });
      material?.dispose();
      sun.shadow.dispose();
      renderer.dispose();
    },
    setColor(hex) {
      color.set(hex);
      if (material) material.color.copy(color);
      invalidate();
    },
  };
}
