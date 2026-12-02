import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  createCors,
  createFormGuard,
  createLeadStore,
  createLinkSigner,
  createMailTemplates,
  createOwnerNotifier,
  createRequestHandler,
  formatList,
  parseEmailList,
  planInvites,
  RESEND_GAP_MS,
  LINK_TTL_MS,
  validEmail,
  cleanSource,
} from "../src/index.js";

function memSql() {
  const db = new DatabaseSync(":memory:");
  return {
    all: async (q, p = []) => db.prepare(q).all(...p),
    run: async (q, p = []) => {
      if (!p.length) return void db.exec(q);
      db.prepare(q).run(...p);
    },
  };
}

const book = { slug: "b", title: "Run a Node", subtitle: "The math", description: "A handbook.", source: "https://github.com/x/y", disclaimer: "Not financial advice." };

test("emails and sources", () => {
  assert.ok(validEmail("a@b.co"));
  assert.ok(!validEmail("a@b"));
  assert.deepEqual(parseEmailList("Jane <Jane@Acme.com>, bob@acme.com; bob@acme.com"), ["jane@acme.com", "bob@acme.com"]);
  assert.equal(cleanSource("moshscript.com/book"), "moshscript.com/book");
  assert.equal(cleanSource("<script>"), "other");
  assert.equal(formatList(book), "PDF, EPUB or HTML");
});

test("invites: same domain only, never freemail, never yourself", () => {
  const ctx = { inviter: "jane@acme.com", suppressed: new Set(), invited: new Set(), leads: new Set(), sentTodayByInviter: 0, sentTodayToDomain: 0, sentTodayGlobal: 0 };
  const r = planInvites(["bob@acme.com", "x@other.com", "jane@acme.com"], ctx);
  assert.deepEqual(r.send, ["bob@acme.com"]);
  assert.deepEqual(r.skipped.map((s) => s.reason), ["other_domain", "yourself"]);
  assert.equal(planInvites(["b@gmail.com"], { ...ctx, inviter: "a@gmail.com" }).skipped[0].reason, "freemail");
});

test("guard: fresh token refused, aged passes, honeypot fails, stale is stale", () => {
  const g = createFormGuard({ secret: "k" });
  const t0 = 1_000_000;
  const tok = g.renderToken(t0);
  assert.equal(g.check({ form_token: tok }, t0 + 100), "bot");
  assert.equal(g.check({ form_token: tok }, t0 + 2_000), "ok");
  assert.equal(g.check({ form_token: tok, company_website: "x" }, t0 + 2_000), "bot");
  assert.equal(g.check({ form_token: tok }, t0 + 7 * 3_600_000), "stale");
  assert.equal(g.check({ form_token: "1.forged" }, t0 + 2_000), "bot");
  assert.equal(createFormGuard({}).check({}), "ok");
});

test("signed links round-trip and expire", () => {
  const s = createLinkSigner({ secret: "k", ttlMs: 1000 });
  const t = s.issue("a@b.co", { slug: "b" }, 0);
  assert.deepEqual(s.verify(t, 10), { email: "a@b.co", expires: 1000, extra: { slug: "b" } });
  assert.equal(s.verify(t, 2000), null);
  assert.equal(s.verify(t.slice(0, -2) + "xx", 10), null);
  assert.equal(createLinkSigner({ secret: "other" }).verify(t, 10), null);
});

test("cors: listed origins only, env adds more", () => {
  const c = createCors({ origins: ["https://brand.com"], envVar: "X" });
  const req = (origin) => new Request("https://site.com/x", { headers: origin ? { origin } : {} });
  assert.equal(c.headers(req("https://brand.com"))["access-control-allow-origin"], "https://brand.com");
  assert.deepEqual(c.headers(req("https://evil.com")), {});
  assert.ok(c.origins({ X: "https://more.org javascript:x" }).includes("https://more.org"));
  assert.equal(c.preflight(req("https://evil.com")).status, 403);
});

test("store with c0mpute's legacy names: request, confirm, throttle, unsubscribe, invites", async () => {
  let now = Date.parse("2026-11-30T12:00:00Z");
  const s = createLeadStore(memSql(), { prefix: "book", assetColumn: "book", tokenPrefix: "c0", now: () => now });
  const r = await s.request({ email: "Jane@Acme.com", book: "b", source: "nodes", updates: false });
  assert.ok(r.send && r.isNew && r.token.startsWith("c0b_"));
  assert.equal((await s.request({ email: "jane@acme.com", asset: "b", source: "status", updates: true })).send, false);
  assert.equal((await s.openLink("b", r.token)).email, "jane@acme.com");
  assert.equal(await s.openLink("other", r.token), null);
  assert.ok(await s.download("b", r.token));
  assert.ok((await s.claimWelcome("jane@acme.com", "b")).startsWith("c0u_"));
  assert.equal(await s.claimWelcome("jane@acme.com", "b"), null);
  now += RESEND_GAP_MS + 1;
  const fresh = await s.request({ email: "jane@acme.com", asset: "b", source: "rent", updates: false });
  assert.ok(fresh.send && !fresh.isNew);
  assert.equal(await s.openLink("b", r.token), null);
  const [l] = await s.leads("b");
  assert.equal(l.asset, "b");
  assert.equal(l.first_source, "nodes");
  assert.equal(l.last_source, "rent");
  assert.equal(l.updates, true);
  assert.equal(l.downloads, 1);
  assert.equal(await s.unsubscribe(fresh.unsubToken), "jane@acme.com");
  assert.equal((await s.leads("b"))[0].updates, false);
  now += LINK_TTL_MS + 1;
  assert.equal(await s.openLink("b", fresh.token), null);

  const tok = await s.claimInvite("b", "jane@acme.com", "bob@acme.com");
  assert.ok(tok.startsWith("c0s_"));
  assert.equal(await s.claimInvite("b", "carl@acme.com", "bob@acme.com"), null);
  await s.inviteResult("bob@acme.com", true);
  assert.equal(await s.invitedCount("jane@acme.com"), 1);
  assert.equal(await s.suppress(tok), "bob@acme.com");
  assert.ok((await s.inviteContext("x@acme.com", ["bob@acme.com"])).suppressed.has("bob@acme.com"));
  assert.equal(s.tables.leads, "book_leads");
});

test("store: bad identifiers are refused", () => {
  assert.throws(() => createLeadStore(memSql(), { prefix: "x; DROP TABLE y" }));
});

test("mail templates: links, unsubscribe headers, no em dashes", async () => {
  const m = createMailTemplates({ publisher: "c0mpute, the open compute network.", senderHost: "c0mpute.com" });
  const d = m.downloadMail({ to: "a@acme.com", book, site: "https://c0mpute.com", token: "c0b_x", unsubToken: "c0u_y" });
  assert.ok(d.text.includes("https://c0mpute.com/books/b/download?t=c0b_x"));
  assert.equal(d.headers["List-Unsubscribe"], "<https://c0mpute.com/api/v1/books/unsubscribe?t=c0u_y>");
  assert.ok(d.text.includes("Not financial advice."));
  const i = m.inviteMail({ to: "bob@acme.com", inviter: "jane@acme.com", asset: { ...book, home: "https://brand.com/book", brand: "brand" }, site: "https://c0mpute.com", suppressToken: "c0s_z" });
  assert.ok(i.subject.includes("jane at acme.com"));
  assert.ok(i.text.includes("https://brand.com/book?ref=team"));
  const w = await m.welcomeMail({ to: "a@b.co", asset: { ...book, start: ["one", "two", "three"] }, site: "s", unsubToken: null });
  assert.ok(w.text.includes("Three places to start"));
  assert.ok(!JSON.stringify([d, i, w]).includes("—"));
});

test("owner notifier: every recipient, never throws, onlyNew", async () => {
  const sent = [];
  const n = createOwnerNotifier({ to: "a@x.com, b@x.com", site: "https://site.com", send: async (m) => sent.push(m) });
  await n({ asset: book, email: "r@acme.com", isNew: true, source: "nodes" });
  assert.equal(sent.length, 2);
  assert.ok(sent[0].subject.startsWith("New subscriber: Run a Node"));
  assert.ok(sent[0].text.includes("Source: nodes"));
  const bad = createOwnerNotifier({ to: "a@x.com", send: async () => { throw new Error("down"); }, log: () => {} });
  await bad({ asset: book, email: "r@acme.com" });
  const only = createOwnerNotifier({ to: "a@x.com", onlyNew: true, send: async (m) => sent.push(m) });
  await only({ asset: book, email: "r@acme.com", isNew: false });
  assert.equal(sent.length, 2);
  await createOwnerNotifier({ to: "", send: async (m) => sent.push(m) })({ asset: book, email: "r@acme.com" });
  assert.equal(sent.length, 2);
});

test("request handler: sends the link and notifies the owner; bots get the same answer", async () => {
  const mails = [];
  const notices = [];
  const store = createLeadStore(memSql());
  const tpl = createMailTemplates({ publisher: "p.", senderHost: "site.com" });
  const guard = createFormGuard({ secret: "k" });
  const handle = createRequestHandler({
    findAsset: (s) => (s === "b" ? book : null),
    store: () => store,
    mailer: () => async (m) => mails.push(m),
    downloadMail: tpl.downloadMail,
    site: () => "https://site.com",
    guard: { check: (f) => guard.check(f, Number(String(f.form_token).split(".")[0]) + 2_000) },
    notify: createOwnerNotifier({ to: "owner@site.com", send: async (m) => notices.push(m) }),
  });
  const post = (body, slug = "b") => handle(new Request("https://site.com/x", { method: "POST", body: JSON.stringify(body) }), slug);
  const token = guard.renderToken();

  let res = await post({ email: "r@acme.com", consent: true, form_token: token, source: "home" });
  assert.equal(res.status, 200);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "r@acme.com");
  assert.equal(notices.length, 1);
  assert.equal(notices[0].to, "owner@site.com");
  assert.ok(notices[0].subject.includes("r@acme.com"));

  res = await post({ email: "s@acme.com", consent: true, form_token: "nope" });
  assert.equal(res.status, 200);
  assert.equal(mails.length, 1);
  assert.equal(notices.length, 1);

  assert.equal((await post({ email: "bad", consent: true, form_token: token })).status, 400);
  assert.equal((await post({ email: "t@acme.com", consent: false, form_token: token })).status, 400);
  assert.equal((await post({ email: "t@acme.com", consent: true, form_token: token }, "nope")).status, 404);
});
