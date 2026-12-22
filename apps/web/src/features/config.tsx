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
import { Help, palette, labels, tint, type Spool } from "./help";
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
              <span>3</span>Заявка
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
type Draft = { parts: Part[]; comment: string; excluded: string[] };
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
    [sampleConfirmed, confirmSample] = useState(false),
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
    : [{ partId: "demo", sizeMm: [84, 84, 32], color: "" }];
  const current = parts[index],
    partId = current?.partId;
  const rows = parts.map((p) => {
    const saved = draft.parts.find((t) => t.partId === p.partId);
    return saved?.spoolId
      ? saved
      : {
          partId: p.partId,
          quantity: saved?.quantity ?? 1,
          spoolId: m ? spools[0]?.id || "" : "",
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
    if (m)
      try {
        sessionStorage.setItem(m.versionId, JSON.stringify(next));
      } catch {
        alert("Для перехода к анкете разрешите хранение черновика во вкладке.");
      }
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
      } catch {}
      go("/models/" + result.id);
    });
  }
  const colors = rows.map((r) =>
    tint(spools.find((s) => s.id === r.spoolId)?.color || "#ff621e"),
  );
  const example = !m && !chosen;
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
              Габариты<span id="size">{current?.sizeMm.join(" × ")} мм</span>
            </div>
            <label>
              <input
                id="confirm"
                type="checkbox"
                checked={m ? ready : sampleConfirmed}
                disabled={
                  a.busy ||
                  !visible ||
                  (!!m && m.state !== "awaiting_confirmation")
                }
                onChange={(event) => {
                  if (!m) {
                    confirmSample(event.target.checked);
                    return;
                  }
                  void a.run(async () => {
                    await post("/model-versions/{id}/confirm", {}, m.versionId);
                    refresh();
                  }, refresh);
                }}
              />
              Размеры верны
            </label>
          </div>
          {!m && sampleConfirmed && (
            <p role="status" className="sample-note">
              Отметка относится к примеру. После загрузки своей модели проверьте
              её размеры отдельно.
            </p>
          )}
          {m && (
            <div className="panel">
              <h3>{status(m.state)}</h3>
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
                    Часть {i + 1} · {p.sizeMm.join(" × ")} мм
                  </button>
                  {p.color || "Без цвета"} →{" "}
                  {spools.find((s) => s.id === rows[i].spoolId)?.color ||
                    "Нет катушки"}{" "}
                  × {rows[i].quantity}
                  {rows[i].spoolId && (
                    <small>Катушка {rows[i].spoolId.slice(0, 8)}</small>
                  )}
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
                  {chosen
                    ? "Катушка " + chosen.id.slice(0, 8)
                    : "Образец для просмотра"}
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
                : spools.filter(
                    (s) => !chosen || s.material === chosen.material,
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
                      "--ring": tint(s.color),
                    } as CSSProperties
                  }
                  title={example ? labels[i] : s.color + " " + s.id}
                  aria-label={example ? labels[i] : s.color}
                  checked={example ? sample === i : chosen?.id === s.id}
                  onChange={() => (example ? paint(i) : pick(s))}
                />
              ))}
            </div>
          </div>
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
          {m && current && !chosen && (
            <div>Нет подходящей катушки. {catalog}</div>
          )}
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
              disabled={
                a.busy ||
                (!!m &&
                  (!ready ||
                    !valid(filtered) ||
                    filtered.some(
                      (p) => !spools.find((s) => s.id === p.spoolId),
                    )))
              }
              onClick={() => {
                if (!m) return file.current?.click();
                save({ parts: rows });
                go("/models/" + m.id + "/request");
              }}
            >
              {m ? "Запросить расчёт" : "Загрузить свою модель"}
              <ArrowRight />
            </button>
            <p>
              {a.busy
                ? "Передача и проверка ответа…"
                : "Стоимость и срок подтвердит мастер"}{" "}
              · STL / 3MF до {limit / 1048576} МиБ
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
        <Help url={help} spools={spools} choose={pick} />
      </dialog>
    </>
  );
}
