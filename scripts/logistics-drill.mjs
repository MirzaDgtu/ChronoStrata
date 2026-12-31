import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { runDrill } from "./drill.mjs";

async function until(read, predicate) {
  for (let i = 0; i < 100; i++) {
    const o = await read();
    if (predicate(o)) return o;
    await wait(500);
  }
  throw Error("Delivery projection timeout");
}

await runDrill(async ({ order, backup }) => {
  let last;
  for (const [method, split] of [
    ["pickup", false],
    ["courier", false],
    ["pickup", true],
  ]) {
    const result = await order(method, split);
    const { id, admin, partId } = result;
    const read = () => admin("orders/" + id);
    const ready = await until(
      read,
      (o) =>
        o.shipments?.length === (split ? 2 : 1) &&
        o.shipments.every((s) => s.state.startsWith("ready_for_")),
    );
    const give = (s) => admin("shipments/" + s.shipmentId + "/handover", { revision: s.revision });
    for (const [index, s] of ready.shipments.entries()) {
      if (split && index === 1) backup();
      await give(s);
      const updated = await until(read, (o) =>
        o.shipments.some((x) => x.shipmentId === s.shipmentId && x.state === "delivered"),
      );
      assert.equal(updated.state, split && index === 0 ? "ready_to_ship" : "completed");
    }
    if (method === "pickup" && !split) {
      const claim = await admin("shipments/" + ready.shipments[0].shipmentId + "/claims", {
        kind: "return",
        claimId: randomUUID(),
        quantities: { [partId]: 1 },
        reason: "fixture",
      });
      const withClaim = await until(read, (o) =>
        o.shipments.some((x) => x.shipmentId === claim.id && x.state === "ready_for_pickup"),
      );
      await give(withClaim.shipments.find((x) => x.shipmentId === claim.id));
      const returned = await until(read, (o) =>
        o.shipments.some((x) => x.shipmentId === claim.id && x.state === "delivered"),
      );
      assert.equal(returned.refunded, 0);
    }
    console.log("Verified", method, split ? "split" : "combined");
    last = result;
  }
  return last;
});
