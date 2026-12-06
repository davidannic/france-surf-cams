// Device limit per subscriber, on top of Cloudflare Access (which does the login).
//
// Access tells the site who is connected (Cf-Access-Authenticated-User-Email). Each browser gets a
// random id in a cookie; the ids of each email are kept in the DEVICES KV namespace. Opening the
// page on a new device registers it and, past MAX_DEVICES (default 2), drops the device used least
// recently. The page asks /__session every few minutes, so a dropped device stops its videos.
//
// Settings (Pages project → Settings): KV binding DEVICES, text variables ADMIN_EMAILS (comma
// separated, not limited, can open /__admin) and optionally MAX_DEVICES. Without the KV binding the
// limit is off and the site works as before.

const COOKIE = "fsc_dev";
const COOKIE_AGE = 400 * 24 * 3600;     // the longest browsers keep a cookie
const TOUCH_MS = 3600 * 1000;           // refresh "last seen" at most once an hour (KV writes are limited)
const DAY = 24 * 3600 * 1000;

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const email = (request.headers.get("Cf-Access-Authenticated-User-Email") || "").trim().toLowerCase();
  // Every request should come through Access; without an identity, don't serve anything.
  if (!email) return page("Accès réservé", "<p>Ce site est réservé aux abonnés.</p>", 403);

  const kv = env.DEVICES;
  const admins = String(env.ADMIN_EMAILS || "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const isAdmin = admins.includes(email);
  const max = Math.max(1, parseInt(env.MAX_DEVICES || "2", 10) || 2);

  if (url.pathname === "/__admin") {
    return isAdmin ? admin(request, url, kv, max) : page("Accès réservé", "<p>Cette page est réservée à l'administrateur.</p>", 403);
  }
  if (!kv || isAdmin) return url.pathname === "/__session" ? json({ ok: true }) : next();

  let id = readCookie(request, COOKIE);
  let newCookie = null;
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
    id = crypto.randomUUID();
    newCookie = `${COOKIE}=${id}; Path=/; Max-Age=${COOKIE_AGE}; HttpOnly; Secure; SameSite=Lax`;
  }
  const key = "dev:" + email;
  const rec = (await kv.get(key, "json")) || { devices: [] };
  const mine = rec.devices.find((d) => d.id === id);

  // Periodic check from the page: a device that was dropped is told so (it can reopen the page to come back).
  if (url.pathname === "/__session") return mine ? json({ ok: true }) : json({ ok: false, evicted: true, max }, 401);

  const now = Date.now();
  let changed = false;
  if (mine) {
    if (now - mine.last > TOUCH_MS) { mine.last = now; changed = true; }
  } else {
    rec.devices.push({ id, label: deviceLabel(request.headers.get("User-Agent") || ""), first: now, last: now });
    changed = true;
  }
  if (changed) {
    rec.devices.sort((a, b) => b.last - a.last);
    rec.devices = rec.devices.slice(0, max);
    await kv.put(key, JSON.stringify(rec));
  }

  const res = await next();
  if (!newCookie) return res;
  const out = new Response(res.body, res);
  out.headers.append("Set-Cookie", newCookie);
  return out;
}

// ── admin page: devices of every subscriber, with reset buttons ──
async function admin(request, url, kv, max) {
  if (!kv) {
    return page("Appareils", "<p>Le stockage <code>DEVICES</code> n'est pas encore relié au projet : la limite d'appareils est désactivée.</p>", 200);
  }
  if (request.method === "POST") {
    // Only from this page (Access cookies are sent cross-site on top-level POSTs).
    if (request.headers.get("Origin") !== url.origin) return page("Refusé", "<p>Requête refusée.</p>", 403);
    const form = await request.formData();
    const email = String(form.get("email") || "").toLowerCase();
    const dev = String(form.get("device") || "");
    if (email) {
      const key = "dev:" + email;
      if (dev) {
        const rec = (await kv.get(key, "json")) || { devices: [] };
        rec.devices = rec.devices.filter((d) => d.id !== dev);
        rec.devices.length ? await kv.put(key, JSON.stringify(rec)) : await kv.delete(key);
      } else {
        await kv.delete(key);
      }
    }
    return new Response(null, { status: 303, headers: { Location: "/__admin", "Cache-Control": "no-store" } });
  }

  const keys = [];
  let cursor;
  do {
    const r = await kv.list({ prefix: "dev:", cursor });
    keys.push(...r.keys.map((k) => k.name));
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  const rows = await Promise.all(keys.map(async (k) => [k.slice(4), (await kv.get(k, "json")) || { devices: [] }]));
  rows.sort((a, b) => a[0].localeCompare(b[0]));

  const now = Date.now();
  const ago = (t) => {
    const d = now - t;
    if (d < 2 * 3600 * 1000) return "il y a moins de 2 h";
    if (d < DAY) return "il y a " + Math.round(d / 3600000) + " h";
    return "il y a " + Math.round(d / DAY) + " j";
  };
  const body = rows.length ? rows.map(([email, rec]) => `
    <section class="sub">
      <div class="head"><b>${esc(email)}</b><span class="n">${rec.devices.length} / ${max}</span>
        <form method="post"><input type="hidden" name="email" value="${esc(email)}"><button>Tout remettre à zéro</button></form></div>
      <ul>${rec.devices.map((d) => `<li><span>${esc(d.label)}</span><span class="muted">vu ${ago(d.last)} · ajouté ${ago(d.first)}</span>
        <form method="post"><input type="hidden" name="email" value="${esc(email)}"><input type="hidden" name="device" value="${esc(d.id)}"><button class="ghost">Retirer</button></form></li>`).join("")}</ul>
    </section>`).join("") : "<p>Aucun appareil enregistré pour l'instant.</p>";

  return page("Appareils des abonnés",
    `<p class="muted">Limite : ${max} appareils par abonné. Un nouvel appareil remplace celui utilisé le moins récemment.
     Retirer un appareil le déconnecte d'ici quelques minutes ; s'il rouvre le site, il reprend une place.
     Les administrateurs ne sont pas limités. Les changements mettent jusqu'à une minute à s'appliquer.</p>${body}
     <p><a href="/">← Retour au site</a></p>`, 200);
}

// "iPhone · Safari", "Windows · Chrome"… (iPads usually say "Mac").
function deviceLabel(ua) {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Macintosh|Mac OS X/.test(ua) ? "Mac ou iPad" : /Windows/.test(ua) ? "Windows" : /Linux|CrOS/.test(ua) ? "Linux" : "Appareil";
  const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return br ? os + " · " + br : os;
}

function readCookie(request, name) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function page(title, inner, status) {
  return new Response(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · France Surf Cams</title>
<style>
:root{--bg:#0a1114;--panel:#0f191d;--line:#1f3239;--text:#dbe7e9;--muted:#7891a0;--accent:#2dd4bf;--accent-ink:#032a25;--bad:#f2645a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:28px 16px 48px;display:flex;flex-direction:column;gap:14px}
h1{margin:0;font-size:22px;letter-spacing:.5px}a{color:var(--accent)}.muted{color:var(--muted)}code{font-family:ui-monospace,Menlo,Consolas,monospace}
.sub{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.head{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.head b{margin-right:auto;overflow-wrap:anywhere}
.n{font-family:ui-monospace,Menlo,Consolas,monospace;color:var(--accent)}
ul{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
li{display:flex;gap:10px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:6px}li span:first-child{margin-right:auto}
form{margin:0}button{font:inherit;color:var(--accent-ink);background:var(--accent);border:0;border-radius:8px;padding:6px 12px;min-height:36px;cursor:pointer}
button.ghost{background:transparent;color:var(--bad);border:1px solid var(--bad)}
</style></head><body><main><h1>${esc(title)}</h1>${inner}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
