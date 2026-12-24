"use client";
import { MaterialSettings, MaterialSelect } from "./material-settings";
import { useState } from "react";
import { get, post } from "@/shared/api";
import { Title, Action, Field, val, useRead } from "@/shared/ui";
export function Login() {
  return (
    <div style={{ maxWidth: 450, margin: "auto" }}>
      <Title back="/">Вход в мастерскую</Title>
      <section className="panel">
        <Action
          label="Войти"
          submit={async (f) => {
            await post("/operator/sessions", {
              email: val(f, "email"),
              password: String(f.get("password")),
            });
            const next = new URLSearchParams(location.search).get("next") || "";
            const path = next.split(/[?#]/, 1)[0];
            location.replace(
              /^\/operator(\/[a-z0-9-]+)*$/.test(path) &&
                path !== "/operator/login"
                ? next
                : "/operator",
            );
          }}
        >
          <Field name="email" type="email" label="Электронная почта" />
          <Field name="password" type="password" label="Пароль" />
        </Action>
      </section>
    </div>
  );
}
const tabs = {
  printers: "Принтеры",
  materials: "Материалы",
  profiles: "Профили",
  spools: "Катушки",
  tariffs: "Тарифы",
  staff: "Сотрудники",
};
const prices = {
  pricePerKilogram: "Килограмм, ₽",
  machineHourlyRate: "Машино-час, ₽",
  laborHourlyRate: "Час работы, ₽",
  packaging: "Упаковка, ₽",
  minimumPartyPrice: "Минимум партии, ₽",
  fixedPaymentFee: "Фиксированная комиссия, ₽",
  defectBasisPoints: "Брак, %",
  marginBasisPoints: "Маржа, %",
  paymentBasisPoints: "Комиссия, %",
  taxBasisPoints: "Налог, %",
};
export function Settings() {
  const d = useRead(() => get("/operator/dashboard")),
    [created, set] = useState("");
  const requested = d.data
    ? new URLSearchParams(location.search).get("tab") || "printers"
    : "";
  const tab = Object.hasOwn(tabs, requested) ? requested : "printers";
  return (
    <>
      <Title back="/operator">Настройки</Title>
      {d.info}
      {d.data &&
        (d.data.role !== "administrator" ? (
          <p>Нет доступа</p>
        ) : (
          <div className="workspace">
            <section className="panel">
              <div className="line">
                {Object.entries(tabs).map(([id, label]) => (
                  <a
                    className="outlined"
                    key={id}
                    aria-current={tab === id ? "page" : undefined}
                    href={"?tab=" + id}
                  >
                    {label}
                  </a>
                ))}
              </div>
              {tab === "materials" ? (
                <MaterialSettings />
              ) : (
                <Action
                  label="Создать"
                  submit={async (f) => {
                    const s = (name: string) => val(f, name),
                      n = (name: string) => Number(s(name)),
                      c = (k: string) => Math.round(n(k) * 100);
                    const name = s("name"),
                      nozzle = n("nozzle"),
                      material = s("material");
                    const result =
                      tab === "printers"
                        ? await post("/operator/printers", {
                            name,
                            x: n("x"),
                            y: n("y"),
                            z: n("z"),
                            nozzle,
                          })
                        : tab === "profiles"
                          ? await post("/operator/profiles", {
                              name,
                              printerId: s("printerId"),
                              material,
                              nozzle,
                            })
                          : tab === "spools"
                            ? await post("/operator/spools", {
                                material,
                                color: s("color"),
                                milligrams: Math.round(n("grams") * 1000),
                              })
                            : tab === "staff"
                              ? await post("/operator/staff", {
                                  email: s("email"),
                                  role:
                                    s("role") === "administrator"
                                      ? "administrator"
                                      : "operator",
                                  password: String(f.get("password")),
                                })
                              : await post("/operator/tariffs", {
                                  currency: "RUB",
                                  pricePerKilogram: c("pricePerKilogram"),
                                  machineHourlyRate: c("machineHourlyRate"),
                                  laborHourlyRate: c("laborHourlyRate"),
                                  packaging: c("packaging"),
                                  minimumPartyPrice: c("minimumPartyPrice"),
                                  fixedPaymentFee: c("fixedPaymentFee"),
                                  defectBasisPoints: c("defectBasisPoints"),
                                  marginBasisPoints: c("marginBasisPoints"),
                                  paymentBasisPoints: c("paymentBasisPoints"),
                                  taxBasisPoints: c("taxBasisPoints"),
                                });
                    if (tab === "printers")
                      sessionStorage.setItem("printer", result.id);
                    set(result.id);
                  }}
                >
                  {tab === "profiles" && (
                    <Field
                      name="printerId"
                      label="ID принтера"
                      value={sessionStorage.getItem("printer") || ""}
                    />
                  )}
                  {["profiles", "printers"].includes(tab) && (
                    <>
                      <Field name="name" label="Название" />
                      <Field
                        name="nozzle"
                        type="number"
                        step={0.01}
                        min={0.1}
                        max={2}
                        label="Сопло принтера, мм"
                      />
                    </>
                  )}
                  {tab === "printers" &&
                    ["x", "y", "z"].map((k) => (
                      <Field
                        key={k}
                        name={k}
                        label={k.toUpperCase() + ", мм"}
                        type="number"
                        min={1}
                        max={2000}
                      />
                    ))}
                  {["profiles", "spools"].includes(tab) && <MaterialSelect />}
                  {tab === "spools" && (
                    <>
                      <Field name="color" label="Цвет или HEX" />
                      <Field
                        name="grams"
                        label="Масса, г (1 г = 1000 мг)"
                        type="number"
                        step={0.001}
                        min={0.001}
                      />
                    </>
                  )}
                  {tab === "tariffs" && (
                    <>
                      <p>
                        Валюта RUB. Новый тариф потребует пересчёта прежних
                        предложений.
                      </p>
                      {Object.entries(prices).map(([k, label]) => (
                        <Field
                          key={k}
                          name={k}
                          label={label}
                          type="number"
                          min={0}
                          step={0.01}
                        />
                      ))}
                    </>
                  )}
                  {tab === "staff" && (
                    <>
                      <Field name="email" type="email" />
                      <label>
                        Роль
                        <select name="role">
                          <option value="operator">Оператор</option>
                          <option value="administrator">Администратор</option>
                        </select>
                      </label>
                      <Field name="password" label="Пароль" type="password" />
                    </>
                  )}
                </Action>
              )}
              {created && <p>Создано · {created}</p>}
            </section>
            <section className="panel">
              <h2>Фоновые сообщения</h2>
              <p>
                В очереди {d.data.queue} · просрочено {d.data.overdue} ·
                исчерпаны попытки {d.data.dead} · ожидают отправки{" "}
                {d.data.pendingMail}
              </p>
            </section>
          </div>
        ))}
    </>
  );
}
