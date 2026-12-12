import { verifyLicense } from "./license.js";
import { api, ForvalteError, webCheckout, webPortal } from "./web.js";
export * from "./definitions.js";
export { ForvalteError } from "./web.js";
export { LicenseError, verifyLicense } from "./license.js";
/**
 * The registered native plugin on iOS/Android, else undefined. Uses the `Capacitor` global that
 * `@capacitor/core` installs, so this package needs no runtime import of it.
 */
export function nativeStore() {
    const cap = globalThis.Capacitor;
    return cap?.isNativePlatform?.() ? cap.registerPlugin("Forvalte") : undefined;
}
async function evidenceKey(ev) {
    const proof = ev.provider === "apple" ? ev.signedTransaction : ev.purchaseToken;
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof)));
    return `${ev.provider}:` + Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}
const refusedOrRetry = (e) => ({ outcome: e.retryable ? "retryable" : "refused", code: e.code, message: e.message, finished: false });
/** Purchases are finished only once the server verified them or refused them permanently, never on an outage. */
export function createForvalte(o) {
    const native = o.native === undefined ? nativeStore() : o.native ?? undefined;
    const call = api(o);
    const customer = `/v1/customers/${encodeURIComponent(o.customerId)}`;
    async function settle(finishToken, submit) {
        try {
            const { entitlement } = await submit();
            await native.finish({ finishToken }).catch(() => { });
            return { outcome: "verified", entitlement, finished: true };
        }
        catch (err) {
            const e = err instanceof ForvalteError ? err : new ForvalteError(0, "network_error", String(err), "retry");
            if (!e.shouldFinish)
                return refusedOrRetry(e);
            await native.finish({ finishToken }).catch(() => { });
            return { outcome: "refused", code: e.code, message: e.message, finished: true };
        }
    }
    const submit = (path, body, ev) => async () => call("POST", `${customer}${path}`, { ...body, evidence: ev }, { key: await evidenceKey(ev) });
    return {
        async getSupport() { return native ? native.getSupport() : { provider: "stripe" }; },
        async getOfferings() { return (await call("GET", "/v1/offerings")).offerings; },
        getEntitlement: () => call("GET", `${customer}/entitlement`),
        identify: (req = {}) => call("PUT", customer, { name: req.name, email: req.email }),
        manageSubscriptions: () => (native ? native.manageSubscriptions() : webPortal(o, call, customer)),
        async buy(req) {
            if (!native)
                return webCheckout(o, call, customer, req);
            const { provider } = await native.getSupport();
            let ctx;
            try {
                ctx = await call("POST", `${customer}/purchase-contexts`, { offeringId: req.offeringId, provider, quantity: req.seats }, { key: crypto.randomUUID() });
            }
            catch (e) {
                return refusedOrRetry(e);
            }
            const { productId, appAccountToken, basePlanId, offerId } = ctx;
            const attempt = (offer) => native.purchase({
                productId, appAccountToken, basePlanId, offerId: offer,
                oldPurchaseToken: ctx.replacement?.oldPurchaseToken, replacementMode: ctx.replacement?.replacementMode,
            });
            let r;
            try {
                r = await attempt(offerId);
                // Play: the buyer may be ineligible for the offer (e.g. a used trial); fall back to the base plan once.
                if (r.result === "offer_unavailable" && offerId)
                    r = await attempt(undefined);
            }
            catch (e) {
                return { outcome: "store_error", message: String(e) };
            }
            if (r.result === "cancelled" || r.result === "pending")
                return { outcome: r.result };
            if (r.result !== "purchased")
                return { outcome: "store_error", message: r.message };
            const contextId = ctx.provider === "apple" ? { purchaseContextId: ctx.id } : {};
            return settle(r.finishToken, submit("/purchases", contextId, r.evidence));
        },
        async restore() {
            const results = [];
            if (native) {
                let txs;
                try {
                    txs = (await native.restore()).transactions;
                }
                catch (e) {
                    return { results, error: String(e) };
                }
                for (const tx of txs)
                    results.push(await settle(tx.finishToken, submit("/restores", {}, tx.evidence)));
            }
            try {
                return { results, entitlement: await this.getEntitlement() };
            }
            catch (e) {
                return { results, error: String(e) };
            }
        },
        async verifyLicense({ license, app, keys, now }) {
            keys ??= (await call("GET", `/v1/apps/${encodeURIComponent(app)}/license-keys`, undefined, { auth: false })).keys;
            return verifyLicense(license, app, keys, now);
        },
    };
}
