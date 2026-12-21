import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrigin, originAddress } from "../dist/app.js";

test("origins bind locally by default and reject invalid deployment configuration", () => {
  assert.deepEqual(originAddress({}), { host: "127.0.0.1", port: 8080 });
  assert.deepEqual(originAddress({ HOST: "0.0.0.0", PORT: "9000" }), { host: "0.0.0.0", port: 9000 });
  for (const PORT of ["", "0", "65536", "1e3", " 123"]) assert.throws(() => originAddress({ PORT }), /PORT/);
  assert.throws(() => originAddress({ HOST: "example.invalid" }), /HOST/);
});

test("real Nest HTTP health routes distinguish transport readiness from backend integrations", async () => {
  const app = await createOrigin();
  try {
    await app.listen(0, "127.0.0.1");
    const origin = await app.getUrl();
    const live = await fetch(origin + "/health/live");
    assert.equal(live.status, 200);
    assert.equal(live.headers.get("cache-control"), "no-store");
    assert.equal(live.headers.get("x-powered-by"), null);
    assert.deepEqual(await live.json(), { status: "ok", service: "velnox-nest-origin" });
    const ready = await fetch(origin + "/health/ready");
    assert.equal(ready.status, 200);
    assert.equal(ready.headers.get("cache-control"), "no-store");
    assert.deepEqual(await ready.json(), { status: "ready", scope: "http-only", dependenciesChecked: [] });
    for (const path of ["/", "/v1/auth/login", "/v1/catalog/products"]) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 404);
      await response.text();
    }
  } finally {
    await app.close();
  }
});
