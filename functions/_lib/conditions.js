// Fetches swell, wind and tide forecasts from Open-Meteo (free, no key) and reduces them to a compact
// per-town structure, with the surf rating of each point. Server-only (Pages Functions, /api/conditions).
import { rating, windKind } from "./surf.js";

var MARINE = "https://marine-api.open-meteo.com/v1/marine";
var FORECAST = "https://api.open-meteo.com/v1/forecast";
var DAYS = 7;
var STEP = 3;      // hours between timeline points
// Towns per /api/conditions part: one Open-Meteo request each, small enough for the Functions CPU limit.
export const PART = 16;

// French tide coefficients are defined at Brest: coef = 100 × range / 6.1 m.
// Open-Meteo's tide model under-reads the Brest range by ~4 % (checked against
// SHOM coefficients for 4–10 Dec 2026: mean ratio 1.041, sd 0.014).
var BREST = [48.38, -4.50];
var BREST_RANGE_FIX = 1.041;
var COEF_UNIT_RANGE = 6.1;

function round1(v) { return v == null ? null : Math.round(v * 10) / 10; }
function roundInt(v) { return v == null ? null : Math.round(v); }

// Local "YYYY-MM-DDTHH:MM" + utc offset → epoch ms.
function epoch(local, offsetSec) {
  return Date.parse(local + ":00Z") - offsetSec * 1000;
}
function localString(ms, offsetSec) {
  return new Date(ms + offsetSec * 1000).toISOString().slice(0, 16);
}

// Open-Meteo answers 429 when too many requests arrive at once: wait a little and try again.
async function getJson(url) {
  var res;
  for (var attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(function (r) { setTimeout(r, 700 * attempt + Math.random() * 500); });
    res = await fetch(url);
    if (res.status !== 429 && res.status < 500) break;
  }
  if (!res.ok) throw new Error("Open-Meteo " + res.status);
  var j = await res.json();
  return Array.isArray(j) ? j : [j];
}

function coords(list) {
  return "latitude=" + list.map(function (t) { return t.lat; }).join(",") +
    "&longitude=" + list.map(function (t) { return t.lon; }).join(",");
}

// High and low waters from a sea-level series, refined with a parabola through each turning point.
export function extremes(times, levels, stepMs, offsetSec) {
  var out = [];
  for (var i = 1; i < levels.length - 1; i++) {
    var a = levels[i - 1], b = levels[i], c = levels[i + 1];
    if (a == null || b == null || c == null) continue;
    var hi = b >= a && b > c, lo = b <= a && b < c;
    if (!hi && !lo) continue;
    var k = (a + c - 2 * b) / 2, m = (c - a) / 2;
    var dx = k ? -m / (2 * k) : 0;
    var h = k ? b - (m * m) / (4 * k) : b;
    var t = epoch(times[i], offsetSec) + dx * stepMs;
    out.push({ t: t, h: h, hi: hi });
  }
  return out;
}

async function brestCoefficients() {
  var url = MARINE + "?latitude=" + BREST[0] + "&longitude=" + BREST[1] +
    "&minutely_15=sea_level_height_msl&timezone=Europe%2FParis&forecast_days=" + DAYS + "&cell_selection=sea";
  var j = (await getJson(url))[0];
  var ex = extremes(j.minutely_15.time, j.minutely_15.sea_level_height_msl, 15 * 60000, j.utc_offset_seconds);
  var out = [];
  ex.forEach(function (e, i) {
    if (!e.hi) return;
    var lows = [ex[i - 1], ex[i + 1]].filter(function (x) { return x && !x.hi; });
    if (!lows.length) return;
    var range = e.h - Math.min.apply(null, lows.map(function (x) { return x.h; }));
    out.push({ t: e.t, coef: Math.round((range * BREST_RANGE_FIX / COEF_UNIT_RANGE) * 100) });
  });
  return out;
}

function nearestCoef(t, coefs) {
  var best = null;
  coefs.forEach(function (c) { if (!best || Math.abs(c.t - t) < Math.abs(best.t - t)) best = c; });
  return best && Math.abs(best.t - t) < 9 * 3600000 ? best.coef : null;
}

async function fetchChunk(list) {
  var q = coords(list) + "&timezone=auto&forecast_days=" + DAYS;
  var marine = getJson(MARINE + "?" + q + "&cell_selection=sea" +
    "&hourly=wave_height,wave_period,wave_direction,sea_level_height_msl");
  // Météo-France (AROME/ARPEGE) only covers ~4 days: Open-Meteo's default model fills the rest.
  var wind = getJson(FORECAST + "?" + q + "&models=" + MODELS.join(",") +
    "&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m" +
    "&daily=sunrise,sunset,temperature_2m_min,temperature_2m_max,weather_code");
  return Promise.all([marine, wind]);
}

var MODELS = ["meteofrance_seamless", "best_match"];

// One series from a multi-model answer: the first model that has a value, hour by hour.
function series(block, name) {
  var lists = MODELS.map(function (m) { return block[name + "_" + m]; }).filter(Boolean);
  if (block[name]) lists.unshift(block[name]);
  return block.time.map(function (_, i) {
    for (var k = 0; k < lists.length; k++) if (lists[k][i] != null) return lists[k][i];
    return null;
  });
}

function reduceTown(m, w, coefs, face) {
  var off = m.utc_offset_seconds;
  var H = m.hourly;
  var W = { ws: series(w.hourly, "wind_speed_10m"), wd: series(w.hourly, "wind_direction_10m"), wg: series(w.hourly, "wind_gusts_10m") };
  var t = { off: off, t0: H.time[0], step: STEP, h: [], p: [], d: [], ws: [], wd: [], wg: [], r: [], k: [], tide: [], sun: [], wx: [] };
  for (var i = 0; i < H.time.length; i += STEP) {
    t.h.push(round1(H.wave_height[i]));
    t.p.push(roundInt(H.wave_period[i]));
    t.d.push(roundInt(H.wave_direction[i]));
    // The wind series is aligned on the same local hours (same location, same timezone).
    t.ws.push(roundInt(W.ws[i]));
    t.wd.push(roundInt(W.wd[i]));
    t.wg.push(roundInt(W.wg[i]));
    // Rating 0..5, and how the wind meets the beach (offshore, side-shore…) for the colours and labels.
    var h = round1(H.wave_height[i]), ws = roundInt(W.ws[i]), wd = roundInt(W.wd[i]);
    t.r.push(h == null || ws == null || wd == null ? 0 : rating(h, roundInt(H.wave_period[i]), ws, wd, face));
    t.k.push(ws == null || wd == null ? null : windKind(wd, face));
  }
  if (H.sea_level_height_msl && H.sea_level_height_msl.some(function (v) { return v != null; })) {
    extremes(H.time, H.sea_level_height_msl, 3600000, off).forEach(function (e) {
      t.tide.push([localString(e.t, off), round1(e.h), e.hi ? 1 : 0, e.hi ? nearestCoef(e.t, coefs) : null]);
    });
  }
  var D = w.daily;
  var rise = series(D, "sunrise"), set = series(D, "sunset");
  var tmin = series(D, "temperature_2m_min"), tmax = series(D, "temperature_2m_max"), code = series(D, "weather_code");
  for (var d = 0; d < D.time.length; d++) {
    if (rise[d] && set[d]) t.sun.push([D.time[d], rise[d].slice(11), set[d].slice(11)]);
    t.wx.push([D.time[d], roundInt(tmin[d]), roundInt(tmax[d]), code[d]]);
  }
  return t;
}

// Towns with coordinates, sorted by name, split in parts of PART.
export function partNames(towns, part) {
  return Object.keys(towns).filter(function (n) { return towns[n].lat != null; }).sort().slice(part * PART, (part + 1) * PART);
}
export function partCount(towns) {
  return Math.ceil(Object.keys(towns).filter(function (n) { return towns[n].lat != null; }).length / PART);
}

// Forecasts and ratings of one part, as served by /api/conditions.
export async function buildPart(towns, part) {
  var names = partNames(towns, part);
  var both = await Promise.all([brestCoefficients(), fetchChunk(names.map(function (n) { return towns[n]; }))]);
  var coefs = both[0], res = both[1];
  var out = { at: Date.now(), towns: {} };
  names.forEach(function (n, k) { out.towns[n] = reduceTown(res[0][k], res[1][k], coefs, towns[n].face); });
  return out;
}
