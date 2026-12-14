// Map of all the spots: OpenStreetMap background, drawn by Leaflet (both loaded the first time the tab opens).
(function () {
  "use strict";

  var CDN = "https://unpkg.com/leaflet@1.9.4/dist/";
  var loading = null;

  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (loading) return loading;
    var css = document.createElement("link");
    css.rel = "stylesheet"; css.href = CDN + "leaflet.css"; css.crossOrigin = "anonymous";
    css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
    var js = document.createElement("script");
    js.src = CDN + "leaflet.js"; js.crossOrigin = "anonymous";
    js.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
    loading = Promise.all([css, js].map(function (tag) {
      return new Promise(function (ok, fail) {
        tag.onload = ok;
        tag.onerror = function () { fail(new Error("carte injoignable")); };
        document.head.appendChild(tag);
      });
    })).catch(function (e) { loading = null; css.remove(); js.remove(); throw e; });
    return loading;
  }

  // spots: [{ name, lat, lon, west }], west = coast facing west, where names fit on the sea side;
  // popup(name) returns the element shown when a spot is tapped.
  function create(box, spots, popup) {
    return loadLeaflet().then(function () {
      var L = window.L;
      var touch = matchMedia("(pointer:coarse)").matches;
      var map = L.map(box, { minZoom: 3, maxZoom: 17, zoomSnap: 0.5, worldCopyJump: true });
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
      }).addTo(map);

      var pins = {}, me = null;
      spots.forEach(function (s) {
        var pin = document.createElement("span"), dot = document.createElement("i"), label = document.createElement("b");
        pin.className = s.west ? "pin west" : "pin"; label.textContent = s.name;
        pin.appendChild(dot); pin.appendChild(label);
        var m = L.marker([s.lat, s.lon], { icon: L.divIcon({ className: "pin-box", html: pin, iconSize: [28, 28] }), alt: s.name, riseOnHover: true });
        if (!touch) m.bindTooltip(s.name, { direction: "top", offset: [0, -10] });
        m.bindPopup(function () { return popup(s.name); }, { minWidth: 210, maxWidth: 260, autoPanPadding: [16, 16] });
        // Under a finger, several spots of a zoomed-out map overlap: the first tap zooms in on them.
        m.off("click", m._openPopup, m);
        m.on("click", function () {
          var here = map.latLngToContainerPoint(m.getLatLng());
          var near = touch && map.getZoom() < 10 ? spots.filter(function (o) {
            return here.distanceTo(map.latLngToContainerPoint([o.lat, o.lon])) < 20;
          }) : [];
          if (near.length < 2) { m.openPopup(); return; }
          var fit = map.getBoundsZoom(L.latLngBounds(near.map(function (o) { return [o.lat, o.lon]; })), false, L.point(120, 120));
          map.setView(m.getLatLng(), Math.min(Math.max(map.getZoom() + 2, fit), 10.5));
        });
        m.addTo(map);
        pins[s.name] = { marker: m, dot: dot, pin: pin };
      });

      function sizes() {
        var z = map.getZoom();
        box.classList.toggle("z-mid", z >= 8);
        box.classList.toggle("z-west", z >= 9);
        box.classList.toggle("z-near", z >= 10.5);
      }
      map.on("zoomend", sizes);

      return {
        // scores: { name: rating or null }
        rate: function (scores) {
          Object.keys(pins).forEach(function (n) {
            var r = scores[n], p = pins[n];
            p.dot.textContent = r == null ? "" : String(r).replace(".", ",");
            p.pin.classList.toggle("none", r == null);
            p.pin.classList.toggle("hi", r >= 2);
            p.pin.style.setProperty("--k", ((r || 0) / 5).toFixed(2));
            p.marker.setZIndexOffset(Math.round((r || 0) * 1000));
          });
          map.closePopup();
        },
        // Frame the named spots.
        frame: function (names) {
          map.invalidateSize();
          map.closePopup();
          map.fitBounds(names.map(function (n) { return pins[n].marker.getLatLng(); }), { padding: [26, 26], maxZoom: 11 });
          sizes();
        },
        // My position, framed with the nearest spots (names).
        me: function (pos, names) {
          if (!me) me = L.circleMarker([pos.lat, pos.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#2f7df6", fillOpacity: 1 }).bindTooltip("Moi").addTo(map);
          map.closePopup();
          var pts = names.map(function (n) { return pins[n].marker.getLatLng(); });
          map.fitBounds(pts.concat([me.getLatLng()]), { paddingTopLeft: [110, 40], paddingBottomRight: [40, 40], maxZoom: 11 });
        },
        resize: function () { map.invalidateSize(); },
      };
    });
  }

  window.SpotMap = { create: create };
})();
