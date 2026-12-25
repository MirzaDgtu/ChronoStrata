"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Calculator,
  Box,
  FilePenLine,
  MapPin,
  Bell,
  ShieldCheck,
  LogOut,
  ChevronDown,
} from "lucide-react";
import { get, remove } from "./api";

// An empty email denotes an active guest session. While unknown, hide guest actions.
const CustomerEmail = createContext<string | undefined>(undefined);
export const useCustomerEmail = () => useContext(CustomerEmail);

export function CustomerSession({ children }: { children: ReactNode }) {
  const staff = usePathname().startsWith("/operator");
  const [email, identify] = useState<string>();
  useEffect(() => {
    if (staff) return;
    let active = true;
    get("/orders")
      .then((g) => {
        if (active) identify(g.email ?? "");
      })
      .catch(() => {
        if (active) identify(undefined);
      });
    return () => {
      active = false;
    };
  }, [staff]);
  return (
    <CustomerEmail.Provider value={staff ? undefined : email}>
      {children}
    </CustomerEmail.Provider>
  );
}

export const sections = [
  ["/account", "Обзор", LayoutDashboard],
  ["/account/orders", "Мои заказы", Package],
  ["/account/quotes", "Мои расчёты", Calculator],
  ["/models", "Мои модели", Box],
  ["/account/drafts", "Черновики", FilePenLine],
  ["/profile", "Получатели и адреса", MapPin],
  ["/account/notifications", "Уведомления", Bell],
  ["/account/settings", "Настройки и безопасность", ShieldCheck],
] as const;

export async function logoutCustomer() {
  await remove("/guest/sessions");
  sessionStorage.clear();
  location.replace("/account");
}

function Links() {
  const path = usePathname();
  return sections.map(([href, title, Icon]) => (
    <a key={href} href={href} aria-current={path === href ? "page" : undefined}>
      <Icon size={19} />
      {title}
    </a>
  ));
}

export function AccountAvatar({
  email,
  onOpen,
}: {
  email: string;
  onOpen: () => void;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  const parts = email
    .split("@")[0]
    .split(/[._+-]+/)
    .filter(Boolean);
  const letters =
    parts.length > 1
      ? parts[0][0] + parts[1][0]
      : (parts[0] || email.split("@")[0]).slice(0, 2);
  useEffect(() => {
    const outside = (event: Event) => {
      if (root.current && !root.current.contains(event.target as Node))
        root.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <details
      ref={root}
      className="account-avatar"
      onToggle={(e) => {
        if (e.currentTarget.open) onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && root.current) {
          root.current.open = false;
          root.current.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label="Личный кабинет" title={email}>
        {letters.toLocaleUpperCase("ru")}
      </summary>
      <div className="account-links">
        <strong>{email}</strong>
        <Links />
        <button
          onClick={() =>
            logoutCustomer().catch(() => alert("Не удалось завершить сеанс"))
          }
        >
          <LogOut size={19} />
          Выйти
        </button>
      </div>
    </details>
  );
}

export function AccountFrame({
  children,
  optional = false,
}: {
  children: ReactNode;
  optional?: boolean;
}) {
  const email = useCustomerEmail();
  const active = !optional || !!email;
  return (
    <div className={active ? "account-grid" : undefined}>
      {active && (
        <aside aria-label="Личный кабинет" className="account-links">
          <strong>Личный кабинет</strong>
          <Links />
        </aside>
      )}
      {active && (
        <details className="account-sections">
          <summary>
            Разделы кабинета <ChevronDown size={18} />
          </summary>
          <div className="account-links">
            <Links />
          </div>
        </details>
      )}
      <div className="stack" key="content">
        {!active && (
          <a className="back" href="/orders">
            ← Мои заявки
          </a>
        )}
        {children}
      </div>
    </div>
  );
}
