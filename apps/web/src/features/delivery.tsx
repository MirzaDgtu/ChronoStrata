"use client";
import { useState } from "react";
import { ApiError, get } from "@/shared/api";
import { fullNamePattern, phoneError, type S } from "@/shared/core";
import { PostalInput } from "./postal-input";

export async function customerProfile() {
  try {
    return await get("/customer/profile");
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 401 || error.status === 403)
    )
      return undefined;
    throw error;
  }
}

export function deliveryDefaults(
  profile?: S["CustomerProfile"],
): Record<string, string> {
  if (!profile) return {};
  const d = profile.delivery;
  if (!d) return { email: profile.email };
  return {
    email: d.email,
    ФИО: d.fullName,
    Телефон: d.phone,
    Индекс: d.postalCode,
    Город: d.city,
    Улица: d.street,
    Дом: d.house,
    Квартира: d.flat ?? "",
  };
}

export function deliveryFromForm(data: FormData): S["DeliveryDetails"] {
  const field = (name: string) => String(data.get(name) ?? "").trim();
  return {
    email: field("email"),
    fullName: field("ФИО"),
    phone: field("Телефон"),
    postalCode: field("Индекс"),
    city: field("Город"),
    street: field("Улица"),
    house: field("Дом"),
    flat: field("Квартира"),
  };
}

export function DeliveryFields({
  initial,
}: {
  initial: Record<string, string>;
}) {
  const [email, setEmail] = useState(initial.email ?? "");
  const [phone, setPhone] = useState(initial["Телефон"] ?? "");
  const [blurred, blur] = useState(false);
  const phoneMessage = phoneError(phone);
  return (
    <>
      <div>
        <h2>Получатель</h2>
        <p className="muted">
          Расчёт пришлём на почту. Телефон нужен для связи по заказу и доставке.
        </p>
        <label>
          ФИО получателя
          <input
            maxLength={254}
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
              maxLength={254}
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
              maxLength={254}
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
              maxLength={254}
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
              maxLength={254}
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
              maxLength={254}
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
              maxLength={254}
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
              maxLength={254}
              name="Квартира"
              placeholder="15"
              defaultValue={initial["Квартира"]}
            />
          </label>
        </div>
      </div>
    </>
  );
}
