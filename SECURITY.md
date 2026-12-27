# Security Policy

Thank you for helping keep **MIRACLESPROOF** (`miraclesp.xyz`) safe and trustworthy.

## Security Architecture
- **Static frontend, zero secrets in GitHub:** All HTML, CSS, JavaScript, and public datasets live on GitHub Pages with **zero** hardcoded API keys, passwords, or private tokens.
- **Hardened CSP & browser guards:**
  - `Content-Security-Policy` with `upgrade-insecure-requests`, strict `object-src 'none'`, `base-uri 'self'`, and explicit host allowlists.
  - `<meta name="referrer" content="strict-origin-when-cross-origin" />`.
  - All external links with `target="_blank"` enforce `rel="noopener noreferrer"`.
- **XSS & URL sanitization:**
  - Every dynamic string is HTML-escaped (`escapeHtml` / `esc`) and control-character stripped (`stripCtrl`).
  - `safeHttpUrl()` and `safeUrl()` strictly enforce `https://` for external URLs and block `javascript:`, `data:`, `vbscript:`, and protocol-relative (`//`) bypasses.
  - `safeWikiLang()` strictly validates Wikipedia subdomain codes.
  - All network fetches use `AbortController` timeouts to prevent hanging requests.
- **Isolated optional Cloudflare Workers:**
  - **Ask MIRACLESPROOF AI** (`miraclesproof-ai`) holds the upstream LLM API key exclusively in Cloudflare encrypted Secrets.
  - **Admin Studio** (`miraclesproof-admin`) is completely optional and never stores credentials in GitHub — authentication uses constant-time SHA-256 verification against Cloudflare Secrets, HMAC-SHA256 signed 24-hour session tokens, and strict `https://miraclesp.xyz` CORS. Password fields are cleared immediately on submit.
- **Automated CI security checks:** GitHub Actions validates JS syntax across all modules, checks dataset integrity (`SAINTS`, `extended-saints.json`, `catalog-10k.json`, `vatican.json`, `councils.js`, 73 Bible books), blocks leaked secret patterns, blocks dangerous JS sinks & inline handlers, and enforces HTTPS and `rel="noopener noreferrer"`.

## Reporting a Vulnerability
Please report any suspected security issue via a private GitHub Security Advisory on the repository:
`https://github.com/jionuj/Muracles-p/security/advisories/new`

Or contact the maintainer on Instagram: `@_NYNOAH_`.
We aim to acknowledge reports within 72 hours.
