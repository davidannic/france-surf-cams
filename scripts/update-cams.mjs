// Regenerates ../cams.js from the Viewsurf "surf" and "plage" sections, plus a few
// hand-picked cameras that other sites embed with Viewsurf's public player.
// Usage: node scripts/update-cams.mjs   (Node 18+, no dependencies)

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ORIGIN = "https://www.viewsurf.com";
const SECTIONS = ["surf", "plage"];
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "cams.js");
const DELAY_MS = 400;
const LIST_PASSES = 4;
// Refuse to overwrite cams.js if a run finds far fewer cameras (site down, layout change).
const MIN_KEEP_RATIO = 0.7;

// Zones in coastline order (Atlantic south → north, then the rest).
const ZONES = [
  "Pays Basque", "Landes", "Gironde", "Charentes", "Pays de la Loire",
  "Bretagne", "Normandie", "Hauts-de-France", "Languedoc", "Côte d'Azur", "Corse", "La Réunion",
];

// Viewsurf region slug → zone. Aquitaine is split by town below.
const REGION_ZONE = {
  "poitou-charentes": "Charentes",
  "pays-de-la-loire": "Pays de la Loire",
  "bretagne": "Bretagne",
  "basse-normandie": "Normandie",
  "haute-normandie": "Normandie",
  "nord-pas-de-calais": "Hauts-de-France",
  "picardie": "Hauts-de-France",
  "languedoc-roussillon": "Languedoc",
  "provence-alpes-cote-dazur": "Côte d'Azur",
  "corse": "Corse",
  "la-reunion": "La Réunion",
};

const AQUITAINE_TOWNS = {
  "Pays Basque": ["anglet", "biarritz", "bidart", "guethary", "saint-jean-de-luz", "ciboure", "hendaye"],
  "Landes": ["tarnos", "ondres", "labenne", "capbreton", "soorts-hossegor", "hossegor", "seignosse",
             "vieux-boucau", "moliets", "messanges", "lit-et-mixe", "contis", "mimizan", "biscarrosse", "sanguinet"],
  "Gironde": ["la-teste", "arcachon", "andernos-les-bains", "lege-cap-ferret", "lacanau", "carcans", "hourtin",
              "vendays-montalivet", "soulac"],
};

// Slug prefixes (after "france-") of cameras that aren't on the coast.
const EXCLUDE = [
  "ile-de-france-", "aquitaine-bordeaux-", "aquitaine-arjuzanx-", "aquitaine-orx-", "aquitaine-hourtin-port",
  "basse-normandie-mortain-", "basse-normandie-saint-lo-", "basse-normandie-avranches-",
  "haute-normandie-caudebec-en-caux-", "languedoc-roussillon-les-angles-", "provence-alpes-cote-dazur-miramas-",
  "pays-de-la-loire-la-chevroliere-", "pays-de-la-loire-saint-denis-du-payre-", "la-reunion-saint-philippe-",
];

// Cameras published with Viewsurf's public player (pv.viewsurf.com) on other sites.
const EXTRA = [
  ["Grande Plage (ville) 1", "pv1802", "https://pv.viewsurf.com/1802/Biarritz-Grande-Plage", "https://www.biarritz.fr/les-webcams/grande-plage-1"],
  ["Grande Plage (ville) 2", "pv772", "https://pv.viewsurf.com/772/Biarritz-Grande-Plage", "https://www.biarritz.fr/les-webcams/grande-plage-2"],
  ["Rocher de la Vierge", "pv2398", "https://pv.viewsurf.com/2398/Biarritz-Rocher-de-la-Vierge", "https://www.biarritz.fr/les-webcams/rocher-de-la-la-vierge"],
  ["Côte des Basques", "pv2052", "https://pv.viewsurf.com/2052/Biarritz-Cote-des-basques", "https://www.biarritz.fr/les-webcams/cote-des-basques-panoramique"],
].map(([v, id, pv, page]) => ({ n: `Biarritz ${v}`, town: "Biarritz", v, sec: "surf", z: "Pays Basque", id, t: "live", pv, page }));

// Each zone's expected region in the geocoder, to pick the right town among homonyms.
const ZONE_GEO = {
  "Pays Basque": ["FR", "Nouvelle-Aquitaine"], "Landes": ["FR", "Nouvelle-Aquitaine"],
  "Gironde": ["FR", "Nouvelle-Aquitaine"], "Charentes": ["FR", "Nouvelle-Aquitaine"],
  "Pays de la Loire": ["FR", "Pays de la Loire"], "Bretagne": ["FR", "Bretagne"],
  "Normandie": ["FR", "Normandie"], "Hauts-de-France": ["FR", "Hauts-de-France"],
  "Languedoc": ["FR", "Occitanie"], "Côte d'Azur": ["FR", "Provence-Alpes-Côte d'Azur"],
  "Corse": ["FR", "Corse"], "La Réunion": ["RE", null],
};

// Towns the geocoder can't settle on its own (homonyms in the same region, or camera away from the centre).
// Surf towns use the beach rather than the town centre (wind is taken there).
const COORD_OVERRIDES = {
  "Plouhinec": [47.70, -3.25], // Morbihan, on the Ria d'Étel (not the Finistère Plouhinec)
  "Crozon-Morgat": [48.225, -4.500], "Cherbourg-Octeville": [49.660, -1.580], "La-Hague": [49.715, -1.945],
  "Cap-d'Ail": [43.720, 7.400], "Ile du Levant": [43.030, 6.460],
  "Lacanau": [45.000, -1.200], "Hourtin": [45.220, -1.170], "Carcans": [45.080, -1.190],
  "Vendays-Montalivet": [45.380, -1.160], "Biscarrosse": [44.450, -1.250], "Mimizan": [44.210, -1.300],
  "Moliets-et-Maa": [43.850, -1.390], "Seignosse": [43.690, -1.440], "Soorts-Hossegor": [43.665, -1.440],
  "Capbreton": [43.640, -1.450], "Ondres": [43.570, -1.490], "Pouldreuzic": [47.940, -4.400],
  "Penmarch": [47.810, -4.370],
};

// Direction the main beach faces (towards the open sea), in degrees. Wind blowing from the
// opposite direction is offshore. Rough values for the camera's beach; edit to refine.
const ZONE_FACING = {
  "Pays Basque": 300, "Landes": 270, "Gironde": 270, "Charentes": 250, "Pays de la Loire": 240,
  "Bretagne": 220, "Normandie": 330, "Hauts-de-France": 300, "Languedoc": 120, "Côte d'Azur": 170,
  "Corse": 250, "La Réunion": 280,
};
const FACING = {
  // Pays Basque
  "Anglet": 290, "Biarritz": 290, "Hendaye": 330, "Saint-Jean-de-Luz": 330,
  // Landes, Gironde, Charentes
  "Capbreton": 265, "Soulac-sur-Mer": 285, "La Tremblade": 260, "Les Mathes": 260, "Royan": 200,
  "Saint-Palais-sur-Mer": 220, "Vaux-sur-Mer": 210, "Meschers-sur-Gironde": 200,
  "Saint-Georges-de-Didonne": 220, "Châtelaillon-Plage": 270,
  // Pays de la Loire
  "Bretignolles-sur-Mer": 250, "Les Sables-d'Olonne": 210, "Longeville-sur-Mer": 220,
  "La Tranche-sur-Mer": 200, "La Faute-sur-Mer": 200, "Saint-Gilles-Croix-de-Vie": 250,
  "L'Île-d'Yeu": 220, "Noirmoutier-en-l'Île": 270, "Saint-Brevin-les-Pins": 250,
  "Le Pouliguen": 190, "Le Croisic": 300, "La Turballe": 280,
  // Bretagne
  "Bénodet": 180, "Carnac": 180, "Crozon-Morgat": 140, "Dinard": 330, "Étel": 210, "Fouesnant": 180,
  "Guilvinec": 200, "Île-Tudy": 160, "La Trinité-sur-Mer": 180, "Le Palais": 60, "Paimpol": 60,
  "Penmarch": 250, "Plestin-les-Grèves": 0, "Plobannalec-Lesconil": 180, "Plouhinec": 210,
  "Pont-l'Abbé": 180, "Pouldreuzic": 240, "Saint-Brieuc": 30, "Saint-Gildas-de-Rhuys": 210,
  "Saint-Philibert": 180,
  // Normandie
  "Barneville-Carteret": 260, "Cherbourg-Octeville": 0, "Courseulles-sur-Mer": 0, "Dieppe": 330,
  "Dives-sur-Mer": 350, "Étretat": 320, "La-Hague": 300, "Le Havre": 270, "Les Pieux": 260,
  "Maupertus-sur-Mer": 0, "Pourville": 330, "Quiberville": 340, "Saint-Pierre-du-Mont": 0,
  "Sainte-Adresse": 270, "Siouville-Hague": 270, "Trouville-sur-Mer": 340, "Vains": 270,
  // Hauts-de-France
  "Bray-Dunes": 345, "Dunkerque": 345, "Leffrinckoucke": 345, "Zuydcoote": 345, "Calais": 330,
  "Cucq": 270, "Neufchâtel-Hardelot": 270,
  // Languedoc
  "Agde": 160, "Argelès-sur-Mer": 90, "Banyuls-sur-Mer": 90, "Canet-en-Roussillon": 100,
  "Collioure": 80, "Le Grau-du-Roi": 180, "Leucate": 100, "Marseillan": 150,
  "Palavas-les-Flots": 160, "Port-Vendres": 60,
  // Côte d'Azur
  "Antibes": 120, "Cagnes-sur-Mer": 160, "Cannes": 180, "Cap-d'Ail": 160, "Cassis": 200,
  "Cavalaire-sur-Mer": 120, "Fréjus": 150, "Grimaud": 90, "Ile du Levant": 170, "La Ciotat": 150,
  "La Londe-les-Maures": 180, "Le Lavandou": 170, "Le Pradet": 180, "Menton": 140, "Nice": 180,
  "Saint-Raphaël": 160, "Saint-Tropez": 30, "Sainte-Maxime": 200, "Sanary-sur-Mer": 200,
  "Vallauris": 160,
  // La Réunion
  "Saint-Leu": 270, "Saint-Paul": 300, "La Saline les Bains": 260, "Sainte-Rose": 90,
};

// Towns on a lake, lagoon, bay or harbour: shown with conditions but never ranked as surf spots.
const NOT_SURF = new Set([
  "Sanguinet",             // lac de Cazaux-Sanguinet
  "Frontignan",            // étang d'Ingril
  "Balaruc-les-Bains",     // étang de Thau
  "Meschers-sur-Gironde",  // Gironde estuary
  "Châtelaillon-Plage",    // sheltered bay
  "Saint-Philibert",       // rivière de Crac'h
  "Saint-Brevin-les-Pins", // Loire estuary
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fetch with a few retries on network errors (not on HTTP errors such as 404).
async function fetchRetry(url, opts, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fetch(url, opts); }
    catch (e) { if (i >= tries) throw e; await sleep(1500 * i); }
  }
}

async function get(url) {
  const res = await fetchRetry(url, { headers: { "User-Agent": "Mozilla/5.0 (france-surf-cams list updater)" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

function decode(s) {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
}

function zoneFor(slug) {
  // slug looks like "france-aquitaine-anglet-plage-des-cavaliers"
  const rest = slug.replace(/^france-/, "");
  for (const [region, zone] of Object.entries(REGION_ZONE)) {
    if (rest.startsWith(region + "-")) return zone;
  }
  if (rest.startsWith("aquitaine-")) {
    const town = rest.slice("aquitaine-".length);
    for (const [zone, towns] of Object.entries(AQUITAINE_TOWNS)) {
      if (towns.some((t) => town === t || town.startsWith(t + "-"))) return zone;
    }
  }
  return null;
}

async function previousData() {
  try {
    const window = {};
    new Function("window", await readFile(OUT, "utf8"))(window);
    return { towns: window.TOWNS || {}, cams: window.CAMS || [] };
  } catch { return { towns: {}, cams: [] }; }
}

async function geocode(town, zone) {
  if (COORD_OVERRIDES[town]) return COORD_OVERRIDES[town];
  const [cc, region] = ZONE_GEO[zone] || ["FR", null];
  const url = "https://geocoding-api.open-meteo.com/v1/search?count=20&language=fr&format=json" +
    `&countryCode=${cc}&name=${encodeURIComponent(town)}`;
  let res;
  try { res = await fetchRetry(url); } catch (e) { console.warn(`  geocoding failed for ${town}: ${e.message}`); return null; }
  if (!res.ok) { console.warn(`  geocoding ${res.status} for ${town}`); return null; }
  const hits = ((await res.json()).results || []).filter((r) => !region || (r.admin1 || "").includes(region));
  if (!hits.length) { console.warn(`  no coordinates for ${town} (${zone}) — add it to COORD_OVERRIDES`); return null; }
  if (hits.length > 1) {
    console.warn(`  ${hits.length} places named ${town} in ${region || cc}, using the largest — check COORD_OVERRIDES`);
    hits.sort((a, b) => (b.population || 0) - (a.population || 0));
  }
  return [+hits[0].latitude.toFixed(3), +hits[0].longitude.toFixed(3)];
}

async function buildTowns(cams) {
  const prev = (await previousData()).towns;
  const towns = {};
  for (const c of cams) {
    const t = towns[c.town] || (towns[c.town] = { z: c.z, surf: false });
    if (c.sec === "surf" && !NOT_SURF.has(c.town)) t.surf = true;
  }
  for (const [name, t] of Object.entries(towns)) {
    t.face = FACING[name] ?? ZONE_FACING[t.z] ?? 270;
    let ll = COORD_OVERRIDES[name] || (prev[name] && prev[name].lat != null && [prev[name].lat, prev[name].lon]);
    if (!ll) { ll = await geocode(name, t.z); await sleep(200); }
    if (ll) { t.lat = ll[0]; t.lon = ll[1]; }
  }
  return towns;
}

async function previousCount() {
  try { return ((await readFile(OUT, "utf8")).match(/^ \{/gm) || []).length; } catch { return 0; }
}

async function listPages() {
  const seen = new Set();
  const pages = [];
  for (const section of SECTIONS) {
    // The listing page doesn't always return the same set, so read it a few times and merge.
    let list = "";
    for (let i = 0; i < LIST_PASSES; i++) { list += await get(`${ORIGIN}/univers/${section}`); await sleep(DELAY_MS); }
    const re = new RegExp(`href="((?:https://www\\.viewsurf\\.com)?/univers/${section}/vue/(\\d+)-([a-z0-9-]+))"`, "g");
    for (const [, href, id, slug] of list.matchAll(re)) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (!slug.startsWith("france-")) continue; // e.g. Mauritius
      const rest = slug.slice("france-".length);
      if (EXCLUDE.some((x) => rest.startsWith(x))) continue;
      pages.push({ id: +id, slug, sec: section, url: href.startsWith("http") ? href : ORIGIN + href });
    }
  }
  // The listings only show part of the catalogue at a time: re-check every camera we already know.
  for (const c of (await previousData()).cams) {
    const m = typeof c.page === "string" && c.page.match(/\/univers\/(surf|plage)\/vue\/(\d+)-([a-z0-9-]+)$/);
    if (!m || seen.has(m[2])) continue;
    seen.add(m[2]);
    pages.push({ id: +m[2], slug: m[3], sec: c.sec || m[1], url: c.page });
  }
  return pages;
}

async function main() {
  const pages = await listPages();
  console.log(`${pages.length} coastal cameras listed`);

  const cams = [];
  for (const p of pages) {
    try {
      const html = await get(p.url);
      // <h1>Town <small>View</small></h1>
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)(?:<small>([\s\S]*?)<\/small>)?\s*<\/h1>/);
      const town = h1 ? decode(h1[1]) : p.slug;
      const view = h1 && h1[2] ? decode(h1[2]) : "";
      const name = view ? `${town} ${view}` : town;
      const base = { n: name, town, v: view, sec: p.sec };
      let zone = zoneFor(p.slug);
      if (!zone) { console.warn(`  unknown zone for ${p.slug} — add its town to AQUITAINE_TOWNS`); zone = "Autres"; }

      const player = html.match(/joada\.net\/embeded\/embeded\.html\?([^"']+)/);
      const params = player && new URLSearchParams(player[1].replace(/&amp;/g, "&"));
      const uuid = params && params.get("uuid");
      if (uuid) {
        cams.push({ ...base, z: zone, id: p.id, uuid, t: params.get("type") || "vod", page: p.url });
        console.log(`  ok    ${zone.padEnd(16)} ${name}`);
      } else if (/class="pano-player"/.test(html)) {
        // Photo panorama refreshed every ~20 min: not embeddable, shown as a link card.
        cams.push({ ...base, z: zone, id: p.id, t: "pano", page: p.url });
        console.log(`  pano  ${zone.padEnd(16)} ${name}`);
      } else {
        // Offline / maintenance, or a player we can't embed: keep it as a link card.
        cams.push({ ...base, z: zone, id: p.id, t: "link", page: p.url });
        console.log(`  link  ${zone.padEnd(16)} ${name} (no embeddable player)`);
      }
    } catch (e) {
      console.warn(`  failed: ${p.url} (${e.message})`);
    }
    await sleep(DELAY_MS);
  }
  cams.push(...EXTRA);

  const before = await previousCount();
  if (before && cams.length < before * MIN_KEEP_RATIO) {
    console.error(`Only ${cams.length} cameras found (was ${before}); keeping the existing cams.js.`);
    process.exit(1);
  }

  const order = (z) => { const i = ZONES.indexOf(z); return i < 0 ? ZONES.length : i; };
  cams.sort((a, b) => order(a.z) - order(b.z) || a.n.localeCompare(b.n, "fr"));
  const towns = await buildTowns(cams);

  const out =
    "// Generated by scripts/update-cams.mjs — do not edit by hand.\n" +
    "window.ZONES = " + JSON.stringify(ZONES) + ";\n" +
    "window.TOWNS = {\n" + Object.entries(towns).map(([k, t]) => " " + JSON.stringify(k) + ": " + JSON.stringify(t)).join(",\n") + "\n};\n" +
    "window.CAMS = [\n" + cams.map((c) => " " + JSON.stringify(c)).join(",\n") + "\n];\n";
  await writeFile(OUT, out, "utf8");
  console.log(`Wrote ${cams.length} cameras to ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
