// The owner notice: "someone asked for <asset>". Best effort and fire-and-forget,
// because the reader already has their link; a failed notice is logged, never
// surfaced to the reader.

import { esc } from "./core.js";

/** The notice email for one request. */
export function ownerNoticeMail({ to, asset, email, isNew = true, source = "", site = "", invitedBy = null, updates = false }) {
  const title = asset.title;
  const tag = isNew ? "New subscriber" : "Repeat request";
  const lines = [
    `${email} requested "${title}".`,
    `${isNew ? "First request for this asset." : "Asked before; a fresh link was sent."}`,
    source ? `Source: ${source}` : "",
    invitedBy ? `Invited by: ${invitedBy}` : "",
    updates ? "Opted in to updates." : "",
    site ? `Site: ${site}` : "",
  ].filter(Boolean);
  return {
    to,
    subject: `${tag}: ${title} (${email})`,
    text: lines.join("\n") + "\n",
    html: lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join("\n"),
  };
}

/**
 * Notify the owner about requests.
 *
 * @param {{ to?: string | string[] | null, send: (m: { to: string, subject: string, text: string, html: string }) => Promise<unknown>, site?: string, onlyNew?: boolean, log?: (msg: string, err: unknown) => void }} o
 * @returns {(r: { asset: any, email: string, isNew?: boolean, source?: string, invitedBy?: string | null, updates?: boolean }) => Promise<void>}
 */
export function createOwnerNotifier(o) {
  const recipients = (Array.isArray(o.to) ? o.to : String(o.to ?? "").split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean);
  const log = o.log ?? ((msg, err) => console.warn(msg, err));
  return async (r) => {
    if (!recipients.length) return;
    if (o.onlyNew && r.isNew === false) return;
    await Promise.all(
      recipients.map((to) =>
        Promise.resolve()
          .then(() => o.send(ownerNoticeMail({ ...r, to, site: o.site ?? "" })))
          .catch((err) => log(`gated-digital-assets: owner notice to ${to} failed`, err)),
      ),
    );
  };
}
