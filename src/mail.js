// The reader emails: download link (doubles as the address confirmation, so it
// stays clean: no cross-promo), welcome note after the first confirmed
// download (carries the promo block when the site gives one), and a team
// invite (one plain message, never a list, no follow-ups). Each carries
// List-Unsubscribe headers.

import { FORMATS, esc, formatList } from "./core.js";

const linkify = (s) => esc(s).replace(/(https:\/\/[^\s)]+)/g, '<a href="$1">$1</a>');

export function wrapHtml(paras, foot, extraHtml = "") {
  const p = (s) => `<p style="margin:0 0 14px;line-height:1.55">${linkify(s)}</p>`;
  return `<div style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:15px;color:#111;max-width:600px">
${paras.map(p).join("\n")}
<p style="margin:18px 0 0;color:#666;font-size:13px">${linkify(foot)}</p>
${extraHtml}
</div>`;
}

export const unsubHeaders = (url) => ({ "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });

/**
 * @param {{
 *   publisher: string,
 *   senderHost: string,
 *   formats?: Record<string, { label: string }>,
 *   linkDays?: number,
 *   paths?: { download?: (a: any) => string, landing?: (a: any) => string, unsubscribe?: string, suppress?: string, contact?: string },
 *   defaultStart?: (site: string, asset: any) => string[],
 *   promo?: (o: { to: string, asset: any }) => Promise<{ text: string, html: string }>,
 * }} o
 */
export function createMailTemplates(o) {
  const table = o.formats ?? FORMATS;
  const days = o.linkDays ?? 7;
  const paths = {
    download: (a) => `/books/${a.slug}/download`,
    landing: (a) => `/books/${a.slug}`,
    unsubscribe: "/api/v1/books/unsubscribe",
    suppress: "/api/v1/books/suppress",
    contact: "/contact",
    ...(o.paths ?? {}),
  };

  /** Where the asset's landing page lives: the brand site when it has one. */
  const landing = (a, site) => a.home ?? `${site}${paths.landing(a)}`;

  /** The footer's first line: who publishes it, plus the asset's disclaimer when it has one. */
  function footLine(a) {
    const who = a.brand ? `${a.brand} (${a.home ? new URL(a.home).host : o.senderHost}), published by ${o.publisher}` : o.publisher;
    return a.disclaimer ? `${who} ${a.disclaimer}` : who;
  }

  function downloadMail({ to, asset, book, site, token, unsubToken }) {
    const a = asset ?? book;
    const link = `${site}${paths.download(a)}?t=${encodeURIComponent(token)}`;
    const unsub = `${site}${paths.unsubscribe}?t=${encodeURIComponent(unsubToken)}`;
    const name = a.subtitle ? `${a.title}: ${a.subtitle}` : a.title;
    const paras = [
      `Here is your free copy of "${name}".`,
      `Download it (${formatList(a, table)}): ${link}`,
      `Opening that link also confirms this address. It works for ${days} days; ask again on the site any time for a fresh one.`,
      `If you did not ask for this, ignore this email: nothing else will be sent.`,
    ];
    const foot = `${footLine(a)} No more email about this ${a.noun ?? "book"}: ${unsub}`;
    return { to, subject: `Your free ${a.noun ?? "book"}: ${a.title}`, text: [...paras, "", foot].join("\n\n"), html: wrapHtml(paras, foot), headers: unsubHeaders(unsub) };
  }

  async function welcomeMail({ to, asset, book, site, unsubToken }) {
    const a = asset ?? book;
    const unsub = unsubToken ? `${site}${paths.unsubscribe}?t=${encodeURIComponent(unsubToken)}` : `${site}${paths.contact}`;
    let promo = { text: "", html: "" };
    if (o.promo) {
      try {
        promo = await o.promo({ to, asset: a });
      } catch {
        // The promo catalog is optional; the email is not.
      }
    }
    const start = a.start ?? o.defaultStart?.(site, a) ?? [];
    const paras = [
      `Thanks for reading "${a.title}". ${start.length === 3 ? "Three" : "A few"} places to start:`,
      ...start,
      ...(a.source ? [`Found a stale command or a wrong number? Reply to this email, or open an issue: ${a.source}`] : []),
    ];
    const foot = `${footLine(a)} No more email about this ${a.noun ?? "book"}: ${unsub}`;
    return {
      to,
      subject: `Where to start with ${a.title}`,
      text: [...paras, "", foot, promo.text].filter(Boolean).join("\n\n"),
      html: wrapHtml(paras, foot, promo.html),
      headers: unsubHeaders(unsub),
    };
  }

  function inviteMail({ to, inviter, asset, book, site, suppressToken }) {
    const a = asset ?? book;
    const [local, domain] = inviter.split("@");
    const who = `${local} at ${domain}`;
    const page = `${landing(a, site)}?ref=team`;
    const stop = `${site}${paths.suppress}?t=${encodeURIComponent(suppressToken)}`;
    const name = a.subtitle ? `${a.title}: ${a.subtitle}` : a.title;
    const paras = [
      `${who} shared a free ${a.noun ?? "book"} with you: "${name}".`,
      `${a.description ?? ""}`,
      `Get it here (free, you enter your own email): ${page}`,
      `This is the only email you will get about it. You are not on any list.`,
    ].filter((s) => s.trim());
    const foot = `Sent by ${o.senderHost}${a.brand ? ` for ${a.brand}` : ""} because ${inviter} entered your address. I don't want these: ${stop}`;
    return { to, subject: `${who} shared "${a.title}" with you`, text: [...paras, "", foot].join("\n\n"), html: wrapHtml(paras, foot), headers: unsubHeaders(stop) };
  }

  return { downloadMail, welcomeMail, inviteMail, landing, footLine, formatList: (a) => formatList(a, table) };
}
