import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createForvalte, verifyLicense, LicenseError } from "../dist/index.js";
import { mockFetch } from "./helpers.mjs";

const v = JSON.parse(readFileSync(new URL("../testdata/license-vectors.json", import.meta.url)));
const keys = [{ keyId: v.keyId, publicKey: v.publicKey }];
const now = v.verificationTime;
const reject = (p, reason) => assert.rejects(p, (e) => e instanceof LicenseError && e.reason === reason);

test("all four license vectors", async () => {
  assert.equal(v.cases.length, 4);
  for (const c of v.cases) {
    if (c.valid) assert.equal((await verifyLicense(c.license, "vector-app", keys, now)).app, "vector-app", c.name);
    else await assert.rejects(verifyLicense(c.license, "vector-app", keys, now), LicenseError, c.name);
  }
  const by = Object.fromEntries(v.cases.map((c) => [c.name, c.license]));
  await reject(verifyLicense(by.tampered, "vector-app", keys, now), "invalid_signature");
  await reject(verifyLicense(by.expired, "vector-app", keys, now), "expired");
  await reject(verifyLicense(by.subscription, "other-app", keys, now), "app_mismatch");
});

test("plugin verifyLicense uses given keys offline, or fetches published keys without credentials", async () => {
  const { fetch, calls } = mockFetch(() => ({ status: 200, body: { keys } }));
  const f = createForvalte({ baseUrl: "https://forvalte.test", apiKey: "pk", customerId: "c", native: null, fetch });
  const sub = v.cases.find((c) => c.name === "subscription").license;
  assert.equal((await f.verifyLicense({ license: sub, app: "vector-app", keys, now })).capacity, 4);
  assert.equal(calls.length, 0);
  assert.equal((await f.verifyLicense({ license: sub, app: "vector-app", now })).plan, "team");
  assert.equal(calls[0].path, "/v1/apps/vector-app/license-keys");
  assert.equal(calls[0].headers.Authorization, undefined);
});
