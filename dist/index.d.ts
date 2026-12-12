import type { ForvalteNativeStore, ForvalteOptions, ForvaltePlugin } from "./definitions.js";
export * from "./definitions.js";
export { ForvalteError } from "./web.js";
export { LicenseError, verifyLicense } from "./license.js";
/**
 * The registered native plugin on iOS/Android, else undefined. Uses the `Capacitor` global that
 * `@capacitor/core` installs, so this package needs no runtime import of it.
 */
export declare function nativeStore(): ForvalteNativeStore | undefined;
/** Purchases are finished only once the server verified them or refused them permanently, never on an outage. */
export declare function createForvalte(o: ForvalteOptions): ForvaltePlugin;
