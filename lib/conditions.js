// Forecasts and surf ratings from the site's server (/api/conditions, see functions/api/conditions.js),
// in a few parts loaded side by side. Kept for an hour on the device. Exposed as window.Conditions.
(function (root) {
  "use strict";

  var CACHE_KEY = "fsc_conditions_v3";
  var CACHE_MS = 3600 * 1000;

  function getPart(i, force) {
    return fetch("/api/conditions?part=" + i + (force ? "&fresh=1" : ""), { credentials: "same-origin" }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "serveur " + r.status);
        return j;
      });
    });
  }

  // Reused only if fresh and it covers every town (the town list changes with the camera list).
  function readCache(towns) {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (!c || Date.now() - c.loaded >= CACHE_MS) return null;
      var complete = Object.keys(towns).every(function (n) { return towns[n].lat == null || c.towns[n]; });
      return complete ? c : null;
    } catch (e) {}
    return null;
  }
  function writeCache(data) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) {}
  }

  function load(towns, parts, force) {
    var cached = !force && readCache(towns);
    if (cached) return Promise.resolve(cached);
    // Two parts at a time: the forecast service refuses bursts of requests.
    var res = [], nextPart = 0;
    function worker() {
      if (nextPart >= parts) return Promise.resolve();
      var i = nextPart++;
      return getPart(i, force).then(function (p) { res[i] = p; return worker(); });
    }
    return Promise.all([worker(), worker()]).then(function () {
      var out = { at: Date.now(), loaded: Date.now(), towns: {} };
      res.forEach(function (p) {
        out.at = Math.min(out.at, p.at);
        Object.keys(p.towns).forEach(function (n) { out.towns[n] = p.towns[n]; });
      });
      writeCache(out);
      return out;
    });
  }

  root.Conditions = { load: load };
})(window);
