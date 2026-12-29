"use client";
import { AccountAvatar, useCustomerEmail } from "./account-nav";

import { useState, useEffect, useRef, type ReactNode } from "react";
import { Menu, Moon, Sun, Package, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { get, remove } from "./api";
export const go = (path: string) => location.assign(path);
export function Header() {
  const path = usePathname(),
    staff = path.startsWith("/operator"),
    login = path === "/operator/login";
  const email = useCustomerEmail(),
    [open, set] = useState(false),
    [admin, role] = useState(false),
    [dark, theme] = useState(true);
  useEffect(() => {
    theme(document.documentElement.dataset.theme === "dark");
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    const logout = (event: StorageEvent) => {
      if (event.key === "cs.logout." + (staff ? "staff" : "guest")) {
        if (staff) sessionStorage.removeItem("printer");
        else sessionStorage.clear();
        location.replace(staff ? "/operator/login" : "/resume");
      }
    };
    window.addEventListener("storage", logout);
    if (staff && !login)
      get("/operator/dashboard")
        .then((d) => role(d.role === "administrator"))
        .catch(() => {});
    return () => {
      window.removeEventListener("storage", logout);
      window.removeEventListener("pageshow", restore);
    };
  }, [staff, login]);
  const links = staff
    ? login
      ? []
      : [
          ["/operator", "Смена"],
          ["/operator/quotes", "Согласования"],
          ["/operator/orders", "Заказы"],
          ["/operator/production", "Печать"],
          ["/operator/payments", "Платежи"],
          ...(admin ? [["/operator/settings", "Настройки"]] : []),
        ]
    : [
        ["/", "Конфигуратор"],
        ["/materials", "Материалы"],
        ["/how-it-works", "Как это работает"],
      ];
  return (
    <header>
      <div className={"wrap bar " + (staff ? "work" : "")}>
        <a className="brand" href={staff ? "/operator" : "/"}>
          <img src="/logo.png" alt="" />
          ChronoStrata{staff && <small>Мастерская</small>}
        </a>
        <nav id="nav" className={open ? "open" : ""}>
          {links.map(([url, label]) => (
            <a
              key={url}
              href={url}
              aria-current={
                path === url || (url === "/" && path.startsWith("/models/"))
                  ? "page"
                  : undefined
              }
              onClick={(e) => {
                set(false);
                if (
                  !staff &&
                  url !== "/" &&
                  (path === "/" || /^\/models\/[^/]+$/.test(path))
                ) {
                  e.preventDefault();
                  window.dispatchEvent(
                    new CustomEvent("help", { detail: url }),
                  );
                }
              }}
            >
              {label}
            </a>
          ))}
          {!staff && !email && (
            <a
              className="account-menu"
              href="/account"
              onClick={() => set(false)}
            >
              Личный кабинет
            </a>
          )}
        </nav>
        <div className="bar-actions">
          {!staff && !email && (
            <a
              className="icon account-shortcut"
              aria-label="Личный кабинет"
              title="Личный кабинет"
              href="/account"
            >
              <UserRound />
            </a>
          )}
          <button
            className="icon"
            aria-label={dark ? "Светлая тема" : "Тёмная тема"}
            onClick={() => {
              const t = dark ? "light" : "dark";
              theme(!dark);
              document.documentElement.dataset.theme = t;
              try {
                localStorage.setItem("chronostrata.theme", t);
              } catch {}
            }}
          >
            <Sun className="sun" />
            <Moon className="moon" />
          </button>
          {staff ? (
            !login && (
              <button
                className="outlined orders"
                aria-label="Выйти"
                onClick={() =>
                  remove("/operator/sessions")
                    .then(() => {
                      try {
                        sessionStorage.removeItem("printer");
                      } catch {}
                      location.replace("/operator/login");
                    })
                    .catch(() => alert("Не удалось завершить сеанс"))
                }
              >
                <Package />
                Выйти
              </button>
            )
          ) : email ? (
            <AccountAvatar email={email} onOpen={() => set(false)} />
          ) : (
            <a
              className="outlined orders"
              aria-label="Мои заявки"
              href="/orders"
            >
              <Package />
              Мои заявки
            </a>
          )}
        </div>
        {!!links.length && (
          <button
            className="icon"
            id="toggle-menu"
            aria-label="Меню"
            aria-expanded={open}
            onClick={() => set(!open)}
          >
            <Menu />
          </button>
        )}
      </div>
    </header>
  );
}
export function Title({
  children,
  back,
  extra,
}: {
  children: string;
  back?: string;
  extra?: ReactNode;
}) {
  useEffect(() => {
    document.title = children + " · ChronoStrata";
  }, [children]);
  return (
    <>
      <div className="intro">
        <h1>{children}</h1>
        {extra}
      </div>
      {back && (
        <p className="notice">
          <a className="back" href={back}>
            ← Назад
          </a>
        </p>
      )}
    </>
  );
}
export function useAction() {
  const lock = useRef(false),
    [busy, set] = useState(false),
    [error, fail] = useState(""),
    [message, say] = useState("");
  async function run(fn: () => Promise<unknown>, recover?: () => void) {
    if (lock.current) return;
    lock.current = true;
    set(true);
    fail("");
    say("");
    try {
      await fn();
      say("Готово");
    } catch (e) {
      fail(
        e instanceof Error && !/fetch/i.test(e.message)
          ? e.message
          : "Нет ответа. Проверьте соединение и обновите данные.",
      );
      recover?.();
    } finally {
      lock.current = false;
      set(false);
    }
  }
  return {
    busy,
    run,
    feedback: (
      <>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <span role="status">{busy ? "Выполняем…" : message}</span>
      </>
    ),
  };
}
export function useRead<T>(
  load: () => Promise<T>,
  poll?: (data: T) => boolean,
) {
  const [data, set] = useState<T>(),
    [error, fail] = useState(""),
    [rev, change] = useState(0);
  const refresh = () => change((i) => i + 1);
  useEffect(() => {
    let alive = true,
      timer: ReturnType<typeof setTimeout>,
      delay = 1200,
      start = Date.now();
    async function read() {
      if (document.hidden && poll) return;
      try {
        const d = await load();
        if (!alive) return;
        set(d);
        fail("");
        if (poll?.(d)) {
          if (Date.now() - start < 180000) {
            timer = setTimeout(read, delay);
            delay = Math.min(12000, delay * 1.6);
          } else fail("Проверка продолжается. Обновите данные.");
        }
      } catch (e) {
        if (alive) {
          fail(
            e instanceof Error && !/fetch/i.test(e.message)
              ? e.message
              : "Сервис недоступен",
          );
          set(undefined);
        }
      }
    }
    read();
    const visible = () => {
      if (!document.hidden && poll) refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [rev]);
  return {
    data,
    refresh,
    info: error ? (
      <div className="stack notice">
        <p role="alert">{error}</p>
        <button className="outlined" onClick={refresh}>
          Повторить
        </button>
        <a
          className="back"
          href={
            location.pathname.startsWith("/operator")
              ? "/operator/login?next=" + encodeURIComponent(location.pathname)
              : "/resume"
          }
        >
          Восстановить доступ
        </a>
      </div>
    ) : !data ? (
      <p role="status">Загрузка…</p>
    ) : null,
  };
}
export function Action({
  label,
  children,
  submit,
  danger,
  refresh,
  disabled,
}: {
  label: string;
  children?: ReactNode;
  submit: (f: FormData) => Promise<unknown>;
  danger?: string;
  refresh?: () => void;
  disabled?: boolean;
}) {
  const a = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (danger && !confirm(danger)) return;
        const form = e.currentTarget;
        const fields = new FormData(form);
        a.run(async () => {
          await submit(fields);
          form.reset();
          refresh?.();
        }, refresh);
      }}
    >
      {children}
      <button
        disabled={disabled || a.busy}
        className={danger ? "outlined" : "primary"}
      >
        {label}
      </button>
      {a.feedback}
    </form>
  );
}
export function Field({
  onChange,
  name,
  label = name,
  type = "text",
  value,
  optional = false,
  min,
  max,
  step,
}: {
  name: string;
  label?: string;
  type?: string;
  value?: string | number;
  optional?: boolean;
  onChange?: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={!optional}
        onChange={onChange && ((e) => onChange(e.target.value))}
        defaultValue={value}
        min={min}
        max={max}
        step={step}
        pattern={type === "text" ? ".*\\S.*" : undefined}
      />
    </label>
  );
}
export const val = (f: FormData, k: string) => String(f.get(k) || "").trim();
export const reason = <Field name="reason" label="Причина" />;
export const check = (label: string) => (
  <label>
    <input type="checkbox" required />
    {label}
  </label>
);
