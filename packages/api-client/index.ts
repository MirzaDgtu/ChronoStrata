import createClient, { defaultBodySerializer, type ClientOptions } from "openapi-fetch";
import type { paths } from "./schema";

export type { components, operations, paths } from "./schema";

export function createApiClient(options: ClientOptions = {}) {
  const client = createClient<paths>({
    baseUrl: "/api/v1",
    bodySerializer: (body: unknown) =>
      body instanceof ArrayBuffer ? body : defaultBodySerializer(body),
    ...options,
  });
  client.use({
    onRequest({ request, schemaPath }) {
      if (request.method === "POST" &&
          (schemaPath === "/models" || schemaPath === "/models/{id}/versions")) {
        request.headers.set("Content-Type", "application/octet-stream");
      }
    },
  });
  return client;
}
