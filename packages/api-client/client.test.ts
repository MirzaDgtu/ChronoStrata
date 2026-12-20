import { createApiClient } from "./index";

// Compile-time checks for both consumers of the shared client.
async function checkSession(client: ReturnType<typeof createApiClient>) {
  const { data } = await client.POST("/guest/sessions", {
    params: { header: { "Idempotency-Key": "session-1" } },
  });
  const token: string | undefined = data?.token;
  // @ts-expect-error Session creation requires an idempotency key.
  await client.POST("/guest/sessions");
  await client.POST("/models", {
    params: { header: { "Idempotency-Key": "upload-1" } },
    body: new ArrayBuffer(4),
  });
  return token;
}
