// A light bot gate for the request form: a hidden honeypot field plus a
// proof-of-render token. The page that shows the form mints `ts.sig` (HMAC of
// the time it rendered); a submit must carry it, at least minFillMs after it
// and no later than maxAgeMs. Bots that post straight to the API never saw a
// page and get the same quiet "check your inbox" a person does.

import { createHmac, timingSafeEqual } from "node:crypto";

export const MIN_FILL_MS = 1_500;
export const MAX_AGE_MS = 6 * 3_600_000;
export const HONEYPOT_FIELD = "company_website";

/**
 * @param {{ secret?: string | (() => string), namespace?: string, honeypotField?: string, tokenField?: string, minFillMs?: number, maxAgeMs?: number }} [o]
 */
export function createFormGuard(o = {}) {
  const ns = o.namespace ?? "gated-asset-form";
  const honeypotField = o.honeypotField ?? HONEYPOT_FIELD;
  const tokenField = o.tokenField ?? "form_token";
  const minFill = o.minFillMs ?? MIN_FILL_MS;
  const maxAge = o.maxAgeMs ?? MAX_AGE_MS;
  const key = () => (typeof o.secret === "function" ? o.secret() : (o.secret ?? "")) || "";
  const sign = (k, ts) => createHmac("sha256", `${ns}:${k}`).update(ts).digest("base64url");

  /** The token the page embeds in the form. Without a secret (local dev) it is `ts.dev` and always passes. */
  function renderToken(now = Date.now(), k = key()) {
    const ts = String(now);
    return k ? `${ts}.${sign(k, ts)}` : `${ts}.dev`;
  }

  /** "ok" | "bot" | "stale" */
  function check(fields, now = Date.now(), k = key()) {
    const trap = fields?.[honeypotField];
    if (typeof trap === "string" && trap.trim()) return "bot";
    if (!k) return "ok";
    const t = typeof fields?.[tokenField] === "string" ? fields[tokenField] : "";
    const [ts, sig] = t.split(".");
    if (!ts || !sig) return "bot";
    const want = Buffer.from(sign(k, ts));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return "bot";
    const age = now - Number(ts);
    if (!(age >= minFill)) return "bot";
    if (age > maxAge) return "stale";
    return "ok";
  }

  return { renderToken, check, honeypotField, tokenField };
}
