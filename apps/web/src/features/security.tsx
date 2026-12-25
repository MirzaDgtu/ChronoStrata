"use client";
import { useEffect, useState } from "react";
import { get, post } from "@/shared/api";
import { Action, useAction, useRead, val } from "@/shared/ui";

export function Code({ change = false }: { change?: boolean }) {
  return (
    <label>
      {change ? "Код смены пароля" : "Код подтверждения почты"}
      <input
        name="code"
        autoComplete="one-time-code"
        inputMode="numeric"
        required
        pattern="[0-9]{6}"
        maxLength={6}
        placeholder="6 цифр"
      />
    </label>
  );
}

export function RequestCode({ change = false }: { change?: boolean }) {
  const action = useAction();
  const [sent, setSent] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="outlined"
        disabled={action.busy}
        onClick={() =>
          action.run(async () => {
            await post(
              change ? "/customer/password-code" : "/customer/verification",
              {},
            );
            setSent(true);
          })
        }
      >
        {change && !sent
          ? "Получить код смены пароля"
          : "Отправить код повторно"}
      </button>
      {action.feedback}
      {sent && (
        <p role="status">
          Проверьте почту. Код действует 10 минут. Повторная отправка доступна
          через минуту.
        </p>
      )}
    </div>
  );
}

export function Verification({
  settings = false,
  onVerified,
}: {
  settings?: boolean;
  onVerified?: () => void;
}) {
  const { data, info, refresh } = useRead(() => get("/customer/profile"));
  useEffect(() => {
    if (data?.emailVerified) onVerified?.();
  }, [data?.emailVerified, onVerified]);
  if (!data) return <>{info}</>;
  if (data.emailVerified)
    return settings ? (
      <>
        <p>Почта подтверждена</p>
        <Providers link />
      </>
    ) : null;
  if (!onVerified && !settings)
    return (
      <a href="/account/settings">Подтвердите почту перед оформлением заказа</a>
    );
  return (
    <div className="stack">
      <h3>Подтверждение почты</h3>
      <p>
        Для оформления заказа введите код из письма
        {settings ? "" : " на " + data.email}. Если письмо не пришло, запросите
        новый код.
      </p>
      <Action
        label="Подтвердить почту"
        submit={async (f) => {
          await post("/customer/verify", { code: val(f, "code") });
          refresh();
        }}
      >
        <Code />
      </Action>
      <RequestCode />
    </div>
  );
}

export function Recovery() {
  const [open, toggle] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <div className="stack">
      <button
        type="button"
        className="outlined"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {open ? "Скрыть восстановление" : "Забыли пароль?"}
      </button>
      {open && (
        <Action
          label="Получить ссылку"
          submit={async (f) => {
            await post("/customer/recovery", { email: val(f, "email") });
            setSent(true);
          }}
        >
          <label>
            Почта для восстановления
            <input
              required
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
            />
          </label>
        </Action>
      )}
      {open && sent && (
        <p role="status">
          Если аккаунт существует, на почту придёт ссылка. Она действует 10
          минут.
        </p>
      )}
    </div>
  );
}

function deviceName(agent: string) {
  const browser = [
    ["Edg/", "Edge"],
    ["OPR/", "Opera"],
    ["YaBrowser/", "Яндекс Браузер"],
    ["Firefox/", "Firefox"],
    ["Chrome/", "Chrome"],
    ["Safari/", "Safari"],
  ].find(([key]) => agent.includes(key))?.[1];
  const system = [
    "Android",
    "iPhone",
    "iPad",
    "Windows",
    "Mac OS",
    "Linux",
  ].find((name) => agent.includes(name));
  return (
    [browser, system].filter(Boolean).join(" · ") || "Неизвестное устройство"
  );
}

export function Devices() {
  const { data, info, refresh } = useRead(() => get("/customer/devices"));
  const action = useAction();
  const revoke = (id: string) =>
    action.run(async () => {
      await post("/customer/revoke", { id });
      refresh();
    });
  return (
    <section className="stack">
      <h3>Активные устройства</h3>
      {info}
      {data?.items.map((d) => (
        <div className="line" key={d.public_id}>
          <div>
            <strong>{deviceName(d.device)}</strong>
            <br />
            <small>
              {d.current ? "Текущий сеанс · " : ""}
              {d.started_at
                ? "Вход " + new Date(d.started_at).toLocaleString("ru-RU")
                : "До " + new Date(d.expires_at).toLocaleString("ru-RU")}
            </small>
          </div>
          {!d.current && (
            <button
              className="outlined"
              disabled={action.busy}
              onClick={() => revoke(d.public_id)}
            >
              Завершить сеанс
            </button>
          )}
        </div>
      ))}
      {data && data.items.length > 1 && (
        <button
          className="outlined"
          disabled={action.busy}
          onClick={() => revoke("others")}
        >
          Завершить остальные сеансы
        </button>
      )}
      {action.feedback}
    </section>
  );
}

export function AuthNotice() {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const status = new URLSearchParams(location.search).get("auth");
    if (status === "signed") {
      try {
        if (sessionStorage.getItem("cs.oauth.pending") === "yes")
          sessionStorage.clear();
      } catch {}
    }
    if (status === "linked") setNotice("Способ входа добавлен.");
    if (status === "failed")
      setNotice(
        "Не удалось завершить вход. Проверьте доступ к почте у провайдера и повторите попытку.",
      );
    if (status === "conflict")
      setNotice(
        "Этот адрес или способ входа уже используется. Проверьте аккаунт и привязки в настройках.",
      );
  }, []);

  return notice ? <p role="status">{notice}</p> : null;
}

export function Providers({
  link = false,
  history = false,
}: {
  link?: boolean;
  history?: boolean;
}) {
  const { data } = useRead(() => get("/customer/providers"));
  const action = useAction();
  return (
    <>
      {data?.items.map((provider) => (
        <button
          className="outlined"
          key={provider}
          disabled={action.busy}
          onClick={() =>
            action.run(async () => {
              if (
                history &&
                !confirm(
                  "Гостевые заявки останутся в гостевом профиле. Вы сохранили ссылку для возврата?",
                )
              )
                return;
              const { url } = await post(
                link ? "/customer/link" : "/customer/oauth",
                { provider },
              );
              if (!link) {
                try {
                  sessionStorage.setItem("cs.oauth.pending", "yes");
                } catch {}
              }
              location.assign(url);
            })
          }
        >
          {link ? "Привязать" : "Войти через"}{" "}
          {provider === "vk" ? "VK ID" : "Яндекс"}
        </button>
      ))}
      {action.feedback}
    </>
  );
}
