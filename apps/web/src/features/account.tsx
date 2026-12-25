import { Verification } from "./security";
import { ArrowRight } from "lucide-react";
import { sections } from "@/shared/account-nav";
import { resume } from "./saved-prints";
import { useCustomerEmail } from "@/shared/account-nav";
import { useAction } from "@/shared/ui";
import { get, deletePrint } from "@/shared/api";
import { short } from "@/shared/core";
import { useRead } from "@/shared/ui";

export function Overview({
  email,
  orders,
  quotes,
  models,
}: {
  email: string;
  orders: number;
  quotes: number;
  models: number;
}) {
  const counts = [orders, quotes, models];
  return (
    <div id="account" className="stack">
      <section className="panel">
        <div className="line">
          <h2>Обзор</h2>
          <span className="muted">{email}</span>
        </div>
        <Verification />
        <div className="account-counts">
          {sections.slice(1, 4).map(([href, title, Icon], i) => (
            <a key={href} href={href}>
              <Icon size={22} />
              <b>{counts[i]}</b>
              <span>{title}</span>
              <ArrowRight size={17} />
            </a>
          ))}
        </div>
        <a className="primary" href="/">
          Новый заказ <ArrowRight size={19} />
        </a>
      </section>
      <a className="outlined" href="/account/notifications">
        Проверить уведомления
      </a>
    </div>
  );
}

export function Drafts() {
  const email = useCustomerEmail();
  const action = useAction();
  const { data, info, refresh } = useRead(async () => {
    const { models } = await get("/models");
    const entries = [
      {
        version: "demo",
        name: "Helical_Gear.stl",
        modelId: undefined,
        latest: true,
      },
      ...models.flatMap((m) =>
        m.versions.map((v, i) => ({
          version: v.id,
          modelId: m.id,
          name:
            (v.fileName || "Модель " + short(m.id)) + " · версия " + v.version,
          latest: i === 0,
        })),
      ),
    ];
    const result = await get("/customer/prints").catch(() => undefined);
    return {
      offline: !result,
      entries: entries
        .map((e) => ({
          ...e,
          saved: result?.items.find((x) => x.version === e.version),
        }))
        .filter(
          (e) =>
            e.saved ||
            (e.latest &&
              sessionStorage.getItem(e.version) &&
              !sessionStorage.getItem("submitted:" + e.version)),
        ),
    };
  });
  return (
    <section className="panel">
      <h2>Настройки печати</h2>
      <p className="muted">
        Нажмите «Сохранить черновик» в конфигураторе или заявке. Для каждой
        версии модели доступен один черновик в аккаунте.
      </p>
      {info}
      {action.feedback}
      {data?.offline && (
        <p role="alert">
          Не удалось загрузить сохранённые черновики.{" "}
          <button onClick={refresh}>Повторить</button>
        </p>
      )}
      {data?.entries.map(({ version, name, modelId, saved }) =>
        saved ? (
          <div key={version} className="stack">
            <strong style={{ overflowWrap: "anywhere" }}>{name}</strong>
            <span className="muted">В аккаунте · {saved.layer}</span>
            <div className="line">
              <button
                className="outlined"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () =>
                    resume(
                      await get("/customer/prints/{id}", version),
                      modelId,
                      email,
                    ),
                  )
                }
              >
                Продолжить
              </button>
              <button
                disabled={action.busy}
                onClick={() => {
                  if (confirm("Удалить черновик из аккаунта?"))
                    action.run(async () => {
                      await deletePrint(version);
                      sessionStorage.setItem("submitted:" + version, "1");
                      refresh();
                    });
                }}
              >
                Удалить
              </button>
            </div>
          </div>
        ) : (
          <a
            className="request-model"
            href={modelId ? "/models/" + modelId : "/"}
            key={version}
          >
            <span>{name}</span>
            <small>В этой вкладке</small>
            <ArrowRight size={18} />
          </a>
        ),
      )}
      {data && !data.offline && !data.entries.length && (
        <p>Черновиков пока нет.</p>
      )}
      <a className="outlined" href="/">
        Открыть конфигуратор
      </a>
    </section>
  );
}
