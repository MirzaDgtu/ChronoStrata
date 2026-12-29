"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  LoaderCircle,
  Minus,
  Plus,
  Maximize,
  Minimize,
  RotateCcw,
  Rotate3D,
} from "lucide-react";
import type { S } from "@/shared/core";
import type { Brush } from "./paint";
import { decodePositions } from "./positions";
import { gearSize } from "./dimensions";
type Viewer = ReturnType<typeof import("./viewer").createViewer>;
export function Scene({
  geometry,
  sizes,
  colors,
  index,
  children,
  brush,
  pan = false,
  onPart,
  inks,
  demo = false,
  topView = false,
  pending = false,
  visible,
}: {
  geometry?: S["Geometry"];
  sizes?: S["QuotePart"][];
  colors: string[];
  index?: number;
  children?: ReactNode;
  brush?: Brush;
  pan?: boolean;
  onPart?: (index: number) => void;
  inks?: string[];
  demo?: boolean;
  topView?: boolean;
  pending?: boolean;
  visible?: (ok: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<Viewer | null>(null);
  const [zoomLevel, setZoom] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sync = () =>
      setExpanded(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const [fallback, set] = useState(false),
    [loaded, ready] = useState(false);
  const positions = useMemo(() => {
    if (!geometry?.positionsF32) return geometry?.positions;
    try {
      return decodePositions(geometry.positionsF32);
    } catch {
      return undefined;
    }
  }, [geometry?.positions, geometry?.positionsF32]);
  const dimensions = demo
    ? [sizes?.[0]?.sizeMm ?? gearSize]
    : geometry?.parts?.map(
        (p) => sizes?.find((r) => r.partId === p.partId)?.sizeMm ?? p.sizeMm,
      );
  const faces = inks ? sizes?.[0]?.paint?.faces : geometry?.faceSlots;
  const palette = inks ?? geometry?.faceColors?.map((c) => c.slice(0, 7));
  const paint = useRef({ colors, index, dimensions });
  const sizeKey = JSON.stringify(dimensions);
  useEffect(() => {
    paint.current = { colors, index, dimensions };
  }, [colors, index, sizeKey]);
  useEffect(() => {
    let active = true;
    if (!demo && !positions?.length) return;
    import("./viewer")
      .then(({ createViewer }) => {
        if (!active || !canvas.current) return;
        const v = (view.current = createViewer(
          canvas.current,
          setZoom,
          topView,
        ));
        v.setPart(positions, geometry?.parts, paint.current.dimensions);
        v.setColor(paint.current.colors[0] || "#ff7138");
        v.paint(
          paint.current.colors,
          paint.current.index,
          faces,
          palette,
          !!brush,
        );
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
  }, [demo, topView, geometry?.parts?.map((x) => x.partId).join(",")]);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.setPart(positions, geometry?.parts, dimensions);
    v.setColor(colors[0] || "#ff7138");
    v.paint(colors, index, faces, palette, !!brush);
  }, [sizeKey]);
  useEffect(() => {
    if (loaded) {
      view.current?.setColor(colors[0] || "#ff7138");
      view.current?.paint(colors, index, faces, palette, !!brush);
    }
  }, [
    loaded,
    JSON.stringify(colors),
    index,
    faces,
    JSON.stringify(palette),
    !!brush,
  ]);
  useEffect(() => {
    if (loaded) view.current?.edit(brush, onPart, pan);
  }, [loaded, brush, onPart, pan]);
  const preview = fallback || (!demo && !positions?.length);
  const loading = pending || (!preview && !loaded);
  return (
    <div className="stage" ref={stage}>
      {preview ? (
        pending ? null : (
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
        )
      ) : (
        <>
          <div className="shade" />
          <canvas
            data-ready={loaded}
            tabIndex={0}
            aria-label={
              brush?.fill
                ? "Заливка модели. Нажмите на область, стрелки для вращения"
                : brush
                  ? "Раскраска модели. Проведите по поверхности, стрелки для вращения"
                  : "Модель. Стрелки для вращения, плюс и минус для масштаба"
            }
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
          {zoomLevel !== 1 && (
            <span className="zoom-level">{Number(zoomLevel.toFixed(2))}×</span>
          )}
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
              onClick={() => view.current?.turn()}
            >
              <Rotate3D />
            </button>
            <button
              className="icon"
              aria-label={topView ? "Вид сверху" : "Исходный вид"}
              title={topView ? "Вид сверху" : "Исходный вид"}
              onClick={() => view.current?.reset()}
            >
              <RotateCcw />
            </button>
          </div>
        </>
      )}
      {children}
      {loading && (
        <div className="model-loading" role="status">
          <LoaderCircle aria-hidden="true" />
          Загружаем модель…
        </div>
      )}
      <button
        id="expand-view"
        className="icon"
        aria-label={expanded ? "Свернуть" : "Развернуть"}
        onClick={(e) =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : e.currentTarget.parentElement?.requestFullscreen?.()
        }
      >
        {expanded ? <Minimize /> : <Maximize />}
      </button>
    </div>
  );
}
