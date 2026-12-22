import { useRef, useState } from "react";
import { Pencil, X } from "lucide-react";

export const gearSize = [84, 84, 32];
const editable = (mm: number) => String(Number(mm.toFixed(3)));
export const formatSize = (size: number[]) =>
  size
    .map((mm) => mm.toLocaleString("ru", { maximumFractionDigits: 3 }))
    .join(" × ");

export function Dimensions({
  original,
  size,
  change,
  disabled,
}: {
  original: number[];
  size: number[];
  change: (size?: number[]) => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, set] = useState(size.map(editable));
  const [locked, lock] = useState(true);
  const valid = values.every((v) => Number(v) >= 0.001 && Number(v) <= 2000);
  return (
    <>
      <button
        type="button"
        className="edit-size"
        disabled={disabled}
        aria-label="Изменить габариты"
        onClick={() => {
          set(size.map(editable));
          dialog.current?.showModal();
        }}
      >
        <span id="size">{formatSize(size)} мм</span>
        <Pencil size={16} />
      </button>
      <dialog ref={dialog} aria-label="Габариты печати">
        <button
          className="icon"
          aria-label="Закрыть"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2>Габариты печати</h2>
        <p>Исходные размеры · {formatSize(original)} мм</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            change(
              values.every(
                (v, i) => Number(v) === Number(editable(original[i])),
              )
                ? undefined
                : values.map(Number),
            );
            dialog.current?.close();
          }}
        >
          <section className="size-fields">
            {["X", "Y", "Z"].map((axis, i) => (
              <label key={axis}>
                {axis}, мм
                <input
                  className="field"
                  type="number"
                  required
                  min="0.001"
                  max="2000"
                  step="0.001"
                  value={values[i]}
                  onChange={(e) => {
                    const value = e.target.value;
                    set(
                      values.map((v, j) => {
                        if (i === j) return value;
                        if (!locked || !(Number(value) > 0)) return v;
                        return editable(
                          (original[j] * Number(value)) / original[i],
                        );
                      }),
                    );
                  }}
                />
              </label>
            ))}
          </section>
          <label>
            <input
              type="checkbox"
              checked={locked}
              onChange={(e) => lock(e.target.checked)}
            />
            Сохранять пропорции
          </label>
          {!valid && <p role="alert">Введите размеры от 0,001 до 2 000 мм.</p>}
          <button
            type="button"
            className="outlined"
            onClick={() => set(original.map(editable))}
          >
            Вернуть исходные размеры
          </button>
          <button className="primary" disabled={!valid}>
            Применить
          </button>
        </form>
      </dialog>
    </>
  );
}
