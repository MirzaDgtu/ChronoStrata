import { simplify } from "./stl";

self.onmessage = async ({
  data,
}: MessageEvent<{ file: File; target: number }>) => {
  try {
    const bytes = await simplify(await data.file.arrayBuffer(), data.target);
    self.postMessage(bytes, { transfer: [bytes] });
  } catch {
    self.postMessage(null);
  }
};
