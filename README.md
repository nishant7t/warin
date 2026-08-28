# Wari Backend — Cloudflare Workers version

This replaces the old Express `server.js`. It uses **Hono** (a router built for
Workers) and **Cloudflare KV** (instead of an in-memory JS object) to store
the latest GPS ping per route.

## Setup steps

1. Copy this whole `wari-worker` folder into your GitHub repo (replacing your
   old `server.js`, `checkpoints.js`, `geofence.js`, `package.json` — keep
   your existing `mauli-map-clean.html`, `simulate.js`, and the `.ino` file
   as they are for now).

2. Install dependencies:
   ```
   npm install
   ```

3. Install wrangler globally if you don't have it:
   ```
   npm install -g wrangler
   ```

4. Log in to Cloudflare:
   ```
   wrangler login
   ```

5. Create the KV namespace:
   ```
   wrangler kv namespace create PING_STORE
   ```
   This prints something like:
   ```
   [[kv_namespaces]]
   binding = "PING_STORE"
   id = "abcd1234..."
   ```
   Copy that `id` value into `wrangler.toml`, replacing
   `PASTE_YOUR_KV_NAMESPACE_ID_HERE`.

6. Test locally:
   ```
   npm run dev
   ```
   This starts a local dev server (usually http://localhost:8787).
   Try: `curl http://localhost:8787/`

7. Deploy manually (optional, to test before connecting GitHub):
   ```
   npm run deploy
   ```

8. Push everything to GitHub, then in the Cloudflare dashboard:
   **Workers & Pages → Create → Connect to Git** → pick your repo.
   Cloudflare will read `wrangler.toml` and auto-deploy on every push.

9. Once deployed, update `mauli-map-clean.html` (and `simulate.js` if you use
   it) to point at your live Worker URL instead of `http://localhost:4000`,
   e.g. `https://wari-backend.<your-subdomain>.workers.dev`.

## Notes

- `_lastSync` is stored as a special KV key to track when any ping last came in.
- KV writes are eventually consistent (can take a few seconds to propagate
  globally) — fine for pings every 30s / dashboard polling every 10s.
- If you later want ping history or more complex queries, migrate to
  **D1** (Cloudflare's SQL database) instead of KV.
