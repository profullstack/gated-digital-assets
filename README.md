# @profullstack/gated-digital-assets

Email-gated free downloads: a free ebook, a PDF guide, a starter kit. The reader enters an address, gets a download link by email, and the site owner gets a notice for every new subscriber.

Extracted from c0mpute.com/books and profullstack.com/book so every Profullstack site gives things away the same way.

```sh
npm i @profullstack/gated-digital-assets
```

Plain ESM, no dependencies, types included. Server parts use `node:crypto`.

## What is in it

| Piece | What it does |
| --- | --- |
| `createFormGuard` | Honeypot plus a signed proof-of-render token. Bots that post straight to the API get the same "check your inbox" and nothing is sent. |
| `createLeadStore(sql)` | Leads, confirmations (double opt-in by opening the link), download counts, unsubscribes, team invites, notify-me sign-ups. Any `{ run, all }` over SQLite or libSQL. Tokens are random and stored only as SHA-256. |
| `createLinkSigner` | Stateless HMAC download links for sites with no database. |
| `createMailTemplates` | Download, welcome and team-invite emails with List-Unsubscribe headers. |
| `createOwnerNotifier` | "New subscriber: <title> (<email>)" to the owner, best effort, never blocks the reader. |
| `createRequestHandler` | The whole POST endpoint: guard, rate limit, validate, store, email the link, notify the owner. |
| `createCors` | Lets brand sites post their form cross-origin to one lead store. |
| `createResendMailer` | Resend in one `fetch`, no SDK. |
| `planInvites`, `parseEmailList`, `validEmail`, ... | Pure rules, safe in the browser. |

## Use it (Next.js route)

```ts
import {
  createFormGuard, createLeadStore, createMailTemplates, createOwnerNotifier,
  createRequestHandler, createResendMailer,
} from "@profullstack/gated-digital-assets";

const mailer = createResendMailer({ apiKey: () => process.env.RESEND_API_KEY ?? "", from: "hello@example.com", fromName: "Example" });
const store = createLeadStore(sql, { prefix: "book", tokenPrefix: "ex" });
const mail = createMailTemplates({ publisher: "Example, Inc.", senderHost: "example.com" });

const handle = createRequestHandler({
  findAsset: (slug) => BOOKS.find((b) => b.slug === slug),
  store: () => store,
  mailer: () => mailer,
  mailConfigured: mailer.configured,
  downloadMail: mail.downloadMail,
  site: () => "https://example.com",
  guard: createFormGuard({ secret: () => process.env.FORM_SECRET ?? "" }),
  notify: createOwnerNotifier({ to: process.env.LEAD_NOTIFY_TO, send: mailer, site: "example.com" }),
});

export const POST = (req: Request, { params }: { params: Promise<{ slug: string }> }) =>
  params.then(({ slug }) => handle(req, slug));
```

The owner notice goes to `to` (one address, a list, or a comma-separated string). Leave it empty to turn notices off. `onlyNew: true` sends one per address and asset instead of one per emailed link.

## Store options

`createLeadStore(sql, { prefix, assetColumn, tokenPrefix, consentVersion, linkTtlMs, resendGapMs, maxSendsPerDay, notifyTopics })`

Tables are `<prefix>_leads`, `<prefix>_unsub`, `<prefix>_invites`, `<prefix>_invite_suppress` and `notify_leads`, created on first use. Pass the names an existing site already has (c0mpute: `prefix: "book", assetColumn: "book", tokenPrefix: "c0"`) and its data carries over with no migration.

## License

MIT
