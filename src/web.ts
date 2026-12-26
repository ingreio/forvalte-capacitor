/** Forvalte HTTP calls, plus the web fallback: Stripe checkout and portal through the Forvalte API. */
import type { ForvalteOptions, FlowOutcome } from "./definitions.js";

export class ForvalteError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly nextAction?: string) {
    super(message); this.name = "ForvalteError";
  }
  /** An outage is never "inactive": never finish, retry later. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 503 || this.nextAction === "retry" || ["provider_unavailable", "storage_unavailable"].includes(this.code);
  }
  /** Permanent refusals: the store transaction can never be verified, so it is finished. */
  get shouldFinish(): boolean { return ["purchase_owned_by_another_customer", "purchase_unbound", "purchase_not_eligible"].includes(this.code); }
}

export type Api = <T>(method: string, path: string, body?: unknown, o?: { auth?: boolean; key?: string }) => Promise<T>;

export function api(o: ForvalteOptions): Api {
  const base = o.baseUrl.replace(/\/+$/, "");
  return async (method, path, body, { auth = true, key } = {}) => {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (auth) {
      headers.Authorization = `Bearer ${o.apiKey}`;
      if (o.userToken) headers["X-Forvalte-User-Token"] = o.userToken;
    }
    if (key) headers["Idempotency-Key"] = key;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res: Response;
    try {
      res = await (o.fetch ?? globalThis.fetch)(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) { throw new ForvalteError(0, "network_error", String(e), "retry"); }
    const text = await res.text();
    let data: any;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
    if (res.ok) return data;
    const e = data?.error;
    throw new ForvalteError(res.status, e?.code ?? `http_${res.status}`, e?.message ?? `HTTP ${res.status}`, e?.nextAction ?? (res.status === 503 ? "retry" : undefined));
  };
}

const open = (o: ForvalteOptions, url: string) => (o.openUrl ?? ((u: string) => globalThis.location.assign(u)))(url);

/** Web fallback for `buy`: a Stripe, PayPal, Polar, Paddle or Square Checkout session for the offering and seat count. */
export async function webCheckout(o: ForvalteOptions, call: Api, path: string, req: { offeringId: string; seats?: number; email?: string; provider?: "stripe" | "paypal" | "polar" | "paddle" | "square" }): Promise<FlowOutcome> {
  const link = await call<{ url: string }>("POST", `${path}/checkout`, { offeringId: req.offeringId, quantity: req.seats, email: req.email, provider: req.provider }, { key: crypto.randomUUID() });
  open(o, link.url);
  return { outcome: "checkout_opened" };
}

/** Web fallback for `manageSubscriptions`: the Stripe customer portal. */
export async function webPortal(o: ForvalteOptions, call: Api, path: string): Promise<void> {
  open(o, (await call<{ url: string }>("POST", `${path}/portal`, {}, { key: crypto.randomUUID() })).url);
}
