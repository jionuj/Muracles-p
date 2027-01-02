# Cloudflare Free Plan Security Hardening for `miraclesp.xyz`

Live check on **30 December 2026** confirmed `miraclesp.xyz` is already proxied through Cloudflare (`marty.ns.cloudflare.com`, `serena.ns.cloudflare.com`), redirects HTTP & `www` → `https://miraclesp.xyz/` (`301`), sends `Strict-Transport-Security: max-age=31556952`, and has SPF & DMARC records.

Apply the steps below in **Cloudflare Dashboard → `miraclesp.xyz`** (all included in the **Free Plan**) to close the remaining HTTP-header, WAF, and DNS gaps.

---

## 1. Add Missing HTTP Security Headers (Transform Rule)
Right now GitHub Pages does not send `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, or an HTTP `Content-Security-Policy` header (`frame-ancestors 'none'` only works in an HTTP header, not `<meta>`).

Go to **Rules → Overview → Create rule → Response Header Transform Rule**
- **Name:** `MIRACLESPROOF Security Headers`
- **When incoming requests match:** All incoming requests
- **Set static** these headers:
  - `X-Content-Type-Options` = `nosniff`
  - `X-Frame-Options` = `DENY`
  - `Referrer-Policy` = `strict-origin-when-cross-origin`
  - `Permissions-Policy` = `camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()`
  - `Cross-Origin-Opener-Policy` = `same-origin`
  - `Strict-Transport-Security` = `max-age=31556952; includeSubDomains`
  - `Content-Security-Policy` = `upgrade-insecure-requests; default-src 'self' https://miraclesp.xyz https://*.translate.goog; script-src 'self' 'unsafe-inline' https://miraclesp.xyz https://*.translate.goog https://translate.google.com https://translate.googleapis.com https://translate-pa.googleapis.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://miraclesp.xyz https://fonts.googleapis.com https://www.gstatic.com https://translate.googleapis.com; font-src 'self' https://miraclesp.xyz https://fonts.gstatic.com data:; img-src 'self' data: https://miraclesp.xyz https://*.translate.goog https://upload.wikimedia.org https://thumb.wikimedia.org https://www.gstatic.com https://translate.google.com https://translate.googleapis.com https://fonts.gstatic.com; connect-src 'self' https://miraclesp.xyz https://*.translate.goog https://miraclesproof-ai.jionuj09.workers.dev https://miraclesproof-admin.jionuj09.workers.dev https://*.wikipedia.org https://api.getbible.net https://bible-api.com https://translate.google.com https://translate.googleapis.com https://translate-pa.googleapis.com; frame-src 'self' https://translate.google.com https://translate.googleapis.com https://*.translate.goog; frame-ancestors 'none'; object-src 'none'; base-uri 'self' https://miraclesp.xyz; form-action 'self' https://*.translate.goog`
- *(Optional cleanup)* **Remove** `x-github-request-id` and `x-served-by` headers.

*(If you later migrate from GitHub Pages to **Cloudflare Workers Static Assets**, `_headers` in this repo applies all of those headers automatically!)*

---

## 2. WAF Custom Rules (Free Plan — 5 free rules)
Go to **Security → WAF → Custom rules → Create rule**:

### Rule 1 — Block Exploit & Scanner Probes
- **Action:** `Block`
- **Expression (Edit expression):**
```text
(http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or (http.request.uri.path contains "/wp-admin") or (http.request.uri.path contains "/wp-login") or (http.request.uri.path contains "/xmlrpc.php") or (http.request.uri.path contains "/phpmyadmin") or (http.request.uri.path contains "/.aws") or (http.request.uri.path ends_with ".php") or (http.request.uri.path ends_with ".asp") or (http.request.uri.path ends_with ".sql")
```

### Rule 2 — Allow Only Read Methods on Static Site
- **Action:** `Block`
- **Expression:**
```text
not http.request.method in {"GET" "HEAD" "OPTIONS"}
```

### Rule 3 — Protect JSON Datasets from Rapid Scraping (Managed Challenge)
- **Action:** `Managed Challenge` *(do NOT block search engines — Cloudflare allows verified bots automatically)*
- **Expression:**
```text
(http.request.uri.path starts_with "/data/") and (not cf.client.bot) and (http.referer eq "")
```
*(Skip Rule 3 if you want direct API/curl reads of `/data/*.json` to keep working without a browser referer.)*

---

## 3. SSL/TLS & Bot Settings (Free Plan)
- **SSL/TLS → Overview:** `Full (strict)`
- **SSL/TLS → Edge Certificates:**
  - `Always Use HTTPS`: **ON**
  - `Minimum TLS Version`: **TLS 1.2**
  - `Automatic HTTPS Rewrites`: **ON**
  - `Opportunistic Encryption`: **ON**
- **Security → Bots:** `Bot Fight Mode`: **ON**
- **Security → Settings:**
  - `Security Level`: **Medium**
  - `Browser Integrity Check`: **ON**

---

## 4. DNS & Email Anti-Spoofing Hardening
Currently `CAA` has **0 records** and `_dmarc.miraclesp.xyz` still sends reports to GoDaddy (`dmarc_rua@onsecureserver.net`).

1. **Add `CAA` records** (prevents unauthorized Certificate Authorities from issuing certs for `miraclesp.xyz`):
   - Type `CAA`, Name `@`, Tag `issue`, Value `"letsencrypt.org"`
   - Type `CAA`, Name `@`, Tag `issue`, Value `"pki.goog"`
   - Type `CAA`, Name `@`, Tag `issue`, Value `"ssl.com"`
2. **DMARC (`TXT _dmarc`)**: If you do not send email from `@miraclesp.xyz`, remove the old GoDaddy `rua` address and tighten `p=quarantine` → `p=reject`:
   - `v=DMARC1; p=reject; adkim=s; aspf=s`
   *(Keep `v=spf1 include:_spf.mx.cloudflare.net ~all` if using Cloudflare Email Routing.)*
3. **DNSSEC**: Only enable **after** turning it on in Cloudflare and immediately pasting the exact `DS` record (`Key Tag`, `Algorithm`, `Digest Type`, `Digest`) into GoDaddy so there is zero outage.

---

## 5. Optional: Move Hosting to Cloudflare Workers Static Assets
Cloudflare recommends **Workers + Workers Static Assets** for static sites when you want edge-native `_headers` enforcement, zero origin-header leakage, and unified Worker APIs (`miraclesproof-ai` + static site under one account).

---

## 6. Admin Studio Worker (`miraclesproof-admin`)
If `https://miraclesp.xyz/#admin` shows a CORS or JSON API mismatch error, replace the Worker code in **Cloudflare Dashboard → Workers & Pages → `miraclesproof-admin`** with [`cloudflare/admin-worker.js`](./cloudflare/admin-worker.js) and follow the 3-step setup guide in [`cloudflare/README.md`](./cloudflare/README.md).

