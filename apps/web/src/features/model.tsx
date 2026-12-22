"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Maximize, RotateCcw, Rotate3D } from "lucide-react";
import type { S } from "@/shared/core";
import { gearSize } from "./dimensions";
type Viewer = ReturnType<typeof import("./viewer").createViewer>;
export function Scene({
  geometry,
  sizes,
  colors,
  index,
  children,
  demo = false,
  visible,
}: {
  geometry?: S["Geometry"];
  sizes?: S["QuotePart"][];
  colors: string[];
  index?: number;
  children?: ReactNode;
  demo?: boolean;
  visible?: (ok: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<Viewer | null>(null);
  const [fallback, set] = useState(false),
    [loaded, ready] = useState(false);
  const positions = geometry?.positions;
  const dimensions = demo
    ? [sizes?.[0]?.sizeMm ?? gearSize]
    : geometry?.parts?.map(
        (p) => sizes?.find((r) => r.partId === p.partId)?.sizeMm ?? p.sizeMm,
      );
  const paint = useRef({ colors, index, dimensions });
  const sizeKey = JSON.stringify(dimensions);
  useEffect(() => {
    paint.current = { colors, index, dimensions };
  }, [colors, index, sizeKey]);
  useEffect(() => {
    let active = true;
    if (!demo && !positions?.length) {
      set(true);
      return;
    }
    import("./viewer")
      .then(({ createViewer }) => {
        if (!active || !canvas.current) return;
        const v = (view.current = createViewer(canvas.current));
        v.setPart(positions, geometry?.parts, paint.current.dimensions);
        v.setColor(paint.current.colors[0] || "#ff7138");
        v.paint(paint.current.colors, paint.current.index);
        requestAnimationFrame(() => {
          if (active) {
            ready(true);
            visible?.(true);
          }
        });
      })
      .catch(() => {
        if (active) set(true);
      });
    return () => {
      active = false;
      view.current?.dispose();
      view.current = null;
    };
  }, [demo, geometry?.parts?.map((x) => x.partId).join(",")]);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.setPart(positions, geometry?.parts, dimensions);
    v.setColor(colors[0] || "#ff7138");
    v.paint(colors, index);
  }, [sizeKey]);
  useEffect(() => {
    if (loaded) {
      view.current?.setColor(colors[0] || "#ff7138");
      view.current?.paint(colors, index);
    }
  }, [loaded, colors, index]);
  return (
    <div className="stage">
      {fallback ? (
        <div className="preview">
          {geometry?.views?.length ? (
            geometry.views.map((v, i) => (
              <img
                key={i}
                alt={"Вид " + (i + 1)}
                onLoad={() => visible?.(true)}
                src={"data:image/png;base64," + v}
              />
            ))
          ) : (
            <p>Просмотр недоступен</p>
          )}
          {geometry?.views?.length && sizes?.some((p) => p.sizeMm) ? (
            <small className="original-views">
              На снимках показаны исходные пропорции
            </small>
          ) : null}
        </div>
      ) : (
        <>
          <div className="shade" />
          <canvas
            data-ready={loaded}
            tabIndex={0}
            aria-label="Модель. Стрелки для вращения, плюс и минус для масштаба"
            ref={canvas}
          />
          <svg id="axes" viewBox="-46 -46 92 92">
            {["X", "Y", "Z"].map((x, i) => (
              <g key={x} color={["#ec6262", "#4ab57b", "#5392ea"][i]}>
                <line />
                <text>{x}</text>
              </g>
            ))}
          </svg>
          <div className="tools">
            <button
              className="icon"
              aria-label="Уменьшить"
              onClick={() => view.current?.zoom(1 / 1.2)}
            >
              <Minus />
            </button>
            <button
              className="icon"
              aria-label="Увеличить"
              onClick={() => view.current?.zoom(1.2)}
            >
              <Plus />
            </button>
            <i />
            <button
              className="icon"
              aria-label="Повернуть"
              onClick={() => view.current?.rotate(175, 0)}
            >
              <Rotate3D />
            </button>
            <button
              className="icon"
              aria-label="Исходный вид"
              onClick={() => view.current?.reset()}
            >
              <RotateCcw />
            </button>
          </div>
        </>
      )}
      {children}
      <button
        id="expand-view"
        className="icon"
        aria-label="Развернуть"
        onClick={(e) =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : e.currentTarget.parentElement?.requestFullscreen?.()
        }
      >
        <Maximize />
      </button>
    </div>
  );
}
