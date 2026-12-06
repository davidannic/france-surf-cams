// Fetches swell, wind and tide forecasts for every town from Open-Meteo (free, no key, CORS)
// and reduces them to a compact per-town structure. Exposed as window.Conditions.
(function (root) {
  "use strict";

  var MARINE = "https://marine-api.open-meteo.com/v1/marine";
  var FORECAST = "https://api.open-meteo.com/v1/forecast";
  var DAYS = 7;
  var STEP = 3;      // hours between timeline points
  var CHUNK = 40;    // locations per request
  var CACHE_KEY = "fsc_conditions_v2";
  var CACHE_MS = 3 * 3600 * 1000;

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

  async function getJson(url) {
    var res = await fetch(url);
    if (!res.ok) throw new Error("Open-Meteo " + res.status);
    var j = await res.json();
    return Array.isArray(j) ? j : [j];
  }

  function coords(list) {
    return "latitude=" + list.map(function (t) { return t.lat; }).join(",") +
      "&longitude=" + list.map(function (t) { return t.lon; }).join(",");
  }

  // High and low waters from a sea-level series, refined with a parabola through each turning point.
  function extremes(times, levels, stepMs, offsetSec) {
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

  function reduceTown(m, w, coefs) {
    var off = m.utc_offset_seconds;
    var H = m.hourly;
    var W = { ws: series(w.hourly, "wind_speed_10m"), wd: series(w.hourly, "wind_direction_10m"), wg: series(w.hourly, "wind_gusts_10m") };
    var t = { off: off, t0: H.time[0], step: STEP, h: [], p: [], d: [], ws: [], wd: [], wg: [], tide: [], sun: [], wx: [] };
    for (var i = 0; i < H.time.length; i += STEP) {
      t.h.push(round1(H.wave_height[i]));
      t.p.push(roundInt(H.wave_period[i]));
      t.d.push(roundInt(H.wave_direction[i]));
      // The wind series is aligned on the same local hours (same location, same timezone).
      t.ws.push(roundInt(W.ws[i]));
      t.wd.push(roundInt(W.wd[i]));
      t.wg.push(roundInt(W.wg[i]));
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

  async function build(towns) {
    var names = Object.keys(towns).filter(function (n) { return towns[n].lat != null; });
    var coefs = await brestCoefficients();
    var out = { at: Date.now(), towns: {} };
    for (var i = 0; i < names.length; i += CHUNK) {
      var part = names.slice(i, i + CHUNK);
      var res = await fetchChunk(part.map(function (n) { return towns[n]; }));
      part.forEach(function (n, k) { out.towns[n] = reduceTown(res[0][k], res[1][k], coefs); });
    }
    return out;
  }

  // Reused only if fresh and it covers every town (the town list changes when cams.js is regenerated).
  function readCache(towns) {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (!c || Date.now() - c.at >= CACHE_MS) return null;
      var complete = Object.keys(towns).every(function (n) { return towns[n].lat == null || c.towns[n]; });
      return complete ? c : null;
    } catch (e) {}
    return null;
  }
  function writeCache(data) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) {}
  }

  // Cached for 3 hours per device (models update a few times a day).
  async function load(towns, force) {
    var cached = !force && readCache(towns);
    if (cached) return cached;
    var data = await build(towns);
    writeCache(data);
    return data;
  }

  var api = { load: load, build: build, extremes: extremes, epoch: epoch, STEP: STEP, DAYS: DAYS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Conditions = api;
})(typeof window !== "undefined" ? window : globalThis);
