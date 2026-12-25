import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("push checks the active device before showing an update", async () => {
  const handlers = {},
    shown = [];
  let deviceId = "other";
  const self = {
    addEventListener: (name, fn) => (handlers[name] = fn),
    registration: { showNotification: (title, options) => shown.push(options) },
  };
  runInNewContext(
    readFileSync(
      new URL("../public/notifications.js", import.meta.url),
      "utf8",
    ),
    {
      self,
      fetch: async () => ({ ok: true, json: async () => ({ deviceId }) }),
    },
  );
  const targetId = "c78f6729-589c-4020-954f-1b41d21ad440";
  const push = () =>
    new Promise((resolve) =>
      handlers.push({
        data: {
          json: () => ({
            device: "current",
            topic: "offer",
            event: "1",
            targetId,
          }),
        },
        waitUntil: resolve,
      }),
    );
  await push();
  assert.equal(shown.length, 0);
  deviceId = "current";
  await push();
  assert.equal(shown.length, 1);
  assert.ok(!shown[0].body.includes(targetId));
  assert.equal(shown[0].data.path, "/quotes/" + targetId);
});
