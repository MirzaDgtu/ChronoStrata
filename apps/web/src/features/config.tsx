"use client";
import {
  useState,
  useEffect,
  useRef,
  type CSSProperties,
  type DragEvent,
} from "react";
import {
  Box,
  Upload,
  Download,
  ArrowRight,
  Ruler,
  Plus,
  MessageSquare,
  Check,
  Cable,
  Info,
  X,
} from "lucide-react";
import { stroke, type Paint, type Brush, type FillMode } from "./paint";
import { PaintTools, type Tool } from "./paint-tools";
import { useReduction } from "./reduce-dialog";
import { usePrintColors } from "./print-colors";
import { download, saveModel } from "./download";
import { useCustomerEmail } from "@/shared/account-nav";
import { defaultLayer, SaveDraft, Favorites } from "./saved-prints";
import { Scene } from "./model";
import { checkBatch, resizeBatch, undoFit } from "@/shared/fit";
import { FitNotice } from "./fit-notice";
import { Quantity } from "./quantity";
import { Dimensions, formatSize, gearSize } from "./dimensions";
import {
  Help,
  PlasticPicker,
  colorsFor,
  palette,
  labels,
  tint,
  type Spool,
} from "./help";
import { uploadModel, get, post, guest } from "@/shared/api";
import { limit, status, valid, type S, type Part } from "@/shared/core";
import { Title, useAction, useRead, go } from "@/shared/ui";
export default function Config({ id }: { id?: string }) {
  const model = useRead(
    async () => (id ? get("/models/{id}", id) : ("demo" as const)),
    (d) => d !== "demo" && ["uploaded", "processing"].includes(d.state),
  );
  const cat = useRead(async () => {
    if (!id) await guest();
    return get("/catalog");
  });
  const [last, set] = useState("");
  useEffect(() => {
    if (!id)
      guest()
        .then(() => get("/orders"))
        .then((x) => set(x.models?.[0] || ""))
        .catch(() => {});
  }, [id]);
  const previewOnly =
    model.data !== "demo" &&
    model.data?.geometry?.warnings?.includes("3mf_preview_only");
  const orderTitle = (
    <Title
      extra={
        <ol className="steps">
          <li>
            <button onClick={() => document.getElementById("pick")?.click()}>
              <span>
                <Check />
              </span>
              Модель
            </button>
          </li>
          <li aria-current="step">
            <span>2</span>Параметры
          </li>
          <li>
            <button
              onClick={() => {
                const next = document.getElementById(
                  "request",
                ) as HTMLButtonElement | null;
                if (!next?.disabled) next?.click();
                else {
                  const target = id
                    ? document.querySelector(
                        "#confirm:enabled:not(:checked)",
                      ) || document.getElementById("request-hint")
                    : document.getElementById("pick");
                  target?.scrollIntoView({ block: "center" });
                  if (target instanceof HTMLElement)
                    target.focus({ preventScroll: true });
                }
              }}
            >
              <span>3</span>Заявка
            </button>
          </li>
        </ol>
      }
    >
      Новый заказ
    </Title>
  );
  return (
    <>
      {previewOnly ? <Title>Раскладка на столе</Title> : orderTitle}
      {last && (
        <p className="notice">
          <a href={"/models/" + last}>Продолжить последнюю модель</a> или
          загрузите новую
        </p>
      )}
      {model.info}
      {model.data && (
        <Editor
          key={
            model.data === "demo"
              ? "demo"
              : model.data.versionId + model.data.state
          }
          m={model.data === "demo" ? undefined : model.data}
          previewOnly={previewOnly}
          spools={cat.data?.spools || []}
          refresh={model.refresh}
          catalog={
            <>
              {cat.info}
              <button onClick={cat.refresh}>Обновить каталог</button>
            </>
          }
        />
      )}
    </>
  );
}
export { defaultLayer } from "./saved-prints";
type Draft = {
  restored?: boolean;
  beforeFit?: Pick<Part, "partId" | "sizeMm">[];
  printView?: boolean;
  confirmed?: boolean;
  layer?: string;
  preferred?: string;
  copies?: number;
  parts: Part[];
  comment: string;
  excluded: string[];
};
export function readDraft(version: string): Draft {
  try {
    return (
      JSON.parse(sessionStorage.getItem(version) || "null") || {
        parts: [],
        comment: "",
        excluded: [],
      }
    );
  } catch {
    return { parts: [], comment: "", excluded: [] };
  }
}
function Editor({
  m,
  previewOnly,
  spools,
  refresh,
  catalog,
}: {
  m?: S["Model"];
  previewOnly?: boolean;
  spools: Spool[];
  refresh: () => void;
  catalog: React.ReactNode;
}) {
  const a = useAction(),
    file = useRef<HTMLInputElement>(null),
    saveDialog = useRef<HTMLDialogElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [help, show] = useState(""),
    [previewRetry, retryPreview] = useState(0),
    [visible, see] = useState(false),
    [uploading, setUploading] = useState(false),
    [index, select] = useState(0),
    [tool, setTool] = useState<Tool>("rotate"),
    [radius, setRadius] = useState(12),
    [fillMode, setFillMode] = useState<FillMode>("relief"),
    [angle, setAngle] = useState(6),
    [ink, setInk] = useState(""),
    [historyStack, setHistory] = useState<(Paint | undefined)[]>([]),
    [sample, paint] = useState(3);
  const account = useCustomerEmail();
  const savedColors = usePrintColors(m?.versionId);
  const [draft, update] = useState<Draft>(() => {
    const local = readDraft(m?.versionId || "demo");
    if (local.restored || !m?.printColors) return local;
    return {
      ...local,
      printView: true,
      parts: m.printColors.parts.map((p) => ({
        quantity: 1,
        ...local.parts.find((x) => x.partId === p.partId),
        ...p,
        paint: p.paint,
      })),
    };
  });
  let name = m
    ? m.fileName || "Модель " + m.id.slice(0, 8)
    : "Helical_Gear.stl";
  if (m)
    try {
      name = sessionStorage.getItem("file" + m.versionId) || name;
    } catch {}
  const parts = m
    ? m.geometry?.parts || []
    : [{ partId: "demo", sizeMm: gearSize, color: "" }];
  const current = parts[index],
    partId = current?.partId;
  const preferred =
    spools.find((s) => s.material === "PLA" && s.color === "Оранжевый") ??
    spools.find((s) => s.material === "PLA") ??
    spools[0];
  const rows = parts.map((p) => {
    const saved = draft.parts.find((t) => t.partId === p.partId);
    return saved?.spoolId && (m || spools.some((s) => s.id === saved.spoolId))
      ? saved
      : {
          partId: p.partId,
          sizeMm: saved?.sizeMm,
          quantity: saved?.quantity ?? draft.copies ?? 1,
          spoolId: draft.preferred || preferred?.id || "",
        };
  });
  const active = rows[index],
    quantity = active?.quantity ?? 1,
    chosen = spools.find((s) => s.id === active?.spoolId);
  const ready = m?.state === "ready",
    filtered = rows.filter((p) => !draft.excluded.includes(p.partId));
  const issue = checkBatch(filtered, parts, spools);
  function save(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    update(next);
    if (
      patch.parts?.length === parts.length &&
      patch.parts.some(
        (p, i) => p.spoolId !== rows[i]?.spoolId || p.paint !== rows[i]?.paint,
      )
    ) {
      void savedColors.persist(patch.parts);
    }
    try {
      sessionStorage.setItem(m?.versionId || "demo", JSON.stringify(next));
      sessionStorage.removeItem("submitted:" + (m?.versionId || "demo"));
    } catch {
      alert("Для перехода к анкете разрешите хранение черновика во вкладке.");
      return false;
    }
    return true;
  }
  const artwork = active?.paint;
  const extras = artwork?.spools ?? [];
  function record(next: Paint | undefined) {
    if (
      next?.faces === artwork?.faces &&
      next?.spools.join() === artwork?.spools.join()
    )
      return;
    if (!next) setTool("rotate");
    setHistory([...historyStack.slice(-11), artwork]);
    save({ printView: true, parts: [{ ...active, paint: next }] });
  }
  function pick(s: Spool, layer = draft.layer) {
    if (artwork && (chosen?.material !== s.material || extras.includes(s.id))) {
      alert(
        "Сначала очистите раскраску или выберите другой базовый цвет того же материала.",
      );
      return;
    }
    if (historyStack.length && s.id !== chosen?.id) setHistory([]);
    setTool("rotate");
    setInk("");
    save({
      layer,
      printView: true,
      parts: rows.map((r) =>
        r.partId === partId ||
        spools.find((x) => x.id === r.spoolId)?.material !== s.material
          ? { ...r, spoolId: s.id }
          : r,
      ),
    });
    if (dialog.current?.open) history.back();
  }
  function copies(quantity: number) {
    save({
      parts: rows.map((r) => (r.partId === partId ? { ...r, quantity } : r)),
    });
  }
  function open(url: string) {
    history.pushState(null, "", url);
    show(url);
    dialog.current?.showModal();
  }
  useEffect(() => {
    const handle = (e: Event) => open((e as CustomEvent).detail),
      back = () => {
        dialog.current?.close();
        show("");
      };
    window.addEventListener("help", handle);
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("help", handle);
      window.removeEventListener("popstate", back);
    };
  }, []);
  const { prepare, reductionDialog } = useReduction();
  function upload(selected?: File) {
    if (!selected) return;
    a.run(
      async () => {
        const f = await prepare(selected, limit);
        if (!f) return;
        if (f.size > limit)
          throw Error(
            "Файл занимает " +
              (f.size / 1048576).toLocaleString("ru", {
                maximumFractionDigits: 2,
              }) +
              " МиБ. Лимит — " +
              limit / 1048576 +
              " МиБ. Упростите сетку или экспортируйте модель в бинарный STL.",
          );
        if (!/\.(stl|3mf)$/i.test(f.name) || !f.size)
          throw Error(
            "Выберите один STL или 3MF до " + limit / 1048576 + " МиБ",
          );
        setUploading(true);
        if (!m) await guest();
        const bytes = await f.arrayBuffer();
        if (m) {
          const latest = await get("/models/{id}", m.id);
          if (latest.versionId !== m.versionId) {
            refresh();
            throw Error(
              "В другой вкладке уже загружена новая версия. Проверьте её перед заменой.",
            );
          }
        }
        const result = await uploadModel(bytes, f.name, m?.id);
        try {
          sessionStorage.setItem("file" + result.versionId, f.name);
          if (!m)
            sessionStorage.setItem(
              result.versionId,
              JSON.stringify({
                parts: [],
                excluded: [],
                comment: draft.comment,
                preferred: chosen?.id,
                copies: quantity,
                layer: draft.layer,
              } satisfies Draft),
            );
        } catch {}
        go("/models/" + result.id);
      },
      () => setUploading(false),
    );
  }
  const original = !!m && !draft.printView;
  const neutral = "#c3c9ce";
  const sources = parts.map((p) => p.color?.slice(0, 7) || neutral);
  const workspace = {
    className: "workspace",
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDrop(e: DragEvent) {
      e.preventDefault();
      if (e.dataTransfer.files.length === 1) upload(e.dataTransfer.files[0]);
      else alert("Выберите один файл");
    },
  };
  const helpDialog = (
    <dialog
      className={help === "/materials" ? "guide-dialog" : undefined}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        history.back();
      }}
    >
      <button
        className="icon"
        aria-label="Закрыть"
        onClick={() => history.back()}
      >
        <X />
      </button>
      {help === "#plastic" ? (
        <>
          <h2>Пластик и цвет</h2>
          <PlasticPicker selected={chosen} spools={spools} choose={pick} />
        </>
      ) : (
        <>
          <h2>{help === "/materials" ? "Материалы" : "Как это работает"}</h2>
          <Help url={help} />
        </>
      )}
    </dialog>
  );
  const assigned = rows.map((r) => spools.find((s) => s.id === r.spoolId));
  // The server snapshots the labels in first-use order, including paint slots.
  const savedIds = [
    ...new Set(
      m?.printColors?.parts.flatMap((p) => [
        p.spoolId,
        ...(p.paint?.spools ?? []),
      ]),
    ),
  ];
  function colorName(id: string) {
    return (
      spools.find((s) => s.id === id)?.color ??
      m?.printColors?.colors?.[savedIds.indexOf(id)]
    );
  }
  function spoolColor(id: string) {
    const label = colorName(id);
    return label ? tint(label) : neutral;
  }
  const colors = rows.map((r) => spoolColor(r.spoolId));
  const canExport = filtered.every(
    (p) =>
      colorName(p.spoolId) && (!p.paint || p.paint.spools.every(colorName)),
  );
  const exportOriginal = original && parts.some((p) => p.color);
  const withColor = exportOriginal || canExport;
  function saveFile(format: "stl" | "3mf") {
    saveDialog.current?.close();
    const geometry = m?.geometry;
    if (!geometry) return;
    a.run(async () => {
      if (format === "stl") {
        saveModel(name, geometry, filtered);
        return;
      }
      const { colorFile } = await import("./color-download");
      download(colorFile(name, geometry, filtered, spoolColor, exportOriginal));
    });
  }
  const fileBar = (
    <div className="stage-head">
      <div className="file">
        <Box />
        <strong title={name}>{name}</strong>
        {!m && <small>Пример</small>}
      </div>
      <input
        type="file"
        ref={file}
        hidden
        accept=".stl,.3mf"
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="file-actions">
        <button
          disabled={a.busy}
          className="outlined"
          id="pick"
          onClick={() => file.current?.click()}
        >
          <Upload />
          Загрузить
          <span>
            {m?.state === "rejected" ? " исправленный файл" : " модель"}
          </span>
        </button>
        {!previewOnly &&
        (m?.geometry?.positionsF32 || m?.geometry?.positions?.length) &&
        filtered.length > 0 ? (
          <button
            className="outlined"
            title={withColor ? "Выбрать формат файла" : "Скачать STL без цвета"}
            aria-haspopup={withColor ? "dialog" : undefined}
            disabled={a.busy}
            onClick={() =>
              withColor ? saveDialog.current?.showModal() : saveFile("stl")
            }
          >
            <Download /> Сохранить STL
          </button>
        ) : null}
      </div>
    </div>
  );
  if (previewOnly && m && current)
    return (
      <>
        <div {...workspace}>
          <section className="model">
            {a.feedback}
            <Scene
              geometry={m.geometry}
              pending={uploading}
              colors={parts.map((part, i) =>
                i === index ? palette[3] : part.color?.slice(0, 7) || "#8999a5",
              )}
              index={index}
              onPart={select}
              topView
            >
              {fileBar}
            </Scene>
            <div className="dimensions" aria-live="polite">
              <span>
                Модель {index + 1} из {parts.length}
              </span>
              <strong>{formatSize(current.sizeMm)} мм</strong>
            </div>
          </section>
          <section className="panel">
            <div className="panel-title">
              <h2>Только просмотр</h2>
              <span>3MF</span>
            </div>
            <p>
              Раскладка сохранена из проекта. Для просмотра больших сборок мы
              упрощаем сетку. Мелкие детали и цвета могут отличаться от
              оригинала.
            </p>
            <label>
              Модель на столе
              <select
                value={index}
                onChange={(e) => select(Number(e.target.value))}
              >
                {parts.map((part, i) => (
                  <option key={part.partId} value={i}>
                    Модель {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">
              Выбранная модель подсвечена оранжевым. Нажмите на другую модель,
              чтобы увидеть её габариты. Перетаскивайте раскладку для поворота.
            </p>
            <p>
              Для упрощённой сетки недоступны раскраска, экспорт и заказ печати.
              Для заказа загрузите отдельную модель в STL или 3MF.
            </p>
          </section>
        </div>
        {reductionDialog}
        {helpDialog}
      </>
    );
  const example = !m && !spools.length;
  const choices = colorsFor(spools, chosen?.material ?? "", chosen).filter(
    (s) => s.id !== chosen?.id,
  );
  const selectedInk =
    choices.find((s) => s.id === ink) ??
    choices.find((s) => extras.includes(s.id)) ??
    choices[0];
  const canDraw =
    !!selectedInk && (extras.length < 3 || extras.includes(selectedInk.id));
  const mesh = m?.geometry?.parts?.[0];
  const brush: Brush | undefined =
    !original &&
    mesh &&
    parts.length === 1 &&
    (tool === "erase" || ((tool === "brush" || tool === "fill") && canDraw))
      ? {
          radius,
          fill: tool === "fill" ? { mode: fillMode, angle } : undefined,
          color: tool === "erase" ? colors[0] : tint(selectedInk.color),
          apply: (faces) =>
            record(
              stroke(
                artwork,
                mesh.count / 3,
                faces,
                tool === "erase" ? "" : selectedInk.id,
              ),
            ),
        }
      : undefined;
  const missing =
    extras.some(
      (id) =>
        !spools.some((s) => s.id === id && s.material === chosen?.material),
    ) || filtered.some((p) => !spools.some((s) => s.id === p.spoolId));
  const hint = issue
    ? "Проверьте габариты и материал под моделью."
    : !m
      ? "В заявке будет шестерня из примера. Для другой детали загрузите свою модель."
      : m.state === "rejected"
        ? "Загрузите исправленный файл."
        : !ready || draft.confirmed === false
          ? ready || m.state === "awaiting_confirmation"
            ? "Проверьте габариты и отметьте «Размеры верны» под моделью."
            : "Дождитесь проверки модели."
          : !valid(filtered) || missing
            ? "Проверьте состав партии, материал и количество для каждой части."
            : "На следующем шаге заполните заявку. Стоимость и срок подтвердит мастер.";
  return (
    <>
      <div {...workspace}>
        <section className="model">
          {a.feedback}
          <Scene
            key={
              previewRetry +
              ":" +
              (m?.geometry?.parts?.[0]?.partId ?? m?.versionId ?? "demo")
            }
            demo={!m}
            pending={
              uploading || m?.state === "uploaded" || m?.state === "processing"
            }
            geometry={m?.geometry}
            sizes={original ? undefined : rows}
            colors={example ? [palette[sample]] : original ? sources : colors}
            index={original ? undefined : index}
            visible={see}
            brush={brush}
            pan={tool === "pan"}
            onPart={parts.length > 1 ? select : undefined}
            inks={!original ? extras.map(spoolColor) : undefined}
          >
            {fileBar}
            {mesh && (
              <PaintTools
                tool={tool}
                single={parts.length === 1}
                original={original}
                base={chosen}
                choices={choices}
                ink={selectedInk}
                extras={extras}
                radius={radius}
                resize={setRadius}
                fillMode={fillMode}
                setFillMode={setFillMode}
                angle={angle}
                setAngle={setAngle}
                canDraw={canDraw}
                selectTool={(mode) => {
                  setTool(mode);
                  if (mode === "fill" || mode === "brush" || mode === "erase")
                    save({ printView: true });
                }}
                chooseInk={(s) => {
                  setInk(s.id);
                  if (tool !== "fill") setTool("brush");
                  save({ printView: true });
                }}
                chooseBase={pick}
                partNumber={index + 1}
                toggleView={() => {
                  setTool("rotate");
                  save({ printView: original });
                }}
                undo={
                  historyStack.length
                    ? () => {
                        const prev = historyStack.at(-1);
                        setHistory(historyStack.slice(0, -1));
                        setTool("rotate");
                        setInk("");
                        save({
                          printView: true,
                          parts: [{ ...active, paint: prev }],
                        });
                      }
                    : undefined
                }
                clear={artwork ? () => record(undefined) : undefined}
              />
            )}
          </Scene>
          {m && parts.length > 0 && (
            <div className="color-preview">
              <div role="group" aria-label="Цвета модели">
                <button
                  aria-pressed={original}
                  onClick={() => {
                    setTool("rotate");
                    save({ printView: false });
                  }}
                >
                  Оригинал
                </button>
                <button
                  aria-pressed={!original}
                  onClick={() => {
                    save({ printView: true, parts: rows });
                    if (!m.printColors && !missing)
                      void savedColors.persist(rows);
                  }}
                >
                  Результат печати
                </button>
              </div>
              {savedColors.state === "saving" && (
                <small role="status">Сохраняем цвета…</small>
              )}
              {savedColors.state === "saved" && (
                <small role="status">Цвета сохранены в модели</small>
              )}
              {savedColors.state === "failed" && (
                <div role="alert">
                  Цвета не сохранены.{" "}
                  <button onClick={() => savedColors.persist(rows)}>
                    Повторить
                  </button>
                </div>
              )}
              {original && parts.some((p) => !p.color) && (
                <small>
                  {parts.every((p) => !p.color)
                    ? "В файле нет цвета. Модель показана серым."
                    : "Части без цвета показаны серым."}
                </small>
              )}
              {!original && missing && (
                <small>
                  Для заказа выберите доступные катушки. Сохранённые цвета можно
                  скачать в 3MF.
                </small>
              )}
            </div>
          )}
          <FitNotice
            issue={issue}
            disabled={a.busy}
            apply={(sizes) => save(resizeBatch(rows, filtered, sizes))}
          />
          {draft.beforeFit && (
            <button
              className="outlined fit-undo"
              disabled={a.busy}
              onClick={() => save(undoFit(rows, draft.beforeFit!))}
            >
              Отменить подгонку
            </button>
          )}
          <div className="dimensions">
            <div>
              <Ruler />
              Габариты
              {current && (
                <Dimensions
                  key={partId}
                  original={current.sizeMm}
                  size={active.sizeMm ?? current.sizeMm}
                  disabled={a.busy}
                  change={(sizeMm) =>
                    save({
                      parts: rows.map((r, i) =>
                        i === index ? { ...r, sizeMm } : r,
                      ),
                      beforeFit: undefined,
                      printView: true,
                      confirmed: false,
                    })
                  }
                />
              )}
            </div>
            <label>
              <input
                id="confirm"
                type="checkbox"
                checked={
                  m ? ready && draft.confirmed !== false : !!draft.confirmed
                }
                disabled={
                  a.busy ||
                  !visible ||
                  !!issue ||
                  (!!m &&
                    m.state !== "awaiting_confirmation" &&
                    !(ready && draft.confirmed === false))
                }
                onChange={(event) => {
                  if (!m || ready) {
                    save({ confirmed: event.target.checked });
                    return;
                  }
                  void a.run(async () => {
                    await post("/model-versions/{id}/confirm", {}, m.versionId);
                    save({ confirmed: true });
                    refresh();
                  }, refresh);
                }}
              />
              Размеры верны
            </label>
          </div>
          {m && (
            <div className="panel">
              <h3>
                {ready && draft.confirmed === false
                  ? "Проверьте новые размеры"
                  : status(m.state)}
              </h3>
              {m.state === "awaiting_confirmation" && !visible && (
                <p>
                  Подтверждение станет доступно после загрузки превью. Если
                  модель не появилась, нажмите «Обновить модель».
                </p>
              )}
              {m.state === "rejected" ? (
                <p>
                  {m.geometry?.warnings?.includes("binary_stl_triangle_limit")
                    ? "В бинарном STL больше 500 000 треугольников. Упростите сетку до 500 000 треугольников или меньше и загрузите файл снова."
                    : m.geometry?.warnings?.includes("worker_exhausted")
                      ? "Сбой обработки на сервере. Загрузите файл снова."
                      : "Проверьте целостность и лимиты. Для раскраски экспортируйте отдельные сетки с применёнными преобразованиями."}
                </p>
              ) : m.geometry?.warnings?.includes("3mf_paint_ignored") ? (
                <p>
                  Раскраска слайсера не перенесена. Проверьте цвета перед
                  печатью.
                </p>
              ) : m.geometry?.warnings?.includes("stl_assumed_mm") ? (
                <p>
                  Единицы STL приняты за миллиметры. Сверьте размеры по X, Y, Z.
                </p>
              ) : null}
              {parts.length > 1 && (
                <p>
                  Нажмите на часть модели или выберите её в списке. Назначьте ей
                  катушку и количество. При смене материала все части перейдут
                  на выбранную катушку.
                </p>
              )}
              {parts.map((p, i) => (
                <div key={p.partId} className="line">
                  <button
                    className="outlined"
                    aria-pressed={i === index}
                    onClick={() => select(i)}
                  >
                    Часть {i + 1} · {formatSize(rows[i].sizeMm ?? p.sizeMm)} мм
                  </button>
                  <span className="color-mapping">
                    <span>
                      <i style={{ backgroundColor: sources[i] }} />
                      {p.color || "Без цвета"}
                    </span>
                    →
                    <span>
                      <i style={{ backgroundColor: colors[i] }} />
                      {assigned[i]
                        ? assigned[i].material + " " + assigned[i].color
                        : "Нет катушки"}{" "}
                      × {rows[i].quantity}
                    </span>
                  </span>
                  <label>
                    <input
                      type="checkbox"
                      checked={!draft.excluded.includes(p.partId)}
                      onChange={(e) =>
                        save({
                          excluded: e.target.checked
                            ? draft.excluded.filter((x) => x !== p.partId)
                            : [...draft.excluded, p.partId],
                        })
                      }
                    />{" "}
                    В партии
                  </label>
                </div>
              ))}
              <button
                onClick={() => {
                  if (!visible) retryPreview((attempt) => attempt + 1);
                  refresh();
                }}
              >
                Обновить модель
              </button>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="panel-title">
            <h2>Параметры печати</h2>
            <span>FDM</span>
          </div>
          <div className="material-field">
            <h3>Материал</h3>
            <button className="material" onClick={() => open("#plastic")}>
              <Cable />
              <span>
                <b>{chosen?.material || (m ? "Выберите катушку" : "PLA")}</b>
                <small>
                  {chosen ? "Изменить пластик и цвет" : "Образец для просмотра"}
                </small>
              </span>
              <Info />
            </button>
          </div>
          <div>
            <h3>
              {m ? "Цвет печати" : "Цвет"}
              <output>
                {colorName(active?.spoolId ?? "") ||
                  (example ? labels[sample] : "")}
              </output>
            </h3>
            <div id="swatches">
              {(example
                ? palette.map((color, i) => ({
                    id: String(i),
                    material: "PLA",
                    color,
                  }))
                : colorsFor(
                    spools,
                    chosen?.material || preferred?.material || "",
                    chosen,
                  )
              ).map((s, i) => (
                <input
                  key={s.id}
                  type="radio"
                  name="color"
                  disabled={extras.includes(s.id)}
                  className="swatch"
                  style={
                    {
                      "--color": tint(s.color),
                      "--ring":
                        tint(s.color) === palette[0] ? "#777" : tint(s.color),
                      "--mark": tint(s.color) === palette[0] ? "#222" : "white",
                    } as CSSProperties
                  }
                  title={example ? labels[i] : s.color}
                  aria-label={example ? labels[i] : s.color}
                  checked={example ? sample === i : chosen?.id === s.id}
                  onChange={() => (example ? paint(i) : pick(s))}
                />
              ))}
            </div>
          </div>
          <label>
            Толщина слоя
            <select
              value={draft.layer ?? defaultLayer}
              onChange={(e) => save({ layer: e.target.value })}
            >
              {[
                defaultLayer,
                "0,12 мм",
                "0,16 мм",
                "0,20 мм",
                "0,24 мм",
                "0,28 мм",
              ].map((layer) => (
                <option key={layer}>{layer}</option>
              ))}
            </select>
          </label>
          <Quantity id="copies" quantity={quantity} copies={copies} />
          <details id="comment">
            <summary>
              <MessageSquare />
              Комментарий к заказу
              <Plus />
            </summary>
            <textarea
              aria-label="Комментарий"
              value={draft.comment}
              onChange={(e) => save({ comment: e.target.value })}
            />
          </details>
          {current && !chosen && <div>Нет подходящей катушки. {catalog}</div>}
          {m && current && !filtered.length && (
            <p role="alert">Включите хотя бы одну часть в партию.</p>
          )}
          {current &&
            (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) && (
              <p role="alert">Введите целое количество от 1 до 100.</p>
            )}
          {account && current && (
            <>
              <Favorites
                chosen={chosen}
                layer={draft.layer ?? defaultLayer}
                spools={spools}
                apply={pick}
              />
              <SaveDraft
                snapshot={() => {
                  const version = m?.versionId ?? "demo";

                  return {
                    version,
                    parts: rows,
                    layer: draft.layer ?? defaultLayer,
                    comment: draft.comment,
                    excluded: draft.excluded,
                  };
                }}
              />
            </>
          )}
          <div className="action">
            <button
              className="primary"
              id="request"
              aria-describedby="request-hint"
              disabled={
                a.busy ||
                !!issue ||
                (!!m &&
                  (!ready ||
                    draft.confirmed === false ||
                    !valid(filtered) ||
                    missing)) ||
                !Number.isInteger(quantity) ||
                quantity < 1 ||
                quantity > 100
              }
              onClick={() => {
                if (
                  !save({
                    parts: m
                      ? rows
                      : [{ ...active, sizeMm: active.sizeMm ?? gearSize }],
                  })
                )
                  return;
                go(m ? "/models/" + m.id + "/request" : "/request");
              }}
            >
              Запросить расчёт
              <ArrowRight />
            </button>
            <p tabIndex={-1} id="request-hint">
              {a.busy ? "Передача и проверка ответа…" : hint}
            </p>
          </div>
        </section>
      </div>
      {reductionDialog}
      <dialog ref={saveDialog} aria-labelledby="save-title">
        <button
          className="icon"
          aria-label="Закрыть"
          onClick={() => saveDialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="save-title">Сохранить модель</h2>
        <p>
          Для сохранения цвета выберите 3MF. STL сохраняет только форму и
          размеры.
        </p>
        <button className="primary" onClick={() => saveFile("3mf")}>
          {exportOriginal ? "3MF с исходным цветом" : "3MF с цветом печати"}
        </button>
        <button className="outlined" onClick={() => saveFile("stl")}>
          STL без цвета
        </button>
      </dialog>
      {helpDialog}
    </>
  );
}
