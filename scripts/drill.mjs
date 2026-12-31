// Only generated Compose projects and synthetic data. Never restore over a running stack.
import { execFileSync } from "node:child_process";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

import { pathToFileURL } from "node:url";

export async function runDrill(logistics) {
  const source = "cs-drill-" + randomUUID().slice(0, 8);
  const target = source + "-restore";
  const env = {
    ...process.env,
    DELIVERY_MODE: logistics ? "logistics_v1" : "legacy",
    KAFKA_BROKERS: logistics ? "kafka:9092" : "",
    LOGISTICS_TOKEN: randomUUID(),
    LOGISTICS_DB_PASSWORD: randomUUID(),
    LOGISTICS_SPLIT: "1",
    LOGISTICS_SANDBOX: "1",
    LOGISTICS_PORT: "0",
    LOGISTICS_DB_PORT: "0",
    KAFKA_PORT: "0",
    DISPATCH_PAUSED: "1",
    DISPATCH_CONTACTS_ADDR: "",
    DISPATCH_CONTACTS_TARGET: "",
    SMTP_HOST: "",
    ACCOUNT_MAIL_MODE: "local",
    VAPID_PRIVATE_KEY: "",
    POSTGRES_PORT: "0",
    S3_PORT: "0",
    API_PORT: "0",
    ADMIN_EMAIL: "admin@example.test",
    ADMIN_PASSWORD: randomUUID(),
    MINIO_ROOT_USER: "local-drill",
    MINIO_ROOT_PASSWORD: randomUUID(),
    PILOT_MODE: "test",
    PAUSE_ORDERS: "0",
    TEST_PAYMENT_SECRET: randomUUID(),
    MAX_UPLOAD_BYTES: "33554432",
    SESSION_TTL: "1h",
    LINK_TTL: "10m",
    ORPHAN_TTL: "1h",
  };
  const nets = new Map(
    [source, target].map((name) => [
      name,
      "10." + randomBytes(1)[0] + "." + randomBytes(1)[0] + ".0/28",
    ]),
  );
  let project = source;
  function docker(args, input) {
    return execFileSync("docker", args, {
      env,
      input,
      timeout: 240000,
      maxBuffer: 64 << 20,
      stdio: ["pipe", "pipe", "inherit"],
    });
  }
  function compose(...args) {
    env.DRILL_SUBNET = nets.get(project);
    return docker([
      "compose",
      "-f",
      "docker-compose.yml",
      "-f",
      "scripts/test-network.yml",
      "-p",
      project,
      "--profile",
      "app",
      "--profile",
      "logistics",
      ...args,
    ]);
  }
  function postgres(...args) {
    return compose("exec", "-T", "postgres", ...args)
      .toString()
      .trim();
  }
  function volumes(action, input) {
    const read = action === "save";
    assert.equal(project, read ? source : target);
    const mount = "type=volume,source=" + project + "_s3-data,target=/data" + (read ? ",readonly" : "");
    return docker(
      [
        "run",
        "--rm",
        "-i",
        "--network",
        "none",
        "--mount",
        mount,
        "--entrypoint",
        "tar",
        "postgres:17-alpine",
        "-C",
        "/data",
        read ? "-cf" : "-xf",
        "-",
        ...(read ? ["."] : []),
      ],
      input,
    );
  }
  let base;
  function start() {
    compose("up", "--build", "-d", "--wait", "--wait-timeout", "90", "api");
    base = "http://" + compose("port", "api", "8080").toString().trim() + "/api/v1";
  }
  // Three complete orders can exceed the pilot's per-address minute budget.
  async function request(url, options) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
      if (res.status !== 429 || attempt === 12) return res;
      await res.body?.cancel();
      await wait(5100);
    }
  }
  async function api(path, token, body) {
    const binary = Buffer.isBuffer(body);
    const res = await request(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Idempotency-Key": randomUUID(),
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": binary ? "application/octet-stream" : "application/json",
      },
      body: binary ? body : JSON.stringify(body),
    });
    if (!res.ok) throw Error(path + " returned " + res.status);
    return res.json();
  }
  const hash = (data) => createHash("sha256").update(data).digest("hex");
  const file = Buffer.from(`solid fixture
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 45 0 0
vertex 0 45 10
endloop
endfacet
endsolid fixture`);

  async function order(method, split = false) {
    const { token: g } = await api("/guest/sessions", null, {});
    const { token: a } = await api("/operator/sessions", null, {
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    const admin = (path, body) => api("/operator/" + path, a, body);
    const printer = await admin("printers", {
      name: "Test-" + randomUUID().slice(0, 6),
      x: 100,
      y: 100,
      z: 100,
      nozzle: 0.4,
    });
    await admin("profiles", { printerId: printer.id, name: "test", material: "PLA", nozzle: 0.4 });
    const spool = await admin("spools", { material: "PLA", color: "black", milligrams: 1000000 });
    const tariff = await admin("tariffs", {
      currency: "RUB",
      pricePerKilogram: 100000,
      machineHourlyRate: 10000,
      laborHourlyRate: 12000,
      packaging: 500,
      minimumPartyPrice: 1000,
      fixedPaymentFee: 0,
      defectBasisPoints: 100,
      marginBasisPoints: 1000,
      paymentBasisPoints: 0,
      taxBasisPoints: 0,
    });
    let model = await api("/models", g, file);
    for (let i = 0; i < 30 && ["uploaded", "processing"].includes(model.state); i++) {
      await wait(1000);
      model = await api("/models/" + model.id, g);
    }
    assert.equal(model.state, "awaiting_confirmation");
    assert.equal(model.geometry.views.length, 3);
    const partId = model.geometry.parts[0].partId;
    await api("/model-versions/" + model.versionId + "/confirm", g, {});
    const quote = await api("/quotes", g, {
      modelVersionId: model.versionId,
      email: "test@example.test",
      parts: [{ partId, quantity: 6, spoolId: spool.id }],
    });
    // The operator includes an allowance for workshop packaging on pickup.
    if (method === "pickup") {
      quote.total.partyPrice += 1000;
      quote.total.grandTotal += 1000;
    }
    let offer = await admin("quotes/" + quote.id + "/review", {
      tariffProfileId: tariff.id,
      total: quote.total,
      expiresAt: new Date(Date.now() + 3600000),
      reason: "Test",
    });
    const deliveryAddress = method === "pickup" ? undefined : method ? "test/1" : "Test street";
    let optionId;
    if (method) {
      const path = "/quotes/" + quote.id;
      const { options } = await api(path + "/delivery-options", g, { method, deliveryAddress, split });
      assert.equal(options[0].parts.length, split ? 2 : 1);
      optionId = options[0].optionId;
      offer = await api(path + "/delivery-selection", g, { optionId });
    }
    await api("/quote-versions/" + offer.id + "/accept", g, {});
    const o = await api("/checkout", g, {
      quoteVersionId: offer.id,
      confirmedTotal: offer.total,
      optionId,
      recipient: "Test",
      deliveryAddress,
    });
    await api("/sandbox/payments/" + o.paymentId, g, {});
    const jobs = (await admin("orders/" + o.id)).jobs;
    const mesh = await request(base + "/operator/orders/" + o.id + "/model?partId=" + partId, {
      headers: { Authorization: "Bearer " + a },
    });
    assert.equal(mesh.status, 200);
    assert.equal((await mesh.arrayBuffer()).byteLength, 134);
    assert.equal(jobs.length, 2);
    for (const job of jobs) {
      const path = "jobs/" + job.id + "/attempts";
      await admin(path, { state: "running", parts: [] });
      await admin(path, {
        state: "succeeded",
        parts: [{ partId, good: job.parts[0].quantity, defective: 0 }],
      });
    }
    await admin("orders/" + o.id + "/quality", {
      approved: true,
      reason: "Test",
      dimensionsOK: true,
      colorsOK: true,
      packed: true,
    });
    if (method) return { id: o.id, g, a, model, partId, admin };
    const shipment = await admin("shipments", { orderId: o.id });
    await admin("shipments/" + shipment.id + "/tracking", {
      trackingNumber: "DRILL-1",
      carrier: "local",
    });
    return { id: o.id, g, a, model };
  }

  function audit(id) {
    const sql = `SELECT v.storage_key,v.storage_version,v.sha256,p.id,o.id,${logistics ? "o.state" : "s.tracking_number"},
    (SELECT count(*) FROM production_jobs j WHERE j.order_id=o.id)
    FROM orders o JOIN payments p ON p.order_id=o.id JOIN quotes q ON q.id=o.quote_id
    JOIN model_versions v ON v.id=q.model_version_id ${logistics ? "" : "JOIN shipments s ON s.order_id=o.id"}
    JOIN sandbox_charges c ON c.payment_id=p.id AND c.order_id=o.id AND c.paid AND c.amount=p.amount
    WHERE p.state='succeeded' AND ${logistics ? "o.id='" + id + "'" : "o.state='shipped'"}`;
    const row = postgres("psql", "-U", "chronostrata", "-Atc", sql);
    const [key, version, digest, , , track, count] = row.split("|");
    assert.equal(digest, hash(file));
    assert.equal(track, logistics ? "completed" : "DRILL-1");
    assert.equal(count, "2");
    const bytes = compose(
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "/bin/sh",
      "s3-init",
      "-ec",
      'mc alias set local http://s3:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null; mc cat --version-id "$1" "local/models/$2"',
      "verify",
      version,
      key,
    );
    assert.equal(hash(bytes), digest);
    return row;
  }
  try {
    console.log("Test projects", source, target);
    compose("up", "-d", "--wait", "postgres", "s3");
    compose("run", "--rm", "--no-deps", "s3-init");
    if (logistics) {
      compose("build", "logistics-migrate");
      compose("up", "-d", "--wait", "logistics-api", "logistics-worker");
    }
    compose("build", "api");
    compose("run", "--rm", "--no-deps", "api", "/app/migrate");
    start();
    let older;
    const dump = () =>
      compose("exec", "-T", "postgres", "pg_dump", "-U", "chronostrata", "-Fc", "chronostrata");
    const { id, g, a } = logistics
      ? await logistics({
          order,
          backup: () => {
            older = dump();
          },
        })
      : await order();
    const before = audit(id);
    compose("stop", "api", "s3");
    const pg = older ?? dump();
    let shipping;
    if (logistics) {
      compose("stop", "logistics-worker", "logistics-api");
      shipping = compose("exec", "-T", "logistics-db", "pg_dump", "-U", "logistics", "-Fc", "logistics");
      compose("stop", "logistics-db", "kafka");
    }
    const objects = volumes("save");
    compose("stop", "postgres");
    const startTime = Date.now();
    project = target;
    env.PAUSE_ORDERS = "1";
    compose("up", "-d", "--wait", "postgres");
    compose("create", "s3");
    volumes("restore", objects);
    docker(
      [
        "compose",
        "-f",
        "docker-compose.yml",
        "-p",
        target,
        "exec",
        "-T",
        "postgres",
        "pg_restore",
        "-U",
        "chronostrata",
        "--exit-on-error",
        "--single-transaction",
        "-d",
        "chronostrata",
      ],
      pg,
    );
    compose("up", "-d", "--wait", "s3");
    if (logistics) {
      env.KAFKA_BROKERS = "";
      compose("up", "-d", "--wait", "logistics-db");
      docker(
        [
          "compose",
          "-f",
          "docker-compose.yml",
          "-p",
          target,
          "--profile",
          "logistics",
          "exec",
          "-T",
          "logistics-db",
          "pg_restore",
          "-U",
          "logistics",
          "--exit-on-error",
          "--no-owner",
          "--no-acl",
          "--single-transaction",
          "-d",
          "logistics",
        ],
        shipping,
      );
      compose("build", "logistics-migrate", "api");
      // A restored outbox can be overdue. Its worker must stay offline during reconciliation.
      compose(
        "exec",
        "-T",
        "logistics-db",
        "psql",
        "-U",
        "logistics",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "update logistics_outbox set published_at=null, created_at=created_at-interval '2 minutes' where event_id=(select event_id from logistics_outbox order by created_at desc limit 1)",
      );
      compose("up", "-d", "logistics-api");
      const sql = (q) => postgres("psql", "-U", "chronostrata", "-Atc", q);
      assert.equal(sql("select state from orders where id='" + id + "'"), "ready_to_ship");
      const stable = () => [
        sql("select count(*) from payments"),
        compose(
          "exec",
          "-T",
          "logistics-db",
          "psql",
          "-U",
          "logistics",
          "-Atc",
          "select count(*),(select count(*) from shipment_labels),(select count(*) from dispatch_attempts) from shipments",
        ).toString(),
      ];
      const saved = stable();
      for (let i = 0; i < 2; i++) compose("run", "--rm", "--no-deps", "api", "/app/recover-logistics");
      assert.deepEqual(stable(), saved);
      assert.equal(
        sql(
          "select count(*) from notification_events where topic='delivered' and target_id='" + id + "'",
        ),
        "1",
      );
    }
    assert.equal(audit(id), before);
    start();
    const restored = await api("/orders/" + id, g);
    if (logistics) assert.equal(restored.state, "completed");
    else assert.equal(restored.trackingNumber, "DRILL-1");
    assert.equal((await api("/operator/orders/" + id, a)).jobs.length, 2);
    console.log(
      "Restore verified in",
      (Date.now() - startTime) / 1000,
      "seconds. No missing order, payment, jobs, object or shipment.",
    );
  } finally {
    for (project of [source, target]) compose("stop");
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await runDrill();
