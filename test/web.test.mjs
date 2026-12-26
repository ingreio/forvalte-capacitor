import { test } from "node:test";
import assert from "node:assert/strict";
import { createForvalte } from "../dist/index.js";
import { mockFetch, ENTITLEMENT } from "./helpers.mjs";

const setup = (routes) => {
  const opened = [];
  const { fetch, calls } = mockFetch(routes);
  const f = createForvalte({ baseUrl: "https://forvalte.test", apiKey: "pk", userToken: "u", customerId: "c1", native: null, fetch, openUrl: (u) => opened.push(u) });
  return { f, calls, opened };
};

test("web fallback sends polar and paddle providers", async () => {
  const { f, calls } = setup(() => ({ status: 200, body: { provider: "polar", url: "https://checkout.test/p" } }));
  await f.buy({ offeringId: "hosted_monthly", provider: "polar" });
  await f.buy({ offeringId: "hosted_monthly", provider: "paddle" });
  assert.deepEqual(calls.map((c) => c.body.provider), ["polar", "paddle"]);
});

test("web fallback sends the square provider", async () => {
  const { f, calls } = setup(() => ({ status: 200, body: { provider: "square", url: "https://checkout.test/q" } }));
  await f.buy({ offeringId: "hosted_monthly", provider: "square" });
  assert.deepEqual(calls.map((c) => c.body.provider), ["square"]);
});

test("web fallback reports stripe and opens checkout for the offering and seats", async () => {
  const { f, calls, opened } = setup(() => ({ status: 200, body: { provider: "stripe", url: "https://checkout.test/s" } }));
  assert.deepEqual(await f.getSupport(), { provider: "stripe" });
  assert.deepEqual(await f.buy({ offeringId: "hosted_monthly", seats: 3 }), { outcome: "checkout_opened" });
  assert.deepEqual(await f.buy({ offeringId: "hosted_monthly", seats: 2, provider: "paypal" }), { outcome: "checkout_opened" });
  assert.deepEqual(opened, ["https://checkout.test/s", "https://checkout.test/s"]);
  assert.equal(calls[0].path, "/v1/customers/c1/checkout");
  assert.deepEqual(calls[0].body, { offeringId: "hosted_monthly", quantity: 3 });
  assert.deepEqual(calls[1].body, { offeringId: "hosted_monthly", quantity: 2, provider: "paypal" });
  assert.ok(calls[0].headers["Idempotency-Key"]);
  assert.ok(!calls.some((c) => c.path.endsWith("/purchase-contexts")));
});

test("web fallback opens the Stripe portal for manageSubscriptions", async () => {
  const { f, calls, opened } = setup(() => ({ status: 200, body: { provider: "stripe", url: "https://portal.test/p" } }));
  await f.manageSubscriptions();
  assert.deepEqual(opened, ["https://portal.test/p"]);
  assert.equal(calls[0].path, "/v1/customers/c1/portal");
});

test("web checkout error surfaces and opens nothing", async () => {
  const { f, opened } = setup(() => ({ status: 409, code: "other_provider_active", nextAction: "manage" }));
  await assert.rejects(f.buy({ offeringId: "hosted_monthly" }), (e) => e.code === "other_provider_active" && !e.retryable);
  assert.deepEqual(opened, []);
});

test("web restore reads the entitlement only; offerings unwrap", async () => {
  const { f } = setup((m, path) => (path === "/v1/offerings" ? { status: 200, body: { offerings: [{ id: "o" }] } } : { status: 200, body: ENTITLEMENT }));
  assert.deepEqual(await f.restore(), { results: [], entitlement: ENTITLEMENT });
  assert.deepEqual(await f.getOfferings(), [{ id: "o" }]);
});

test("without a Capacitor native platform the default is the web fallback", async () => {
  const { fetch } = mockFetch(() => ({ status: 200 }));
  assert.deepEqual(await createForvalte({ baseUrl: "https://x", apiKey: "k", customerId: "c", fetch }).getSupport(), { provider: "stripe" });
});
