// Mock native bridge and mock fetch for the offline conformance tests.
export function mockNative(provider, steps = [], restored = []) {
  const n = { purchases: [], finished: [], restoreCalls: 0, manageCalls: 0 };
  Object.assign(n, {
    getSupport: async () => ({ provider }),
    purchase: async (req) => { n.purchases.push(req); return steps[n.purchases.length - 1] ?? { result: "failed", message: "no step" }; },
    restore: async () => { n.restoreCalls++; return { transactions: restored }; },
    finish: async ({ finishToken }) => { n.finished.push(finishToken); },
    manageSubscriptions: async () => { n.manageCalls++; },
  });
  return n;
}

const reply = (status, body) => new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** `routes(method, path, body)` returns { status, code?, nextAction?, body? }; status 0 is a network failure. */
export function mockFetch(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path: u.pathname, body, headers: init.headers });
    const r = routes(init.method, u.pathname, body);
    if (r.status === 0) throw new TypeError("fetch failed");
    if (r.status >= 400) return reply(r.status, { error: { code: r.code, message: r.code, nextAction: r.nextAction } });
    return reply(r.status, r.body);
  };
  return { fetch, calls };
}

export const ENTITLEMENT = { plan: "hosted", status: "active", capacity: 2, subscriptions: [] };
