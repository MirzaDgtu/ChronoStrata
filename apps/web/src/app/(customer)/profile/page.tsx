"use client";
import { AccountFrame } from "@/shared/account-nav";
import { useState } from "react";
import { MapPin, UserRound } from "lucide-react";
import {
  customerProfile,
  DeliveryFields,
  deliveryDefaults,
  deliveryFromForm,
} from "@/features/delivery";
import { remove, saveDelivery } from "@/shared/api";
import { Title, useAction, useRead } from "@/shared/ui";
import type { S } from "@/shared/core";

export default function ProfilePage() {
  const { data, info } = useRead(async () => ({
    profile: await customerProfile(),
  }));
  return (
    <div className="delivery-profile">
      <Title>Получатели и адреса</Title>
      <AccountFrame optional>
        {info}
        {data &&
          (data.profile ? (
            <Profile initial={data.profile} />
          ) : (
            <section className="panel">
              <p>
                Войдите в личный кабинет, чтобы сохранить получателя и адрес
                доставки.
              </p>
              <a href="/account">Войти или зарегистрироваться</a>
            </section>
          ))}
      </AccountFrame>
    </div>
  );
}

function Profile({ initial }: { initial: S["CustomerProfile"] }) {
  const [profile, setProfile] = useState(initial);
  const [editing, edit] = useState(!initial.delivery);

  const action = useAction();
  const d = profile.delivery;
  return (
    <div className="stack">
      <p className="muted">
        Заполним новые заявки этими данными. Для отдельного заказа можно указать
        другого получателя.
      </p>

      {editing ? (
        <form
          className="quote-form"
          onSubmit={(event) => {
            event.preventDefault();
            const details = deliveryFromForm(new FormData(event.currentTarget));
            action.run(async () => {
              const next = await saveDelivery(details);
              setProfile(next);
              edit(false);
            });
          }}
        >
          <section className="panel">
            <DeliveryFields initial={deliveryDefaults(profile)} />
            <div className="line">
              <button className="primary" disabled={action.busy}>
                Сохранить данные
              </button>
              {d && (
                <button
                  className="outlined"
                  type="button"
                  disabled={action.busy}
                  onClick={() => edit(false)}
                >
                  Отмена
                </button>
              )}
            </div>
          </section>
        </form>
      ) : (
        d && (
          <section className="panel">
            <h2 className="line">
              <UserRound size={20} />
              Получатель
            </h2>
            <div>
              <strong>{d.fullName}</strong>
              <p>{d.phone}</p>
              <p>{d.email}</p>
            </div>
            <h2 className="line">
              <MapPin size={20} />
              Адрес доставки
            </h2>
            <p>
              {[
                d.postalCode,
                "Россия",
                d.city,
                d.street,
                "д. " + d.house,
                d.flat && "кв. / офис " + d.flat,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
            <div className="line">
              <button
                className="outlined"
                disabled={action.busy}
                onClick={() => edit(true)}
              >
                Изменить
              </button>
              <button
                disabled={action.busy}
                onClick={() => {
                  if (
                    confirm(
                      "Удалить данные получателя и адрес из кабинета? Оформленные заказы сохранятся.",
                    )
                  )
                    action.run(async () => {
                      await remove("/customer/profile");
                      setProfile({
                        email: profile.email,
                        emailVerified: profile.emailVerified,
                      });
                      edit(true);
                    });
                }}
              >
                Удалить данные
              </button>
            </div>
          </section>
        )
      )}
      {action.feedback}
    </div>
  );
}
