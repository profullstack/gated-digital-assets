// Stateless signed download links, for sites with no database: the link
// carries the address and an expiry, signed with a server secret, so it works
// on every instance. (Sites with a database use the lead store's random,
// hashed tokens instead, which can also count downloads and confirm.)

import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_LINK_TTL_MS = 30 * 86_400_000;

/**
 * @param {{ secret: string | (() => string), namespace?: string, ttlMs?: number }} o
 */
export function createLinkSigner(o) {
  const ns = o.namespace ?? "gated-asset-link";
  const ttl = o.ttlMs ?? DEFAULT_LINK_TTL_MS;
  const key = () => (typeof o.secret === "function" ? o.secret() : o.secret) || "";
  const sign = (k, payload) => createHmac("sha256", `${ns}:${k}`).update(payload).digest("base64url");

  return {
    /** True when a secret is configured (links can be issued). */
    get ready() {
      return !!key();
    },
    /** A token for this address, valid for ttlMs. `extra` (small, JSON) rides along, e.g. the asset slug. */
    issue(email, extra, now = Date.now()) {
      const k = key();
      if (!k) throw new Error("gated-digital-assets: no link secret configured");
      const payload = Buffer.from(JSON.stringify({ e: email, x: now + ttl, ...(extra ? { d: extra } : {}) })).toString("base64url");
      return `${payload}.${sign(k, payload)}`;
    },
    /** The address the token was issued to (and its extra data), or null if forged, malformed or expired. */
    verify(token, now = Date.now()) {
      const k = key();
      if (!k || typeof token !== "string") return null;
      const [payload, sig] = token.split(".");
      if (!payload || !sig) return null;
      const want = Buffer.from(sign(k, payload));
      const got = Buffer.from(sig);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
      try {
        const { e, x, d } = JSON.parse(Buffer.from(payload, "base64url").toString());
        return typeof e === "string" && typeof x === "number" && x > now ? { email: e, expires: x, extra: d ?? null } : null;
      } catch {
        return null;
      }
    },
  };
}
