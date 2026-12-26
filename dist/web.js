export class ForvalteError extends Error {
    status;
    code;
    nextAction;
    constructor(status, code, message, nextAction) {
        super(message);
        this.status = status;
        this.code = code;
        this.nextAction = nextAction;
        this.name = "ForvalteError";
    }
    /** An outage is never "inactive": never finish, retry later. */
    get retryable() {
        return this.status === 0 || this.status === 503 || this.nextAction === "retry" || ["provider_unavailable", "storage_unavailable"].includes(this.code);
    }
    /** Permanent refusals: the store transaction can never be verified, so it is finished. */
    get shouldFinish() { return ["purchase_owned_by_another_customer", "purchase_unbound", "purchase_not_eligible"].includes(this.code); }
}
export function api(o) {
    const base = o.baseUrl.replace(/\/+$/, "");
    return async (method, path, body, { auth = true, key } = {}) => {
        const headers = { Accept: "application/json" };
        if (auth) {
            headers.Authorization = `Bearer ${o.apiKey}`;
            if (o.userToken)
                headers["X-Forvalte-User-Token"] = o.userToken;
        }
        if (key)
            headers["Idempotency-Key"] = key;
        if (body !== undefined)
            headers["Content-Type"] = "application/json";
        let res;
        try {
            res = await (o.fetch ?? globalThis.fetch)(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        }
        catch (e) {
            throw new ForvalteError(0, "network_error", String(e), "retry");
        }
        const text = await res.text();
        let data;
        try {
            data = text ? JSON.parse(text) : undefined;
        }
        catch {
            data = undefined;
        }
        if (res.ok)
            return data;
        const e = data?.error;
        throw new ForvalteError(res.status, e?.code ?? `http_${res.status}`, e?.message ?? `HTTP ${res.status}`, e?.nextAction ?? (res.status === 503 ? "retry" : undefined));
    };
}
const open = (o, url) => (o.openUrl ?? ((u) => globalThis.location.assign(u)))(url);
/** Web fallback for `buy`: a Stripe, PayPal, Polar, Paddle or Square Checkout session for the offering and seat count. */
export async function webCheckout(o, call, path, req) {
    const link = await call("POST", `${path}/checkout`, { offeringId: req.offeringId, quantity: req.seats, email: req.email, provider: req.provider }, { key: crypto.randomUUID() });
    open(o, link.url);
    return { outcome: "checkout_opened" };
}
/** Web fallback for `manageSubscriptions`: the Stripe customer portal. */
export async function webPortal(o, call, path) {
    open(o, (await call("POST", `${path}/portal`, {}, { key: crypto.randomUUID() })).url);
}
