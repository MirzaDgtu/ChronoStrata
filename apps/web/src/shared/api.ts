import { createApiClient, type paths } from "../../../../packages/api-client";
import { limit, operation } from "./core";
const api = createApiClient();
const errors: Record<number, string> = {
  400: "Проверьте формат данных",
  401: "Войдите снова или восстановите доступ",
  403: "Нет доступа",
  404: "Данные недоступны. Проверьте доступ и настройки стенда",
  409: "Условия изменились или нет доступных ресурсов. Обновите данные, проверьте версию, совместимость, остаток и тариф.",
  413: "Лимит " + limit / 1048576 + " МиБ",
  422: "Проверьте поля, количество и формат файла",
  429: "Слишком много запросов. Повторите позже",
  503: "Приём заказов приостановлен или торговля отключена. Доступные данные сохранены.",
};
type Route<M extends "post" | "get"> = {
  [P in keyof paths]: paths[P][M] extends undefined ? never : P;
}[keyof paths];
type Json<T> = T extends { content: { "application/json": infer J } }
  ? J
  : never;
type Result<T> = T extends { responses: infer R }
  ? Json<R[keyof R & (200 | 201 | 202)]>
  : never;
type Body<T> = T extends { requestBody: infer B }
  ? Json<B> extends never
    ? ArrayBuffer
    : Json<B>
  : Record<string, never>;
let opening: Promise<unknown> | undefined;
export const guest = () =>
  (opening ??= post("/guest/sessions", {}).finally(() => {
    opening = undefined;
  }));
const retries = new Map<string, ReturnType<typeof operation>>();
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
async function send(path: string, method: string, id: string, body?: unknown) {
  const url = path.replace("{id}", encodeURIComponent(id));
  const bytes = body instanceof ArrayBuffer ? body : JSON.stringify(body);
  const next = retries.get(url) || operation();
  // Session and link secrets can only be returned once.
  const repeatable =
    method === "POST" &&
    !path.startsWith("/guest/") &&
    !path.endsWith("/sessions");
  if (repeatable) retries.set(url, next);
  const headers =
    method === "POST" ? { "Idempotency-Key": next(bytes) } : undefined;
  const params = { path: { id } };
  // The transport dispatches the validated operation from get/post below.
  const options = {
    params,
    body,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(90000),
  };
  const call =
    method === "GET" ? api.GET : method === "POST" ? api.POST : api.DELETE;
  const { response, data } = await call(path as never, options as never);
  if (repeatable && response.status < 500 && response.status !== 429)
    retries.delete(url);
  const staffSession = path === "/operator/sessions";
  const unauthorized = response.status === 401;
  if (
    unauthorized &&
    !staffSession &&
    path.startsWith("/operator/") &&
    location.pathname !== "/operator/login"
  ) {
    const next = location.pathname + location.search + location.hash;
    location.replace("/operator/login?next=" + encodeURIComponent(next));
  }
  // The proxy also clears the session cookie if the session already expired.
  const signedOut = staffSession && method === "DELETE" && unauthorized;
  if (!response.ok && !signedOut)
    throw new ApiError(
      response.status,
      staffSession && unauthorized
        ? "Проверьте электронную почту и пароль."
        : errors[response.status] ||
            "Ответ не получен. Обновите состояние перед повтором.",
    );
  if (method === "DELETE" && path.endsWith("/sessions")) {
    try {
      localStorage.setItem(
        "cs.logout." + (path.startsWith("/operator/") ? "staff" : "guest"),
        String(Date.now()),
      );
    } catch {}
  }
  return data;
}
const pending = new Map<string, Promise<unknown>>();
export function get<P extends Route<"get">>(path: P, id = "") {
  const key = path + ":" + id;
  const promise =
    pending.get(key) ??
    send(path, "GET", id).finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise as Promise<Result<paths[P]["get"]>>;
}
export const post = <P extends Route<"post">>(
  path: P,
  body: Body<paths[P]["post"]>,
  id = "",
) => send(path, "POST", id, body) as Promise<Result<paths[P]["post"]>>;
export const remove = (
  path: "/guest/sessions" | "/operator/sessions" | "/guest/links",
) => send(path, "DELETE", "");
