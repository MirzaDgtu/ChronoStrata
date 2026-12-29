"use client";
import { AccountFrame } from "@/shared/account-nav";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Box, RefreshCw, Search, Upload } from "lucide-react";
import { tint } from "@/features/help";
import { ApiError, get, post } from "@/shared/api";
import { date, short, status, type S } from "@/shared/core";
import { Title, useRead, useAction, go } from "@/shared/ui";
import "./library.css";

const angles = ["Сверху", "Спереди", "Сбоку", "3D"];
function nameOf(model: S["LibraryModel"], v: S["ModelSummary"]) {
  if (v.fileName) return v.fileName;
  try {
    const local = sessionStorage.getItem("file" + v.id);
    if (local) return local;
  } catch {}
  return "Модель " + short(model.id);
}

// Serialize full mesh reads so a screenful of large STLs cannot all decode at once.
let pending = Promise.resolve();
function useProjections(id: string, version: S["ModelSummary"]) {
  const ref = useRef<HTMLDivElement>(null);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    images: (string | undefined)[];
  }>();
  const key = JSON.stringify([version.id, version.colors]);
  useEffect(() => {
    // Mesh parsing finishes before the customer confirms the print dimensions.
    if (
      (version.state !== "ready" &&
        version.state !== "awaiting_confirmation") ||
      snapshot?.key === key
    )
      return;
    let visible = false,
      queued = false,
      disposed = false;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible || queued || disposed) return;
      queued = true;
      pending = pending
        .then(async () => {
          if (disposed || !visible) {
            queued = false;
            return;
          }
          observer.disconnect();
          const [model, { modelThumbnails }] = await Promise.all([
            get("/models/{id}", id),
            import("@/features/thumbnail"),
          ]);
          if (disposed || model.versionId !== version.id) return;
          const images = modelThumbnails(model);
          if (images) setSnapshot({ key, images });
        })
        .catch(() => {
          /* The stored projections remain available without WebGL. */
        });
    });
    observer.observe(ref.current!);
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [id, key, version.id, version.state, snapshot?.key]);
  return { ref, images: snapshot?.key === key ? snapshot.images : undefined };
}

function ModelCard({ model }: { model: S["LibraryModel"] }) {
  const [selected, select] = useState("");
  const [view, turn] = useState(3);
  const copy = useAction();
  const latest = model.versions[0];
  const v = model.versions.find((item) => item.id === selected) ?? latest;
  const name = nameOf(model, v);
  const { ref, images } = useProjections(model.id, latest);
  const solid = v === latest ? images : undefined;
  const views = solid ?? v.views ?? [];
  const angle = views[view] ? view : views[1] ? 1 : 0;
  const parts = v.parts ?? [];
  const palette = v.colors ?? [
    ...new Set(parts.flatMap((p) => (p.color ? [p.color.slice(0, 7)] : []))),
  ];

  return (
    <article className="panel library-card">
      <div className="library-view" ref={ref}>
        {solid?.[angle] ? (
          <img
            className="solid"
            src={solid[angle]}
            alt={name + " · " + angles[angle]}
          />
        ) : views[angle] ? (
          palette.length === 1 ? (
            <span
              role="img"
              aria-label={name + " · " + angles[angle]}
              className="tinted-view"
              style={{
                maskImage: "url(data:image/png;base64," + views[angle] + ")",
                backgroundColor: tint(palette[0]),
              }}
            />
          ) : (
            <img
              loading="lazy"
              src={"data:image/png;base64," + views[angle]}
              alt={name + " · " + angles[angle]}
            />
          )
        ) : (
          <>
            <Box size={46} />
            <span>
              {["uploaded", "processing"].includes(v.state)
                ? "Готовим превью"
                : "Нет превью"}
            </span>
          </>
        )}
        {views.length > 1 && (
          <div role="group" aria-label="Проекция">
            {angles.map(
              (label, i) =>
                views[i] && (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={i === angle}
                    onClick={() => turn(i)}
                  >
                    {label}
                  </button>
                ),
            )}
          </div>
        )}
      </div>
      <div className="library-meta">
        <h2>{name}</h2>
        <p className="muted">
          {v.fileName && short(model.id) + " · "}
          {date(v.createdAt)} ·{" "}
          {(v.sizeBytes / 1024).toLocaleString("ru", {
            maximumFractionDigits: 1,
          })}{" "}
          КиБ
        </p>
        <p>
          {v.warnings?.includes("3mf_preview_only")
            ? "Только просмотр"
            : status(v.state)}
        </p>
        {palette.length > 0 && (
          <div
            className="line"
            aria-label={v.colors ? "Цвета печати" : "Цвета файла"}
          >
            {palette.map((color, i) => (
              <span className="color-mapping" key={i}>
                <i
                  style={{
                    background: tint(color),
                  }}
                />
                {color}
              </span>
            ))}
          </div>
        )}
        {parts.length === 1 && <strong>{dimensions(parts[0])}</strong>}
        {parts.length > 1 && (
          <details>
            <summary>Размеры деталей ({parts.length})</summary>
            {parts.map((p, i) => (
              <p key={p.partId}>
                {i + 1}. {dimensions(p)}
              </p>
            ))}
          </details>
        )}
      </div>
      <div className="library-actions">
        {model.versions.length > 1 ? (
          <select
            aria-label={"История версий · " + name}
            value={v.id}
            onChange={(e) => select(e.target.value)}
          >
            {model.versions.map((item) => (
              <option key={item.id} value={item.id}>
                Версия {item.version}
                {item === latest ? " · текущая" : " · " + date(item.createdAt)}
              </option>
            ))}
          </select>
        ) : (
          <span className="muted">Версия {v.version}</span>
        )}
        {v !== latest &&
          ["ready", "awaiting_confirmation"].includes(v.state) && (
            <>
              <button
                className="outlined"
                disabled={copy.busy}
                onClick={() =>
                  copy.run(async () => {
                    const result = await post(
                      "/model-versions/{id}/copy",
                      {},
                      v.id,
                    );
                    go("/models/" + result.id);
                  })
                }
              >
                Создать копию версии {v.version}
              </button>
              {copy.feedback}
            </>
          )}
        <a className="outlined" href={"/models/" + model.id}>
          {v === latest ? "Открыть модель" : "Открыть текущую версию"}
          <ArrowRight size={18} />
        </a>
      </div>
    </article>
  );
}

function dimensions(p: S["GeometryPart"]) {
  return (
    p.sizeMm
      .map((x) => x.toLocaleString("ru", { maximumFractionDigits: 2 }))
      .join(" × ") + " мм"
  );
}

export default function Library() {
  const [query, search] = useState("");
  const { data, info, refresh } = useRead(
    async () => {
      try {
        return await get("/models");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401)
          return { models: [], signedOut: true };
        throw e;
      }
    },
    (result) =>
      result.models.some((m) =>
        ["uploaded", "processing"].includes(m.versions[0].state),
      ),
  );
  const needle = query.trim().toLocaleLowerCase("ru");
  const shown =
    data?.models.filter(
      (m) =>
        m.id.includes(needle.replace(/^№\s*/, "")) ||
        nameOf(m, m.versions[0]).toLocaleLowerCase("ru").includes(needle),
    ) ?? [];
  return (
    <div className="library">
      <Title
        extra={
          <a className="outlined" href="/">
            <Upload size={18} />
            Загрузить модель
          </a>
        }
      >
        Мои модели
      </Title>
      <AccountFrame optional>
        {info}
        {data &&
          (data.models.length ? (
            <>
              <div className="library-tools line">
                <label>
                  <Search size={19} />
                  <input
                    type="search"
                    className="field"
                    aria-label="Поиск моделей"
                    placeholder="Название или номер модели"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <span role="status">
                  Показано {shown.length} из {data.models.length}
                </span>
                <button
                  className="icon"
                  aria-label="Обновить"
                  onClick={refresh}
                >
                  <RefreshCw size={19} />
                </button>
              </div>
              {shown.length ? (
                <div className="library-grid">
                  {shown.map((m) => (
                    <ModelCard key={m.id} model={m} />
                  ))}
                </div>
              ) : (
                <section className="panel">
                  <p>Модели не найдены</p>
                  <button className="outlined" onClick={() => search("")}>
                    Сбросить поиск
                  </button>
                </section>
              )}
            </>
          ) : (
            <section className="panel">
              <h2>Здесь появятся ваши модели</h2>
              <p>Загрузите файл STL или 3MF в конфигураторе.</p>
              {"signedOut" in data && (
                <a href="/account">Войти и открыть свои модели</a>
              )}
            </section>
          ))}
      </AccountFrame>
    </div>
  );
}
