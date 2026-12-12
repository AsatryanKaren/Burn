/* Light falling snow over every page.
 *
 * One canvas, fixed to the viewport, that never takes clicks. Flakes are few and soft:
 * small ones far away fall slowly and dimly, larger near ones fall faster and brighter,
 * and a slow breeze sways them all. On the map it sits inside the map, above the map
 * itself and below its buttons and panels. It stops while the tab is hidden, uses fewer
 * flakes on small screens, and does not run for people who ask for reduced motion.
 */
(function () {
  "use strict";

  var mq = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  if (mq && mq.matches) return;
  var conn = navigator.connection;
  if (conn && conn.saveData) return;

  var canvas = document.createElement("canvas");
  canvas.className = "snow";
  canvas.setAttribute("aria-hidden", "true");
  var ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return;

  var host = document.getElementById("stage"); // the map: keep the flakes under its controls
  (host || document.body).appendChild(canvas);
  if (host) canvas.classList.add("snow-in-map");

  var W = 0, H = 0, dpr = 1, flakes = [], sprites = [], raf = 0, last = 0, t = 0;

  // A soft round flake, drawn once per size and then stamped with drawImage.
  function sprite(r) {
    var c = document.createElement("canvas"), s = Math.ceil(r * 2 * dpr) + 2;
    c.width = c.height = s;
    var g = c.getContext("2d"), m = s / 2;
    var grad = g.createRadialGradient(m, m, 0, m, m, m);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.45, "rgba(240,246,255,.85)");
    grad.addColorStop(1, "rgba(220,232,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    return c;
  }

  // Depth 0 is far (small, slow, dim), 1 is near (bigger, faster, brighter).
  function flake(anywhere) {
    var d = Math.pow(Math.random(), 1.6); // mostly far-away flakes
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -10 - Math.random() * 40,
      d: d,
      s: Math.min(sprites.length - 1, Math.floor(d * sprites.length)),
      vy: 14 + d * 34 + Math.random() * 8,       // px per second
      sway: 6 + Math.random() * 14,              // px of side-to-side swing
      freq: 0.4 + Math.random() * 0.7,           // swings per second, roughly
      ph: Math.random() * 6.283,
      a: 0.5 + d * 0.45
    };
  }

  function size() {
    var rect = host ? host.getBoundingClientRect() : null;
    W = Math.max(1, Math.round(rect ? rect.width : window.innerWidth));
    H = Math.max(1, Math.round(rect ? rect.height : window.innerHeight));
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sprites = [1.3, 1.9, 2.6, 3.4].map(sprite);
    // About one flake per 12 000 px²: ~27 on a phone, ~110 at most on a large screen.
    var want = Math.round(Math.min(W < 700 ? 50 : 110, Math.max(20, (W * H) / 12000)));
    if (host) want = Math.round(want * 0.7); // lighter still over the map
    while (flakes.length < want) flakes.push(flake(true));
    flakes.length = want;
    flakes.forEach(function (f) { if (f.x > W) f.x = Math.random() * W; if (f.y > H) f.y = Math.random() * H; });
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now; t += dt;
    var wind = Math.sin(t * 0.11) * 10 + Math.sin(t * 0.37) * 4; // a slow, shifting breeze
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.vy * dt;
      f.x += wind * (0.4 + f.d) * dt;
      if (f.y > H + 10) { flakes[i] = f = flake(false); }
      if (f.x > W + 10) f.x -= W + 20; else if (f.x < -10) f.x += W + 20;
      var x = f.x + Math.sin(t * f.freq + f.ph) * f.sway, img = sprites[f.s], r = img.width / dpr / 2;
      ctx.globalAlpha = f.a;
      ctx.drawImage(img, x - r, f.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  function start() { if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

  var resizeTimer = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(size, 150);
  });
  document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });
  if (mq && mq.addEventListener) mq.addEventListener("change", function (e) {
    if (e.matches) { stop(); canvas.remove(); }
  });

  size();
  start();
})();
