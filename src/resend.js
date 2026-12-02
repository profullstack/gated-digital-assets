// A Resend mailer with no SDK: one fetch.

/**
 * @param {{ apiKey: string | (() => string), from: string, fromName?: string, replyTo?: string, timeoutMs?: number, fetch?: typeof fetch }} o
 */
export function createResendMailer(o) {
  const key = () => (typeof o.apiKey === "function" ? o.apiKey() : o.apiKey) || "";
  const f = o.fetch ?? fetch;
  const send = async (m) => {
    const k = key();
    if (!k) throw new Error("RESEND_API_KEY not set");
    const res = await f("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${k}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: o.fromName ? `${o.fromName} <${o.from}>` : o.from,
        to: [m.to],
        subject: m.subject,
        text: m.text,
        html: m.html,
        reply_to: o.replyTo ?? o.from,
        ...(m.headers ? { headers: m.headers } : {}),
      }),
      signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
    });
    if (!res.ok) throw new Error(`resend HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
  send.configured = () => !!key();
  return send;
}
