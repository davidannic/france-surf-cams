(function () {
  "use strict";

  // Spots and cameras come from the server (functions/api/data.js), behind the subscriber's login.
  fetch("/api/data", { credentials: "same-origin" }).then(function (r) {
    if (!r.ok) throw new Error("serveur " + r.status);
    return r.json();
  }).then(boot, function (e) {
    document.getElementById("sub").textContent = "Impossible de charger les spots (" + e.message + "). Recharge la page.";
  });

  function boot(DATA) {

  var PLAYER = "https://platforms5.joada.net/embeded/embeded.html";
  var FAV_ZONE = "★ Favoris";
  var MAP_ZONE = "🗺 Cartes vent";
  var SPOT_ZONE = "📍 Spots";
  var SHOW_HOURS = [6, 9, 12, 15, 18];          // timeline columns per day
  var HOUR_MS = 3600000;
  var DAY_NAMES = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  // Tide coefficients describe Atlantic and Channel tides; meaningless on these coasts.
  var NO_COEF = ["Languedoc", "Côte d'Azur", "Corse", "La Réunion"];

  // Town → surf-forecast.com break (www.surf-forecast.com/breaks/<slug>/forecasts/latest).
  var SURF_FORECAST = {
    "Anglet": "Anglet-Les-Cavaliers", "Biarritz": "Cotedes-Basques", "Bidart": "Bidart", "Ciboure": "La-Bougie",
    "Hendaye": "Hendaye-Plage", "Saint-Jean-de-Luz": "Sainte-Barbe",
    "Capbreton": "Capbreton-Le-Prevent", "Soorts-Hossegor": "La-Graviere", "Seignosse": "Les-Estagnots",
    "Ondres": "Ondres-Plage", "Vieux-Boucau-les-Bains": "Vieux-Boucau", "Moliets-et-Maa": "Moliets-Plage",
    "Contis": "Contis-Plage", "Mimizan": "Mimizan", "Biscarrosse": "Biscarosse-Plage",
    "La Teste-de-Buch": "La-Salie", "Lacanau": "Lacanau-Ocean", "Carcans": "Carcans-Plage", "Hourtin": "Hourtin-Plage",
    "Vendays-Montalivet": "Montalivetles-Bains", "Soulac-sur-Mer": "Soulacsur-Mer",
    "Royan": "Pontaillac", "Vaux-sur-Mer": "Nauzan", "Saint-Georges-de-Didonne": "St-Georges-de-Didonne-la-Jetee",
    "La Tremblade": "La-Cote-Sauvage", "Les Sables-d'Olonne": "Tanchet", "Bretignolles-sur-Mer": "La-Sauzaie",
    "Saint-Gilles-Croix-de-Vie": "Saint-Gilles-Croixde-Vie", "Longeville-sur-Mer": "Bud-Bud",
    "La Tranche-sur-Mer": "La-Tranchesur-Mer", "La Turballe": "La-Govelle", "Le Croisic": "Radede-Croisic",
    "Saint-Brevin-les-Pins": "St-Brevin-l-Ermitage", "Noirmoutier-en-l'Île": "Ilede-Noirmoutier",
    "Quiberon": "Penthievre", "Étel": "Etel", "Plouhinec": "Etel", "Penmarch": "Pointdela-Torche",
    "Pouldreuzic": "Penhors", "Crozon-Morgat": "La-Palue", "Saint-Malo": "Le-Sillon", "Plobannalec-Lesconil": "Lesconil",
    "Les Pieux": "Sciotot", "Siouville-Hague": "Siouville", "La-Hague": "Ansede-Vauville",
    "Maupertus-sur-Mer": "L-Ansedu-Brick", "Cherbourg-Octeville": "Collignon", "Barneville-Carteret": "Carteret",
    "Étretat": "Etretat", "Le Havre": "Le-Havre-Beach", "Sainte-Adresse": "Sainte-Adresse", "Pourville": "Pourville-1",
    "Trouville-sur-Mer": "Trouville", "Courseulles-sur-Mer": "Courseulles-Sur-Mer", "Dunkerque": "Dunkerque",
    "Canet-en-Roussillon": "Canet-Plage", "Argelès-sur-Mer": "Argeles-Sur-Mer", "Palavas-les-Flots": "Palavasles-Flots",
    "Nice": "Nice", "Cannes": "Cannes", "Le Lavandou": "Le-Lavandou", "La Ciotat": "La-Ciotat", "Menton": "Menton-Baie-du-Soleil",
  };

  var CAMS = DATA.cams || [];
  var TOWNS = DATA.towns || {};
  var DEPTS = DATA.depts || {};
  var PARTS = DATA.parts || 1;
  var RADII = [30, 50, 100, 200];
  var Surf = window.Surf;
  var ZONES = (DATA.zones || []).filter(function (z) { return CAMS.some(function (c) { return c.z === z; }); });

  // ── storage (may be unavailable: private mode, blocked site data) ──
  function load(k, d) { try { var v = localStorage.getItem("fsc_" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem("fsc_" + k, JSON.stringify(v)); } catch (e) {} }

  var favTowns = load("favtowns", null);
  if (!favTowns) { // migrate camera favourites from the previous version
    favTowns = {};
    var oldFavs = load("favs", {});
    CAMS.forEach(function (c) { if (oldFavs[String(c.id)]) favTowns[c.town] = 1; });
    save("favtowns", favTowns);
  }
  var zone = load("zone", ZONES[0]);
  if (zone !== FAV_ZONE && zone !== MAP_ZONE && zone !== SPOT_ZONE && ZONES.indexOf(zone) < 0) zone = ZONES[0];
  var auto = load("auto", false);
  var when = "today";
  var bestScope = load("bestscope", "fr");   // "fr", "dep:<code>" or "r:<km>"
  var myPos = null, posState = "";           // position for "r:" scopes and the spot map: kept in memory only
  var afterLocate = null;                    // told when the position changes state
  var query = "";
  var cond = null;      // conditions from Open-Meteo, once loaded
  var condError = null;

  var $ = function (id) { return document.getElementById(id); };
  var townsEl = $("towns"), nav = $("nav"), empty = $("empty");

  function norm(s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function slug(s) { return "spot-" + norm(s).replace(/[^a-z0-9]+/g, "-"); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt1(v) { return v == null ? "–" : String(v).replace(".", ","); }
  function isVideo(c) { return !!(c.uuid || c.pv); }

  // Towns and their cameras.
  var townNames = Object.keys(TOWNS);
  var camsByTown = {};
  CAMS.forEach(function (c) { (camsByTown[c.town] = camsByTown[c.town] || []).push(c); });
  townNames.sort(function (a, b) { return a.localeCompare(b, "fr"); });

  var videoCount = CAMS.filter(isVideo).length;
  $("sub").textContent = townNames.length + " spots · " + videoCount + " caméras vidéo";

  // ── time helpers (town-local wall clock stored as "YYYY-MM-DDTHH:MM") ──
  function addHours(local, h) { return new Date(Date.parse(local + ":00Z") + h * HOUR_MS).toISOString().slice(0, 16); }
  function nowLocal(off) { return new Date(Date.now() + off * 1000).toISOString().slice(0, 16); }
  function dayLabel(date) {
    var d = new Date(date + "T12:00:00Z");
    return DAY_NAMES[d.getUTCDay()] + " " + d.getUTCDate();
  }
  function weekday(date) { return new Date(date + "T12:00:00Z").getUTCDay(); }

  // Timeline points for a town, with rating (computed by the server) and daylight.
  function townPoints(name) {
    var t = cond && cond.towns[name];
    if (!t) return null;
    var sun = {};
    t.sun.forEach(function (s) { sun[s[0]] = s; });
    return t.h.map(function (h, i) {
      var loc = addHours(t.t0, i * t.step);
      var date = loc.slice(0, 10), hm = loc.slice(11), s = sun[date];
      var ws = t.ws[i], wd = t.wd[i];
      var kind = t.k[i], r = t.r[i] || 0;
      return {
        i: i, loc: loc, date: date, hour: +hm.slice(0, 2), h: h, p: t.p[i], d: t.d[i],
        ws: ws, wd: wd, wg: t.wg[i], kind: kind, r: r,
        dark: !s || hm < s[1].slice(0, 5) || hm > s[2].slice(0, 5),
      };
    });
  }

  // ── best spots ──
  function upcomingDates(off) {
    var today = nowLocal(off).slice(0, 10);
    var tomorrow = addHours(today + "T00:00", 24).slice(0, 10);
    var wd = weekday(today), weekend = [];
    if (wd === 6) weekend = [today, tomorrow];
    else if (wd === 0) weekend = [today];
    else {
      var sat = addHours(today + "T00:00", 24 * (6 - wd)).slice(0, 10);
      weekend = [sat, addHours(sat + "T00:00", 24).slice(0, 10)];
    }
    return { today: [today], tomorrow: [tomorrow], weekend: weekend };
  }

  function bestFor(name, whenKey) {
    var pts = townPoints(name);
    if (!pts) return null;
    var off = cond.towns[name].off;
    var dates = upcomingDates(off)[whenKey];
    var cutoff = addHours(nowLocal(off), -1);
    var keep = function (p) { return dates.indexOf(p.date) >= 0 && !p.dark && p.loc >= cutoff; };
    var w = Surf.bestWindow(pts, keep, 2) || Surf.bestWindow(pts, keep, 1);
    if (!w) return null;
    var a = pts[w.start], b = pts[w.end];
    var peak = a.r >= b.r ? a : b;
    return { name: name, score: Math.round(w.score * 2) / 2, a: a, b: b, peak: peak };
  }

  function km(a, b) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Selector: whole country, one département (in the zones' order, then south to north), or a radius around my position.
  function buildScope() {
    var sel = $("bestScope");
    var deps = {}, lat = {};
    townNames.forEach(function (n) {
      var t = TOWNS[n];
      if (!t.surf || !t.dep) return;
      var zi = ZONES.indexOf(t.z);
      if (!(t.dep in deps) || zi < deps[t.dep]) deps[t.dep] = zi;
      if (t.lat != null && !(lat[t.dep] < t.lat)) lat[t.dep] = t.lat;
    });
    var opt = function (parent, value, text) { var o = el("option", null, text); o.value = value; parent.appendChild(o); };
    opt(sel, "fr", "Toute la France");
    var g = el("optgroup"); g.label = "Département";
    Object.keys(deps).sort(function (a, b) { return deps[a] - deps[b] || lat[a] - lat[b]; })
      .forEach(function (d) { opt(g, "dep:" + d, (DEPTS[d] || d) + " (" + d + ")"); });
    sel.appendChild(g);
    if (navigator.geolocation) {
      g = el("optgroup"); g.label = "Autour de moi";
      RADII.forEach(function (r) { opt(g, "r:" + r, "À moins de " + r + " km"); });
      sel.appendChild(g);
    }
    if (!sel.querySelector('option[value="' + bestScope + '"]')) bestScope = "fr";
    sel.value = bestScope;
    sel.addEventListener("change", function () {
      bestScope = sel.value; save("bestscope", bestScope);
      if (/^r:/.test(bestScope)) locate(); else renderBest();
    });
  }

  function located() { renderBest(); if (afterLocate) afterLocate(); }
  function locate() {
    if (myPos || posState === "wait") { located(); return; }
    posState = "wait"; located();
    navigator.geolocation.getCurrentPosition(function (p) {
      myPos = { lat: p.coords.latitude, lon: p.coords.longitude }; posState = "";
      located();
    }, function (e) {
      posState = e && e.code === 1 ? "denied" : "error";
      located();
    }, { maximumAge: 30 * 60000, timeout: 15000 });
  }

  function inScope(n) {
    var t = TOWNS[n];
    if (bestScope.indexOf("dep:") === 0) return t.dep === bestScope.slice(4);
    if (bestScope.indexOf("r:") === 0) return !!myPos && t.lat != null && km(myPos, t) <= +bestScope.slice(2);
    return true;
  }

  function windChip(p) {
    var cls = Surf.windClass(p.ws, p.kind);
    var span = el("span", "wchip ws-" + Surf.windStrength(p.ws), p.ws + " km/h " + Surf.KIND_LABEL[cls]);
    span.style.fontWeight = Surf.windWeight(p.ws);
    return span;
  }

  function renderBest() {
    var list = $("bestList"), status = $("bestStatus");
    list.textContent = "";
    Array.prototype.forEach.call(document.querySelectorAll(".tab[data-when]"), function (t) {
      t.classList.toggle("on", t.dataset.when === when);
      t.setAttribute("aria-selected", t.dataset.when === when);
    });
    if (condError) {
      status.textContent = "Prévisions indisponibles (" + condError + "). ";
      var retry = el("button", "tab", "Réessayer");
      retry.addEventListener("click", function () { fetchConditions(true); });
      status.appendChild(retry);
      return;
    }
    if (!cond) { status.textContent = "Chargement des prévisions…"; return; }
    var radius = /^r:/.test(bestScope);
    if (radius && !myPos) {
      status.textContent = posState === "wait" ? "Localisation en cours…" :
        posState === "denied" ? "Localisation refusée : autorise-la pour ce site dans le navigateur, ou choisis un département. " :
        "Position introuvable. ";
      if (posState !== "wait") {
        var again = el("button", "tab", "Réessayer");
        again.addEventListener("click", function () { posState = ""; locate(); });
        status.appendChild(again);
      }
      return;
    }

    var results = townNames.filter(function (n) { return TOWNS[n].surf && inScope(n); })
      .map(function (n) { return bestFor(n, when); })
      .filter(function (r) { return r && r.score >= 1; })
      .sort(function (x, y) { return y.score - x.score || (y.peak.h || 0) - (x.peak.h || 0); })
      .slice(0, 6);

    results.forEach(function (r, i) {
      var li = el("li");
      var b = el("button", "spot");
      b.appendChild(el("span", "rank num", String(i + 1)));
      var nm = el("span", "nm", r.name);
      nm.title = r.name + " · " + TOWNS[r.name].z;
      b.appendChild(nm);
      b.appendChild(el("span", "sc num", "★ " + fmt1(r.score)));
      if (radius) nm.appendChild(el("span", "km small", " · " + Math.round(km(myPos, TOWNS[r.name])) + " km"));
      var dt = el("span", "dt num");
      var range = (when === "weekend" ? dayLabel(r.a.date) + " " : "") +
        r.a.hour + "h" + (r.b !== r.a ? "–" + r.b.hour + "h" : "");
      dt.appendChild(el("span", null, range));
      dt.appendChild(el("span", null, fmt1(r.peak.h) + " m · " + (r.peak.p || "–") + " s"));
      dt.appendChild(windChip(r.peak));
      b.appendChild(dt);
      b.addEventListener("click", function () { goToTown(r.name); });
      li.appendChild(b);
      list.appendChild(li);
    });

    var d = new Date(cond.at);
    status.textContent = (results.length ? "" : "Pas de vagues surfables " +
      (radius ? "à moins de " + bestScope.slice(2) + " km " : bestScope === "fr" ? "" : "dans ce département ") + "sur cette période. ") +
      "Prévisions Open-Meteo de " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) +
      ", note sur 5 (houle, période, vent selon l'orientation de la plage). ";
    var refresh = el("button", "tab", "Actualiser");
    refresh.addEventListener("click", function () { fetchConditions(true); });
    status.appendChild(refresh);
  }

  function goToTown(name) {
    query = ""; $("q").value = "";
    zone = TOWNS[name].z; save("zone", zone);
    render();
    var t = document.getElementById(slug(name));
    if (t) t.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }

  // ── timeline ──
  function arrow(deg, title) {
    var a = el("span", "arr", "↓");
    a.style.transform = "rotate(" + deg + "deg)";
    if (title) a.title = title;
    return a;
  }

  // WMO weather codes (Open-Meteo) → icon and French label.
  function wxInfo(code) {
    if (code == null) return null;
    if (code === 0) return ["☀️", "Ensoleillé"];
    if (code === 1) return ["🌤️", "Plutôt ensoleillé"];
    if (code === 2) return ["⛅", "Éclaircies"];
    if (code === 3) return ["☁️", "Couvert"];
    if (code === 45 || code === 48) return ["🌫️", "Brouillard"];
    if (code >= 51 && code <= 57) return ["🌦️", "Bruine"];
    if (code >= 61 && code <= 67) return ["🌧️", "Pluie"];
    if (code >= 71 && code <= 77) return ["🌨️", "Neige"];
    if (code >= 80 && code <= 82) return ["🌦️", "Averses"];
    if (code === 85 || code === 86) return ["🌨️", "Averses de neige"];
    if (code >= 95) return ["⛈️", "Orages"];
    return null;
  }
  function wxFor(name, date) {
    var t = cond && cond.towns[name];
    var w = t && t.wx && t.wx.filter(function (x) { return x[0] === date; })[0];
    return w && w[1] != null ? w : null;
  }
  function wxBadge(w) {
    var info = wxInfo(w[3]);
    var s = el("span", "wx num", (info ? info[0] + " " : "") + w[1] + "° / " + w[2] + "°");
    s.title = (info ? info[1] + ", " : "") + "min " + w[1] + " °C, max " + w[2] + " °C (air)";
    return s;
  }

  function buildTimeline(name) {
    var pts = townPoints(name);
    var t = cond.towns[name];
    var showCoef = NO_COEF.indexOf(TOWNS[name].z) < 0;
    var cols = pts.filter(function (p) { return SHOW_HOURS.indexOf(p.hour) >= 0; });
    var nDays = cols.length / SHOW_HOURS.length;
    var colW = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--col"), 10) || 46;
    var now = addHours(nowLocal(t.off), -2);

    var grid = el("div", "tl");
    grid.style.gridTemplateColumns = "auto repeat(" + cols.length + ", var(--col))";
    var rows = ["", "Heure", "Note /5", "Houle", "Vent km/h", "Rafales", "Marée"];
    rows.forEach(function (label, r) {
      var lab = el("div", "lab", label);
      lab.style.gridRow = r + 1; lab.style.gridColumn = 1;
      if (r === 6) lab.style.height = "78px";
      grid.appendChild(lab);
    });
    function cell(row, col, cls, text) {
      var c = el("div", "c " + (cls || ""), text);
      c.style.gridRow = row; c.style.gridColumn = col + 2;
      grid.appendChild(c);
      return c;
    }

    // Tide extremes by date for the day headers.
    var tideByDate = {};
    t.tide.forEach(function (x) { (tideByDate[x[0].slice(0, 10)] = tideByDate[x[0].slice(0, 10)] || []).push(x); });

    for (var d = 0; d < nDays; d++) {
      var date = cols[d * SHOW_HOURS.length].date;
      var h = el("div", "c dayh");
      h.style.gridRow = 1; h.style.gridColumn = (d * SHOW_HOURS.length + 2) + " / span " + SHOW_HOURS.length;
      var line = el("div", "dayline");
      line.appendChild(el("b", null, dayLabel(date)));
      var w = wxFor(name, date);
      if (w) line.appendChild(wxBadge(w));
      h.appendChild(line);
      var ex = tideByDate[date] || [];
      var his = ex.filter(function (x) { return x[2]; }), los = ex.filter(function (x) { return !x[2]; });
      if (his.length) h.appendChild(el("span", "tides num", "PM " + his.map(function (x) { return x[0].slice(11); }).join(" · ")));
      if (los.length) h.appendChild(el("span", "tides num", "BM " + los.map(function (x) { return x[0].slice(11); }).join(" · ")));
      var coefs = his.map(function (x) { return x[3]; }).filter(function (c) { return c != null; });
      if (coefs.length && showCoef) h.appendChild(el("span", "tides num", "coef " + coefs.join(" · ")));
      grid.appendChild(h);
    }

    cols.forEach(function (p, i) {
      var base = (i % SHOW_HOURS.length === 0 ? "d0 " : "") + (p.loc < now ? "past " : "") + (p.dark ? "dark " : "");
      cell(2, i, base + "num muted", p.hour + "h");
      var r = cell(3, i, base + "r num", p.r ? fmt1(p.r) : "–");
      // Grey (flat) → gold (5): colours in index.html, for the light and dark themes.
      r.style.setProperty("--k", ((p.r || 0) / 5).toFixed(2));
      if (p.r >= 2) r.classList.add("hi");
      var wv = cell(4, i, base + "wv num");
      wv.appendChild(el("b", null, fmt1(p.h)));
      var sub = el("span", "small muted", (p.p || "–") + "s ");
      if (p.d != null) sub.appendChild(arrow(p.d, "Houle de " + p.d + "°"));
      wv.appendChild(sub);
      wv.title = "Houle " + fmt1(p.h) + " m, période " + (p.p || "–") + " s";
      if (p.ws != null) {
        var cls = Surf.windClass(p.ws, p.kind);
        var w = cell(5, i, base + "wind num ws-" + Surf.windStrength(p.ws));
        w.style.fontWeight = Surf.windWeight(p.ws);
        w.appendChild(el("span", null, String(p.ws)));
        w.appendChild(arrow(p.wd));
        w.title = p.ws + " km/h, rafales " + p.wg + " km/h, " + Surf.KIND_LABEL[cls] + " (vent de " + p.wd + "°)";
      } else cell(5, i, base, "–");
      cell(6, i, base + "gust num", p.wg != null ? String(p.wg) : "–");
    });

    // Tide curve across the daytime columns, one segment per day.
    var W = cols.length * colW, H = 78, pad = 16;
    var ex = t.tide.map(function (x) { return { t: Date.parse(x[0] + ":00Z"), h: x[1], hi: x[2], coef: x[3], s: x[0] }; });
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.style.gridRow = 7; svg.style.gridColumn = "2 / span " + cols.length;
    if (ex.length > 1) {
      var hs = ex.map(function (e) { return e.h; });
      var lo = Math.min.apply(null, hs), hi = Math.max.apply(null, hs);
      var y = function (v) { return pad + (1 - (v - lo) / ((hi - lo) || 1)) * (H - 2 * pad); };
      var level = function (ms) {
        for (var k = 0; k < ex.length - 1; k++) {
          if (ms >= ex[k].t && ms <= ex[k + 1].t) {
            var f = (ms - ex[k].t) / (ex[k + 1].t - ex[k].t);
            return ex[k].h + (ex[k + 1].h - ex[k].h) * (1 - Math.cos(Math.PI * f)) / 2;
          }
        }
        return null;
      };
      var NS = "http://www.w3.org/2000/svg";
      for (var dd = 0; dd < nDays; dd++) {
        var dayStart = Date.parse(cols[dd * SHOW_HOURS.length].date + "T04:30:00Z");
        var x0 = dd * SHOW_HOURS.length * colW, span = SHOW_HOURS.length * colW;
        var msPerPx = (SHOW_HOURS.length * 3 * HOUR_MS) / span;
        var line = "", area = "";
        for (var px = 0; px <= span; px += 3) {
          var v = level(dayStart + px * msPerPx);
          if (v == null) continue;
          var pt = (x0 + px) + "," + y(v).toFixed(1);
          line += (line ? " L" : "M") + pt;
        }
        if (line) {
          var lastX = line.match(/([\d.]+),[\d.]+$/)[1], firstX = line.match(/^M([\d.]+)/)[1];
          area = line + " L" + lastX + "," + H + " L" + firstX + "," + H + " Z";
          var a = document.createElementNS(NS, "path");
          a.setAttribute("d", area); a.style.fill = "var(--tide-fill)";
          svg.appendChild(a);
          var l = document.createElementNS(NS, "path");
          l.setAttribute("d", line); l.setAttribute("fill", "none"); l.style.stroke = "var(--tide)"; l.setAttribute("stroke-width", "1.5");
          svg.appendChild(l);
        }
        var sep = document.createElementNS(NS, "line");
        sep.setAttribute("x1", x0); sep.setAttribute("x2", x0); sep.setAttribute("y1", 0); sep.setAttribute("y2", H);
        sep.style.stroke = "var(--line-2)";
        svg.appendChild(sep);
        ex.forEach(function (e) {
          var px2 = (e.t - dayStart) / msPerPx;
          if (px2 < 4 || px2 > span - 4) return;
          var cx = x0 + px2, cy = y(e.h);
          var dot = document.createElementNS(NS, "circle");
          dot.setAttribute("cx", cx.toFixed(1)); dot.setAttribute("cy", cy.toFixed(1)); dot.setAttribute("r", 2.5);
          dot.style.fill = e.hi ? "var(--text)" : "var(--muted)";
          svg.appendChild(dot);
          var tx = document.createElementNS(NS, "text");
          tx.setAttribute("x", Math.min(Math.max(cx, x0 + 18), x0 + span - 18).toFixed(1));
          tx.setAttribute("y", e.hi ? cy - 5 : cy + 12);
          tx.setAttribute("text-anchor", "middle"); tx.setAttribute("font-size", "10");
          tx.style.fill = e.hi ? "var(--text)" : "var(--muted)";
          tx.textContent = e.s.slice(11) + (e.hi && e.coef && showCoef ? " (" + e.coef + ")" : "");
          svg.appendChild(tx);
        });
      }
    }
    grid.appendChild(svg);
    return grid;
  }

  // ── cameras ──
  var PLAY_ICON = '<div class="play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>';
  var cardFor = {};

  function camCard(cam) {
    if (cardFor[cam.id]) return cardFor[cam.id];
    var card = el("div", "card");
    card.dataset.state = "idle";
    var media = el("div", "media");
    var ov = el("div", "ov");
    ov.innerHTML = PLAY_ICON + "<span>Lire</span>";
    media.appendChild(ov);
    var badge = el("span", cam.t === "live" ? "badge" : "badge replay");
    badge.innerHTML = "<i></i>" + (cam.t === "live" ? "LIVE" : "REPLAY");
    media.appendChild(badge);
    var fs = el("button", "tool", "⛶");
    fs.title = "Plein écran"; fs.setAttribute("aria-label", "Plein écran");
    fs.addEventListener("click", function (ev) {
      ev.stopPropagation();
      start(card);
      var target = media.requestFullscreen ? media : media.querySelector("iframe");
      if (target && target.requestFullscreen) target.requestFullscreen().catch(function () {});
      else if (target && target.webkitRequestFullscreen) target.webkitRequestFullscreen();
    });
    media.appendChild(fs);
    var meta = el("div", "meta");
    var v = el("span", "v", cam.v || cam.n);
    v.title = cam.n;
    meta.appendChild(v);
    var link = el("a", null, new URL(cam.page).hostname.replace(/^www\./, ""));
    link.href = cam.page; link.target = "_blank"; link.rel = "noopener noreferrer";
    meta.appendChild(link);
    card.appendChild(media); card.appendChild(meta);
    card._cam = cam; card._media = media; card._ov = ov;
    media.addEventListener("click", function () { start(card); });
    cardFor[cam.id] = card;
    return card;
  }

  function playerUrl(cam) {
    if (cam.pv) return cam.pv;
    return PLAYER + "?uuid=" + encodeURIComponent(cam.uuid) + "&type=" + encodeURIComponent(cam.t || "vod") +
      "&liveicon=0&vsheader=1&tz=Europe/Paris";
  }

  function start(card) {
    if (card.dataset.state !== "idle") return;
    card.dataset.state = "loading";
    card._ov.innerHTML = '<div class="spin"></div><span>Chargement…</span>';
    var f = document.createElement("iframe");
    f.src = playerUrl(card._cam);
    f.title = card._cam.n;
    f.allow = "autoplay; fullscreen; picture-in-picture";
    f.setAttribute("allowfullscreen", "");
    f.setAttribute("scrolling", "no");
    // The Viewsurf (joada) player answers 403 when the request names another site as its referrer.
    if (!card._cam.pv) f.referrerPolicy = "no-referrer";
    f.addEventListener("load", function () { if (card.dataset.state === "loading") card.dataset.state = "playing"; });
    card._media.insertBefore(f, card._media.firstChild);
  }

  function stop(card) {
    var f = card._media.querySelector("iframe");
    if (f) f.remove();
    if (card.dataset.state !== "idle") { card.dataset.state = "idle"; card._ov.innerHTML = PLAY_ICON + "<span>Lire</span>"; }
  }

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { if (auto) start(en.target); }
      else if (en.target.dataset.state !== "idle") stop(en.target);
    });
  }, { rootMargin: "300px 0px" });

  // ── town blocks ──
  function townBlock(name) {
    var town = TOWNS[name], cams = camsByTown[name] || [];
    var art = el("article", "town");
    art.id = slug(name);

    var head = el("div", "town-head");
    var h2 = el("h2", null, name);
    h2.appendChild(el("span", "zone", town.z));
    head.appendChild(h2);
    var today = el("span", "today");
    art._today = today;
    head.appendChild(today);
    var fav = el("button", "favt" + (favTowns[name] ? " on" : ""), "★");
    fav.title = "Favori"; fav.setAttribute("aria-label", "Ajouter " + name + " aux favoris");
    fav.addEventListener("click", function () {
      if (favTowns[name]) delete favTowns[name]; else favTowns[name] = 1;
      fav.classList.toggle("on", !!favTowns[name]);
      save("favtowns", favTowns);
      if (zone === FAV_ZONE && !query) render();
    });
    head.appendChild(fav);
    art.appendChild(head);

    var tlWrap = el("div", "tl-wrap");
    art._tl = tlWrap;
    art.appendChild(tlWrap);
    fillTimeline(art, name);

    var videos = cams.filter(isVideo).sort(function (a, b) { return (a.t === "live" ? 0 : 1) - (b.t === "live" ? 0 : 1); });
    if (videos.length) {
      var grid = el("div", "cams");
      videos.forEach(function (c) { grid.appendChild(camCard(c)); });
      art.appendChild(grid);
    } else {
      art.appendChild(el("div", "nocam", "Pas de caméra vidéo pour ce spot."));
    }

    var panos = cams.filter(function (c) { return c.t === "pano"; });
    var broken = cams.filter(function (c) { return c.t === "link"; });
    var extras = el("div", "extras");
    var links = el("div", "links");
    links.appendChild(el("span", null, "Prévisions et notes : "));
    function ext(label, href) {
      var a = el("a", null, label + " ↗");
      a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
      links.appendChild(a);
    }
    if (SURF_FORECAST[name]) ext("surf-forecast", "https://www.surf-forecast.com/breaks/" + SURF_FORECAST[name] + "/forecasts/latest");
    ext("Surfline", "https://www.surfline.com/search/" + encodeURIComponent(name.replace(/-/g, " ")));
    extras.appendChild(links);
    art.appendChild(extras);
    if (panos.length || broken.length) {
      if (panos.length) {
        var det = el("details");
        det.appendChild(el("summary", null, "Photos panoramiques (" + panos.length + ")"));
        var ul = el("ul");
        panos.forEach(function (c) {
          var li = el("li"), a = el("a", null, (c.v || c.n) + " ↗");
          a.href = c.page; a.target = "_blank"; a.rel = "noopener noreferrer";
          li.appendChild(a); ul.appendChild(li);
        });
        det.appendChild(ul);
        extras.appendChild(det);
      }
      if (broken.length) {
        var m = el("div", "maint");
        m.appendChild(el("b", null, "En maintenance ou sans lecteur : "));
        broken.forEach(function (c, i) {
          if (i) m.appendChild(document.createTextNode(", "));
          var a = el("a", null, c.v || c.n);
          a.href = c.page; a.target = "_blank"; a.rel = "noopener noreferrer";
          m.appendChild(a);
        });
        extras.appendChild(m);
      }
    }
    return art;
  }

  function fillTimeline(art, name) {
    var wrap = art._tl;
    wrap.textContent = "";
    art._today.textContent = "";
    if (!cond) { wrap.appendChild(el("div", "tl-msg", condError ? "Prévisions indisponibles." : "Chargement des prévisions…")); return; }
    if (!cond.towns[name]) { wrap.appendChild(el("div", "tl-msg", "Pas de prévision pour ce spot.")); return; }
    wrap.appendChild(buildTimeline(name));
    var w = wxFor(name, nowLocal(cond.towns[name].off).slice(0, 10));
    if (w) art._today.appendChild(wxBadge(w));
    var b = bestFor(name, "today") || bestFor(name, "tomorrow");
    if (b && TOWNS[name].surf) {
      art._today.appendChild(document.createTextNode((bestFor(name, "today") ? "Aujourd'hui " : "Demain ")));
      art._today.appendChild(el("b", "num", "★ " + fmt1(b.score)));
    }
  }

  // ── nav and render ──
  // Short labels so the whole bar fits on one line; the full name stays in the tooltip.
  var SHORT = { "★ Favoris": "★", "🗺 Cartes vent": "🗺 Cartes", "Pays de la Loire": "Loire-Vendée", "Hauts-de-France": "Nord",
    "Côte d'Azur": "Azur", "La Réunion": "Réunion" };
  [FAV_ZONE, MAP_ZONE, SPOT_ZONE].concat(ZONES).forEach(function (z) {
    var b = el("button", "pill" + (z === MAP_ZONE || z === SPOT_ZONE ? " map" : ""), SHORT[z] || z);
    b.dataset.z = z;
    var count = townNames.filter(function (n) { return TOWNS[n].z === z; }).length;
    b.title = z === FAV_ZONE ? "Favoris" : z === MAP_ZONE ? "Cartes de vent et de houle" : z === SPOT_ZONE ? "Carte de tous les spots" : z + " · " + count + " spots";
    if (b.title !== b.textContent) b.setAttribute("aria-label", b.title);
    b.addEventListener("click", function () {
      zone = z; save("zone", z);
      query = ""; $("q").value = "";
      render();
      if (z === MAP_ZONE || z === SPOT_ZONE) window.scrollTo(0, 0);
      b.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    nav.appendChild(b);
  });

  // ── wind maps (Windy embed widget) ──
  var mapLayer = "wind", mapArea = "46.4,-1.5,5";
  function mapUrl() {
    var a = mapArea.split(",");
    // AROME (Météo-France) for wind; swell layers only open from the "ecmwf" product (Windy then switches to its wave model).
    var product = mapLayer === "waves" ? "ecmwfWaves" : /^swell/.test(mapLayer) ? "ecmwf" : "arome";
    return "https://embed.windy.com/embed2.html?lat=" + a[0] + "&lon=" + a[1] + "&detailLat=" + a[0] + "&detailLon=" + a[1] +
      "&zoom=" + a[2] + "&level=surface&overlay=" + mapLayer + "&product=" + product +
      "&menu=&message=true&marker=&calendar=now&pressure=&type=map&location=coordinates&detail=" +
      "&metricWind=km%2Fh&metricTemp=%C2%B0C&radarRange=-1";
  }
  function showMap() {
    var f = $("mapFrame"), url = mapUrl();
    if (f.src !== url) f.src = url;
  }
  function bindTabs(id, attr, set) {
    Array.prototype.forEach.call($(id).children, function (b) {
      b.addEventListener("click", function () {
        Array.prototype.forEach.call($(id).children, function (x) { x.classList.toggle("on", x === b); });
        set(b.dataset[attr]); showMap();
      });
    });
  }
  bindTabs("mapLayer", "layer", function (v) { mapLayer = v; });
  bindTabs("mapArea", "area", function (v) { mapArea = v; });

  // ── map of the spots (lib/spotmap.js) ──
  var spotMap = null, spotMapAsked = false;
  var AREAS = {
    ouest: ["Pays Basque", "Landes", "Gironde", "Charentes"],
    bretagne: ["Pays de la Loire", "Bretagne"],
    manche: ["Normandie", "Hauts-de-France"],
    med: ["Languedoc", "Côte d'Azur", "Corse"],
    reunion: ["La Réunion"],
  };
  var onMap = townNames.filter(function (n) { return TOWNS[n].lat != null; });
  function areaTowns(key) {
    return onMap.filter(function (n) { var z = TOWNS[n].z; return key === "fr" ? z !== "La Réunion" : AREAS[key].indexOf(z) >= 0; });
  }
  function areaWest(n) { return AREAS.ouest.indexOf(TOWNS[n].z) >= 0; }
  function setArea(key) {
    Array.prototype.forEach.call($("spotArea").children, function (b) { b.classList.toggle("on", b.dataset.area === key); });
  }
  function frameArea(key) {
    var names = areaTowns(key);
    if (!names.length) return;
    setArea(key); spotMap.frame(names);
  }

  function spotPopup(name) {
    var town = TOWNS[name], box = el("div", "pop");
    box.appendChild(el("b", "pop-nm", name));
    box.appendChild(el("span", "small muted", (DEPTS[town.dep] || town.z) + (myPos ? " · à " + Math.round(km(myPos, town)) + " km" : "")));
    var b = cond && bestFor(name, when);
    if (b) {
      var line = el("div", "pop-line num");
      if (town.surf) line.appendChild(el("b", "pop-sc", "★ " + fmt1(b.score)));
      line.appendChild(el("span", null, (when === "weekend" ? dayLabel(b.a.date) + " " : "") + b.a.hour + "h" + (b.b !== b.a ? "–" + b.b.hour + "h" : "")));
      line.appendChild(el("span", null, fmt1(b.peak.h) + " m · " + (b.peak.p || "–") + " s"));
      if (b.peak.ws != null) line.appendChild(windChip(b.peak));
      box.appendChild(line);
    }
    var videos = (camsByTown[name] || []).filter(isVideo).length;
    box.appendChild(el("span", "small muted", videos ? videos + (videos > 1 ? " caméras vidéo" : " caméra vidéo") : "Pas de caméra vidéo"));
    var go = el("button", "btn primary", "Voir le spot");
    go.addEventListener("click", function () { goToTown(name); });
    box.appendChild(go);
    return box;
  }

  function rateSpots() {
    if (!spotMap) return;
    var scores = {};
    onMap.forEach(function (n) {
      var b = cond && TOWNS[n].surf ? bestFor(n, when) : null;
      scores[n] = b ? b.score : null;
    });
    spotMap.rate(scores);
  }

  function showSpots() {
    if (spotMap) { spotMap.resize(); return; }
    if (spotMapAsked) return;
    spotMapAsked = true;
    $("spotMsg").textContent = "Chargement de la carte…";
    window.SpotMap.create($("spotMap"), onMap.map(function (n) { return { name: n, lat: TOWNS[n].lat, lon: TOWNS[n].lon, west: areaWest(n) }; }), spotPopup).then(function (m) {
      spotMap = m;
      $("spotMsg").textContent = "";
      frameArea("fr");
      rateSpots();
    }).catch(function (e) {
      spotMapAsked = false;
      $("spotMsg").textContent = "Carte indisponible (" + e.message + "). ";
      var retry = el("button", "tab", "Réessayer");
      retry.addEventListener("click", showSpots);
      $("spotMsg").appendChild(retry);
    });
  }

  Array.prototype.forEach.call($("spotArea").children, function (b) {
    if (b.dataset.area === "me") {
      if (!navigator.geolocation) { b.hidden = true; return; }
      b.addEventListener("click", function () {
        if (!spotMap) return;
        if (posState !== "wait") posState = "";
        afterLocate = function () {
          $("spotMsg").textContent = posState === "wait" ? "Localisation en cours…" :
            posState === "denied" ? "Localisation refusée : autorise-la pour ce site dans le navigateur." :
            posState === "error" ? "Position introuvable." : "";
          if (posState === "wait") return;
          afterLocate = null;
          if (myPos) { 
            var nearest = onMap.slice().sort(function (x, y) { return km(myPos, TOWNS[x]) - km(myPos, TOWNS[y]); }).slice(0, 5);
            setArea("me"); spotMap.me(myPos, nearest);
          }
        };
        locate();
      });
    } else {
      if (!areaTowns(b.dataset.area).length) { b.hidden = true; return; }
      b.addEventListener("click", function () { if (spotMap) frameArea(b.dataset.area); });
    }
  });

  var shownTowns = [];
  function render() {
    Array.prototype.forEach.call(nav.children, function (b) { b.classList.toggle("on", !query && b.dataset.z === zone); });
    var wind = zone === MAP_ZONE && !query, spots = zone === SPOT_ZONE && !query, maps = wind || spots;
    $("maps").hidden = !wind;
    $("spots").hidden = !spots;
    $("best").hidden = maps;
    $("playVisible").disabled = maps;
    if (maps) {
      io.disconnect();
      Object.keys(cardFor).forEach(function (id) { if (cardFor[id].dataset.state !== "idle") stop(cardFor[id]); });
      townsEl.textContent = ""; shownTowns = [];
      empty.hidden = true; $("maintAll").hidden = true;
      if (wind) showMap(); else showSpots();
      return;
    }
    var q = norm(query.trim());
    shownTowns = townNames.filter(function (n) {
      if (q) return norm(n + " " + TOWNS[n].z + " " + (camsByTown[n] || []).map(function (c) { return c.v; }).join(" ")).indexOf(q) >= 0;
      return zone === FAV_ZONE ? !!favTowns[n] : TOWNS[n].z === zone;
    });
    io.disconnect();
    Object.keys(cardFor).forEach(function (id) { if (cardFor[id].dataset.state !== "idle") stop(cardFor[id]); });
    townsEl.textContent = "";
    shownTowns.forEach(function (n) {
      var block = townBlock(n);
      townsEl.appendChild(block);
      Array.prototype.forEach.call(block.querySelectorAll(".card"), function (c) { io.observe(c); });
    });
    empty.hidden = shownTowns.length > 0;

    var broken = [];
    shownTowns.forEach(function (n) { (camsByTown[n] || []).forEach(function (c) { if (c.t === "link") broken.push(c); }); });
    var ml = $("maintList");
    ml.textContent = "";
    broken.forEach(function (c) {
      var li = el("li"), a = el("a", null, c.town + " · " + (c.v || ""));
      a.href = c.page; a.target = "_blank"; a.rel = "noopener noreferrer";
      li.appendChild(a); ml.appendChild(li);
    });
    $("maintAll").hidden = broken.length === 0;
  }

  // ── conditions ──
  function fetchConditions(force) {
    condError = null;
    if (force) { cond = null; renderBest(); }
    window.Conditions.load(TOWNS, PARTS, force).then(function (data) {
      cond = data;
    }).catch(function (e) {
      condError = e && e.message ? e.message : "erreur réseau";
    }).then(function () {
      renderBest();
      rateSpots();
      Array.prototype.forEach.call(townsEl.children, function (art) {
        var name = shownTowns[Array.prototype.indexOf.call(townsEl.children, art)];
        if (name) fillTimeline(art, name);
      });
    });
  }

  // ── controls ──
  $("q").addEventListener("input", function (e) { query = e.target.value; render(); });
  $("playVisible").addEventListener("click", function () {
    Array.prototype.forEach.call(townsEl.querySelectorAll(".card"), start);
  });
  var autoBtn = $("autoBtn");
  function syncAuto() { autoBtn.classList.toggle("on", auto); autoBtn.textContent = auto ? "Auto on" : "Auto off"; }
  autoBtn.addEventListener("click", function () { auto = !auto; save("auto", auto); syncAuto(); if (auto) render(); });
  syncAuto();
  Array.prototype.forEach.call(document.querySelectorAll(".tab[data-when]"), function (t) {
    t.addEventListener("click", function () { when = t.dataset.when; renderBest(); rateSpots(); });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) Object.keys(cardFor).forEach(function (id) { if (cardFor[id].dataset.state !== "idle") stop(cardFor[id]); });
    else if (auto) render();
  });

  // ── light / dark (set before the first paint by index.html) ──
  var SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
  var themeBtn = $("themeBtn");
  function setTheme(t, keep) {
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]').content = t === "light" ? "#f2f6f6" : "#0a1114";
    themeBtn.innerHTML = t === "light" ? MOON : SUN;
    themeBtn.title = t === "light" ? "Passer en mode sombre" : "Passer en mode clair";
    themeBtn.setAttribute("aria-label", themeBtn.title);
    if (keep) save("theme", t);
  }
  setTheme(document.documentElement.dataset.theme || "dark", false);
  themeBtn.addEventListener("click", function () { setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light", true); });
  // Without a choice of its own, the page follows the phone (which may switch at sunset).
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", function (e) {
    if (load("theme", null) === null) setTheme(e.matches ? "light" : "dark", false);
  });

  // ── device limit (functions/_middleware.js): a device replaced by another one stops here ──
  var lastCheck = Date.now();
  function checkSession() {
    if (location.protocol !== "https:" || !$("evicted").hidden) return;
    lastCheck = Date.now();
    fetch("/__session", { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      if (r.status !== 401) return null;
      return r.json().then(function (j) { if (j && j.evicted) evicted(j.max); });
    }).catch(function () {}); // offline, or the Access session expired: the next page load deals with it
  }
  function evicted(max) {
    io.disconnect();
    Object.keys(cardFor).forEach(function (id) { if (cardFor[id].dataset.state !== "idle") stop(cardFor[id]); });
    $("evictedMax").textContent = max || 2;
    $("evicted").hidden = false;
  }
  $("evictedBtn").addEventListener("click", function () { location.reload(); });
  setInterval(checkSession, 5 * 60000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && Date.now() - lastCheck > 60000) checkSession();
  });

  buildScope();
  render();
  if (/^r:/.test(bestScope)) locate(); else renderBest();
  fetchConditions(false);
  }
})();
