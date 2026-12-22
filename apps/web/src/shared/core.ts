import type { components } from "../../../../packages/api-client";
export type S = components["schemas"];
export type Offer = S["Offer"];
export type Order = S["Order"];
export type Part = S["QuotePart"];
export const limit = Number(
  process.env.NEXT_PUBLIC_MAX_UPLOAD_BYTES || 33554432,
);
export const support =
  process.env.NEXT_PUBLIC_SUPPORT || "Контакт мастерской не настроен";
export const money = (n: number, currency: string) =>
  new Intl.NumberFormat("ru", { style: "currency", currency }).format(n / 100);
export const weight = (n: number) =>
  n + " мг (" + (n / 1000).toLocaleString("ru") + " г)";
export const date = (s: string) =>
  new Date(s).toLocaleString("ru", { dateStyle: "medium", timeStyle: "long" });
export const valid = (p: Part[]) =>
  p.length > 0 &&
  p.length <= 32 &&
  new Set(p.map((x) => x.partId)).size === p.length &&
  p.every(
    (x) =>
      x.partId &&
      x.spoolId &&
      Number.isInteger(x.quantity) &&
      x.quantity >= 1 &&
      x.quantity <= 100,
  );
export function phoneError(value: string) {
  if (!value.trim()) return "Укажите телефон получателя.";
  return /^(?:\+7|8)\d{10}$/.test(value.replace(/[ ()-]/g, ""))
    ? ""
    : "Введите +7 или 8 и ещё 10 цифр, например +7 900 123-45-67.";
}
export function localDay(offset = 0, now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export const consentField = "Согласие на обработку персональных данных";
export const fullNamePattern = String.raw`\s*\p{L}+[\p{L}’'\-]*(?:\s+\p{L}+[\p{L}’'\-]*)+\s*`;
export function recipientError(field: (name: string) => string) {
  if (!new RegExp("^" + fullNamePattern + "$", "u").test(field("ФИО")))
    return "Укажите фамилию и имя получателя.";
  if (phoneError(field("Телефон"))) return phoneError(field("Телефон"));
  if (
    field("Страна") !== "Россия" ||
    ["Город", "Индекс", "Улица", "Дом"].some((name) => !field(name).trim())
  )
    return "Заполните адрес доставки.";
  if (field(consentField) !== "Да")
    return "Для отправки заявки нужно согласие на обработку персональных данных.";
  return "";
}
export function answers(data: FormData) {
  const error = recipientError((name) => String(data.get(name) ?? "").trim());
  if (error) throw Error(error);
  if (!String(data.get("email") ?? "").trim())
    throw Error("Укажите электронную почту.");
  return [...data]
    .filter(([k, v]) => k !== "email" && String(v).trim())
    .map(
      ([k, v]) =>
        k +
        ": " +
        String(v)
          .trim()
          .replace(/[\r\n]+/g, " "),
    )
    .join("\n");
}
function sameBody(a: unknown, b: unknown) {
  if (a === b) return true;
  if (
    !(a instanceof ArrayBuffer && b instanceof ArrayBuffer) ||
    a.byteLength !== b.byteLength
  )
    return false;
  const left = new Uint8Array(a),
    right = new Uint8Array(b);
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}
export function operation() {
  let previous: unknown,
    key = "";
  return (input: unknown) => {
    if (!key || !sameBody(previous, input)) {
      previous = input;
      key = crypto.randomUUID();
    }
    return key;
  };
}
const states: Record<string, string> = {
  uploaded: "Передано на проверку",
  processing: "Проверяем модель",
  awaiting_confirmation: "Проверьте размеры",
  ready: "Размеры подтверждены",
  draft: "Черновик",
  pending_operator: "На проверке в мастерской",
  offered: "Цена согласована мастерской",
  accepted: "Предложение принято",
  rejected: "Отклонено",
  expired: "Срок истёк",
  superseded: "Версия заменена",
  awaiting_payment: "Ожидает оплаты",
  queued: "В очереди",
  in_production: "Изготовление",
  quality_control: "Контроль качества",
  ready_to_ship: "Упакован, ожидает передачи",
  shipped: "Передан перевозчику",
  completed: "Завершено",
  cancelled: "Отменено",
  manual_review: "Проверяем платёж",
  pending: "Ожидание",
  succeeded: "Успешно",
  failed: "Неудача",
  requires_review: "Проверяем платёж",
  assigned: "Назначено",
  printing: "Печать",
  running: "В работе",
};
export const status = (s: string) => states[s] || "Уточните состояние";
export const short = (id: string) => "№ " + id.slice(0, 8);
