/* Home page: a live, slowly drifting map behind the introduction, and the lit counter. */
(function () {
  "use strict";
  var A = window.APP, D = A.D, MC = window.MapCore;
  var host = document.getElementById("ltTeaser");
  if (!host || !MC) return;
  // Someone who already has a place goes straight back to it.
  if (Object.keys(A.store.json("myLights", {}) || {}).length) {
    var cta = document.querySelector(".ld-banner");
    cta.href = D.urls.lights + "#mine";
    cta.querySelector(".ld-banner-t b").textContent = A.t("app.tab_mine"); // opens My room (its actions), not the room itself
  }
  MC.loadMap(host.getAttribute("data-map")).then(function (m) {
    var wide = function () { return window.innerWidth >= 900; };
    var v = new MC.MapView(host.querySelector("canvas"), m, { lang: D.lang, labels: false, pad: 30,
      offsetX: function () { return wide() ? -window.innerWidth * 0.42 : 0; } });
    v.fit(true);
    var paint = function (n) {
      var used = document.getElementById("ldUsed"), left = document.getElementById("ldLeft"), fill = document.getElementById("ldBarFill");
      if (used) used.innerHTML = A.t("landing.bar_used", { n: A.fmt(n) });
      if (left) left.textContent = A.t("landing.bar_left", { n: A.fmt(Math.max(0, m.total - n)) });
      // The real share is tiny early on (23 of 111 111 is 0.02 %): show at least a small glowing start.
      if (fill) fill.style.width = Math.max(2.5, n / m.total * 100) + "%";
    };
    var extra = showcase(m);
    v.setLights(extra, [], false);
    A.api.rpc("get_map").then(function (r) { var u = MC.unpack(r), lit = u.lit; v.setLights(lit.concat(extra), u.held, false); paint(lit.length); })
      .catch(function () { paint(0); });
    window.addEventListener("resize", function () { v.fit(true); });
  });

  // The home page map is a picture of the idea, not the live state: the real homes plus many
  // more drawn exactly like them (same icons, colours and glow), clustered around towns like
  // a full map will look. The counter below still shows the real number.
  function showcase(m) {
    var out = [], near = m.towns.slice(0, 14);
    for (var id = 0; id < m.prov.length; id++) {
      if (m.prov[id] < 0) continue;
      // squared distance to the nearest big town (no square roots: this runs over ~110 000 plots once)
      var x = (id % m.cols + 0.5) * m.cell_km, y = (Math.floor(id / m.cols) + 0.5) * m.cell_km, d = 1e9;
      for (var k = 0; k < near.length; k++) { var dx = x - near[k].x, dy = y - near[k].y; if (dx * dx + dy * dy < d) d = dx * dx + dy * dy; }
      if (Math.random() < (d < 9 ? 0.17 : d < 100 ? 0.04 : 0.006))
        out.push([id, Math.floor(Math.random() * 6), Math.floor(Math.random() * 6), Math.random() < 0.03 ? 1 : 0]);
    }
    return out;
  }
})();
