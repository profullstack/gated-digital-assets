// Cross-origin access to the request endpoints, for brand sites that host an
// asset's landing page but keep one lead store on the main site. Only the
// origins listed, never with credentials: the form carries everything in its
// JSON body.

const ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i;

/**
 * @param {{ origins?: string[], envVar?: string, env?: Record<string, string | undefined> }} [o]
 */
export function createCors(o = {}) {
  const defaults = (o.origins ?? []).map((x) => x.toLowerCase());
  const envVar = o.envVar ?? "GATED_CORS_ORIGINS";

  /** The allowed origins: the defaults plus the env var (space or comma separated). */
  function origins(env = o.env ?? process.env) {
    const extra = String(env?.[envVar] ?? "").split(/[\s,]+/).filter((x) => ORIGIN_RE.test(x));
    return [...new Set([...defaults, ...extra.map((x) => x.toLowerCase())])];
  }

  /** CORS headers for this request: empty when the origin is missing or not allowed. */
  function headers(req, allowed = origins()) {
    const origin = (req.headers.get("origin") ?? "").toLowerCase();
    if (!origin || !allowed.includes(origin)) return {};
    return {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400",
      vary: "Origin",
    };
  }

  /** Add the CORS headers to a response we already built. */
  function wrap(req, res) {
    for (const [k, v] of Object.entries(headers(req))) res.headers.set(k, v);
    return res;
  }

  /** The OPTIONS preflight answer. */
  function preflight(req) {
    const h = headers(req);
    return new Response(null, { status: Object.keys(h).length ? 204 : 403, headers: { ...h, vary: "Origin" } });
  }

  return { origins, headers, wrap, preflight };
}
