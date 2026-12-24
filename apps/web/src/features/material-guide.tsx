import { Layers } from "lucide-react";
import { get, guest } from "@/shared/api";
import { useRead } from "@/shared/ui";
import "./material-guide.css";

export function MaterialGuide() {
  const catalog = useRead(async () => {
    await guest();
    return get("/catalog");
  });
  if (!catalog.data) return catalog.info;
  const { materials, spools } = catalog.data;
  const available = [...new Set(spools.map((s) => s.material))].sort();
  return (
    <div className="material-guide">
      <h2>Как выбрать пластик для детали</h2>
      <p>
        Где вы будете использовать деталь? Сравните, как материалы переносят
        нагрев, удары и изгиб. В конце справочника указаны материалы, доступные
        для заказа.
      </p>
      {!materials.length && <p>В справочнике пока нет материалов.</p>}
      {materials.map((m) => (
        <section key={m.id}>
          <h3>
            <Layers aria-hidden="true" />
            {m.name}
          </h3>
          <div>
            <strong>{m.description || "Описание пока не добавлено"}</strong>
            <p>{m.applications}</p>
          </div>
          <div>
            <p>
              {m.properties} {m.advantages}
            </p>
            {m.limitations && (
              <p>
                <strong>Ограничения</strong> — {m.limitations}
              </p>
            )}
          </div>
        </section>
      ))}
      <p>
        На прочность влияют также толщина стенок и направление слоёв. Если
        деталь будет под нагрузкой или рядом с источником тепла, укажите
        нагрузку и температуру в комментарии к заказу.
      </p>

      <p>
        <strong>
          {available.length
            ? "Доступно в конфигураторе"
            : "Сейчас нет доступных катушек"}
        </strong>
        {available.length > 0 && " · " + available.join(", ")}
      </p>
    </div>
  );
}
