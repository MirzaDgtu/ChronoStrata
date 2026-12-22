"use client";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import {
  Box,
  Upload,
  ArrowRight,
  Ruler,
  Plus,
  Minus,
  MessageSquare,
  Check,
  Cable,
  Info,
  X,
} from "lucide-react";
import { Scene } from "./model";
import { Dimensions, formatSize, gearSize } from "./dimensions";
import { Help, colorsFor, palette, labels, tint, type Spool } from "./help";
import { get, post, guest } from "@/shared/api";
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
  return (
    <>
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
export const defaultLayer = "На усмотрение мастера";
type Draft = {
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
  spools,
  refresh,
  catalog,
}: {
  m?: S["Model"];
  spools: Spool[];
  refresh: () => void;
  catalog: React.ReactNode;
}) {
  const a = useAction(),
    file = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [help, show] = useState(""),
    [previewRetry, retryPreview] = useState(0),
    [visible, see] = useState(false),
    [index, select] = useState(0),
    [sample, paint] = useState(3);
  const [draft, update] = useState(() => readDraft(m?.versionId || "demo"));
  let name = m ? "Модель " + m.id.slice(0, 8) : "Helical_Gear.stl";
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
  function save(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    update(next);
    try {
      sessionStorage.setItem(m?.versionId || "demo", JSON.stringify(next));
    } catch {
      alert("Для перехода к анкете разрешите хранение черновика во вкладке.");
      return false;
    }
    return true;
  }
  function pick(s: Spool) {
    save({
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
  function upload(f?: File) {
    if (!f) return;
    a.run(async () => {
      if (!/\.(stl|3mf)$/i.test(f.name) || !f.size || f.size > limit)
        throw Error("Выберите один STL или 3MF до " + limit / 1048576 + " МиБ");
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
      const result = m
        ? await post("/models/{id}/versions", bytes, m.id)
        : await post("/models", bytes);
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
    });
  }
  const colors = rows.map((r) =>
    tint(spools.find((s) => s.id === r.spoolId)?.color || "#ff621e"),
  );
  const example = !m && !spools.length;
  const missing = filtered.some((p) => !spools.some((s) => s.id === p.spoolId));
  const hint = !m
    ? "В заявке будет шестерня из примера. Для другой детали загрузите свою модель."
    : m.state === "rejected"
      ? "Загрузите исправленный файл."
      : !ready
        ? m.state === "awaiting_confirmation"
          ? "Проверьте габариты и отметьте «Размеры верны» под моделью."
          : "Дождитесь проверки модели."
        : !valid(filtered) || missing
          ? "Проверьте состав партии, материал и количество для каждой части."
          : "На следующем шаге заполните заявку. Стоимость и срок подтвердит мастер.";
  return (
    <>
      <div
        className="workspace"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files.length === 1)
            upload(e.dataTransfer.files[0]);
          else alert("Выберите один файл");
        }}
      >
        <section className="model">
          <Scene
            key={previewRetry}
            demo={!m}
            geometry={m?.geometry}
            sizes={rows}
            colors={example ? [palette[sample]] : colors}
            index={index}
            visible={see}
          >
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
            </div>
          </Scene>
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
                  Проверьте целостность и лимиты. Для раскраски экспортируйте
                  отдельные сетки с применёнными преобразованиями.{" "}
                  {m.geometry?.warnings?.includes("worker_exhausted") &&
                    "Сбой обработки на сервере."}
                </p>
              ) : m.geometry?.warnings?.length ? (
                <p>
                  Единицы STL приняты за миллиметры. Сверьте размеры по X, Y, Z.
                </p>
              ) : null}
              {parts.length > 1 && (
                <p>
                  Выберите часть, затем назначьте ей катушку и количество. При
                  смене материала все части перейдут на выбранную катушку.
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
                  {p.color || "Без цвета"} →{" "}
                  {spools.find((s) => s.id === rows[i].spoolId)?.color ||
                    "Нет катушки"}{" "}
                  × {rows[i].quantity}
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
            <button className="material" onClick={() => open("/materials")}>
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
              Цвет
              <output>
                {chosen?.color || (example ? labels[sample] : "")}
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
          <div className="quantity">
            <label htmlFor="copies">Количество</label>
            <div className="stepper">
              <button
                className="icon"
                aria-label="На одну меньше"
                disabled={quantity <= 1}
                onClick={() => copies(quantity - 1)}
              >
                <Minus />
              </button>
              <input
                type="number"
                id="copies"
                min={1}
                max={100}
                value={quantity || ""}
                onChange={(e) => copies(+e.target.value)}
              />
              <button
                className="icon"
                aria-label="На одну больше"
                disabled={quantity >= 100}
                onClick={() => copies(quantity + 1)}
              >
                <Plus />
              </button>
            </div>
          </div>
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
          <div className="action">
            {a.feedback}
            <button
              className="primary"
              id="request"
              aria-describedby="request-hint"
              disabled={
                a.busy ||
                (!!m && (!ready || !valid(filtered) || missing)) ||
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
      <dialog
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
        <h2>{help === "/materials" ? "Материалы" : "Как это работает"}</h2>
        <Help
          key={help}
          selected={chosen}
          url={help}
          spools={spools}
          choose={pick}
        />
      </dialog>
    </>
  );
}
