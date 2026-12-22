import { useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Part, S } from "@/shared/core";
import { formatSize } from "./dimensions";
import { tint, type Spool } from "./help";
import { Scene } from "./model";

// The renderer needs contiguous vertex ranges, even when a part was excluded.
function printGeometry(geometry: S["Geometry"] | undefined, parts: Part[]) {
  if (!geometry?.positions || geometry.parts?.length === parts.length)
    return geometry;
  const positions: number[] = [];
  const included = geometry.parts
    ?.filter((p) => parts.some((row) => row.partId === p.partId))
    .map((p) => {
      const start = positions.length / 3;
      for (let i = p.start * 3; i < (p.start + p.count) * 3; i++)
        positions.push(geometry.positions![i]);
      return { ...p, start };
    });
  return { parts: included, positions };
}

export function RequestPreview({
  data,
  model,
  parts,
  selected,
  close,
}: {
  data: FormData;
  model?: S["Model"];
  parts: Part[];
  selected: (p: Part) => Spool | undefined;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const geometry = printGeometry(model?.geometry, parts);
  const value = (name: string) => String(data.get(name) ?? "").trim();
  const address = [
    value("Индекс"),
    value("Страна"),
    value("Город"),
    value("Улица"),
    value("Дом") && "д. " + value("Дом"),
    value("Квартира") && "кв. / офис " + value("Квартира"),
  ]
    .filter(Boolean)
    .join(", ");
  const date = value("Желаемая дата");
  return (
    <dialog
      className="request-preview"
      ref={dialog}
      aria-labelledby="preview-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <button
        type="button"
        className="icon"
        aria-label="Закрыть просмотр"
        onClick={close}
      >
        <X />
      </button>
      <h2 id="preview-title">Предпросмотр заявки</h2>
      <Scene
        demo={!model}
        geometry={geometry}
        sizes={parts}
        inks={parts[0]?.paint?.spools.map((spoolId) =>
          tint(selected({ ...parts[0], spoolId })?.color ?? "серый"),
        )}
        colors={parts.map((p) => tint(selected(p)?.color ?? "серый"))}
      />
      <h3>Параметры печати</h3>
      {parts.map((p, i) => {
        const spool = selected(p);
        const size =
          p.sizeMm ??
          geometry?.parts?.find((x) => x.partId === p.partId)?.sizeMm ??
          [];
        return (
          <p key={p.partId}>
            {parts.length > 1 && "Деталь " + (i + 1) + " · "}
            {formatSize(size)} мм · {p.quantity} шт. ·{" "}
            {spool
              ? spool.material + " · " + spool.color
              : "Материал не выбран"}
            {p.paint &&
              " · Раскраска · " +
                p.paint.spools
                  .map(
                    (spoolId) =>
                      selected({ ...p, spoolId })?.color ?? "Нет катушки",
                  )
                  .join(", ")}
          </p>
        );
      })}
      <p>Толщина слоя · {value("Толщина слоя")}</p>
      <h3>Получатель</h3>
      <p>
        {value("ФИО") || "Укажите ФИО"}
        <br />
        {value("Телефон") || "Укажите телефон"}
        <br />
        {value("email") || "Укажите почту"}
      </p>
      <h3>Доставка</h3>
      <p>{address}</p>
      {["Индекс", "Город", "Улица", "Дом"].some((k) => !value(k)) && (
        <p>Заполните адрес доставки полностью.</p>
      )}
      {date && <p>Желаемая дата · {date.split("-").reverse().join(".")}</p>}
      {value("Комментарий") && (
        <>
          <h3>Комментарий мастеру</h3>
          <p>{value("Комментарий")}</p>
        </>
      )}
      <button type="button" className="primary" onClick={close}>
        Вернуться к заявке
      </button>
    </dialog>
  );
}
