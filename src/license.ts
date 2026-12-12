/** Offline verification of Forvalte license tokens (Ed25519 JWS) with WebCrypto. Same rules as @ingreio/forvalte. */
import type { LicenseClaims, PublicKeyEntry } from "./definitions.js";

export class LicenseError extends Error {
  constructor(public readonly reason: string, message = reason) { super(message); this.name = "LicenseError"; }
}

const b64u = (s: string): Uint8Array<ArrayBuffer> => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new LicenseError("malformed_token");
  const std = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(std + "=".repeat((4 - (std.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const json = (s: string): any => {
  try { return JSON.parse(new TextDecoder().decode(b64u(s))); } catch { throw new LicenseError("malformed_token"); }
};

/** Verifies `token` for `expectedApp`; resolves with its claims or rejects with LicenseError. */
export async function verifyLicense(
  token: string, expectedApp: string, keys: PublicKeyEntry[], nowUnix: number = Math.floor(Date.now() / 1000),
): Promise<LicenseClaims> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) throw new LicenseError("malformed_token");
  const [h, p, s] = parts;
  const hdr = json(h);
  if (hdr?.alg !== "EdDSA") throw new LicenseError("unsupported_algorithm");
  if (hdr.typ !== "forvalte-license+jwt") throw new LicenseError("invalid_type");
  const entry = keys.find((k) => k.keyId === hdr.kid);
  if (!entry) throw new LicenseError("unknown_key");
  const raw = b64u(entry.publicKey);
  const sig = b64u(s);
  if (raw.length !== 32) throw new LicenseError("invalid_public_key");
  let ok = false;
  try {
    const key = await globalThis.crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
    ok = await globalThis.crypto.subtle.verify({ name: "Ed25519" }, key, sig, new TextEncoder().encode(`${h}.${p}`));
  } catch { /* falls through to invalid_signature */ }
  if (!ok) throw new LicenseError("invalid_signature");
  const c = json(p) as LicenseClaims;
  if (c.iss !== "forvalte") throw new LicenseError("invalid_issuer");
  if (c.app !== expectedApp) throw new LicenseError("app_mismatch");
  if (c.exp !== undefined && nowUnix >= c.exp) throw new LicenseError("expired");
  return c;
}
