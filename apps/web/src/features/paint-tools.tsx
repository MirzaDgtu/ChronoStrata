import { useEffect, useRef, useState } from "react";
import {
  Brush,
  PaintBucket,
  Eraser,
  Hand,
  Rotate3D,
  Undo2,
  Trash2,
  X,
  Eye,
  EyeOff,
  Check,
} from "lucide-react";
import { tint, type Spool } from "./help";

import type { FillMode } from "./paint";
export type Tool = "rotate" | "pan" | "brush" | "fill" | "erase";
const tools = [
  ["rotate", "Поворот", Rotate3D],
  ["pan", "Перемещение", Hand],
  ["brush", "Кисть", Brush],
  ["fill", "Заливка", PaintBucket],
  ["erase", "Ластик", Eraser],
] as const;

type Props = {
  tool: Tool;
  single: boolean;
  original: boolean;
  partNumber: number;
  base?: Spool;
  choices: Spool[];
  ink?: Spool;
  extras: string[];
  radius: number;
  fillMode: FillMode;
  setFillMode: (mode: FillMode) => void;
  angle: number;
  setAngle: (angle: number) => void;
  resize: (n: number) => void;
  canDraw: boolean;
  selectTool: (tool: Tool) => void;
  chooseInk: (s: Spool) => void;
  chooseBase: (s: Spool) => void;
  toggleView: () => void;
  undo?: () => void;
  clear?: () => void;
};

export function PaintTools({
  tool,
  single,
  original,
  partNumber,
  base,
  choices,
  ink,
  extras,
  radius,
  fillMode,
  setFillMode,
  angle,
  setAngle,
  resize,
  canDraw,
  selectTool,
  chooseInk,
  chooseBase,
  toggleView,
  undo,
  clear,
}: Props) {
  const [open, show] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) show(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        show(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const label = single
    ? tool === "fill"
      ? "Палитра и настройки заливки"
      : "Палитра и размер кисти"
    : "Цвет детали";
  const preview = original ? "Показать результат печати" : "Показать оригинал";
  const swatch = (s: Spool, brush: boolean) => {
    const active = brush
      ? ink?.id === s.id && (tool === "brush" || tool === "fill")
      : base?.id === s.id;
    const slot = extras.indexOf(s.id);
    return (
      <button
        key={s.id}
        type="button"
        aria-label={s.color}
        title={s.color}
        aria-pressed={active}
        disabled={brush ? extras.length === 3 && slot < 0 : slot >= 0}
        onClick={() => {
          if (brush) chooseInk(s);
          else chooseBase(s);
          show(false);
          trigger.current?.focus();
        }}
      >
        <i style={{ backgroundColor: tint(s.color) }} />
        {active && <Check size={14} />}
      </button>
    );
  };
  return (
    <div className="paint-panel" ref={root}>
      <div
        className="paint-rail"
        role="group"
        aria-label="Инструменты редактора"
      >
        {tools.map(([id, name, Icon]) =>
          !single &&
          (id === "brush" || id === "fill" || id === "erase") ? null : (
            <button
              type="button"
              key={id}
              title={name}
              aria-label={name}
              aria-pressed={tool === id}
              disabled={
                ((id === "brush" || id === "fill") && !canDraw) ||
                (id === "erase" && !clear)
              }
              onClick={() => {
                show(false);
                selectTool(id);
              }}
            >
              <Icon />
            </button>
          ),
        )}
        <button
          type="button"
          title={label}
          aria-label={label}
          aria-expanded={open}
          ref={trigger}
          onClick={() => show(!open)}
          className="paint-colors"
        >
          <i style={{ backgroundColor: tint(base?.color ?? "серый") }} />
          <i
            style={{
              backgroundColor: tint((single ? ink : base)?.color ?? "серый"),
            }}
          />
        </button>
        {single && (
          <>
            <small title="Занято слотов">{1 + extras.length} из 4</small>
            <button
              type="button"
              aria-label="Отменить"
              title="Отменить"
              disabled={!undo}
              onClick={undo}
            >
              <Undo2 />
            </button>
            <button
              type="button"
              aria-label="Очистить"
              title="Очистить раскраску"
              disabled={!clear}
              onClick={clear}
            >
              <Trash2 />
            </button>
          </>
        )}
        <button
          type="button"
          aria-label={preview}
          title={preview}
          onClick={toggleView}
        >
          {original ? <Eye /> : <EyeOff />}
        </button>
      </div>
      {open && (
        <div className="paint-flyout">
          <div className="paint-heading">
            <strong>{single ? "Раскраска" : "Часть " + partNumber}</strong>
            <button
              type="button"
              aria-label="Закрыть палитру"
              onClick={() => {
                show(false);
                trigger.current?.focus();
              }}
            >
              <X />
            </button>
          </div>
          {single && (
            <>
              {tool === "fill" ? (
                <>
                  <label>
                    Заливка
                    <select
                      value={fillMode}
                      onChange={(e) => setFillMode(e.target.value as FillMode)}
                    >
                      <option value="relief">По рельефу</option>
                      <option value="part">По связной детали</option>
                      <option value="color">По цвету</option>
                    </select>
                  </label>
                  {fillMode === "relief" && (
                    <label>
                      Порог изгиба · {angle}°
                      <input
                        type="range"
                        min="1"
                        max="45"
                        value={angle}
                        onChange={(e) => setAngle(+e.target.value)}
                      />
                    </label>
                  )}
                </>
              ) : (
                <label>
                  Радиус кисти · {radius} px
                  <input
                    type="range"
                    min="1"
                    max="48"
                    value={radius}
                    onChange={(e) => resize(+e.target.value)}
                  />
                </label>
              )}
              <strong>
                {tool === "fill" ? "Заливка" : "Кисть"} ·{" "}
                {ink?.color ?? "нет цвета"}
              </strong>
              <div
                className="paint-swatches"
                role="group"
                aria-label={tool === "fill" ? "Цвет заливки" : "Цвет кисти"}
              >
                {choices.map((s) => swatch(s, true))}
              </div>
              {!choices.length && (
                <small>
                  Для кисти нужна ещё одна катушка того же материала.
                </small>
              )}
            </>
          )}
          <strong>
            {single ? "Основа" : "Цвет детали"} · {base?.color ?? "нет катушки"}
          </strong>
          <div className="paint-swatches" role="group" aria-label="Цвет основы">
            {base && swatch(base, false)}
            {choices.map((s) => swatch(s, false))}
          </div>
          <small>
            {tool === "fill"
              ? fillMode === "relief"
                ? "Увеличьте порог, чтобы заливка проходила через более глубокие сгибы."
                : fillMode === "part"
                  ? "Окрашивает всю связанную поверхность, включая обратную сторону."
                  : "Заменяет цвет на соседних гранях того же цвета."
              : single
                ? "Кисть окрашивает видимые треугольники целиком. Ластик возвращает цвет основы."
                : "Нажмите на нужную часть модели и выберите цвет."}
          </small>
        </div>
      )}
    </div>
  );
}
