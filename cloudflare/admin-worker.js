/**
 * MIRACLESPROOF Admin Studio — Cloudflare Worker (JSON API + CORS)
 *
 * Drop-in replacement for the `miraclesproof-admin` Worker so that
 * https://miraclesp.xyz/#admin can sign in, read, and publish live edits
 * (banner, hero eyebrow, hero lead, featured saint) without storing any
 * passwords or secrets in GitHub.
 *
 * Required Cloudflare Secret (Settings -> Variables and Secrets):
 *   - ADMIN_PASS      (also accepts legacy ADMIN_PASSWORD)
 *
 * Recommended Cloudflare Secrets:
 *   - ADMIN_USER      (also accepts legacy ADMIN_USERNAME; restricts username)
 *   - SESSION_SECRET  (random 32+ char string for HMAC-SHA256 session tokens)
 *
 * Optional KV Binding (Settings -> Bindings -> KV Namespace):
 *   - SITE_CONFIG     (persists published live edits across visitors)
 *
 * Zero hardcoded passwords, zero unsafe sinks, strict CORS for miraclesp.xyz.
 */

const ALLOWED_ORIGINS = new Set([
  'https://miraclesp.xyz',
  'https://www.miraclesp.xyz',
]);

const DEFAULT_ORIGIN = 'https://miraclesp.xyz';
const CONFIG_KEY = 'site_config';
const SESSION_TTL_SECONDS = 4 * 60 * 60; // 4 hours
const MAX_BODY_BYTES = 8 * 1024;

const enc = new TextEncoder();
const dec = new TextDecoder();

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN;
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function isOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  return ALLOWED_ORIGINS.has(origin);
}

function jsonResponse(request, payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders(request),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function stripCtrl(value) {
  return String(value || '').replace(/[\u0000-\u001F\u007F]/g, '');
}

function sanitizeConfig(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    banner: stripCtrl(src.banner).trim().slice(0, 160),
    eyebrow: stripCtrl(src.eyebrow).trim().slice(0, 70),
    lead: stripCtrl(src.lead).trim().slice(0, 320),
    spotlight: stripCtrl(src.spotlight).trim().slice(0, 80),
    updatedAt: new Date().toISOString(),
  };
}

async function sha256Bytes(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(value || '')));
  return new Uint8Array(digest);
}

async function timingSafeEqualText(a, b) {
  const [da, db] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < da.length; i += 1) {
    diff |= da[i] ^ db[i];
  }
  return diff === 0;
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signToken(payload, secret) {
  const body = toBase64Url(enc.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sigPart] = parts;
  if (!body || !sigPart) return null;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigPart);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(dec.decode(fromBase64Url(body)));
    const now = Math.floor(Date.now() / 1000);
    if (!payload || typeof payload.exp !== 'number' || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

async function readJsonBody(request) {
  const lenHeader = Number(request.headers.get('Content-Length') || '0');
  if (lenHeader > MAX_BODY_BYTES) {
    return { error: 'Request payload too large.', status: 413 };
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return { error: 'Request payload too large.', status: 413 };
  }
  try {
    return { data: JSON.parse(raw) };
  } catch {
    return { error: 'Invalid JSON body.', status: 400 };
  }
}

async function loadConfig(env) {
  if (!env || !env.SITE_CONFIG) return {};
  try {
    const stored = await env.SITE_CONFIG.get(CONFIG_KEY, 'json');
    return stored && typeof stored === 'object' ? stored : {};
  } catch {
    return {};
  }
}

function infoHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>MIRACLESPROOF Admin Worker</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#151613;color:#eeede6;margin:0;padding:32px;display:grid;place-items:center;min-height:100vh;box-sizing:border-box}
    main{max-width:460px;background:#1d1e1a;border:1px solid rgba(238,237,230,.14);border-radius:16px;padding:28px;line-height:1.6}
    h1{margin:0 0 12px;font-size:1.25rem}
    p{margin:0 0 18px;color:#b8b7ae;font-size:.95rem}
    a{display:inline-block;background:#ff5236;color:#151613;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:999px}
  </style>
</head>
<body>
  <main>
    <h1>MIRACLESPROOF Admin API Ready</h1>
    <p>This Cloudflare Worker serves the JSON Admin API (<code>/login</code> and <code>/config</code>) with CORS enabled for <strong>miraclesp.xyz</strong>.</p>
    <a href="https://miraclesp.xyz/#admin">Open Admin Studio &#8599;</a>
  </main>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      if (!isOriginAllowed(request)) {
        return jsonResponse(request, { error: 'Forbidden origin.' }, 403);
      }
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const expectedPass = String(env?.ADMIN_PASS || env?.ADMIN_PASSWORD || '');
    const expectedUser = String(env?.ADMIN_USER || env?.ADMIN_USERNAME || '').trim();
    const sessionSecret = String(env?.SESSION_SECRET || expectedPass);

    // Health / status endpoint
    if (request.method === 'GET' && (path === '/' || path === '/health')) {
      return jsonResponse(request, {
        ok: true,
        service: 'miraclesproof-admin',
        endpoints: ['/config', '/login'],
        passwordConfigured: Boolean(expectedPass),
        userRestricted: Boolean(expectedUser),
        kvBound: Boolean(env?.SITE_CONFIG),
      });
    }

    // Friendly status page if opened directly in a browser tab
    if (request.method === 'GET' && path === '/login') {
      return new Response(infoHtml(), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // Public read of live site overrides (never redirects)
    if (request.method === 'GET' && path === '/config') {
      if (!isOriginAllowed(request)) {
        return jsonResponse(request, { error: 'Forbidden origin.' }, 403);
      }
      const config = await loadConfig(env);
      return jsonResponse(request, config, 200);
    }

    // Login -> returns stateless HMAC-SHA256 bearer token + current config
    if (request.method === 'POST' && path === '/login') {
      if (!isOriginAllowed(request)) {
        return jsonResponse(request, { error: 'Forbidden origin.' }, 403);
      }
      if (!expectedPass) {
        return jsonResponse(
          request,
          { error: 'Worker secret ADMIN_PASS is not set in Cloudflare Dashboard (Settings -> Variables and Secrets).' },
          503
        );
      }
      const parsed = await readJsonBody(request);
      if (parsed.error) return jsonResponse(request, { error: parsed.error }, parsed.status);

      const username = stripCtrl(parsed.data?.username).trim().slice(0, 80);
      const password = String(parsed.data?.password || '').slice(0, 256);
      if (!password) {
        return jsonResponse(request, { error: 'Password is required.' }, 400);
      }

      const passOk = await timingSafeEqualText(password, expectedPass);
      const userOk = expectedUser
        ? await timingSafeEqualText(username, expectedUser)
        : Boolean(username);

      if (!passOk || !userOk) {
        return jsonResponse(request, { error: 'Invalid admin username or password.' }, 401);
      }

      const now = Math.floor(Date.now() / 1000);
      const token = await signToken(
        { sub: username || 'admin', iat: now, exp: now + SESSION_TTL_SECONDS },
        sessionSecret
      );
      const config = await loadConfig(env);
      return jsonResponse(request, { token, config, kvBound: Boolean(env?.SITE_CONFIG) }, 200);
    }

    // Authenticated save of live site overrides
    if (request.method === 'POST' && path === '/config') {
      if (!isOriginAllowed(request)) {
        return jsonResponse(request, { error: 'Forbidden origin.' }, 403);
      }
      if (!expectedPass) {
        return jsonResponse(request, { error: 'Worker secret ADMIN_PASS is not set.' }, 503);
      }
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const session = await verifyToken(token, sessionSecret);
      if (!session) {
        return jsonResponse(request, { error: 'Session expired or invalid. Please sign in again.' }, 401);
      }
      if (!env?.SITE_CONFIG) {
        return jsonResponse(
          request,
          { error: 'KV namespace binding SITE_CONFIG is not attached yet. Add it under Worker Settings -> Bindings to save live edits.' },
          503
        );
      }
      const parsed = await readJsonBody(request);
      if (parsed.error) return jsonResponse(request, { error: parsed.error }, parsed.status);

      const config = sanitizeConfig(parsed.data);
      await env.SITE_CONFIG.put(CONFIG_KEY, JSON.stringify(config));
      return jsonResponse(request, { ok: true, config }, 200);
    }

    return jsonResponse(request, { error: 'Not Found' }, 404);
  },
};
