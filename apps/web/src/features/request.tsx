"use client";
import { useEffect, useRef, useState } from "react";
import { get, post } from "@/shared/api";
import { Title, useRead, useAction, go } from "@/shared/ui";
import {
  answers,
  consentField,
  fullNamePattern,
  localDay,
  phoneError,
  valid,
  type S,
  type Part,
} from "@/shared/core";
import { postalError } from "@/shared/postal";
import { readDraft, defaultLayer } from "./config";
import { Quantity } from "./quantity";
import { Dimensions, gearSize } from "./dimensions";
import { checkBatch, resizeBatch, undoFit } from "@/shared/fit";
import { FitNotice } from "./fit-notice";
import { colorsFor, tint, type Spool } from "./help";
import { PostalInput } from "./postal-input";
import { RequestPreview } from "./request-preview";
import { CalendarDays, Eye } from "lucide-react";

function OrderDate({ initial }: { initial: string }) {
  const picker = useRef<HTMLInputElement>(null);
  const display = useRef<HTMLInputElement>(null);
  const format = (iso: string) => iso.split("-").reverse().join(".");
  const hint = "Укажите сегодняшнюю или будущую дату в формате ДД.ММ.ГГГГ.";
  const today = localDay();
  useEffect(() => {
    // A saved deadline may have expired while the draft was closed.
    if (picker.current?.validity.rangeUnderflow)
      display.current?.setCustomValidity(hint);
  }, [today]);
  return (
    <div className="order-date">
      <label htmlFor="order-day">К какой дате нужен заказ</label>
      <div className="date-control">
        <input
          id="order-day"
          ref={display}
          inputMode="numeric"
          placeholder="ДД.ММ.ГГГГ"
          aria-describedby="date-hint"
          defaultValue={format(initial)}
          onChange={({ currentTarget: field }) => {
            const calendar = picker.current!;
            field.value = field.value.replace(
              /^(\d{2})(\d{2})(\d{4})$/,
              "$1.$2.$3",
            );
            // The calendar validates real dates and supplies ISO to FormData.
            calendar.value = /^\d{2}\.\d{2}\.\d{4}$/.test(field.value)
              ? field.value.split(".").reverse().join("-")
              : "";
            field.setCustomValidity(
              field.value && (!calendar.value || !calendar.validity.valid)
                ? hint
                : "",
            );
          }}
        />
        <input
          ref={picker}
          type="date"
          name="Желаемая дата"
          min={today}
          defaultValue={initial}
          tabIndex={-1}
          aria-hidden="true"
          onChange={({ currentTarget }) => {
            const field = display.current!;
            field.value = format(currentTarget.value);
            field.setCustomValidity(currentTarget.validity.valid ? "" : hint);
          }}
        />
        <button
          type="button"
          aria-label="Выбрать дату в календаре"
          onClick={() => picker.current?.showPicker()}
        >
          <CalendarDays />
        </button>
      </div>
      <span className="field-error error" id="date-hint">
        {hint}
      </span>
    </div>
  );
}

export function Request({ id }: { id?: string }) {
  const { data, info } = useRead(async () => {
    const [model, catalog] = await Promise.all([
      id ? get("/models/{id}", id) : undefined,
      get("/catalog"),
    ]);
    return { model, spools: catalog.spools ?? [] };
  });
  const back = id ? "/models/" + id : "/";
  return (
    <>
      <Title back={back}>Заявка на расчёт</Title>
      {info}
      {data && <RequestForm {...data} back={back} />}
    </>
  );
}

function RequestForm({
  model,
  spools,
  back,
}: {
  model?: S["Model"];
  spools: Spool[];
  back: string;
}) {
  const version = model?.versionId ?? "demo";
  const [draft, update] = useState(() => readDraft(version));
  const key = "answers" + version;
  const [initial] = useState<Record<string, string>>(() =>
    JSON.parse(sessionStorage.getItem(key) || "{}"),
  );
  const [preview, showPreview] = useState<FormData>();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    function syncPreview() {
      showPreview(
        history.state?.requestPreview && form.current
          ? new FormData(form.current)
          : undefined,
      );
    }
    syncPreview();
    window.addEventListener("popstate", syncPreview);
    return () => window.removeEventListener("popstate", syncPreview);
  }, []);
  function openPreview() {
    if (!form.current) return;
    // Keep Back on the request page without putting form data in the URL or history.
    history.pushState({ requestPreview: true }, "");
    showPreview(new FormData(form.current));
  }
  function closePreview() {
    if (history.state?.requestPreview) history.back();
    else showPreview(undefined);
  }
  const [email, setEmail] = useState(initial.email ?? "");
  const [phone, setPhone] = useState(initial["Телефон"] ?? "");
  const [consented, setConsented] = useState(false);
  const [blurred, blur] = useState(false);
  const [desired] = useState(() => initial["Желаемая дата"] ?? localDay(7));
  const a = useAction();
  const parts = draft.parts.filter((p) => !draft.excluded.includes(p.partId));
  if ((model && model.state !== "ready") || !parts.length)
    return <a href={back}>Вернуться к параметрам печати</a>;
  const confirmSize = model ? draft.confirmed === false : !draft.confirmed;
  const layer = draft.layer ?? defaultLayer;
  const selected = (p: Part) => spools.find((s) => s.id === p.spoolId);
  const material = selected(parts[0])?.material ?? "";
  const issue = checkBatch(
    parts,
    model?.geometry?.parts ?? [{ partId: "demo", sizeMm: gearSize }],
    spools,
  );
  const available =
    valid(parts) &&
    parts.every(
      (p) =>
        !p.paint ||
        p.paint.spools.every((id) =>
          spools.some((s) => s.id === id && s.material === material),
        ),
    ) &&
    !!material &&
    parts.every((p) => selected(p)?.material === material);
  function save(next: typeof draft) {
    sessionStorage.setItem(version, JSON.stringify(next));
    update(next);
  }
  function edit(part: Part, patch: Partial<Pick<Part, "sizeMm" | "quantity">>) {
    save({
      ...draft,
      parts: draft.parts.map((p) =>
        p.partId === part.partId ? { ...p, ...patch } : p,
      ),
      confirmed: "sizeMm" in patch ? false : draft.confirmed,
      beforeFit: "sizeMm" in patch ? undefined : draft.beforeFit,
    });
  }
  function choose(material: string, part?: Part, spool?: Spool) {
    const choices = colorsFor(spools, material);
    const next = {
      ...draft,
      parts: draft.parts.map((p) => {
        if (part && part.partId !== p.partId) return p;
        const color = selected(p)?.color;
        const choice =
          spool ?? choices.find((s) => s.color === color) ?? choices[0];
        return { ...p, spoolId: choice.id };
      }),
    };
    save(next);
  }
  const phoneMessage = phoneError(phone);
  return (
    <>
      <form
        ref={form}
        className="workspace quote-form"
        onChange={(e) => {
          const values = Object.fromEntries(new FormData(e.currentTarget));
          delete values[consentField];
          sessionStorage.setItem(key, JSON.stringify(values));
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (issue || !available || !consented) return;
          a.run(async () => {
            const error = postalError(String(f.get("Индекс"))) || phoneMessage;
            if (error) throw Error(error);
            const requirements = answers(f);
            const gear = model
              ? undefined
              : await (await import("./gear-upload")).prepareGear();
            const q = await post("/quotes", {
              modelVersionId: gear?.versionId ?? version,
              parts: gear ? [{ ...parts[0], partId: gear.partId }] : parts,
              email: String(f.get("email")).trim(),
              requirements,
            });
            sessionStorage.removeItem(key);
            go("/quotes/" + q.id);
          });
        }}
      >
        <section className="panel">
          <div>
            <h2>Получатель</h2>
            <p className="muted">
              Расчёт пришлём на почту. Телефон нужен для связи по заказу и
              доставке.
            </p>
            <label>
              ФИО получателя
              <input
                name="ФИО"
                autoComplete="name"
                required
                pattern={fullNamePattern}
                title="Укажите фамилию и имя, отчество — если есть"
                aria-describedby="name-hint"
                placeholder="Иванов Иван Иванович"
                defaultValue={initial["ФИО"]}
              />
              <span id="name-hint" className="muted">
                Фамилия, имя и отчество, если есть. Укажите как в документе.
              </span>
            </label>
            <div className="quote-fields">
              <label>
                Электронная почта
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  aria-describedby="email-hint"
                  pattern=".+@.+\..+"
                  title="Введите почту в формате name@example.ru"
                  placeholder="name@example.ru"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <span className="field-error error" id="email-hint">
                  Укажите почту в формате name@example.ru.
                </span>
              </label>
              <label>
                Телефон
                <input
                  required
                  type="tel"
                  name="Телефон"
                  autoComplete="tel"
                  placeholder="+7 900 123-45-67"
                  value={phone}
                  aria-invalid={blurred && !!phoneMessage}
                  aria-describedby="phone-hint"
                  ref={(el) => {
                    el?.setCustomValidity(phoneMessage);
                  }}
                  onChange={(e) => setPhone(e.target.value)}
                  onInvalid={() => blur(true)}
                  onBlur={() => blur(true)}
                />
                <span id="phone-hint" className="error" aria-live="polite">
                  {blurred && phoneMessage}
                </span>
              </label>
            </div>
          </div>
          <div>
            <h2>Адрес доставки</h2>
            <div className="quote-fields">
              <label>
                Страна
                <input
                  name="Страна"
                  value="Россия"
                  readOnly
                  autoComplete="country-name"
                />
              </label>
              <PostalInput initial={initial["Индекс"]} />
            </div>
            <div className="quote-fields">
              <label>
                Город или населённый пункт
                <input
                  name="Город"
                  autoComplete="address-level2"
                  placeholder="Например, Москва"
                  required
                  pattern=".*[а-яА-ЯёЁa-zA-Z].*"
                  title="Укажите название населённого пункта"
                  aria-describedby="town-hint"
                  defaultValue={initial["Город"]}
                />
                <span id="town-hint" className="field-error error">
                  Укажите название населённого пункта, например Москва.
                </span>
              </label>
              <label>
                Улица
                <input
                  name="Улица"
                  autoComplete="address-line1"
                  placeholder="Садовая"
                  required
                  pattern=".*\S.*"
                  defaultValue={initial["Улица"]}
                />
              </label>
            </div>
            <div className="quote-fields">
              <label>
                Дом и корпус
                <input
                  name="Дом"
                  required
                  pattern=".*\S.*"
                  placeholder="12, корп. 2"
                  defaultValue={initial["Дом"]}
                />
              </label>
              <label>
                Квартира или офис <small>если есть</small>
                <input
                  name="Квартира"
                  placeholder="15"
                  defaultValue={initial["Квартира"]}
                />
              </label>
            </div>
          </div>
          <div>
            <h2>
              Пожелания <small>необязательно</small>
            </h2>
            <label>
              Комментарий мастеру
              <textarea
                name="Комментарий"
                rows={3}
                defaultValue={initial["Комментарий"] ?? draft.comment}
                placeholder="Например, деталь будет на улице. Нужен пластик, который выдержит мороз."
              />
            </label>
            <OrderDate initial={desired} />
          </div>
        </section>
        <section className="panel">
          <div>
            <h2>Параметры печати</h2>
            {!model && <p>Шестерня из примера</p>}
            <p className="muted">Толщина слоя · {layer}</p>
            <input type="hidden" name="Толщина слоя" value={layer} />
            <label>
              Материал
              <select
                value={material}
                disabled={!!parts[0]?.paint}
                required
                onChange={(e) => choose(e.target.value)}
              >
                {!material && (
                  <option value="" disabled>
                    Выберите материал
                  </option>
                )}
                {[...new Set(spools.map((s) => s.material))].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            {parts.length > 1 && (
              <p className="muted">
                Материал общий для всей партии. Цвет можно выбрать отдельно для
                каждой детали.
              </p>
            )}
          </div>
          {parts.map((p, i) => {
            const current = selected(p);
            const original = model
              ? model.geometry?.parts?.find((x) => x.partId === p.partId)
                  ?.sizeMm
              : gearSize;
            return (
              <div
                key={p.partId}
                className="quote-part"
                role="group"
                aria-label={"Деталь " + (i + 1)}
              >
                {parts.length > 1 && <h3>Деталь {i + 1}</h3>}
                {original && (
                  <div className="quote-size">
                    Габариты
                    <Dimensions
                      id={"size-" + i}
                      original={original}
                      size={p.sizeMm ?? original}
                      disabled={a.busy}
                      change={(sizeMm) =>
                        edit(p, {
                          sizeMm: sizeMm ?? (model ? undefined : gearSize),
                        })
                      }
                    />
                  </div>
                )}
                <Quantity
                  id={"copies-" + i}
                  quantity={p.quantity}
                  disabled={a.busy}
                  copies={(quantity) => edit(p, { quantity })}
                />
                {(!Number.isInteger(p.quantity) ||
                  p.quantity < 1 ||
                  p.quantity > 100) && (
                  <p className="error" role="alert">
                    Введите целое число от 1 до 100.
                  </p>
                )}
                {p.paint ? (
                  <p>
                    Основа · {current?.color}. Раскраска ·{" "}
                    {p.paint.spools
                      .map(
                        (id) =>
                          spools.find((s) => s.id === id)?.color ??
                          "Катушка недоступна",
                      )
                      .join(", ")}
                    . Изменить цвета можно в конфигураторе.
                  </p>
                ) : (
                  <p className="muted">Цвет детали</p>
                )}
                {!p.paint && (
                  <div
                    role="group"
                    aria-label={"Цвет детали " + (i + 1)}
                    className="quote-colors"
                  >
                    {colorsFor(spools, material, current).map((s) => (
                      <button
                        className="outlined"
                        type="button"
                        key={s.id}
                        aria-pressed={current?.id === s.id}
                        onClick={() => choose(material, p, s)}
                      >
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: tint(s.color) }}
                        >
                          {current?.id === s.id ? "✓" : ""}
                        </span>
                        {s.color}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <FitNotice
            issue={issue}
            disabled={a.busy}
            apply={(sizes) =>
              save({ ...draft, ...resizeBatch(draft.parts, parts, sizes) })
            }
          />
          {draft.beforeFit && (
            <button
              type="button"
              className="outlined fit-undo"
              disabled={a.busy}
              onClick={() =>
                save({ ...draft, ...undoFit(draft.parts, draft.beforeFit!) })
              }
            >
              Отменить подгонку
            </button>
          )}
          <button
            type="button"
            className="outlined preview-button"
            aria-haspopup="dialog"
            disabled={!valid(parts)}
            onClick={openPreview}
          >
            <Eye />
            Просмотр
          </button>
          <a href={back}>Вернуться в конфигуратор</a>
          {confirmSize && (
            <label>
              <input
                key={JSON.stringify(parts.map((p) => p.sizeMm))}
                type="checkbox"
                required
              />
              Подтверждаю габариты печати
            </label>
          )}
          {!available && valid(parts) && (
            <p role="alert" className="error">
              {spools.length
                ? "Выберите доступный материал и цвет для каждой детали."
                : "Сейчас нет доступных материалов. Повторите позже."}
            </p>
          )}
          <div className="request-consent">
            <label>
              <input
                type="checkbox"
                name={consentField}
                value="Да"
                required
                checked={consented}
                onChange={(e) => setConsented(e.target.checked)}
              />
              Согласен на обработку персональных данных
              <small>обязательно</small>
            </label>
            <p className="muted">
              Мастерская использует ФИО, телефон, электронную почту и адрес для
              расчёта, связи по заказу и доставки.
            </p>
          </div>
          <button
            className="primary"
            disabled={a.busy || !!issue || !available || !consented}
          >
            Отправить заявку
          </button>
          {a.feedback}
        </section>
      </form>
      {preview && (
        <RequestPreview
          data={preview}
          model={model}
          parts={parts}
          selected={selected}
          close={closePreview}
        />
      )}
    </>
  );
}
