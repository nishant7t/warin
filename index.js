// src/index.js
// This replaces server.js. Runs on Cloudflare Workers via Hono instead of Express,
// and uses KV instead of an in-memory object (Workers don't keep memory between requests).

import { Hono } from "hono";
import { cors } from "hono/cors";
import { ROUTES } from "./checkpoints.js";
import { buildRouteStatus } from "./geofence.js";

const app = new Hono();

app.use("*", cors());

// ---- helper: read/write the {latest, previous} object for a route from KV ----
async function getPingRecord(env, routeKey) {
  const raw = await env.PING_STORE.get(routeKey);
  return raw ? JSON.parse(raw) : { latest: null, previous: null };
}

async function setPingRecord(env, routeKey, record) {
  await env.PING_STORE.put(routeKey, JSON.stringify(record));
}

// ---- INGESTION: GPS devices / phones POST here ----
// Body: { routeKey: "dehu" | "alandi", lat: number, lng: number, deviceId: string }
app.post("/api/location", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ error: "invalid JSON body" }, 400);

  const { routeKey, lat, lng, deviceId } = body;

  if (!routeKey || !ROUTES[routeKey]) {
    return c.json({ error: "routeKey must be 'dehu' or 'alandi'" }, 400);
  }
  if (typeof lat !== "number" || typeof lng !== "number") {
    return c.json({ error: "lat and lng must be numbers" }, 400);
  }

  const ping = { lat, lng, deviceId: deviceId || "unknown", timestamp: Date.now() };

  const existing = await getPingRecord(c.env, routeKey);
  const updated = { latest: ping, previous: existing.latest };
  await setPingRecord(c.env, routeKey, updated);

  // Track last sync time system-wide
  await c.env.PING_STORE.put("_lastSync", String(Date.now()));

  return c.json({ ok: true, received: ping });
});

// ---- READ: dashboard fetches this instead of data.json ----
app.get("/api/wari/:route", async (c) => {
  const routeKey = c.req.param("route");
  if (!ROUTES[routeKey]) {
    return c.json({ error: "unknown route" }, 404);
  }

  const { latest, previous } = await getPingRecord(c.env, routeKey);
  if (!latest) {
    return c.json({ error: "no position data yet for this route" }, 503);
  }

  const routeStatus = buildRouteStatus(routeKey, latest, previous);
  const lastSync = await c.env.PING_STORE.get("_lastSync");

  return c.json({
    systemStatus: {
      syncedSecondsAgo: lastSync ? Math.round((Date.now() - Number(lastSync)) / 1000) : null
    },
    route: routeStatus
  });
});

// Convenience: both routes in one call, matching the original data.json shape
app.get("/api/wari", async (c) => {
  const result = { systemStatus: {}, routes: {} };
  let anyData = false;

  for (const routeKey of Object.keys(ROUTES)) {
    const { latest, previous } = await getPingRecord(c.env, routeKey);
    if (latest) {
      anyData = true;
      result.routes[routeKey] = buildRouteStatus(routeKey, latest, previous);
    }
  }

  const lastSync = await c.env.PING_STORE.get("_lastSync");
  result.systemStatus = {
    syncedSecondsAgo: lastSync ? Math.round((Date.now() - Number(lastSync)) / 1000) : null
  };

  if (!anyData) return c.json({ error: "no position data yet for any route" }, 503);
  return c.json(result);
});

app.get("/", (c) => {
  return c.json({
    status: "Wari tracking backend running on Cloudflare Workers",
    endpoints: ["/api/location (POST)", "/api/wari/:route (GET)", "/api/wari (GET)"]
  });
});

export default app;
