# MIRACLESPROOF Admin Worker Setup (`miraclesproof-admin`)

The site's Admin Studio modal at `https://miraclesp.xyz/#admin` calls the Cloudflare Worker JSON API at:

`https://miraclesproof-admin.jionuj09.workers.dev`

If the Worker is currently running a standalone HTML password form (without CORS headers or JSON endpoints), browsers block the cross-origin request from `miraclesp.xyz`.

## Quick Fix (3 Steps in Cloudflare Dashboard)

1. **Replace the Worker code**
   - Open **Cloudflare Dashboard → Workers & Pages → `miraclesproof-admin` → Edit code**.
   - Replace the existing code with the full contents of [`admin-worker.js`](./admin-worker.js).
   - Click **Deploy**.

2. **Add your private Secrets** *(never commit these to GitHub)*
   - Go to **`miraclesproof-admin` → Settings → Variables and Secrets → Add**.
   - Add Secret **`ADMIN_PASS`** = your chosen strong admin password *(also supports an existing `ADMIN_PASSWORD` secret)*.
   - Add Secret **`ADMIN_USER`** = your chosen admin username *(also supports `ADMIN_USERNAME`; recommended so both username and password are verified)*.
   - *(Recommended)* Add Secret **`SESSION_SECRET`** = a random 32+ character string for signing 4-hour session tokens.

3. **Bind KV for saving live edits** *(optional for login, required for publishing edits)*
   - Open **Storage & Databases → KV → Create** (e.g. name it `MIRACLESPROOF_CONFIG`).
   - Go to **`miraclesproof-admin` → Settings → Bindings → Add → KV namespace**.
   - Set **Variable name** = **`SITE_CONFIG`** and select the namespace you created.
   - Click **Deploy** / **Save**.

## Verify It Works

- Open `https://miraclesproof-admin.jionuj09.workers.dev/health` — you should see JSON:
  ```json
  {
    "ok": true,
    "service": "miraclesproof-admin",
    "endpoints": ["/config", "/login"],
    "passwordConfigured": true,
    "userRestricted": true,
    "kvBound": true
  }
  ```
- Open `https://miraclesp.xyz/#admin` and sign in with your `ADMIN_USER` and `ADMIN_PASS`.
