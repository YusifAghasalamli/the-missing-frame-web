// Feedback Worker for The Missing Frame website.
//
// Public (called from the website):
//   POST /feedback   {rating: 1-5, text: 1-1000 chars, website: "" (honeypot)}  -> stored unapproved
//   GET  /feedback   approved messages only, newest first
// Admin (same origin only, Authorization: Bearer <ADMIN_TOKEN>):
//   GET    /admin                      the admin page (HTML; shows nothing without the token)
//   GET    /admin/feedback             every message, pending first
//   POST   /admin/feedback/<id>/approve
//   POST   /admin/feedback/<id>/hide
//   DELETE /admin/feedback/<id>
// Stores no IP, user agent or cookie. The IP is used only as a rate-limiter key.

import { ADMIN_HTML, ADMIN_CSS, ADMIN_JS } from "./admin_page.js";

const ALLOWED_ORIGINS = [
  "https://yusifaghasalamli.github.io",
  "http://127.0.0.1:8070", // local testing
];
const MAX_TEXT = 1000;
const MAX_BODY = 4096;

function corsHeaders(origin) {
  const h = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (ALLOWED_ORIGINS.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(obj, status, origin, extra) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin), ...(extra || {}) },
  });
}

// Admin responses: same origin only (no CORS headers), never cached, never framed.
const ADMIN_HEADERS = {
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
const ADMIN_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
  "img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function adminText(body, type, status) {
  return new Response(body, {
    status: status || 200,
    headers: { "Content-Type": type, "Content-Security-Policy": ADMIN_CSP, ...ADMIN_HEADERS },
  });
}

function adminJson(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { "Content-Type": "application/json", ...ADMIN_HEADERS },
  });
}

function sameToken(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function handlePublic(request, env, url, origin) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (request.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, created_at, rating, text FROM feedback WHERE approved = 1 ORDER BY id DESC LIMIT 300"
    ).all();
    return json(results, 200, origin, { "Cache-Control": "public, max-age=30" });
  }

  if (request.method !== "POST") return json({ error: "method not allowed" }, 405, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: "forbidden" }, 403, origin);

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await env.LIMITER.limit({ key: ip });
  if (!success) return json({ error: "too many messages, try again in a minute" }, 429, origin);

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

async function handleAdminApi(request, env, url) {
  // Every admin API call counts against a per-visitor limit, before the token is checked.
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await env.ADMIN_LIMITER.limit({ key: "admin:" + ip });
  if (!success) return adminJson({ error: "too many requests, wait a minute" }, 429);

  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!env.ADMIN_TOKEN || !sameToken(token, env.ADMIN_TOKEN)) {
    return adminJson({ error: "unauthorized" }, 401);
  }

  const parts = url.pathname.split("/").filter(Boolean); // ["admin","feedback",id?,action?]

  if (parts.length === 2 && request.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, created_at, rating, text, approved FROM feedback ORDER BY approved ASC, id DESC LIMIT 500"
    ).all();
    return adminJson(results);
  }

  const id = parts.length >= 3 && /^\d{1,10}$/.test(parts[2]) ? parseInt(parts[2], 10) : null;
  if (id === null) return adminJson({ error: "not found" }, 404);

  let stmt = null;
  if (parts.length === 4 && request.method === "POST" && parts[3] === "approve") {
    stmt = env.DB.prepare("UPDATE feedback SET approved = 1 WHERE id = ?").bind(id);
  } else if (parts.length === 4 && request.method === "POST" && parts[3] === "hide") {
    stmt = env.DB.prepare("UPDATE feedback SET approved = 0 WHERE id = ?").bind(id);
  } else if (parts.length === 3 && request.method === "DELETE") {
    stmt = env.DB.prepare("DELETE FROM feedback WHERE id = ?").bind(id);
  }
  if (!stmt) return adminJson({ error: "not found" }, 404);

  const res = await stmt.run();
  if (!res.meta || res.meta.changes === 0) return adminJson({ error: "no such message" }, 404);
  return adminJson({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (url.pathname === "/feedback") return handlePublic(request, env, url, origin);

    if (request.method === "GET" && (url.pathname === "/admin" || url.pathname === "/admin/")) {
      return adminText(ADMIN_HTML, "text/html; charset=utf-8");
    }
    if (request.method === "GET" && url.pathname === "/admin/admin.css") {
      return adminText(ADMIN_CSS, "text/css; charset=utf-8");
    }
    if (request.method === "GET" && url.pathname === "/admin/admin.js") {
      return adminText(ADMIN_JS, "text/javascript; charset=utf-8");
    }
    if (url.pathname === "/admin/feedback" || url.pathname.startsWith("/admin/feedback/")) {
      // Browsers only send cross-origin requests here after a CORS preflight, which we never
      // answer, so only the admin page on this origin (or curl) can call these.
      return handleAdminApi(request, env, url);
    }

    return new Response("not found", { status: 404 });
  },
};
