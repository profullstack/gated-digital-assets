// Leads and team invites, on the site's own SQL database (SQLite/libSQL
// dialect: INSERT OR IGNORE, MAX()). Pass any { run(sql, params), all(sql, params) }.
//
// What we keep about a reader, and nothing more: the address, which asset,
// when and on which page they asked (source), that they ticked consent (and
// the consent wording version), whether they also want news, when they
// confirmed by opening the emailed link, how many times they downloaded, and
// when they unsubscribed. No IP, no name, no fingerprint.
//
// Tokens are random and stored only as SHA-256: the download link (<p>b_, by
// default 7 days, replaced by each new request), the unsubscribe link (<p>u_,
// for good) and each invite's "I don't want these" link (<p>s_).

import { createHash, randomBytes } from "node:crypto";
import { cleanSource, domainOf, normEmail } from "./core.js";

export const LINK_TTL_MS = 7 * 86_400_000;
/** A second email to the same address within this window is not sent (someone hammering the form with a stranger's address). */
export const RESEND_GAP_MS = 2 * 60_000;
export const MAX_SENDS_PER_ADDRESS_PER_DAY = 5;

const sha = (t) => createHash("sha256").update(t).digest("hex");
const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`gated-digital-assets: bad SQL identifier ${JSON.stringify(s)}`);
  return s;
};

/**
 * @param {{ run(q: string, p?: unknown[]): Promise<unknown>, all(q: string, p?: unknown[]): Promise<Record<string, unknown>[]> }} sql
 * @param {{ prefix?: string, assetColumn?: string, tokenPrefix?: string, consentVersion?: string, linkTtlMs?: number, resendGapMs?: number, maxSendsPerDay?: number, notifyTopics?: string[], notifyTable?: string, now?: () => number }} [o]
 */
export function createLeadStore(sql, o = {}) {
  const now = o.now ?? Date.now;
  const P = ident(o.prefix ?? "asset");
  const A = ident(o.assetColumn ?? "asset");
  const TP = o.tokenPrefix ?? "ga";
  const T = { leads: `${P}_leads`, unsub: `${P}_unsub`, invites: `${P}_invites`, suppress: `${P}_invite_suppress`, notify: ident(o.notifyTable ?? "notify_leads") };
  const consentVersion = o.consentVersion ?? "1";
  const linkTtl = o.linkTtlMs ?? LINK_TTL_MS;
  const resendGap = o.resendGapMs ?? RESEND_GAP_MS;
  const maxSends = o.maxSendsPerDay ?? MAX_SENDS_PER_ADDRESS_PER_DAY;
  const notifyTopics = o.notifyTopics ?? [];
  const pre = { link: `${TP}b_`, unsub: `${TP}u_`, suppress: `${TP}s_` };
  const token = (p) => p + randomBytes(24).toString("base64url");

  const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS ${T.leads} (
       email           TEXT NOT NULL,
       ${A}            TEXT NOT NULL,
       first_source    TEXT NOT NULL DEFAULT '',
       last_source     TEXT NOT NULL DEFAULT '',
       sources         TEXT NOT NULL DEFAULT '',
       consent_at      TEXT NOT NULL,
       consent_version TEXT NOT NULL,
       updates         INTEGER NOT NULL DEFAULT 0,
       confirmed_at    TEXT,
       link_hash       TEXT,
       link_expires    TEXT,
       unsub_hash      TEXT NOT NULL DEFAULT '',
       unsubscribed_at TEXT,
       invited_by      TEXT,
       downloads       INTEGER NOT NULL DEFAULT 0,
       welcomed_at     TEXT,
       sends_day       TEXT NOT NULL DEFAULT '',
       sends_today     INTEGER NOT NULL DEFAULT 0,
       last_send_at    TEXT,
       created_at      TEXT NOT NULL,
       PRIMARY KEY (email, ${A})
     )`,
    `CREATE INDEX IF NOT EXISTS idx_${T.leads}_link ON ${T.leads}(link_hash)`,
    `CREATE TABLE IF NOT EXISTS ${T.unsub} (
       hash  TEXT PRIMARY KEY,
       email TEXT NOT NULL,
       at    TEXT NOT NULL
     )`,
    `CREATE TABLE IF NOT EXISTS ${T.invites} (
       invitee       TEXT PRIMARY KEY,
       ${A}          TEXT NOT NULL,
       inviter       TEXT NOT NULL,
       domain        TEXT NOT NULL,
       sent_at       TEXT NOT NULL,
       day           TEXT NOT NULL,
       ok            INTEGER NOT NULL DEFAULT 0,
       error         TEXT,
       suppress_hash TEXT NOT NULL
     )`,
    `CREATE INDEX IF NOT EXISTS idx_${T.invites}_inviter ON ${T.invites}(inviter, day)`,
    `CREATE INDEX IF NOT EXISTS idx_${T.invites}_domain ON ${T.invites}(domain, day)`,
    `CREATE INDEX IF NOT EXISTS idx_${T.invites}_day ON ${T.invites}(day)`,
    `CREATE INDEX IF NOT EXISTS idx_${T.invites}_suppress ON ${T.invites}(suppress_hash)`,
    `CREATE TABLE IF NOT EXISTS ${T.suppress} (
       email TEXT PRIMARY KEY,
       at    TEXT NOT NULL
     )`,
    // "Tell me when it is available" sign-ups. One row per address and topic.
    `CREATE TABLE IF NOT EXISTS ${T.notify} (
       email           TEXT NOT NULL,
       topic           TEXT NOT NULL,
       source          TEXT NOT NULL DEFAULT '',
       consent_at      TEXT NOT NULL,
       consent_version TEXT NOT NULL,
       notified_at     TEXT,
       created_at      TEXT NOT NULL,
       PRIMARY KEY (email, topic)
     )`,
  ];

  let ready = null;
  const init = () =>
    (ready ??= (async () => {
      for (const q of SCHEMA) await sql.run(q);
    })().catch((e) => {
      ready = null;
      throw e;
    }));
  const iso = (ms = now()) => new Date(ms).toISOString();
  const day = () => iso().slice(0, 10);

  const asLead = (r) => ({
    email: String(r.email),
    asset: String(r[A]),
    first_source: String(r.first_source ?? ""),
    last_source: String(r.last_source ?? ""),
    updates: Number(r.updates) === 1,
    confirmed_at: r.confirmed_at ?? null,
    unsubscribed_at: r.unsubscribed_at ?? null,
    invited_by: r.invited_by ?? null,
    downloads: Number(r.downloads ?? 0),
    created_at: String(r.created_at),
  });

  async function mintUnsub(email) {
    const u = token(pre.unsub);
    await sql.run(`INSERT INTO ${T.unsub} (hash, email, at) VALUES (?, ?, ?)`, [sha(u), email, iso()]);
    return u;
  }

  async function byLink(asset, t) {
    if (typeof t !== "string" || !t.startsWith(pre.link)) return null;
    const r = (await sql.all(`SELECT * FROM ${T.leads} WHERE link_hash = ? AND ${A} = ?`, [sha(t), asset]))[0];
    if (!r || !r.link_expires || Date.parse(String(r.link_expires)) < now()) return null;
    return r;
  }

  return {
    init,
    tables: T,

    /**
     * Record a request (consent given) and mint a fresh download link to email.
     * `send: false` means the address was emailed moments ago or too often today:
     * the caller answers the same "check your inbox" and sends nothing.
     * `isNew` is true the first time this address asks for this asset.
     */
    async request(input) {
      await init();
      const email = normEmail(input.email);
      const asset = input.asset ?? input.book;
      const source = cleanSource(input.source);
      const have = (await sql.all(`SELECT * FROM ${T.leads} WHERE email = ? AND ${A} = ?`, [email, asset]))[0];
      const today = day();
      if (have) {
        const sendsToday = String(have.sends_day) === today ? Number(have.sends_today) : 0;
        const last = have.last_send_at ? Date.parse(String(have.last_send_at)) : 0;
        const sources = String(have.sources || "").split(",").filter(Boolean);
        if (!sources.includes(source)) sources.push(source);
        await sql.run(`UPDATE ${T.leads} SET last_source = ?, sources = ?, updates = MAX(updates, ?), consent_at = ?, consent_version = ? WHERE email = ? AND ${A} = ?`, [
          source,
          sources.slice(-20).join(","),
          input.updates ? 1 : 0,
          iso(),
          consentVersion,
          email,
          asset,
        ]);
        if (now() - last < resendGap || sendsToday >= maxSends) return { token: null, unsubToken: null, send: false, isNew: false };
        const t = token(pre.link);
        const u = await mintUnsub(email);
        await sql.run(`UPDATE ${T.leads} SET link_hash = ?, link_expires = ?, sends_day = ?, sends_today = ?, last_send_at = ? WHERE email = ? AND ${A} = ?`, [
          sha(t),
          iso(now() + linkTtl),
          today,
          sendsToday + 1,
          iso(),
          email,
          asset,
        ]);
        return { token: t, unsubToken: u, send: true, isNew: false };
      }
      const t = token(pre.link);
      const u = await mintUnsub(email);
      const invitedBy = (await sql.all(`SELECT inviter FROM ${T.invites} WHERE invitee = ?`, [email]))[0]?.inviter ?? null;
      await sql.run(
        `INSERT OR IGNORE INTO ${T.leads} (email, ${A}, first_source, last_source, sources, consent_at, consent_version, updates, link_hash, link_expires, unsub_hash, invited_by, sends_day, sends_today, last_send_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 1, ?, ?)`,
        [email, asset, source, source, source, iso(), consentVersion, input.updates ? 1 : 0, sha(t), iso(now() + linkTtl), invitedBy, today, iso(), iso()],
      );
      return { token: t, unsubToken: u, send: true, isNew: true };
    },

    /** Open the emailed link: confirms the address (double opt-in) and returns the lead, or null if the link is bad or expired. */
    async openLink(asset, t) {
      await init();
      const r = await byLink(asset, t);
      if (!r) return null;
      if (!r.confirmed_at) await sql.run(`UPDATE ${T.leads} SET confirmed_at = ? WHERE email = ? AND ${A} = ?`, [iso(), r.email, asset]);
      return asLead({ ...r, confirmed_at: r.confirmed_at ?? iso() });
    },

    /** The first time a confirmed reader opens their link: a fresh unsubscribe token for the welcome note, or null when it was already sent. */
    async claimWelcome(email, asset) {
      await init();
      const e = normEmail(email);
      const r = (await sql.all(`SELECT welcomed_at FROM ${T.leads} WHERE email = ? AND ${A} = ?`, [e, asset]))[0];
      if (!r || r.welcomed_at) return null;
      await sql.run(`UPDATE ${T.leads} SET welcomed_at = ? WHERE email = ? AND ${A} = ? AND welcomed_at IS NULL`, [iso(), e, asset]);
      return mintUnsub(e);
    },

    /** A file download with a valid link: counted. */
    async download(asset, t) {
      await init();
      const r = await byLink(asset, t);
      if (!r) return null;
      await sql.run(`UPDATE ${T.leads} SET downloads = downloads + 1, confirmed_at = COALESCE(confirmed_at, ?) WHERE email = ? AND ${A} = ?`, [iso(), r.email, asset]);
      return asLead(r);
    },

    /** The unsubscribe link: no more news, ever. Returns the address, or null. */
    async unsubscribe(t) {
      await init();
      if (typeof t !== "string" || !t.startsWith(pre.unsub)) return null;
      const r = (await sql.all(`SELECT email FROM ${T.unsub} WHERE hash = ?`, [sha(t)]))[0];
      if (!r) return null;
      await sql.run(`UPDATE ${T.leads} SET updates = 0, unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE email = ?`, [iso(), r.email]);
      return String(r.email);
    },

    // ── invites ─────────────────────────────────────────────────────────────

    async inviteContext(inviter, addresses) {
      await init();
      const d = day();
      const dom = domainOf(inviter);
      const list = addresses.map(normEmail);
      const marks = list.map(() => "?").join(",") || "''";
      const [sup, inv, leads, a, b, c] = await Promise.all([
        sql.all(`SELECT email FROM ${T.suppress} WHERE email IN (${marks})`, list),
        sql.all(`SELECT invitee FROM ${T.invites} WHERE invitee IN (${marks})`, list),
        sql.all(`SELECT DISTINCT email FROM ${T.leads} WHERE email IN (${marks})`, list),
        sql.all(`SELECT COUNT(*) AS n FROM ${T.invites} WHERE inviter = ? AND day = ?`, [normEmail(inviter), d]),
        sql.all(`SELECT COUNT(*) AS n FROM ${T.invites} WHERE domain = ? AND day = ?`, [dom, d]),
        sql.all(`SELECT COUNT(*) AS n FROM ${T.invites} WHERE day = ?`, [d]),
      ]);
      return {
        inviter: normEmail(inviter),
        suppressed: new Set(sup.map((r) => String(r.email))),
        invited: new Set(inv.map((r) => String(r.invitee))),
        leads: new Set(leads.map((r) => String(r.email))),
        sentTodayByInviter: Number(a[0]?.n ?? 0),
        sentTodayToDomain: Number(b[0]?.n ?? 0),
        sentTodayGlobal: Number(c[0]?.n ?? 0),
      };
    },

    /** Claim one invite row before sending (once per address, ever). Returns the suppression token, or null if already invited. */
    async claimInvite(asset, inviter, invitee) {
      await init();
      const s = token(pre.suppress);
      const e = normEmail(invitee);
      const before = (await sql.all(`SELECT invitee FROM ${T.invites} WHERE invitee = ?`, [e]))[0];
      if (before) return null;
      await sql.run(`INSERT OR IGNORE INTO ${T.invites} (invitee, ${A}, inviter, domain, sent_at, day, ok, suppress_hash) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`, [
        e,
        asset,
        normEmail(inviter),
        domainOf(e),
        iso(),
        day(),
        sha(s),
      ]);
      const mine = (await sql.all(`SELECT suppress_hash FROM ${T.invites} WHERE invitee = ?`, [e]))[0];
      return mine?.suppress_hash === sha(s) ? s : null;
    },

    async inviteResult(invitee, ok, error) {
      await init();
      await sql.run(`UPDATE ${T.invites} SET ok = ?, error = ? WHERE invitee = ?`, [ok ? 1 : 0, error ? String(error).slice(0, 300) : null, normEmail(invitee)]);
    },

    /** How many people this reader has invited (sent). */
    async invitedCount(inviter) {
      await init();
      return Number((await sql.all(`SELECT COUNT(*) AS n FROM ${T.invites} WHERE inviter = ? AND ok = 1`, [normEmail(inviter)]))[0]?.n ?? 0);
    },

    /** "I don't want these": no invite to this address again, from anyone. */
    async suppress(t) {
      await init();
      if (typeof t !== "string" || !t.startsWith(pre.suppress)) return null;
      const r = (await sql.all(`SELECT invitee FROM ${T.invites} WHERE suppress_hash = ?`, [sha(t)]))[0];
      if (!r) return null;
      await sql.run(`INSERT OR IGNORE INTO ${T.suppress} (email, at) VALUES (?, ?)`, [r.invitee, iso()]);
      return String(r.invitee);
    },

    // ── admin ───────────────────────────────────────────────────────────────

    async leads(asset) {
      await init();
      const rows = asset
        ? await sql.all(`SELECT * FROM ${T.leads} WHERE ${A} = ? ORDER BY created_at DESC`, [asset])
        : await sql.all(`SELECT * FROM ${T.leads} ORDER BY created_at DESC`);
      return rows.map(asLead);
    },

    async invites(limit = 500) {
      await init();
      return sql.all(`SELECT invitee, ${A} AS asset, inviter, domain, sent_at, ok, error FROM ${T.invites} ORDER BY sent_at DESC LIMIT ?`, [limit]);
    },

    // ── notify-me ───────────────────────────────────────────────────────────

    isNotifyTopic: (t) => typeof t === "string" && notifyTopics.includes(t),

    /** A notify-me sign-up (consent given). Repeats keep the first sign-up. True when it is new. */
    async notifyMe(input) {
      await init();
      const email = normEmail(input.email);
      const had = await sql.all(`SELECT 1 FROM ${T.notify} WHERE email = ? AND topic = ?`, [email, input.topic]);
      if (had.length) return false;
      const t = iso();
      await sql.run(`INSERT INTO ${T.notify} (email, topic, source, consent_at, consent_version, created_at) VALUES (?, ?, ?, ?, ?, ?)`, [
        email,
        input.topic,
        cleanSource(input.source),
        t,
        consentVersion,
        t,
      ]);
      return true;
    },

    async notifyLeads(topic) {
      await init();
      const rows = topic
        ? await sql.all(`SELECT * FROM ${T.notify} WHERE topic = ? ORDER BY created_at`, [topic])
        : await sql.all(`SELECT * FROM ${T.notify} ORDER BY created_at`);
      return rows.map((r) => ({
        email: String(r.email),
        topic: String(r.topic),
        source: String(r.source ?? ""),
        consent_at: String(r.consent_at),
        notified_at: r.notified_at ?? null,
        created_at: String(r.created_at),
      }));
    },
  };
}
