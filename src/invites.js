// Team invites: a reader who confirmed their own address can send the landing
// page to colleagues on the SAME email domain. Pure rules, no I/O.
//
// Guardrails (deliverability): only after the inviter confirmed; same domain,
// never a freemail domain; one invite per address, ever; an "I don't want
// these" link; caps per inviter, per domain and globally per UTC day.

import { domainOf, isFreemail, normEmail, validEmail } from "./core.js";

export const INVITE_CAPS = Object.freeze({
  perInviterPerDay: 20,
  perDomainPerDay: 50,
  globalPerDay: 300,
  /** Addresses one request may name (the rest are reported as skipped). */
  perRequest: 50,
});

export const SKIP_TEXT = {
  invalid: "not a valid address",
  yourself: "that is you",
  other_domain: "not on your email domain",
  freemail: "personal mailbox domains cannot invite",
  suppressed: "asked not to get invites",
  already_invited: "already invited",
  already_has_it: "already has it",
  cap_inviter: "daily invite limit reached (20 a day)",
  cap_domain: "daily limit for this domain reached",
  cap_global: "the site's daily invite limit is reached, try tomorrow",
  too_many: "too many addresses in one go",
};

/** Decide, address by address, who gets an invite and why the rest are skipped. */
export function planInvites(addresses, ctx, caps = INVITE_CAPS) {
  const inviter = normEmail(ctx.inviter);
  const domain = domainOf(inviter);
  const send = [];
  const skipped = [];
  let byInviter = ctx.sentTodayByInviter;
  let toDomain = ctx.sentTodayToDomain;
  let global = ctx.sentTodayGlobal;
  addresses.forEach((raw, i) => {
    const email = normEmail(raw);
    const skip = (reason) => skipped.push({ email, reason });
    if (i >= caps.perRequest) return skip("too_many");
    if (!validEmail(email)) return skip("invalid");
    if (email === inviter) return skip("yourself");
    if (isFreemail(domain)) return skip("freemail");
    if (domainOf(email) !== domain) return skip("other_domain");
    if (ctx.suppressed.has(email)) return skip("suppressed");
    if (ctx.leads.has(email)) return skip("already_has_it");
    if (ctx.invited.has(email) || send.includes(email)) return skip("already_invited");
    if (global >= caps.globalPerDay) return skip("cap_global");
    if (byInviter >= caps.perInviterPerDay) return skip("cap_inviter");
    if (toDomain >= caps.perDomainPerDay) return skip("cap_domain");
    send.push(email);
    byInviter++;
    toDomain++;
    global++;
  });
  return { send, skipped };
}
