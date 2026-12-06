// Forecasts and surf ratings, one part of the towns per request (/api/conditions?part=0…).
// Each part is fetched from Open-Meteo at most every 3 hours and kept in the DEVICES KV namespace
// (a few dozen writes a day); if Open-Meteo fails, the last saved forecast is served.
// Saved parts are sent as stored, without parsing them again (Functions have little CPU time).
import { TOWNS } from "../_lib/cams.js";
import { buildPart, partCount, partNames } from "../_lib/conditions.js";

const MAX_AGE = 3 * 3600 * 1000;
const MAX_AGE_FORCED = 30 * 60 * 1000;   // "Actualiser" on the page
const KEEP_S = 3 * 24 * 3600;

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const part = parseInt(url.searchParams.get("part"), 10);
  if (!(part >= 0 && part < partCount(TOWNS))) return reply(JSON.stringify({ error: "part" }), 400);
  const maxAge = url.searchParams.get("fresh") === "1" ? MAX_AGE_FORCED : MAX_AGE;

  const kv = env.DEVICES;
  // The key names the towns of the part, so a new camera list never reuses a part that lacks a town.
  const key = "cond:" + part + ":" + hash(partNames(TOWNS, part).join("|"));
  let saved = null;
  if (kv) {
    try { saved = await kv.getWithMetadata(key); } catch (e) { saved = null; }
    if (saved && saved.value && saved.metadata && Date.now() - saved.metadata.at < maxAge) return reply(saved.value);
  }
  try {
    const fresh = await buildPart(TOWNS, part);
    const body = JSON.stringify(fresh);
    if (kv) waitUntil(kv.put(key, body, { expirationTtl: KEEP_S, metadata: { at: fresh.at } }).catch(() => {}));
    return reply(body);
  } catch (e) {
    if (saved && saved.value) return reply(saved.value);
    return reply(JSON.stringify({ error: e && e.message ? e.message : "Open-Meteo" }), 502);
  }
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function reply(body, status = 200) {
  return new Response(body, {
    status, headers: { "Content-Type": "application/json", "Cache-Control": status === 200 ? "private, max-age=600" : "no-store" },
  });
}
