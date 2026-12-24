import { Plus } from "lucide-react";
import type { Offer } from "@/shared/core";
import { formatSize } from "./dimensions";
import "./batch.css";

export function batchParts(q: Offer) {
  return q.request.parts.map((part, index) => {
    const size =
      part.sizeMm ??
      q.geometry?.parts?.find((p) => p.partId === part.partId)?.sizeMm;
    const spools = [part.spoolId, ...(part.paint?.spools ?? [])];
    return {
      label: "Часть " + (index + 1),
      quantity: part.quantity,
      size: size?.length ? formatSize(size) + " мм" : "",
      colors: spools.map((id) => q.plan.colors?.[id] || id),
      palette: spools
        .map((id) => q.plan.colors?.[id] || "Цвет не сохранён")
        .join(" / "),
    };
  });
}

export function Batch({
  parts,
  notes,
}: {
  parts: ReturnType<typeof batchParts>;
  notes?: string;
}) {
  const rows = parts.map((part) => (
    <div className="batch-row" key={part.label}>
      <div>
        <strong>{part.label}</strong>
        <span>{part.palette}</span>
      </div>
      <b>{part.quantity} шт.</b>
      {part.size && <small>{part.size}</small>}
    </div>
  ));
  return (
    <div className="batch">
      {rows.slice(0, 3)}
      {rows.length > 3 && (
        <details>
          <summary>
            Остальные позиции ({rows.length - 3})<Plus size={18} />
          </summary>
          {rows.slice(3)}
        </details>
      )}
      {notes?.trim() && (
        <details>
          <summary>
            Пожелания клиента
            <Plus size={18} />
          </summary>
          <p>{notes}</p>
        </details>
      )}
    </div>
  );
}
