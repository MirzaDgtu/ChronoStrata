import { useState, useEffect } from "react";
import { Bell, ArrowRight } from "lucide-react";
import {
  get,
  saveNotifications,
  markRead,
  registerPush,
  revokePush,
} from "@/shared/api";
import "./notifications.css";

const names = {
  offer: "Расчёт стоимости готов",
  paid: "Заказ оплачен",
  printing: "Печать началась",
  ready: "Заказ готов",
  tracking: "Заказ отправлен",
  delay: "Изменился срок изготовления",
};
const channels = { app: "В приложении", email: "Почта", push: "Push" };
const topics = Object.keys(names) as (keyof typeof names)[];
const keys = Object.keys(channels) as (keyof typeof channels)[];
const load = () => get("/customer/notifications");
type Snapshot = Awaited<ReturnType<typeof load>>;

async function subscribe(publicKey: string) {
  if ((await Notification.requestPermission()) !== "granted")
    throw Error(
      "Разрешите уведомления в настройках браузера и попробуйте снова.",
    );
  await navigator.serviceWorker.register("/notifications.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  let sub = await pushManager.getSubscription();
  const bytes = Uint8Array.from(
    atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  if (
    sub &&
    String(
      new Uint8Array(sub.options.applicationServerKey ?? new ArrayBuffer(0)),
    ) !== String(bytes)
  ) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes,
  });
  const device = sub.toJSON();
  if (!device.keys?.auth || !device.keys.p256dh)
    throw Error("Подписка недоступна.");
  await registerPush({
    transport: "web",
    endpoint: sub.endpoint,
    keys: { auth: device.keys.auth, p256dh: device.keys.p256dh },
  });
}

export function Notifications() {
  const [initial, setInitial] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    load().then(
      (value) => {
        if (active) setInitial(value);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  if (failed)
    return (
      <p role="alert">Не удалось загрузить уведомления. Обновите страницу.</p>
    );
  if (!initial) return <p role="status">Загружаем уведомления…</p>;
  return (
    <>
      <History initial={initial} />
      <Preferences initial={initial} />
    </>
  );
}

function History({ initial }: { initial: Snapshot }) {
  const [{ items, next }, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function more() {
    if (!next) return;
    setBusy(true);
    setError(false);
    try {
      const page = await get("/customer/notifications/before/{id}", next);
      setPage({ ...page, items: [...items, ...page.items] });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel notice-history">
      <h2>История уведомлений</h2>
      {!items.length && <p>Здесь появятся сообщения о расчётах и заказах.</p>}
      {items.map((n) => {
        const href =
          (n.topic === "offer" ? "/quotes/" : "/orders/") + n.targetId;
        return (
          <a
            href={href}
            key={n.id}
            onClick={() => {
              if (!n.read) void markRead(n.id).catch(() => {});
            }}
          >
            <span>
              <strong>
                {n.topic === "delivered" ? "Заказ вручён" : names[n.topic]}
              </strong>
              {!n.read && <small>Новое</small>}
              {n.shipAt && (
                <span>
                  Новая дата отправки —{" "}
                  {new Date(n.shipAt).toLocaleDateString("ru")}
                </span>
              )}
              <span>
                {n.topic === "offer" ? "Расчёт" : "Заказ"} №{" "}
                {n.targetId.slice(0, 8)} ·{" "}
                {new Date(n.createdAt).toLocaleString("ru", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            </span>
            <ArrowRight size={19} />
          </a>
        );
      })}
      {error && <p role="alert">Не удалось загрузить предыдущие сообщения.</p>}
      {next && (
        <button className="outlined" disabled={busy} onClick={more}>
          Показать ещё
        </button>
      )}
    </section>
  );
}

function Preferences({ initial }: { initial: Snapshot }) {
  const [settings, setSettings] = useState(initial.settings);
  const [connected, setConnected] = useState(initial.connected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const reason = !initial.publicKey
    ? "Push пока не настроен на сервере."
    : !(
          "serviceWorker" in navigator &&
          "PushManager" in window &&
          "Notification" in window
        )
      ? "Браузер не поддерживает push."
      : Notification.permission === "denied"
        ? "Разрешите уведомления в настройках браузера."
        : "";
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof DOMException)
          ? e.message
          : "Не удалось изменить настройки. Попробуйте ещё раз.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function connect() {
    await subscribe(initial.publicKey);
    setConnected(true);
  }
  return (
    <form
      className="panel notice-settings"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await saveNotifications(settings);
          setSaved(true);
        });
      }}
    >
      <h2>Каналы уведомлений</h2>
      <p>
        Выберите, где получать новые сообщения. Почта — адрес из заявки. В
        тестовом режиме письма остаются на стенде.
      </p>
      <div className="notice-device">
        <Bell size={20} />
        <span>
          {reason ||
            (connected
              ? "Push подключён на этом устройстве"
              : "Подключите push на этом устройстве")}
        </span>
        {(!reason || connected) && (
          <button
            type="button"
            className="outlined"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (connected) {
                  await revokePush();
                  setConnected(false);
                } else await connect();
              })
            }
          >
            {connected ? "Отключить" : "Подключить"}
          </button>
        )}
      </div>
      <div className="notice-grid">
        <div aria-hidden="true">
          <span>Событие</span>
          {keys.map((k) => (
            <span key={k}>{channels[k]}</span>
          ))}
        </div>
        {topics.map((t) => (
          <div key={t}>
            <strong>{names[t]}</strong>
            {keys.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  aria-label={names[t] + ", " + channels[k]}
                  checked={settings[t][k]}
                  disabled={
                    busy || (k === "push" && !!reason && !settings[t][k])
                  }
                  onChange={(e) => {
                    const checked = e.target.checked;
                    const change = () => {
                      setSettings((old) => ({
                        ...old,
                        [t]: { ...old[t], [k]: checked },
                      }));
                      setSaved(false);
                    };
                    if (k === "push" && checked && !connected)
                      void run(async () => {
                        await connect();
                        change();
                      });
                    else change();
                  }}
                />
                <span>{channels[k]}</span>
              </label>
            ))}
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="line">
        <button className="primary" disabled={busy}>
          Сохранить настройки
        </button>
        {saved && <span role="status">Настройки сохранены</span>}
      </div>
    </form>
  );
}
