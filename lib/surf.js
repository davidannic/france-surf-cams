// Surf rating rules shared by the page (window.Surf) and the tests (module.exports).
// Speeds in km/h, heights in metres, periods in seconds, directions in degrees
// ("from" direction for wind and swell, "facing" direction for a beach).
(function (root) {
  "use strict";

  // Wind thresholds, from common surf-forecasting guidance:
  // - under ~5 km/h the sea is glassy whatever the direction;
  // - under ~10 km/h even onshore wind leaves it fairly clean;
  // - onshore from ~10 kt (18 km/h) clearly degrades the waves, and blows them out past ~28 km/h;
  // - light-to-moderate offshore (10–25 km/h) is ideal; past ~30 km/h it gets hard to paddle into waves.
  var GLASSY = 5, LIGHT = 10;

  function angleDiff(a, b) {
    return Math.abs(((a - b) % 360 + 540) % 360 - 180);
  }

  // How the wind meets a beach facing `face`: offshore = blowing from the land, i.e. from face + 180°.
  function windKind(windFrom, face) {
    var d = angleDiff(windFrom, face + 180);
    if (d <= 40) return "offshore";
    if (d <= 70) return "cross-off";
    if (d <= 110) return "cross";
    if (d <= 140) return "cross-on";
    return "onshore";
  }

  var KIND_LABEL = {
    glassy: "glassy", offshore: "offshore", "cross-off": "side-off",
    cross: "side-shore", "cross-on": "side-on", onshore: "onshore",
  };

  // Colour class for the wind cell: green good, red bad.
  function windClass(speed, kind) {
    if (speed < GLASSY) return "glassy";
    return kind;
  }

  // Colour of the wind by strength alone (its direction is in the rating, the arrow and the label):
  // greens while it stays light, orange when it gets fresh, red when it is strong.
  function windStrength(speed) {
    if (speed < 10) return "calm";
    if (speed < 18) return "light";
    if (speed < 28) return "fresh";
    return "strong";
  }

  // Heavier type as the wind gets stronger, whatever its direction.
  function windWeight(speed) {
    if (speed < 10) return 400;
    if (speed < 20) return 600;
    if (speed < 30) return 800;
    return 900;
  }

  // 0..1 multiplier applied to the wave score.
  function windFactor(speed, kind) {
    if (speed < GLASSY) return 1;
    if (speed < LIGHT) return kind === "onshore" || kind === "cross-on" ? 0.85 : 1;
    if (kind === "offshore" || kind === "cross-off") {
      if (speed < 25) return 1;
      if (speed < 35) return 0.8;
      if (speed < 45) return 0.55;
      return 0.3;
    }
    if (kind === "cross") {
      if (speed < 20) return 0.8;
      if (speed < 30) return 0.55;
      return 0.3;
    }
    // side-on and onshore
    if (speed < 18) return kind === "onshore" ? 0.6 : 0.7;
    if (speed < 28) return 0.35;
    return 0.15;
  }

  // 0..5 for the waves alone (beach-break oriented).
  function waveScore(height, period) {
    if (height == null || height < 0.3) return 0;
    var s;
    if (height < 0.6) s = 1.5;
    else if (height < 1) s = 3;
    else if (height < 1.5) s = 4;
    else if (height <= 2.5) s = 5;
    else if (height <= 3.5) s = 4;
    else if (height <= 4.5) s = 2.5;
    else s = 1;
    var p = period || 0;
    if (p < 7) s *= 0.55;
    else if (p < 9) s *= 0.8;
    else if (p < 12) s *= 1;
    else s *= 1.1;
    return Math.min(5, s);
  }

  // 0..5 overall, in half steps.
  function rating(height, period, windSpeed, windFrom, face) {
    var kind = windKind(windFrom, face);
    var r = waveScore(height, period) * windFactor(windSpeed, kind);
    return Math.round(Math.min(5, r) * 2) / 2;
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

  var api = {
    GLASSY: GLASSY, LIGHT: LIGHT, KIND_LABEL: KIND_LABEL,
    angleDiff: angleDiff, windKind: windKind, windClass: windClass, windStrength: windStrength, windWeight: windWeight,
    windFactor: windFactor, waveScore: waveScore, rating: rating, bestWindow: bestWindow,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Surf = api;
})(typeof window !== "undefined" ? window : globalThis);
