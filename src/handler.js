// The request endpoint as one function: POST {email, consent, updates?, source?, form_token, <honeypot>}
// -> guard, rate limit, validate, store, email the link, notify the owner.
//
// The answer is the same "check your inbox" whether the address was new,
// emailed a moment ago, or the request looked like a bot, so the form says
// nothing about who is on the list.

import { normEmail, validEmail } from "./core.js";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const MESSAGES = {
  ok: "Check your inbox for the download link.",
  badJson: "Send JSON: {email, consent}",
  stale: "This page has been open a long time. Reload it and try again.",
  limited: "Too many requests from here. Try again in an hour.",
  badEmail: "Enter a valid email address.",
  consent: "Tick the box to agree, so we can email you the link.",
  noMail: "Email is not available right now. Please try again later.",
  sendFailed: "We could not send to that address. Check it and try again.",
  noAsset: "no such asset",
};

/**
 * @param {{
 *   findAsset: (slug: string) => any,
 *   store: () => { request: Function },
 *   mailer: () => (m: any) => Promise<unknown>,
 *   mailConfigured?: () => boolean,
 *   downloadMail: (o: any) => any,
 *   site: () => string,
 *   guard?: { check: (fields: any) => "ok" | "bot" | "stale" },
 *   rateLimit?: (req: Request) => boolean,
 *   requireConsent?: boolean,
 *   notify?: (r: any) => Promise<void>,
 *   onError?: (e: unknown) => void,
 *   messages?: Partial<typeof MESSAGES>,
 *   waitUntil?: (p: Promise<unknown>) => void,
 * }} o
 */
export function createRequestHandler(o) {
  const msg = { ...MESSAGES, ...(o.messages ?? {}) };
  const requireConsent = o.requireConsent ?? true;

  return async function handle(req, slug) {
    const asset = o.findAsset(slug);
    if (!asset) return json({ error: msg.noAsset }, 404);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: msg.badJson }, 400);
    }
    if (!body || typeof body !== "object") return json({ error: msg.badJson }, 400);

    const ok = json({ ok: true, message: msg.ok });
    const verdict = o.guard ? o.guard.check(body) : "ok";
    if (verdict === "bot") return ok;
    if (verdict === "stale") return json({ error: msg.stale }, 400);
    if (o.rateLimit && !o.rateLimit(req)) return json({ error: msg.limited }, 429);

    const email = typeof body.email === "string" ? normEmail(body.email) : "";
    if (!validEmail(email)) return json({ error: msg.badEmail }, 400);
    if (requireConsent && body.consent !== true) return json({ error: msg.consent }, 400);
    if (o.mailConfigured && !o.mailConfigured()) return json({ error: msg.noMail }, 503);

    const source = String(body.source ?? "");
    const updates = body.updates === true;
    try {
      const r = await o.store().request({ email, asset: asset.slug, book: asset.slug, source, updates });
      if (r.send && r.token && r.unsubToken) {
        await o.mailer()(o.downloadMail({ to: email, asset, book: asset, site: o.site(), token: r.token, unsubToken: r.unsubToken }));
        if (o.notify) {
          const p = o.notify({ asset, email, isNew: r.isNew, source, updates });
          if (o.waitUntil) o.waitUntil(p);
          else await p;
        }
      }
    } catch (e) {
      (o.onError ?? ((err) => console.error("gated-digital-assets: request failed", err)))(e);
      return json({ error: msg.sendFailed }, 502);
    }
    return ok;
  };
}
