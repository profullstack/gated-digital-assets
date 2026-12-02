// Pure helpers shared by every part of the gate: addresses, formats, sources,
// escaping. No node: imports, so a browser bundle can use them too.

/** The file formats a gated asset can be offered in. */
export const FORMATS = {
  pdf: { label: "PDF", type: "application/pdf", note: "6x9 pages, best for reading on a laptop or printing" },
  epub: { label: "EPUB", type: "application/epub+zip", note: "Kobo, Apple Books, Kindle (send to Kindle)" },
  html: { label: "HTML", type: "text/html; charset=utf-8", note: "one self-contained page for any browser" },
  md: { label: "Markdown", type: "text/markdown; charset=utf-8", note: "one file, renders on GitHub or any editor" },
  zip: { label: "ZIP", type: "application/zip", note: "an archive of files" },
  txt: { label: "Plain text", type: "text/plain; charset=utf-8", note: "for a terminal, a pager or grep" },
  mp3: { label: "MP3", type: "audio/mpeg", note: "audio" },
  mp4: { label: "MP4", type: "video/mp4", note: "video" },
  csv: { label: "CSV", type: "text/csv; charset=utf-8", note: "a spreadsheet" },
  json: { label: "JSON", type: "application/json", note: "data" },
};

export const DEFAULT_FORMATS = ["pdf", "epub", "html"];

export const isFormat = (f, table = FORMATS) => typeof f === "string" && Object.hasOwn(table, f);
export const assetFormats = (a) => a.formats ?? DEFAULT_FORMATS;
export const assetHasFormat = (a, f, table = FORMATS) => isFormat(f, table) && assetFormats(a).includes(f);

/** "PDF, EPUB or HTML" for the formats an asset has. */
export function formatList(a, table = FORMATS) {
  const l = assetFormats(a).map((f) => table[f]?.label ?? f.toUpperCase());
  return l.length > 1 ? `${l.slice(0, -1).join(", ")} or ${l[l.length - 1]}` : (l[0] ?? "");
}

const EMAIL_RE = /^[^\s@<>"',;()]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
/** Plain on purpose: ownership is proven by the emailed link, not by the regex. */
export const validEmail = (e) => typeof e === "string" && e.length <= 254 && EMAIL_RE.test(e);
export const normEmail = (e) => String(e ?? "").trim().toLowerCase();
export const domainOf = (e) => normEmail(e).split("@")[1] ?? "";

/** Freemail and consumer mailbox domains: anyone can sign up there, so "same domain" proves nothing. */
export const FREEMAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com",
  "yahoo.com", "yahoo.co.uk", "yahoo.co.jp", "ymail.com", "rocketmail.com", "aol.com",
  "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me", "tutanota.com", "tuta.io",
  "gmx.com", "gmx.net", "gmx.de", "web.de", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "mail.ru",
  "qq.com", "163.com", "126.com", "fastmail.com", "hey.com", "duck.com", "mailbox.org", "posteo.de",
  "hushmail.com", "inbox.com", "comcast.net", "verizon.net", "att.net", "sbcglobal.net",
]);
export const isFreemail = (domain) => FREEMAIL.has(String(domain).toLowerCase());

/** Split a pasted list (commas, semicolons, spaces, newlines, "Name <a@b>" forms) into unique lowercase addresses. */
export function parseEmailList(raw) {
  const text = Array.isArray(raw) ? raw.join("\n") : String(raw ?? "");
  const out = [];
  for (let tok of text.split(/[\s,;]+/)) {
    tok = tok.replace(/^[<("']+|[>)"'.]+$/g, "").replace(/^mailto:/i, "");
    if (!tok.includes("@")) continue;
    const e = normEmail(tok);
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

/** Page names a capture point may report; anything else is stored as "other". */
export const cleanSource = (s) => (typeof s === "string" && /^[a-z0-9/_:.-]{1,48}$/i.test(s) ? s.toLowerCase() : "other");

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
