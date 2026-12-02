// Types for @profullstack/gated-digital-assets.

export type FormatInfo = { label: string; type: string; note: string };
export declare const FORMATS: Record<"pdf" | "epub" | "html" | "md" | "zip" | "txt" | "mp3" | "mp4" | "csv" | "json", FormatInfo>;
export declare const DEFAULT_FORMATS: string[];

/** A gated asset: a book, a kit, a report. Sites add their own fields. */
export interface GatedAsset {
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  /** Formats on offer (default pdf, epub, html). */
  formats?: readonly string[];
  /** The canonical landing page when it lives on a brand site. */
  home?: string;
  /** The product it is about, when it is not the publishing site itself. */
  brand?: string;
  /** Where readers file issues (repo URL). */
  source?: string;
  /** "Start here" lines for the welcome email. */
  start?: string[];
  /** A line added to every email footer. */
  disclaimer?: string;
  /** What to call it in copy ("book", "guide", "kit"). Default "book". */
  noun?: string;
}

export declare function isFormat(f: unknown, table?: Record<string, unknown>): boolean;
export declare function assetFormats(a: { formats?: readonly string[] }): string[];
export declare function assetHasFormat(a: { formats?: readonly string[] }, f: string, table?: Record<string, unknown>): boolean;
export declare function formatList(a: { formats?: readonly string[] }, table?: Record<string, { label: string }>): string;
export declare function validEmail(e: unknown): e is string;
export declare function normEmail(e: unknown): string;
export declare function domainOf(e: string): string;
export declare const FREEMAIL: Set<string>;
export declare function isFreemail(domain: string): boolean;
export declare function parseEmailList(raw: string | string[]): string[];
export declare function cleanSource(s: unknown): string;
export declare function esc(s: unknown): string;

// invites
export type SkipReason = "invalid" | "yourself" | "other_domain" | "freemail" | "suppressed" | "already_invited" | "already_has_it" | "cap_inviter" | "cap_domain" | "cap_global" | "too_many";
export declare const INVITE_CAPS: { perInviterPerDay: number; perDomainPerDay: number; globalPerDay: number; perRequest: number };
export declare const SKIP_TEXT: Record<SkipReason, string>;
export type InviteContext = {
  inviter: string;
  suppressed: Set<string>;
  invited: Set<string>;
  leads: Set<string>;
  sentTodayByInviter: number;
  sentTodayToDomain: number;
  sentTodayGlobal: number;
};
export declare function planInvites(addresses: string[], ctx: InviteContext, caps?: typeof INVITE_CAPS): { send: string[]; skipped: { email: string; reason: SkipReason }[] };

// guard
export type GuardVerdict = "ok" | "bot" | "stale";
export declare const HONEYPOT_FIELD: string;
export declare const MIN_FILL_MS: number;
export declare const MAX_AGE_MS: number;
export interface FormGuard {
  renderToken(now?: number, key?: string): string;
  check(fields: Record<string, unknown>, now?: number, key?: string): GuardVerdict;
  honeypotField: string;
  tokenField: string;
}
export declare function createFormGuard(o?: { secret?: string | (() => string); namespace?: string; honeypotField?: string; tokenField?: string; minFillMs?: number; maxAgeMs?: number }): FormGuard;

// link
export declare const DEFAULT_LINK_TTL_MS: number;
export interface LinkSigner {
  readonly ready: boolean;
  issue(email: string, extra?: unknown, now?: number): string;
  verify(token: string | null | undefined, now?: number): { email: string; expires: number; extra: unknown } | null;
}
export declare function createLinkSigner(o: { secret: string | (() => string); namespace?: string; ttlMs?: number }): LinkSigner;

// cors
export interface Cors {
  origins(env?: Record<string, string | undefined>): string[];
  headers(req: Request, allowed?: string[]): Record<string, string>;
  wrap(req: Request, res: Response): Response;
  preflight(req: Request): Response;
}
export declare function createCors(o?: { origins?: string[]; envVar?: string; env?: Record<string, string | undefined> }): Cors;

// store
export interface Sql {
  run(q: string, p?: unknown[]): Promise<unknown>;
  all(q: string, p?: unknown[]): Promise<Record<string, unknown>[]>;
}
export type Lead = {
  email: string;
  asset: string;
  first_source: string;
  last_source: string;
  updates: boolean;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
  invited_by: string | null;
  downloads: number;
  created_at: string;
};
export type NotifyLead = { email: string; topic: string; source: string; consent_at: string; notified_at: string | null; created_at: string };
export type RequestResult = { token: string | null; unsubToken: string | null; send: boolean; isNew: boolean };
export declare const LINK_TTL_MS: number;
export declare const RESEND_GAP_MS: number;
export declare const MAX_SENDS_PER_ADDRESS_PER_DAY: number;
export interface LeadStore {
  init(): Promise<void>;
  tables: { leads: string; unsub: string; invites: string; suppress: string; notify: string };
  request(input: { email: string; asset?: string; book?: string; source: string; updates: boolean }): Promise<RequestResult>;
  openLink(asset: string, token: string): Promise<Lead | null>;
  claimWelcome(email: string, asset: string): Promise<string | null>;
  download(asset: string, token: string): Promise<Lead | null>;
  unsubscribe(token: string): Promise<string | null>;
  inviteContext(inviter: string, addresses: string[]): Promise<InviteContext>;
  claimInvite(asset: string, inviter: string, invitee: string): Promise<string | null>;
  inviteResult(invitee: string, ok: boolean, error?: string): Promise<void>;
  invitedCount(inviter: string): Promise<number>;
  suppress(token: string): Promise<string | null>;
  leads(asset?: string): Promise<Lead[]>;
  invites(limit?: number): Promise<Record<string, unknown>[]>;
  isNotifyTopic(t: unknown): boolean;
  notifyMe(input: { email: string; topic: string; source: string }): Promise<boolean>;
  notifyLeads(topic?: string): Promise<NotifyLead[]>;
}
export declare function createLeadStore(
  sql: Sql,
  o?: {
    /** Table prefix: <prefix>_leads, <prefix>_unsub, <prefix>_invites, <prefix>_invite_suppress. Default "asset". */
    prefix?: string;
    /** The asset id column. Default "asset". */
    assetColumn?: string;
    /** Token prefix: <p>b_ link, <p>u_ unsubscribe, <p>s_ suppress. Default "ga". */
    tokenPrefix?: string;
    consentVersion?: string;
    linkTtlMs?: number;
    resendGapMs?: number;
    maxSendsPerDay?: number;
    notifyTopics?: string[];
    notifyTable?: string;
    now?: () => number;
  },
): LeadStore;

// mail
export type Mail = { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };
export type Mailer = ((m: Mail) => Promise<unknown>) & { configured?: () => boolean };
export declare function wrapHtml(paras: string[], foot: string, extraHtml?: string): string;
export declare function unsubHeaders(url: string): Record<string, string>;
export interface MailTemplates {
  downloadMail(o: { to: string; asset?: GatedAsset; book?: GatedAsset; site: string; token: string; unsubToken: string }): Mail;
  welcomeMail(o: { to: string; asset?: GatedAsset; book?: GatedAsset; site: string; unsubToken: string | null }): Promise<Mail>;
  inviteMail(o: { to: string; inviter: string; asset?: GatedAsset; book?: GatedAsset; site: string; suppressToken: string }): Mail;
  landing(a: GatedAsset, site: string): string;
  footLine(a: GatedAsset): string;
  formatList(a: GatedAsset): string;
}
export declare function createMailTemplates(o: {
  /** Footer line naming the publisher, e.g. "c0mpute, the open compute network." */
  publisher: string;
  /** The sending site's host, e.g. "c0mpute.com". */
  senderHost: string;
  formats?: Record<string, { label: string }>;
  linkDays?: number;
  paths?: { download?: (a: GatedAsset) => string; landing?: (a: GatedAsset) => string; unsubscribe?: string; suppress?: string; contact?: string };
  defaultStart?: (site: string, a: GatedAsset) => string[];
  promo?: (o: { to: string; asset: GatedAsset }) => Promise<{ text: string; html: string }>;
}): MailTemplates;

// notify
export type OwnerNotice = { asset: GatedAsset; email: string; isNew?: boolean; source?: string; invitedBy?: string | null; updates?: boolean };
export declare function ownerNoticeMail(o: OwnerNotice & { to: string; site?: string }): Mail;
export declare function createOwnerNotifier(o: {
  /** Who gets the notice: one address, a list, or a comma/space separated string. Empty = off. */
  to?: string | string[] | null;
  send: (m: Mail) => Promise<unknown>;
  site?: string;
  /** Only the first request per address and asset. Default false (every sent link). */
  onlyNew?: boolean;
  log?: (msg: string, err: unknown) => void;
}): (r: OwnerNotice) => Promise<void>;

// resend
export declare function createResendMailer(o: { apiKey: string | (() => string); from: string; fromName?: string; replyTo?: string; timeoutMs?: number; fetch?: typeof fetch }): Mailer;

// handler
export declare const MESSAGES: Record<"ok" | "badJson" | "stale" | "limited" | "badEmail" | "consent" | "noMail" | "sendFailed" | "noAsset", string>;
export declare function createRequestHandler<A extends GatedAsset>(o: {
  findAsset: (slug: string) => A | undefined | null;
  store: () => Pick<LeadStore, "request">;
  mailer: () => (m: Mail) => Promise<unknown>;
  mailConfigured?: () => boolean;
  downloadMail: (o: { to: string; asset: A; book: A; site: string; token: string; unsubToken: string }) => Mail;
  site: () => string;
  guard?: { check(fields: Record<string, unknown>): GuardVerdict };
  /** Return false to answer 429. */
  rateLimit?: (req: Request) => boolean;
  requireConsent?: boolean;
  notify?: (r: OwnerNotice) => Promise<void>;
  onError?: (e: unknown) => void;
  messages?: Partial<typeof MESSAGES>;
  waitUntil?: (p: Promise<unknown>) => void;
}): (req: Request, slug: string) => Promise<Response>;
