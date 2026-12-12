import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createForvalte } from "../dist/index.js";
import { mockNative, mockFetch, ENTITLEMENT } from "./helpers.mjs";

const v = JSON.parse(readFileSync(new URL("../testdata/flow-vectors.json", import.meta.url)));
const opts = { baseUrl: "https://forvalte.test/", apiKey: "pk_test", userToken: "user-jwt", customerId: "cust 1" };
const submitReply = (s) => (s.status === 200 ? { status: 200, body: { entitlement: ENTITLEMENT } } : s);

for (const c of v.buy_cases) {
  test(`buy vector ${c.name}`, async () => {
    const native = mockNative(c.context.provider, c.storeSteps);
    const { fetch, calls } = mockFetch((m, path) => {
      if (path.endsWith("/purchase-contexts")) return { status: 200, body: c.context };
      if (path.endsWith("/purchases")) return submitReply(c.serverSubmit);
      throw new Error(`unexpected ${m} ${path}`);
    });
    const out = await createForvalte({ ...opts, native, fetch }).buy({ offeringId: c.offeringId, seats: c.seats });
    const e = c.expect;
    assert.equal(out.outcome, e.outcome);
    assert.equal(native.finished.length > 0, e.finishCalled);
    if (e.finishedToken) assert.deepEqual(native.finished, [e.finishedToken]);
    assert.equal(native.purchases.length, e.storePurchaseCalls);
    const submits = calls.filter((x) => x.path.endsWith("/purchases"));
    assert.equal(submits.length, e.submitCalls);
    if (e.code) assert.equal(out.code, e.code);
    if (e.outcome === "verified") assert.deepEqual(out.entitlement, ENTITLEMENT);

    const ctx = calls[0];
    assert.equal(ctx.path, "/v1/customers/cust%201/purchase-contexts");
    assert.deepEqual(ctx.body, { offeringId: c.offeringId, provider: c.context.provider, quantity: c.seats });
    assert.equal(ctx.headers.Authorization, "Bearer pk_test");
    assert.equal(ctx.headers["X-Forvalte-User-Token"], "user-jwt");
    const first = native.purchases[0];
    assert.equal(first.productId, c.context.productId);
    assert.equal(first.appAccountToken, c.context.appAccountToken);
    assert.equal(first.offerId, c.context.offerId);
    if (submits.length) {
      const s = submits[0];
      assert.equal("purchaseContextId" in s.body, !!e.purchaseContextIdSent || c.context.provider === "apple");
      if (c.context.provider === "apple") assert.equal(s.body.purchaseContextId, c.context.id);
      assert.deepEqual(s.body.evidence, c.storeSteps.at(-1).evidence);
      assert.match(s.headers["Idempotency-Key"], new RegExp(`^${c.context.provider}:[0-9a-f]{64}$`));
    }
    if ("secondAttemptOfferIdPresent" in e) {
      assert.equal(native.purchases[1].offerId !== undefined, e.secondAttemptOfferIdPresent);
      assert.equal(native.purchases[1].basePlanId, e.secondAttemptBasePlanId);
    }
    if (e.expectedReplacement) {
      for (const p of native.purchases) {
        assert.equal(p.oldPurchaseToken, e.expectedReplacement.oldPurchaseToken);
        assert.equal(p.replacementMode, e.expectedReplacement.replacementMode);
      }
    }
  });
}

for (const c of v.restore_drain_cases) {
  test(`restore vector ${c.name}`, async () => {
    const native = mockNative(c.provider, [], c.transactions.map(({ finishToken, evidence }) => ({ finishToken, evidence })));
    const byProof = new Map(c.transactions.map((t) => [t.evidence.signedTransaction ?? t.evidence.purchaseToken, t.serverSubmit]));
    const { fetch, calls } = mockFetch((m, path, body) => {
      if (path.endsWith("/restores")) return submitReply(byProof.get(body.evidence.signedTransaction ?? body.evidence.purchaseToken));
      if (path.endsWith("/entitlement")) return { status: 200, body: ENTITLEMENT };
      throw new Error(`unexpected ${m} ${path}`);
    });
    const out = await createForvalte({ ...opts, native, fetch }).restore();
    assert.deepEqual(out.results.map((r) => r.outcome), c.expect.outcomes);
    assert.deepEqual(native.finished, c.expect.finishedTokens);
    assert.equal(calls.filter((x) => x.path.endsWith("/entitlement")).length, c.expect.entitlementCalls);
    assert.deepEqual(out.entitlement, ENTITLEMENT);
    assert.ok(calls.filter((x) => x.path.endsWith("/restores")).every((x) => !("purchaseContextId" in x.body)));
  });
}

test("purchase-context outage is retryable and never reaches the store", async () => {
  const native = mockNative("apple", []);
  const { fetch } = mockFetch(() => ({ status: 503, code: "storage_unavailable" }));
  const out = await createForvalte({ ...opts, native, fetch }).buy({ offeringId: "hosted_monthly" });
  assert.equal(out.outcome, "retryable");
  assert.equal(native.purchases.length, 0);
});

test("same evidence always yields the same idempotency key", async () => {
  const native = mockNative("google", [], [{ finishToken: "t", evidence: { provider: "google", purchaseToken: "p" } }]);
  const { fetch, calls } = mockFetch((m, path) => (path.endsWith("/restores") ? { status: 503, code: "provider_unavailable" } : { status: 200, body: ENTITLEMENT }));
  const f = createForvalte({ ...opts, native, fetch });
  await f.restore(); await f.restore();
  const keys = calls.filter((x) => x.path.endsWith("/restores")).map((x) => x.headers["Idempotency-Key"]);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.deepEqual(native.finished, []);
});
