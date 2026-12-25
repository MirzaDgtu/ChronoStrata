import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { get, post, uploadModel } from "@/shared/api";
import { exampleGear } from "./gear";

export async function prepareGear() {
  const key = "exampleGearUpload";
  let upload: { id: string; versionId: string } | null = JSON.parse(
    sessionStorage.getItem(key) || "null",
  );
  if (!upload) {
    const gear = exampleGear(undefined);
    const binary = new STLExporter().parse(gear, { binary: true });
    upload = await uploadModel(
      binary.buffer as ArrayBuffer,
      "Helical_Gear.stl",
    );
    sessionStorage.setItem(key, JSON.stringify(upload));
    sessionStorage.setItem("file" + upload.versionId, "Helical_Gear.stl");
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const model = await get("/models/{id}", upload.id);
    if (model.versionId !== upload.versionId || model.state === "rejected") {
      sessionStorage.removeItem(key);
      throw Error("Не удалось подготовить шестерню. Повторите отправку.");
    }
    const part = model.geometry?.parts?.[0];
    if (
      part &&
      (model.state === "ready" || model.state === "awaiting_confirmation")
    ) {
      if (model.state !== "ready")
        await post("/model-versions/{id}/confirm", {}, model.versionId);
      return { versionId: model.versionId, partId: part.partId };
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw Error(
    "Проверка шестерни продолжается. Повторите отправку через минуту.",
  );
}
