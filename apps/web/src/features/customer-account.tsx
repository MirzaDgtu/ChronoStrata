"use client";
import {
  Providers,
  Devices,
  Verification,
  Code,
  RequestCode,
  Recovery,
} from "./security";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, UserRound } from "lucide-react";
import { guest, post } from "@/shared/api";
import { logoutCustomer } from "@/shared/account-nav";
import { Action, val } from "@/shared/ui";

function PasswordField({
  register,
  confirmation = false,
  label = "Пароль",
}: {
  register: boolean;
  confirmation?: boolean;
  label?: string;
}) {
  const [visible, setVisible] = useState(false);
  const name = confirmation ? "confirmation" : "password";
  const id = "customer-" + name;
  const action =
    (visible ? "Скрыть" : "Показать") +
    (confirmation ? " повтор пароля" : " пароль");
  const Icon = visible ? EyeOff : Eye;
  return (
    <>
      <label htmlFor={id}>{confirmation ? "Повторите пароль" : label}</label>
      <div className="password-field">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={register ? "new-password" : "current-password"}
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <button
          type="button"
          className="icon"
          aria-label={action}
          title={action}
          aria-controls={id}
          onClick={() => setVisible((v) => !v)}
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}

function validateNewPassword(f: FormData, password: string) {
  if (Array.from(password).length < 8)
    throw new Error("Введите не менее 8 символов.");
  if (new TextEncoder().encode(password).length > 256)
    throw new Error("Пароль слишком длинный.");
  if (password !== f.get("confirmation"))
    throw new Error("Пароли не совпадают.");
}

function ChangePassword({
  email,
  onChanged,
}: {
  email: string;
  onChanged: () => void;
}) {
  const [editing, edit] = useState(false);
  const [changed, success] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!editing)
    return (
      <>
        <button
          className="outlined"
          onClick={() => {
            success(false);
            edit(true);
          }}
        >
          Сменить пароль
        </button>
        {changed && (
          <p role="status">
            Пароль изменён. На других устройствах потребуется войти заново.
          </p>
        )}
      </>
    );
  return (
    <div className="stack">
      <Action
        label="Сохранить пароль"
        submit={async (f) => {
          const password = String(f.get("password"));
          validateNewPassword(f, password);
          setBusy(true);
          try {
            await post("/customer/password", {
              password,
              code: val(f, "code"),
            });
            onChanged();
            success(true);
            edit(false);
          } finally {
            setBusy(false);
          }
        }}
      >
        <input
          type="hidden"
          name="username"
          autoComplete="username"
          value={email}
        />
        <PasswordField register label="Новый пароль" />
        <small>От 8 символов</small>
        <PasswordField register confirmation />
        <RequestCode change />
        <Code change />
        <p>
          Завершим остальные сеансы и отключим «Запомнить меня» в этом браузере.
        </p>
      </Action>

      <button className="outlined" disabled={busy} onClick={() => edit(false)}>
        Отмена
      </button>
    </div>
  );
}

export function CustomerAccount({
  email,
  hasHistory,
}: {
  email?: string;
  hasHistory: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const [register, setRegister] = useState(false);
  return (
    <section id="account" className="panel">
      <h2 className="line">
        <UserRound size={22} />
        {email ? "Аккаунт" : "Вход в личный кабинет"}
      </h2>
      {email ? (
        <>
          <p>{email}</p>
          <Verification settings />
          <ChangePassword
            email={email}
            onChanged={() => setRevision((i) => i + 1)}
          />
          <Devices key={revision} />
          <Action label="Выйти" submit={logoutCustomer} />
        </>
      ) : (
        <>
          <div className="line">
            <button
              className="outlined"
              aria-pressed={!register}
              onClick={() => setRegister(false)}
            >
              Вход
            </button>
            <button
              className="outlined"
              aria-pressed={register}
              onClick={() => setRegister(true)}
            >
              Регистрация
            </button>
          </div>
          <p>
            {register
              ? "Сохраним текущие заявки и модели в кабинете. Гостевые ссылки перестанут работать."
              : hasHistory
                ? "После входа откроются заявки аккаунта. Чтобы вернуться к гостевым заявкам, сначала сохраните одноразовую ссылку."
                : "Войдите, чтобы открыть свои заявки с любого устройства."}
          </p>
          <Action
            key={String(register)}
            label={register ? "Создать аккаунт" : "Войти"}
            danger={
              !register && hasHistory
                ? "Гостевые заявки останутся в текущем гостевом профиле. Сохранили ссылку для возврата?"
                : undefined
            }
            submit={async (f) => {
              const email = val(f, "email"),
                password = String(f.get("password"));
              if (register) {
                validateNewPassword(f, password);
                await guest();
                await post("/customer/register", { email, password });
              } else {
                await post("/customer/sessions", {
                  email,
                  password,
                  rememberMe: f.has("rememberMe"),
                });
                sessionStorage.clear();
              }
              location.replace(register ? "/account/settings" : "/account");
            }}
          >
            <label>
              Электронная почта
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
              />
            </label>
            <PasswordField register={register} />
            {!register && (
              <label>
                <input type="checkbox" name="rememberMe" />
                Запомнить меня
              </label>
            )}
            {register && (
              <>
                <small>От 8 символов</small>
                <PasswordField register confirmation />
              </>
            )}
          </Action>
          {!register && (
            <>
              <Recovery />
              <Providers history={hasHistory} />
            </>
          )}
        </>
      )}
    </section>
  );
}

export function ResetPassword() {
  const token = useRef("");
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    if (location.hash) {
      token.current = location.hash.slice(1);
      history.replaceState(null, "", location.pathname);
    }
    setStatus(token.current ? "ready" : "invalid");
  }, []);
  return (
    <section className="account-login panel stack">
      <h2>Восстановление пароля</h2>
      {status === "invalid" && (
        <>
          <p role="alert">
            Ссылка неполная. Откройте её из письма или запросите новую.
          </p>
          <Recovery />
        </>
      )}
      {status === "ready" && (
        <>
          <Action
            label="Задать новый пароль"
            submit={async (f) => {
              const password = String(f.get("password"));
              validateNewPassword(f, password);
              await post("/customer/reset", { password, token: token.current });
              token.current = "";
              setStatus("done");
            }}
          >
            <PasswordField register label="Новый пароль" />
            <small>От 8 символов</small>
            <PasswordField register confirmation />
          </Action>
          <Recovery />
        </>
      )}
      {status === "done" && (
        <p role="status">
          Пароль изменён. Все сеансы завершены. Войдите с новым паролем.
        </p>
      )}
      <a href="/account">Ко входу</a>
    </section>
  );
}
