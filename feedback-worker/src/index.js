// Feedback endpoint for The Missing Frame website.
// POST /feedback  {rating: 1-5, text: 1-1000 chars, website: ""(honeypot)}
// GET  /admin/feedback  (Authorization: Bearer <ADMIN_TOKEN>) lists everything, newest first.
// Stores no IP, user agent or cookie. New messages are "pending" (approved = 0).

const ALLOWED_ORIGINS = [
  "https://yusifaghasalamli.github.io",
  "http://127.0.0.1:8070", // local testing
];
const MAX_TEXT = 1000;
const MAX_BODY = 4096;

function corsHeaders(origin) {
  const h = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (ALLOWED_ORIGINS.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(obj, status, origin) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

function sameToken(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (url.pathname === "/feedback") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }
      if (request.method !== "POST") return json({ error: "method not allowed" }, 405, origin);
      if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: "forbidden" }, 403, origin);

      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ error: "too many requests, try again in a minute" }, 429, origin);

      const raw = await request.text();
      if (raw.length > MAX_BODY) return json({ error: "too large" }, 413, origin);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "invalid JSON" }, 400, origin); }
      if (!body || typeof body !== "object") return json({ error: "invalid body" }, 400, origin);

      // Honeypot: bots fill the hidden field. Pretend success, store nothing.
      if (typeof body.website === "string" && body.website !== "") {
        return json({ ok: true }, 201, origin);
      }

      const rating = body.rating;
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return json({ error: "rating must be 1 to 5" }, 400, origin);
      }
      if (text.length < 1 || text.length > MAX_TEXT) {
        return json({ error: "text must be 1 to " + MAX_TEXT + " characters" }, 400, origin);
      }

      await env.DB.prepare(
        "INSERT INTO feedback (created_at, rating, text, approved) VALUES (?, ?, ?, 0)"
      ).bind(new Date().toISOString(), rating, text).run();
      return json({ ok: true }, 201, origin);
    }

    if (url.pathname === "/admin/feedback" && request.method === "GET") {
      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!env.ADMIN_TOKEN || !sameToken(token, env.ADMIN_TOKEN)) {
        return new Response("unauthorized", { status: 401 });
      }
      const { results } = await env.DB.prepare(
        "SELECT id, created_at, rating, text, approved FROM feedback ORDER BY id DESC LIMIT 500"
      ).all();
      return new Response(JSON.stringify(results, null, 2), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response("not found", { status: 404 });
  },
};
