/** Store proof for the server: an Apple signed transaction or a Google purchase token. */
export type Evidence = {
    provider: "apple";
    signedTransaction: string;
} | {
    provider: "google";
    purchaseToken: string;
};
/** A store purchase. `finishToken` is what the store needs to finish (Apple) or acknowledge (Google) it. */
export interface StoreTransaction {
    finishToken: string;
    evidence: Evidence;
}
export interface StorePurchaseRequest {
    productId: string;
    appAccountToken: string;
    basePlanId?: string;
    offerId?: string;
    oldPurchaseToken?: string;
    replacementMode?: string;
}
export type StorePurchaseResult = ({
    result: "purchased";
} & StoreTransaction) | {
    result: "cancelled";
} | {
    result: "pending";
} | {
    result: "offer_unavailable" | "failed";
    message?: string;
};
/** The thin native plugin (`ForvaltePlugin.swift` / `ForvaltePlugin.kt`). It never talks to Forvalte. */
export interface ForvalteNativeStore {
    getSupport(): Promise<{
        provider: "apple" | "google";
    }>;
    purchase(req: StorePurchaseRequest): Promise<StorePurchaseResult>;
    /** Syncs with the store, then returns what the user owns or has not yet finished. */
    restore(): Promise<{
        transactions: StoreTransaction[];
    }>;
    /** Called only after the server verified the purchase or permanently refused it. */
    finish(req: {
        finishToken: string;
    }): Promise<void>;
    manageSubscriptions(): Promise<void>;
}
export interface Entitlement {
    plan: string;
    status: string;
    capacity: number;
    [k: string]: unknown;
}
export interface Offering {
    id: string;
    plan: string;
    interval: string;
    [k: string]: unknown;
}
export interface PublicKeyEntry {
    keyId: string;
    publicKey: string;
}
export interface LicenseClaims {
    iss: string;
    app: string;
    jti: string;
    plan: string;
    entitlements: string[];
    capacity?: number;
    label?: string;
    iat: number;
    exp?: number;
}
/**
 * `finished`: the store transaction was finished (verified or permanently refused).
 * `retryable`: an outage; nothing was finished, call `restore()` later.
 * `checkout_opened` / `portal_opened`: web fallback handed the browser to Stripe.
 */
export interface FlowOutcome {
    outcome: "verified" | "refused" | "retryable" | "cancelled" | "pending" | "store_error" | "checkout_opened";
    entitlement?: Entitlement;
    code?: string;
    message?: string;
    finished?: boolean;
}
/** What the app uses. It hands over an offering and a seat count, nothing store-specific. */
export interface ForvaltePlugin {
    getSupport(): Promise<{
        provider: "apple" | "google" | "stripe";
    }>;
    getOfferings(): Promise<Offering[]>;
    buy(req: {
        offeringId: string;
        seats?: number;
        email?: string;
        provider?: "stripe" | "paypal" | "polar" | "paddle" | "square";
    }): Promise<FlowOutcome>;
    restore(): Promise<{
        results: FlowOutcome[];
        entitlement?: Entitlement;
        error?: string;
    }>;
    getEntitlement(): Promise<Entitlement>;
    manageSubscriptions(): Promise<void>;
    /** Registers the configured customer's name and email (omitted keeps, "" clears). Never grants access. */
    identify(req?: {
        name?: string;
        email?: string;
    }): Promise<{
        id: string;
    }>;
    /** Offline Ed25519 check. `keys` default to the app's published license keys (one network call). */
    verifyLicense(req: {
        license: string;
        app: string;
        keys?: PublicKeyEntry[];
        now?: number;
    }): Promise<LicenseClaims>;
}
export interface ForvalteOptions {
    baseUrl: string;
    /** The app's publishable key; `userToken` (the signed-in user's token) makes it act for one user. */
    apiKey: string;
    userToken?: string;
    customerId: string;
    /** Defaults to the registered native plugin on iOS/Android, and to the Stripe web fallback elsewhere. */
    native?: ForvalteNativeStore | null;
    fetch?: typeof fetch;
    /** Web fallback: opens a Stripe checkout or portal URL. Defaults to `location.assign`. */
    openUrl?: (url: string) => void;
}
