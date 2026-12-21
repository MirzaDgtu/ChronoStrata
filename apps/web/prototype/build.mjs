import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// The review copy opens from disk without a dev server or a CDN.
const { outputFiles } = await build({
  entryPoints: ["main.js", "screen.css"], bundle: true, write: false,
  outdir: "dist", loader: { ".woff2": "dataurl" }, minify: true,
});
const asset = ext => outputFiles.find(f => f.path.endsWith(ext)).text;
const licenses = await Promise.all(["three", "@fontsource-variable/manrope"].map(
  name => readFile(`node_modules/${name}/LICENSE`, "utf8")
));
const png = async name => "data:image/png;base64," + await readFile(`assets/${name}.png`, "base64");
const html = (await readFile("screen.html", "utf8"))
  .replace("assets/favicon.png", await png("favicon"))
  .replace("assets/logo.png", await png("logo"))
  .replace("<!-- styles -->", () => "<style>/*\n" + licenses.join("\n") + "\n*/\n" + asset(".css") + "</style>")
  .replace("<!-- scripts -->", () => "<script>" + asset(".js") + "</script>");

await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", html);
