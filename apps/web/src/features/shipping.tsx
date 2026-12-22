import { post } from "@/shared/api";
import { Action, Field, check, reason, val } from "@/shared/ui";
import type { Task } from "./production";
export function Shipping({ o, refresh }: Task) {
  const id = o.shipmentId;
  if (o.state === "shipped" && id)
    return (
      <Action
        label="Подтвердить получение"
        danger={"Завершить заказ " + o.id + " после вручения?"}
        refresh={refresh}
        submit={(f) =>
          post(
            "/operator/shipments/{id}/delivered",
            { reason: val(f, "reason") },
            id,
          )
        }
      >
        {reason}
      </Action>
    );
  if (o.state !== "ready_to_ship")
    return <p>Создание отправления доступно после контроля.</p>;
  return id ? (
    <Action
      label="Передать перевозчику"
      danger={"Зафиксировать отправку " + id + " и сообщить трек клиенту?"}
      refresh={refresh}
      submit={(f) =>
        post(
          "/operator/shipments/{id}/tracking",
          {
            carrier: val(f, "carrier"),
            trackingNumber: val(f, "trackingNumber"),
          },
          id,
        )
      }
    >
      Отправление {id}
      <Field name="carrier" label="Перевозчик" />
      <Field name="trackingNumber" label="Трек" />
    </Action>
  ) : (
    <Action
      label="Создать отправление"
      refresh={refresh}
      danger={"Создать отправление для " + o.id + "?"}
      submit={() => post("/operator/shipments", { orderId: o.id })}
    >
      {check("Получатель, адрес и упаковка проверены")}
    </Action>
  );
}
