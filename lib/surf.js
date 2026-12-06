// Display helpers for the wind (colour, weight, label) and the best-window search over ratings.
// The ratings themselves are computed by the server (functions/_lib/surf.js) and sent with the forecasts.
(function (root) {
  "use strict";

  var KIND_LABEL = {
    glassy: "glassy", offshore: "offshore", "cross-off": "side-off",
    cross: "side-shore", "cross-on": "side-on", onshore: "onshore",
  };

  function windClass(speed, kind) { return speed < 5 ? "glassy" : kind; }

  function windStrength(speed) {
    if (speed < 10) return "calm";
    if (speed < 18) return "light";
    if (speed < 28) return "fresh";
    return "strong";
  }

  function windWeight(speed) {
    if (speed < 10) return 400;
    if (speed < 20) return 600;
    if (speed < 30) return 800;
    return 900;
  }

  // Best run of `len` consecutive points (by mean rating) among points that pass `keep`.
  function bestWindow(points, keep, len) {
    var best = null;
    for (var i = 0; i + len <= points.length; i++) {
      var ok = true, sum = 0;
      for (var j = i; j < i + len; j++) {
        if (!keep(points[j])) { ok = false; break; }
        sum += points[j].r;
      }
      if (ok && (!best || sum / len > best.score)) best = { start: i, end: i + len - 1, score: sum / len };
    }
    return best;
  }

  root.Surf = { KIND_LABEL: KIND_LABEL, windClass: windClass, windStrength: windStrength, windWeight: windWeight, bestWindow: bestWindow };
})(window);
