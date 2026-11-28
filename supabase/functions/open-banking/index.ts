// Claridad Financiera — Supabase Edge Function: Enable Banking PSD2 Proxy (Hardened)
// 100% Free Personal Open Banking (PSD2 Read-Only Balances & Transactions)
// Secrets required (set via `supabase secrets set`):
//   ENABLE_BANKING_APP_ID        = Your Enable Banking Application ID (UUID)
//   ENABLE_BANKING_PRIVATE_KEY   = Contents of your PKCS#8 RSA private key (.pem)
//   ENABLE_BANKING_REDIRECT_URL  = Your app URL (e.g. https://hugosaezz.github.io/claridad-financiera/)
// Optional allowlist secrets (comma-separated):
//   ALLOWED_ORIGINS              = https://hugosaezz.github.io
//   ALLOWED_REDIRECT_URLS        = https://hugosaezz.github.io/claridad-financiera/
//
// Deploy WITH JWT verification enabled (NEVER use --no-verify-jwt):
//   supabase functions deploy open-banking

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const ENABLE_API = "https://api.enablebanking.com";
const DEFAULT_ALLOWED_ORIGINS = ["https://hugosaezz.github.io"];

function getAllowedOrigins(): string[] {
  const raw = (Deno.env.get("ALLOWED_ORIGINS") || "").trim();
  if (!raw) return DEFAULT_ALLOWED_ORIGINS;
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function getAllowedRedirectUrls(): string[] {
  const raw = (Deno.env.get("ALLOWED_REDIRECT_URLS") || "").trim();
  const primary = (Deno.env.get("ENABLE_BANKING_REDIRECT_URL") || "").trim();
  const list = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
  if (primary && !list.includes(primary)) list.unshift(primary);
  return list;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const allowed = getAllowedOrigins();
  const matchedOrigin = allowed.includes(origin) ? origin : allowed[0] || "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
  if (matchedOrigin) {
    headers["Access-Control-Allow-Origin"] = matchedOrigin;
  }
  return headers;
}

function isOriginAllowed(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // Non-browser / native WKWebView file:// requests
  return getAllowedOrigins().includes(origin);
}

function isRedirectUrlAllowed(candidate: string): boolean {
  if (!candidate) return false;
  const allowlist = getAllowedRedirectUrls();
  if (allowlist.length === 0) return false;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") return false;
    const normalized = parsed.origin + parsed.pathname;
    return allowlist.some((allowed) => {
      try {
        const a = new URL(allowed);
        return (a.origin + a.pathname) === normalized;
      } catch {
        return allowed === candidate;
      }
    });
  } catch {
    return false;
  }
}

async function authenticateCaller(req: Request): Promise<{ authUid: string; jwt: string }> {
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    throw new Error("AUTH_REQUIRED");
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) throw new Error("AUTH_REQUIRED");

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("SUPABASE_ENV_MISSING");
  }

  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${jwt}`,
      apikey: supabaseAnonKey,
    },
  });
  if (!res.ok) {
    throw new Error("INVALID_JWT");
  }
  const user = await res.json();
  if (!user?.id) throw new Error("INVALID_JWT");
  return { authUid: String(user.id), jwt };
}

async function supabaseRestUser(
  path: string,
  jwt: string,
  method = "GET",
  body?: unknown,
  prefer?: string,
) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${jwt}`,
    apikey: supabaseAnonKey,
    "Content-Type": "application/json",
  };
  if (prefer) headers["Prefer"] = prefer;
  const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`DB_ERROR_${res.status}: ${txt}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const raw = atob(clean);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr.buffer;
}

async function createEnableBankingJWT(): Promise<string> {
  const appId = Deno.env.get("ENABLE_BANKING_APP_ID") || "";
  const privateKeyPem = (Deno.env.get("ENABLE_BANKING_PRIVATE_KEY") || "").replace(/\\n/g, "\n");
  if (!appId || !privateKeyPem) {
    throw new Error("ENABLE_BANKING_NOT_CONFIGURED");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = { typ: "JWT", alg: "RS256", kid: appId };
  const payload = {
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat: now,
    exp: now + 300,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sigBuf))}`;
}

async function enableFetch(path: string, method = "GET", body?: Record<string, unknown>) {
  const jwt = await createEnableBankingJWT();
  const res = await fetch(`${ENABLE_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`EnableBanking ${res.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === "OPTIONS") {
    if (!isOriginAllowed(req)) {
      return new Response(JSON.stringify({ error: "ORIGIN_NOT_ALLOWED" }), {
        status: 403,
        headers: corsHeaders,
      });
    }
    return new Response("ok", { headers: corsHeaders });
  }

  if (!isOriginAllowed(req)) {
    return new Response(JSON.stringify({ error: "ORIGIN_NOT_ALLOWED" }), {
      status: 403,
      headers: corsHeaders,
    });
  }

  try {
    const { authUid, jwt } = await authenticateCaller(req);
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "health") {
      const configured = Boolean(
        Deno.env.get("ENABLE_BANKING_APP_ID") && Deno.env.get("ENABLE_BANKING_PRIVATE_KEY"),
      );
      return new Response(JSON.stringify({ ok: true, configured }), { headers: corsHeaders });
    }

    if (action === "list_aspsps") {
      const country = String(body?.country || "ES").toUpperCase();
      const data = await enableFetch(`/aspsps?country=${encodeURIComponent(country)}`);
      return new Response(JSON.stringify(data), { headers: corsHeaders });
    }

    if (action === "start_auth") {
      const aspspName = String(body?.aspsp_name || "");
      const country = String(body?.country || "ES").toUpperCase();
      const requestedRedirect = String(
        body?.redirect_url || Deno.env.get("ENABLE_BANKING_REDIRECT_URL") || "",
      );
      if (!isRedirectUrlAllowed(requestedRedirect)) {
        return new Response(JSON.stringify({ error: "REDIRECT_URL_NOT_ALLOWED" }), {
          status: 400,
          headers: corsHeaders,
        });
      }
      const state = String(body?.state || `claridad_bank_${crypto.randomUUID()}`);
      const validUntil = new Date(Date.now() + 90 * 86400 * 1000).toISOString();

      const data = await enableFetch("/auth", "POST", {
        access: { valid_until: validUntil },
        aspsp: { name: aspspName, country },
        state,
        redirect_url: requestedRedirect,
        psu_type: "personal",
      });
      return new Response(JSON.stringify(data), { headers: corsHeaders });
    }

    if (action === "complete_session") {
      const code = String(body?.code || "");
      if (!code) throw new Error("Missing OAuth code");
      const data = (await enableFetch("/sessions", "POST", { code })) as Record<string, unknown>;
      const sessionId = String(data?.session_id || "");
      const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
      const accountUids = accounts
        .map((a: Record<string, unknown>) => String(a?.uid || ""))
        .filter(Boolean);

      if (sessionId) {
        await supabaseRestUser(
          "open_banking_sessions",
          jwt,
          "POST",
          {
            auth_uid: authUid,
            session_id: sessionId,
            account_uids: accountUids,
            expires_at: new Date(Date.now() + 90 * 86400 * 1000).toISOString(),
          },
          "resolution=merge-duplicates",
        );
      }
      return new Response(JSON.stringify(data), { headers: corsHeaders });
    }

    if (action === "sync_account") {
      const accountUid = String(body?.account_uid || "");
      const dateFrom = String(body?.date_from || "");
      if (!accountUid) throw new Error("Missing account_uid");

      // Verify ownership: account_uid must belong to a session owned by authUid (enforced by RLS too)
      const owned = await supabaseRestUser(
        `open_banking_sessions?select=session_id,account_uids&auth_uid=eq.${encodeURIComponent(authUid)}&revoked_at=is.null`,
        jwt,
      );
      const hasOwnership = Array.isArray(owned) && owned.some(
        (row: { account_uids?: string[] }) =>
          Array.isArray(row.account_uids) && row.account_uids.includes(accountUid),
      );
      if (!hasOwnership) {
        return new Response(JSON.stringify({ error: "FORBIDDEN_ACCOUNT_UID" }), {
          status: 403,
          headers: corsHeaders,
        });
      }

      const [balances, txResp] = await Promise.all([
        enableFetch(`/accounts/${encodeURIComponent(accountUid)}/balances`),
        enableFetch(
          `/accounts/${encodeURIComponent(accountUid)}/transactions${dateFrom ? `?date_from=${encodeURIComponent(dateFrom)}` : ""}`,
        ),
      ]);
      return new Response(JSON.stringify({ balances, transactions: txResp }), {
        headers: corsHeaders,
      });
    }

    if (action === "revoke_session") {
      const sessionId = String(body?.session_id || "");
      if (!sessionId) throw new Error("Missing session_id");

      const owned = await supabaseRestUser(
        `open_banking_sessions?select=session_id&auth_uid=eq.${encodeURIComponent(authUid)}&session_id=eq.${encodeURIComponent(sessionId)}`,
        jwt,
      );
      if (!Array.isArray(owned) || owned.length === 0) {
        return new Response(JSON.stringify({ error: "FORBIDDEN_SESSION_ID" }), {
          status: 403,
          headers: corsHeaders,
        });
      }

      const data = await enableFetch(`/sessions/${encodeURIComponent(sessionId)}`, "DELETE");
      await supabaseRestUser(
        `open_banking_sessions?auth_uid=eq.${encodeURIComponent(authUid)}&session_id=eq.${encodeURIComponent(sessionId)}`,
        jwt,
        "PATCH",
        { revoked_at: new Date().toISOString() },
      );
      return new Response(JSON.stringify({ revoked: true, data }), { headers: corsHeaders });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: corsHeaders,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status =
      msg === "AUTH_REQUIRED" || msg === "INVALID_JWT"
        ? 401
        : msg === "ENABLE_BANKING_NOT_CONFIGURED"
        ? 503
        : 500;
    return new Response(JSON.stringify({ error: msg }), { status, headers: corsHeaders });
  }
});
