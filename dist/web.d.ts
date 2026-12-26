/** Forvalte HTTP calls, plus the web fallback: Stripe checkout and portal through the Forvalte API. */
import type { ForvalteOptions, FlowOutcome } from "./definitions.js";
export declare class ForvalteError extends Error {
    readonly status: number;
    readonly code: string;
    readonly nextAction?: string | undefined;
    constructor(status: number, code: string, message: string, nextAction?: string | undefined);
    /** An outage is never "inactive": never finish, retry later. */
    get retryable(): boolean;
    /** Permanent refusals: the store transaction can never be verified, so it is finished. */
    get shouldFinish(): boolean;
}
export type Api = <T>(method: string, path: string, body?: unknown, o?: {
    auth?: boolean;
    key?: string;
}) => Promise<T>;
export declare function api(o: ForvalteOptions): Api;
/** Web fallback for `buy`: a Stripe, PayPal, Polar, Paddle or Square Checkout session for the offering and seat count. */
export declare function webCheckout(o: ForvalteOptions, call: Api, path: string, req: {
    offeringId: string;
    seats?: number;
    email?: string;
    provider?: "stripe" | "paypal" | "polar" | "paddle" | "square";
}): Promise<FlowOutcome>;
/** Web fallback for `manageSubscriptions`: the Stripe customer portal. */
export declare function webPortal(o: ForvalteOptions, call: Api, path: string): Promise<void>;
