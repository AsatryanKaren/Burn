/* Admin "Transactions" tab: a slowly turning dotted globe, failed payments on the
   left, successful ones on the right. New transactions fly from their card into
   the globe. Refreshes every 30 s while the tab is open and the page is visible.
   Uses the admin page's own API (window.AdminAPI from admin.js); one canvas, no libraries. */
(function () {
  "use strict";
  var API = window.AdminAPI;
  if (!API) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = API.esc, fmt = API.fmt;

  var REFRESH_MS = 30000;
  var LIMIT = 200;
  var OK = ["paid", "refunded"], BAD = ["failed", "cancelled"];
  var COLORS = { ok: "159,220,171", bad: "255,155,122", wait: "255,196,107", gold: "233,199,123" };
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var active = false, timer = null, nextAt = 0, loading = false;
  var orders = [];             // latest orders, newest first
  var seen = null;             // code -> status already shown (null until the first load)
  var openCode = null;         // card with its details open

  /* ---------------- data ---------------- */
  function load() {
    if (loading) return;
    loading = true;
    Promise.all([API.call("list_orders", { limit: LIMIT }), API.call("stats")]).then(function (res) {
      var rows = (res[0] && (res[0].orders || res[0].rows)) || [];
      var fresh = [];
      rows.forEach(function (o) {
        var was = seen && seen[o.code];
        if (seen && was !== o.status && (OK.indexOf(o.status) >= 0 || BAD.indexOf(o.status) >= 0)) fresh.push(o);
      });
      var first = !seen;
      seen = {};
      rows.forEach(function (o) { seen[o.code] = o.status; });
      orders = rows;
      render(res[1] || {});
      // First open: replay the five newest; later: every transaction that is new or changed.
      var fly = first ? rows.filter(function (o) { return side(o) !== "wait"; }).slice(0, 5) : fresh;
      fly.slice(0, 12).reverse().forEach(function (o, i) { setTimeout(function () { launch(o); }, 350 + i * 420); });
    }).catch(API.onErr).then(function () { loading = false; nextAt = Date.now() + REFRESH_MS; });
  }

  function side(o) {
    if (OK.indexOf(o.status) >= 0) return "ok";
    if (BAD.indexOf(o.status) >= 0) return "bad";
    return o.status === "pending" ? "wait" : null;
  }

  /* ---------------- panels ---------------- */
  function ago(s) {
    if (!s) return "";
    var m = Math.max(0, Math.round((Date.now() - new Date(s).getTime()) / 60000));
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    if (m < 1440) return Math.round(m / 60) + " h ago";
    return API.when(s);
  }
  function matches(o, q) {
    if (!q) return true;
    q = q.toLowerCase();
    return [o.code, o.email, o.product, String(o.amount_amd), o.status].some(function (v) { return v && String(v).toLowerCase().indexOf(q) >= 0; });
  }
  function card(o) {
    var s = side(o), t = o.paid_at || o.created_at;
    var tag = o.status === "refunded" || o.status === "cancelled" ? ' <span class="pill ' + esc(o.status) + '">' + esc(o.status) + "</span>" : "";
    var open = openCode === o.code;
    var link = new URL(API.D.urls.paper + "?c=" + encodeURIComponent(o.code), location.href).href;
    return '<div class="tx-card ' + s + (open ? " open" : "") + '" data-code="' + esc(o.code) + '">' +
      '<button type="button" class="tx-head" aria-expanded="' + open + '">' +
        '<span class="tx-amt">' + fmt(o.amount_amd) + " ֏</span>" +
        '<span class="tx-code">' + esc(o.code.slice(0, 8)) + "…" + tag + "</span>" +
        '<span class="tx-ago">' + esc(ago(t)) + "</span>" +
      "</button>" +
      (open ? '<div class="tx-detail">' +
        "<div><span>Code</span><code>" + esc(o.code) + "</code></div>" +
        "<div><span>Status</span>" + esc(o.status) + "</div>" +
        "<div><span>Option</span>" + esc(o.product) + (o.cell_id != null ? " · plot " + esc(o.cell_id) : "") + "</div>" +
        "<div><span>Created</span>" + esc(API.when(o.created_at)) + "</div>" +
        (o.paid_at ? "<div><span>Paid</span>" + esc(API.when(o.paid_at)) + "</div>" : "") +
        (o.email ? "<div><span>Email</span>" + esc(o.email) + "</div>" : "") +
        '<div class="tx-links"><a class="btn btn-ghost btn-sm" href="' + esc(link) + '" target="_blank" rel="noopener">Open room</a>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-copy="' + esc(link) + '">Copy link</button></div>' +
      "</div>" : "") +
    "</div>";
  }
  function fillList(which) {
    var q = $(which === "ok" ? "txQok" : "txQbad").value.trim();
    var list = orders.filter(function (o) { return side(o) === which && matches(o, q); });
    $(which === "ok" ? "txListOk" : "txListBad").innerHTML = list.length ? list.map(card).join("") :
      '<p class="tx-empty">' + (q ? "Nothing matches." : which === "ok" ? "No successful payments yet." : "No failed payments. 🎉") + "</p>";
  }
  function render(stats) {
    var ok = orders.filter(function (o) { return side(o) === "ok"; });
    var bad = orders.filter(function (o) { return side(o) === "bad"; });
    var by = stats.orders_by_status || {};
    var nOk = (by.paid || 0) + (by.refunded || 0), nBad = (by.failed || 0) + (by.cancelled || 0);
    $("txOkCount").textContent = fmt(nOk || ok.length);
    $("txBadCount").textContent = fmt(nBad || bad.length);
    $("txRevenue").textContent = fmt(stats.revenue_amd || 0) + " ֏";
    var total = nOk + nBad;
    $("txRate").textContent = total ? Math.round(nOk * 100 / total) + "%" : "—";
    $("txWait").textContent = fmt(by.pending || 0);
    fillList("ok"); fillList("bad");
    pending = orders.filter(function (o) { return side(o) === "wait"; }).length;
    lit = {};
    ok.forEach(function (o) { if (o.status === "paid") lit[hash(o.code) % N] = 1; });
  }

  /* ---------------- globe ---------------- */
  var cv, ctx, W = 0, H = 0, DPR = 1, G = { x: 0, y: 0, r: 100 };
  var N = 640, pts = [], rot = 0, tilt = 0.42, lit = {}, pending = 0;
  var comets = [], ripples = [], raf = 0, last = 0;

  for (var i = 0; i < N; i++) {             // Fibonacci sphere: evenly spread dots
    var y = 1 - (i / (N - 1)) * 2, rr = Math.sqrt(1 - y * y), th = i * 2.399963;
    pts.push([Math.cos(th) * rr, y, Math.sin(th) * rr]);
  }
  function hash(s) { var h = 2166136261; for (var k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; }

  function size() {
    var box = $("txStage").getBoundingClientRect(), g = $("txGlobe").getBoundingClientRect();
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = box.width; H = box.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    G.x = g.left - box.left + g.width / 2;
    G.y = g.top - box.top + g.height / 2;
    G.r = Math.max(60, Math.min(g.width, g.height) * 0.36);
  }
  function project(p) {
    var c = Math.cos(rot), s = Math.sin(rot);
    var x = p[0] * c + p[2] * s, z = -p[0] * s + p[2] * c;
    var ct = Math.cos(tilt), st = Math.sin(tilt);
    var y = p[1] * ct - z * st, z2 = p[1] * st + z * ct;
    return { x: G.x + x * G.r, y: G.y + y * G.r, z: z2 };
  }

  function launch(o) {
    var s = side(o);
    if (s !== "ok" && s !== "bad") return;
    var el = document.querySelector('.tx-card[data-code="' + o.code + '"]');
    if (el) { el.classList.remove("arrive"); void el.offsetWidth; el.classList.add("arrive"); }
    if (reduce || !cv) return;
    var box = $("txStage").getBoundingClientRect(), from;
    if (el) {
      var r = el.getBoundingClientRect();
      from = { x: (s === "ok" ? r.left : r.right) - box.left, y: r.top - box.top + r.height / 2 };
    } else {
      from = { x: s === "ok" ? W : 0, y: G.y + (Math.random() - 0.5) * H * 0.6 };
    }
    // Aim at a dot on the visible side of the globe.
    var target = pts[hash(o.code) % N], tp = project(target);
    if (tp.z < 0) target = [-target[0], target[1], -target[2]];
    comets.push({ from: from, target: target, t: 0, dur: 1.5 + Math.random() * 0.4, color: COLORS[s], bend: (Math.random() - 0.5) * 160 });
    ensureLoop();
  }

  function frame(now) {
    raf = 0;
    if (!active || document.hidden) return;
    var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    rot += dt * (reduce ? 0 : 0.12);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // atmosphere
    var g = ctx.createRadialGradient(G.x, G.y, G.r * 0.6, G.x, G.y, G.r * 1.5);
    g.addColorStop(0, "rgba(255,170,90,0.10)"); g.addColorStop(1, "rgba(255,170,90,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(G.x, G.y, G.r * 1.5, 0, 6.2832); ctx.fill();
    var core = ctx.createRadialGradient(G.x - G.r * 0.35, G.y - G.r * 0.4, G.r * 0.1, G.x, G.y, G.r);
    core.addColorStop(0, "rgba(40,48,78,0.9)"); core.addColorStop(1, "rgba(10,15,30,0.95)");
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(G.x, G.y, G.r, 0, 6.2832); ctx.fill();

    // dots (lit ones are paid orders)
    for (var i = 0; i < N; i++) {
      var p = project(pts[i]);
      if (p.z < -0.15) continue;
      var a = 0.15 + 0.75 * Math.max(0, p.z);
      if (lit[i]) {
        ctx.fillStyle = "rgba(" + COLORS.ok + "," + Math.min(1, a + 0.3) + ")";
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, 6.2832); ctx.fill();
        ctx.fillStyle = "rgba(" + COLORS.ok + "," + a * 0.25 + ")";
        ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, 6.2832); ctx.fill();
      } else {
        ctx.fillStyle = "rgba(" + COLORS.gold + "," + a * 0.7 + ")";
        ctx.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6);
      }
    }

    // payments in progress orbit the globe
    for (var k = 0; k < Math.min(pending, 12); k++) {
      var ang = now / 1000 * 0.6 + k * (6.2832 / Math.min(pending, 12));
      var ox = G.x + Math.cos(ang) * G.r * 1.3, oy = G.y + Math.sin(ang) * G.r * 0.42;
      ctx.fillStyle = "rgba(" + COLORS.wait + ",0.9)";
      ctx.beginPath(); ctx.arc(ox, oy, 3, 0, 6.2832); ctx.fill();
    }

    // comets: a curved flight from the card into the globe, with a fading tail
    for (var c = comets.length - 1; c >= 0; c--) {
      var m = comets[c];
      m.t += dt / m.dur;
      var to = project(m.target);
      var cx = (m.from.x + to.x) / 2, cy = (m.from.y + to.y) / 2 - 80 + m.bend * 0.3;
      for (var j = 0; j < 14; j++) {
        var tt = Math.max(0, Math.min(1, ease(m.t) - j * 0.022));
        var u = 1 - tt;
        var x = u * u * m.from.x + 2 * u * tt * cx + tt * tt * to.x;
        var yy = u * u * m.from.y + 2 * u * tt * cy + tt * tt * to.y;
        ctx.fillStyle = "rgba(" + m.color + "," + (1 - j / 14) * 0.9 + ")";
        ctx.beginPath(); ctx.arc(x, yy, Math.max(0.6, 4 - j * 0.26), 0, 6.2832); ctx.fill();
      }
      if (m.t >= 1) { ripples.push({ x: to.x, y: to.y, t: 0, color: m.color }); comets.splice(c, 1); }
    }
    // ripples where they land
    for (var r = ripples.length - 1; r >= 0; r--) {
      var q = ripples[r]; q.t += dt / 1.1;
      ctx.strokeStyle = "rgba(" + q.color + "," + (1 - q.t) * 0.8 + ")";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(q.x, q.y, 4 + q.t * 46, 0, 6.2832); ctx.stroke();
      if (q.t >= 1) ripples.splice(r, 1);
    }

    // countdown to the next refresh
    var left = Math.max(0, nextAt - Date.now());
    $("txNext").textContent = loading ? "updating…" : "next update in " + Math.ceil(left / 1000) + " s";
    $("txBar").style.transform = "scaleX(" + (1 - left / REFRESH_MS) + ")";
    raf = requestAnimationFrame(frame);
  }
  function ease(t) { t = Math.min(1, t); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function ensureLoop() { if (!raf && active && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }

  /* ---------------- tab lifecycle ---------------- */
  function tick() {
    if (!active || document.hidden) return;
    if (Date.now() >= nextAt) load();
  }
  function start() {
    if (active) return;
    active = true;
    if (!cv) { cv = $("txCanvas"); ctx = cv.getContext("2d"); }
    size();
    nextAt = 0; tick();
    timer = setInterval(tick, 1000);
    ensureLoop();
  }
  function stop() {
    active = false;
    clearInterval(timer); timer = null;
    if (raf) cancelAnimationFrame(raf); raf = 0;
    comets = []; ripples = [];
  }

  window.AdminTx = { show: function (on) { on ? start() : stop(); }, reset: function () { stop(); seen = null; orders = []; } };

  document.addEventListener("visibilitychange", function () { if (!document.hidden && active) { tick(); ensureLoop(); } });
  // The stage grows and shrinks with its lists (stacked on phones): keep the canvas in step.
  if (window.ResizeObserver) new ResizeObserver(function () { if (active) size(); }).observe($("txStage"));
  else window.addEventListener("resize", function () { if (active) size(); });
  ["txQok", "txQbad"].forEach(function (id) {
    $(id).addEventListener("input", function () { fillList(id === "txQok" ? "ok" : "bad"); });
  });
  $("txNow").addEventListener("click", function () { nextAt = 0; tick(); });
  $("tx").addEventListener("click", function (e) {
    var cp = e.target.closest("[data-copy]");
    if (cp) { navigator.clipboard.writeText(cp.getAttribute("data-copy")).then(function () { cp.textContent = "Copied"; }); return; }
    var h = e.target.closest(".tx-head"); if (!h) return;
    var code = h.parentNode.getAttribute("data-code");
    openCode = openCode === code ? null : code;
    var o = orders.filter(function (x) { return x.code === code; })[0];
    fillList(side(o));
    if (openCode && o) launch(o);   // opening a card sends it to the globe again
  });
})();
