"use client";
import { useState, useEffect, useRef } from "react";
import { useCustomerEmail } from "@/shared/account-nav";
import { post, remove } from "@/shared/api";
import { Title, useAction, go } from "@/shared/ui";
import { date, support } from "@/shared/core";
export function Access({ guestSession = false }: { guestSession?: boolean }) {
  const email = useCustomerEmail();
  if (!guestSession && email !== "")
    return <a href="/account">Личный кабинет</a>;
  return <GuestAccess />;
}
function GuestAccess() {
  const [link, set] = useState(""),
    [until, time] = useState(""),
    a = useAction();
  return (
    <details>
      <summary>Доступ и одноразовая ссылка</summary>
      <div className="stack">
        <p>
          Ссылка открывает все заявки. Не передавайте её другим. Сохраните
          ссылку перед выходом.
        </p>
        <button
          className="outlined"
          onClick={() =>
            a.run(async () => {
              const x = await post("/guest/links", {});
              set(location.origin + x.url);
              time(date(x.expiresAt));
            })
          }
        >
          Создать ссылку
        </button>
        {link && (
          <>
            <input
              className="field"
              readOnly
              value={link}
              aria-label="Ссылка"
            />
            <button
              onClick={() => a.run(() => navigator.clipboard.writeText(link))}
            >
              Скопировать · до {until}
            </button>
          </>
        )}
        <button
          onClick={() =>
            a.run(async () => {
              await remove("/guest/links");
              set("");
            })
          }
        >
          Отозвать все ссылки
        </button>
        <button
          onClick={() =>
            a.run(async () => {
              if (
                confirm(
                  "Для возврата понадобится неиспользованная ссылка. Выйти?",
                )
              ) {
                await remove("/guest/sessions");
                sessionStorage.clear();
                go("/resume");
              }
            })
          }
        >
          Выйти
        </button>
        {a.feedback}
      </div>
    </details>
  );
}
export function Resume() {
  const once = useRef(false),
    a = useAction();
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const token = location.hash.slice(1);
    history.replaceState(null, "", "/resume");
    if (token)
      a.run(async () => {
        await post("/guest/resume", { token });
        sessionStorage.clear();
        location.replace("/orders");
      });
  }, []);
  return (
    <>
      <Title back="/">Восстановление доступа</Title>
      <section className="panel">
        {a.feedback}
        <p>
          Откройте неиспользованную ссылку целиком. Если она истекла, создайте
          новую в активной сессии. {support}
        </p>
        <a href="/account">Войти в личный кабинет</a>
      </section>
    </>
  );
}
