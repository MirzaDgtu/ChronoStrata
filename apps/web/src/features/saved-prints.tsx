import { get, post, savePrint, deletePrint } from "@/shared/api";
import { useCustomerEmail } from "@/shared/account-nav";
import { go, useAction, useRead } from "@/shared/ui";
import type { Offer, S, Part } from "@/shared/core";
import type { Spool } from "./help";

export type Saved = S["SavedPrint"];
export const defaultLayer = "На усмотрение мастера";

export function SaveDraft({ snapshot }: { snapshot: () => Saved }) {
  const action = useAction();
  return (
    <div className="line">
      <button
        type="button"
        className="outlined"
        disabled={action.busy}
        onClick={() => action.run(() => savePrint(snapshot()))}
      >
        Сохранить черновик
      </button>
      {action.feedback}
    </div>
  );
}

export function Favorites({
  chosen,
  layer,
  spools,
  apply,
}: {
  chosen?: Spool;
  layer: string;
  spools: Spool[];
  apply: (s: Spool, layer: string) => void;
}) {
  const { data, info, refresh } = useRead(() => get("/customer/prints"));
  const action = useAction();
  const favorite = data?.items.find((x) => x.version === "favorite");
  const match = spools.find((s) => s.id === favorite?.spoolId);
  return (
    <details>
      <summary>Избранные параметры</summary>
      {info}
      {favorite && (
        <>
          <p>
            {match
              ? match.material + " · " + match.color
              : "Катушка недоступна"}{" "}
            · {favorite.layer}
          </p>
          <div className="line">
            <button
              type="button"
              className="outlined"
              disabled={!match}
              onClick={() => match && apply(match, favorite.layer)}
            >
              Применить
            </button>
            <button
              type="button"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  await deletePrint("favorite");
                  refresh();
                })
              }
            >
              Удалить
            </button>
          </div>
        </>
      )}
      <button
        type="button"
        className="outlined"
        disabled={!chosen || action.busy || !data}
        onClick={() =>
          action.run(async () => {
            if (!chosen) return;
            await savePrint({
              version: "favorite",
              layer,
              parts: [{ partId: "demo", spoolId: chosen.id, quantity: 1 }],
              excluded: [],
              comment: "",
            });
            refresh();
          })
        }
      >
        {favorite
          ? "Заменить текущими параметрами"
          : "Сохранить материал, цвет и слой"}
      </button>
      {action.feedback}
    </details>
  );
}

export async function resume(
  saved: Saved,
  modelId: string | undefined,
  email?: string,
) {
  let version = saved.version;
  if (version !== "demo") {
    if (!modelId) throw Error("Модель недоступна.");
    const current = await get("/models/{id}", modelId);
    if (current.versionId !== version) {
      if (
        !confirm(
          "У модели есть новая версия. Создать отдельную копию прежней версии для печати?",
        )
      )
        return;
      const copy = await post("/model-versions/{id}/copy", {}, version);
      modelId = copy.id;
      version = copy.versionId;
    }
  }
  const { parts, comment, excluded, layer, answers } = saved;
  const key = email ? "answers:" + email + ":" + version : "answers" + version;
  sessionStorage.setItem(key, JSON.stringify(answers ?? {}));
  sessionStorage.setItem(
    version,
    JSON.stringify({
      parts,
      comment,
      excluded,
      layer,
      confirmed: false,
      printView: true,
      restored: true,
    }),
  );
  sessionStorage.removeItem("submitted:" + version);
  go(modelId ? "/models/" + modelId : "/");
}

export function Repeat({ q }: { q: Offer }) {
  const action = useAction();
  const email = useCustomerEmail();

  async function repeat() {
    const lines = q.request.requirements?.split("\n") ?? [];
    const field = (name: string) =>
      lines.find((l) => l.startsWith(name + ": "))?.slice(name.length + 2);
    const parts: Part[] = q.request.parts;
    const excluded = (q.geometry?.parts ?? [])
      .filter((p) => !parts.some((x) => x.partId === p.partId))
      .map((p) => p.partId);

    await resume(
      {
        version: q.modelVersionId,
        layer: field("Толщина слоя") ?? defaultLayer,
        parts,
        excluded,
        comment: field("Комментарий") ?? "",
      },
      q.modelId,
      email,
    );
  }
  return (
    <section className="panel">
      <button
        className="outlined"
        disabled={action.busy}
        onClick={() => action.run(repeat)}
      >
        Повторить заказ
      </button>
      <p className="muted">
        Проверьте размеры и параметры печати. Стоимость пересчитаем по текущим
        тарифам после отправки заявки.
      </p>
      {action.feedback}
    </section>
  );
}
