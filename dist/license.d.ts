/** Offline verification of Forvalte license tokens (Ed25519 JWS) with WebCrypto. Same rules as @ingreio/forvalte. */
import type { LicenseClaims, PublicKeyEntry } from "./definitions.js";
export declare class LicenseError extends Error {
    readonly reason: string;
    constructor(reason: string, message?: string);
}
/** Verifies `token` for `expectedApp`; resolves with its claims or rejects with LicenseError. */
export declare function verifyLicense(token: string, expectedApp: string, keys: PublicKeyEntry[], nowUnix?: number): Promise<LicenseClaims>;
