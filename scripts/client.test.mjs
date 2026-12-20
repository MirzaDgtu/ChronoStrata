import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient } from "../packages/api-client/index.ts";

for (const path of ["/models", "/models/{id}/versions"]) {
  test(`POST ${path} preserves binary data`, async () => {
    const bytes = Uint8Array.of(0, 255, 34, 128);
    const client = createApiClient({
      baseUrl: "https://example.test/api/v1",
      async fetch(request) {
        assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
        assert.equal(request.headers.get("Content-Type"), "application/octet-stream");
        return new Response(null, { status: 202 });
      },
    });
    await client.POST(path, {
      params: { path: { id: "model" }, header: { "Idempotency-Key": "test" } },
      body: bytes.buffer,
    });
  });
}
