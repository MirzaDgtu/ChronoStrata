import { DoubleSide, ShaderMaterial, WebGLRenderTarget } from "three";

// The mesh is non-indexed. A depth-tested ID pass excludes hidden surfaces.
// Read it once per camera position, then sample strokes in CSS pixels.
export function facePicker(renderer, scene, camera) {
  const ids = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: `flat out int faceId;
 void main(){
 faceId=gl_VertexID/3+1;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`,
    fragmentShader: `flat in int faceId;
 void main(){
 gl_FragColor=vec4(float(faceId&255),float((faceId>>8)&255),float(faceId>>16),255.)/255.;
 }`,
  });
  const target = new WebGLRenderTarget(1, 1);
  let pixels;
  return {
    reset() {
      pixels = undefined;
    },
    dispose() {
      ids.dispose();
      target.dispose();
    },
    sample(x, y, radius, faces) {
      const w = renderer.domElement.clientWidth,
        h = renderer.domElement.clientHeight;
      // Supersample dense meshes so thin triangles do not leave gaps.
      const scale = Math.min(
        3,
        Math.max(1, Math.floor(Math.sqrt(5_000_000 / (w * h)))),
      );
      const width = w * scale,
        height = h * scale;
      radius *= scale;
      x *= scale;
      y *= scale;
      if (!pixels) {
        target.setSize(width, height);
        scene.overrideMaterial = ids;
        renderer.setRenderTarget(target);
        try {
          renderer.render(scene, camera);
          pixels = new Uint8Array(width * height * 4);
          renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
        } finally {
          renderer.setRenderTarget(null);
          scene.overrideMaterial = null;
        }
      }
      x = Math.floor(x);
      y = height - 1 - Math.floor(y);
      for (
        let j = Math.max(0, y - radius);
        j <= Math.min(height - 1, y + radius);
        j++
      )
        for (
          let i = Math.max(0, x - radius);
          i <= Math.min(width - 1, x + radius);
          i++
        ) {
          if ((i - x) ** 2 + (j - y) ** 2 > radius ** 2) continue;
          const k = (j * width + i) * 4;
          const id = pixels[k] + 256 * pixels[k + 1] + 65536 * pixels[k + 2];
          if (id) faces.add(id - 1);
        }
    },
  };
}
