/* A plot's room: a small cut-away 3D diorama that the owner decorates and anyone can visit.
   window.Room.create(canvas, { editable, layout, onChange, onSelect }) -> api
   Layout: { v:1, wall, floor, glow, items: [[type, x, z, r], ...] } on an 8×8 grid (see docs/ARCHITECTURE.md). */
(function () {
  "use strict";
  var THREE = window.THREE;
  var N = 8, WALL_H = 4.6;

  /* ---------- catalogue: footprint at r=0 (w along x, d along z) ---------- */
  var CATALOG = {
    tree: { w: 1, d: 1 }, tree_small: { w: 1, d: 1 }, sofa: { w: 2, d: 1 }, armchair: { w: 1, d: 1 },
    table: { w: 2, d: 1 }, tv: { w: 2, d: 1 }, fireplace: { w: 2, d: 1 }, gifts: { w: 1, d: 1 },
    rug: { w: 3, d: 2, flat: true }, lamp: { w: 1, d: 1 }, shelf: { w: 2, d: 1 }, plant: { w: 1, d: 1 },
    piano: { w: 2, d: 1 }, snowman: { w: 1, d: 1 }, cat: { w: 1, d: 1 }, dog: { w: 1, d: 1 },
    candles: { w: 1, d: 1 }, pomegranates: { w: 1, d: 1 }, radio: { w: 1, d: 1 }, clock: { w: 1, d: 1 },
    console: { w: 1, d: 1 }, poster: { w: 2, d: 1, wall: true }, desk: { w: 2, d: 2 }, wreath: { w: 1, d: 1, wall: true },
    // people who live in the room: they walk around by themselves (stands: never sits down; pace: cells a second)
    p_santa: { w: 1, d: 1, person: true, pace: 0.75 }, p_scrooge: { w: 1, d: 1, person: true, pace: 0.65 }, p_nazar: { w: 1, d: 1, person: true, pace: 0.95 },
    p_snowqueen: { w: 1, d: 1, person: true, pace: 0.8, stands: true }, p_nutcracker: { w: 1, d: 1, person: true, pace: 0.9 },
    p_elf: { w: 1, d: 1, person: true, pace: 1.3 }, p_gingerbread: { w: 1, d: 1, person: true, pace: 1.2 },
    // gifts from other homes (room-gift): never in the catalogue, only from an opened gift
    g_mandarins: { w: 1, d: 1, gift: true }, g_gata: { w: 1, d: 1, gift: true }, g_champagne: { w: 1, d: 1, gift: true },
    g_globe: { w: 1, d: 1, gift: true }, g_santa: { w: 1, d: 1, gift: true }, g_snowmaiden: { w: 1, d: 1, gift: true },
    g_sign2027: { w: 2, d: 1, wall: true, gift: true }, g_sparklers: { w: 1, d: 1, gift: true },
    g_sled: { w: 1, d: 1, gift: true }, g_wreath: { w: 2, d: 1, wall: true, gift: true }
  };
  // What a guest can leave as a gift. Keep in step with ROOM_GIFT_ITEMS (validation.ts) and 0023.
  var GIFT_ORDER = ["g_mandarins", "g_gata", "g_champagne", "g_globe", "g_santa", "g_snowmaiden", "g_sign2027", "g_sparklers", "g_sled", "g_wreath"];
  // Keep in step with ROOM_ITEM_TYPES (validation.ts).
  var PEOPLE = ["p_santa", "p_scrooge", "p_nazar", "p_snowqueen", "p_nutcracker", "p_elf", "p_gingerbread"], MAX_PEOPLE = 6;
  var ORDER = ["tree", "fireplace", "sofa", "armchair", "table", "tv", "gifts", "rug", "lamp", "shelf", "piano", "plant",
    "tree_small", "candles", "pomegranates", "radio", "clock", "snowman", "cat", "dog", "console", "poster", "wreath", "desk"];
  var WALLS = { cream: ["#d9c7a6", "#cdb894"], sage: ["#8aa38c", "#7d957f"], night: ["#2b375a", "#232d48"], berry: ["#7e3340", "#6f2c36"] };
  var FLOORS = ["oak", "walnut", "tile"];
  var DEFAULT = { v: 1, wall: "cream", floor: "oak", glow: true, items: [
    ["rug", 2, 3, 0], ["tree", 0, 0, 0], ["fireplace", 3, 0, 0], ["sofa", 3, 5, 2], ["armchair", 6, 3, 3],
    ["gifts", 1, 0, 0], ["table", 3, 3, 0], ["lamp", 0, 6, 0], ["cat", 5, 1, 0]
  ] };

  /* ---------- templates (starting points) and seeded random rooms ---------- */
  var TEMPLATES = {
    empty: { v: 2, wall: "cream", floor: "oak", glow: true, items: [] }, // v 2: really empty, no wreath
    cozy: DEFAULT,
    party: { v: 1, wall: "berry", floor: "tile", glow: true, items: [
      ["rug", 2, 3, 0], ["tv", 3, 0, 0], ["sofa", 3, 5, 2], ["armchair", 1, 3, 1], ["armchair", 6, 3, 3], ["table", 3, 3, 0],
      ["gifts", 0, 0, 0], ["gifts", 6, 0, 0], ["tree_small", 7, 0, 0], ["tree_small", 0, 7, 0], ["candles", 7, 7, 0],
      ["radio", 5, 0, 0], ["dog", 5, 6, 0], ["pomegranates", 1, 1, 0]] },
    classic: { v: 1, wall: "sage", floor: "walnut", glow: true, items: [
      ["rug", 2, 2, 0], ["fireplace", 3, 0, 0], ["tree", 0, 0, 0], ["lamp", 1, 0, 0], ["piano", 0, 4, 1], ["clock", 7, 0, 0],
      ["shelf", 7, 3, 3], ["armchair", 2, 3, 1], ["armchair", 5, 3, 3], ["table", 3, 4, 0], ["plant", 6, 0, 0],
      ["candles", 5, 0, 0], ["cat", 3, 2, 0], ["snowman", 7, 7, 0]] }
  };
  // Where a poster can hang: [x, z, r]. Back wall (r 0) left of the window; left wall (r 1)
  // before the wreath, between the wreath and the 2027 picture, and after the picture.
  // [0, 2, 1] is the wreath's own spot (one cell wide), where it hung when it was part of the wall.
  var WALL_SPOTS = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 0, 1], [0, 2, 1], [0, 3, 1], [0, 6, 1]];
  var WREATH_SPOT = ["wreath", 0, 2, 1];
  function onFreeWall(it) { return WALL_SPOTS.some(function (w) { return it[1] === w[0] && it[2] === w[1] && it[3] === w[2]; }); }
  // centre of a spot's footprint on the floor, to find the spot nearest to the pointer
  function spotCentre(w) { return w[2] === 0 ? [w[0] + 1, 0.5] : [0.5, w[1] + 1]; }
  // Small items can stand on a surface: the free right half of the computer desk (beside the monitor).
  var SMALL = { console: true, candles: true };
  var SURFACES = { desk: { top: 0.76, free: function (lx, lz) { return lx > 0 && lz < 0; } } };
  // index of the surface item a small item stands on, or -1
  function surfaceIndex(items, it, ignore) {
    if (!SMALL[it[0]]) return -1;
    var cx = it[1] + 0.5, cz = it[2] + 0.5;
    for (var i = 0; i < items.length; i++) {
      var o = items[i], S = SURFACES[o[0]]; if (i === ignore || !S) continue;
      var f = fp(o[0], o[3]), ox = o[1] + f.w / 2, oz = o[2] + f.d / 2, a = -o[3] * Math.PI / 2;
      var dx = cx - ox, dz = cz - oz, lx = dx * Math.cos(a) + dz * Math.sin(a), lz = -dx * Math.sin(a) + dz * Math.cos(a);
      if (Math.abs(dx) < f.w / 2 && Math.abs(dz) < f.d / 2 && S.free(lx, lz)) return i;
    }
    return -1;
  }
  function cellsOf(it) { var f = fp(it[0], it[3]), out = []; for (var x = 0; x < f.w; x++) for (var z = 0; z < f.d; z++) out.push((it[1] + x) + "," + (it[2] + z)); return out; }
  function fitsIn(items, it, ignore) {
    var f = fp(it[0], it[3]);
    if (it[1] < 0 || it[2] < 0 || it[1] + f.w > N || it[2] + f.d > N) return false;
    if (CATALOG[it[0]].flat) return true;
    var wall = !!CATALOG[it[0]].wall;
    if (wall && !onFreeWall(it)) return false;
    var mine = cellsOf(it), on = surfaceIndex(items, it, ignore), person = !!CATALOG[it[0]].person;
    return items.every(function (o, i) {
      if (i === ignore || CATALOG[o[0]].flat || !!CATALOG[o[0]].wall !== wall) return true;
      if (!person && CATALOG[o[0]].person) return true; // people make way for furniture
      if (i === on) return true; // standing on this desk
      if (SURFACES[it[0]] && surfaceIndex(items, o, -1) === ignore && ignore >= 0) return true; // a desk moving with things on it
      var theirs = cellsOf(o); return !mine.some(function (c) { return theirs.indexOf(c) >= 0; });
    });
  }
  // A different room for every plot whose owner hasn't decorated it yet.
  function randomRoom(seed) {
    var r = rnd((seed | 0) * 7919 + 13), names = ["cozy", "party", "classic", "cozy", "classic"];
    var base = TEMPLATES[names[(r() * names.length) | 0]], walls = Object.keys(WALLS);
    var l = { v: 1, wall: r() < 0.6 ? walls[(r() * walls.length) | 0] : base.wall, floor: r() < 0.5 ? FLOORS[(r() * FLOORS.length) | 0] : base.floor, glow: r() < 0.85, items: base.items.map(function (x) { return x.slice(); }) };
    var drop = (r() * 5) | 0;
    for (var d = 0; d < drop && l.items.length > 3; d++) { var k = 1 + ((r() * (l.items.length - 1)) | 0); if (l.items[k][0] !== "rug") l.items.splice(k, 1); }
    var extras = ["cat", "dog", "snowman", "plant", "candles", "gifts", "radio", "pomegranates", "tree_small", "lamp", "clock", "armchair"], add = 1 + ((r() * 5) | 0);
    for (var a = 0; a < add; a++) {
      var type = extras[(r() * extras.length) | 0];
      for (var tries = 0; tries < 30; tries++) { var it = [type, (r() * N) | 0, (r() * N) | 0, (r() * 4) | 0]; if (fitsIn(l.items, it, -1)) { l.items.push(it); break; } }
    }
    return l;
  }

  /* ---------- tiny synth for the things in the room ---------- */
  var Snd = (function () {
    var ac = null, muted = false;
    function ctx() {
      if (muted) return null;
      if (!ac) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ac = new C(); } catch (e) { return null; } }
      if (ac.state === "suspended") ac.resume();
      return ac;
    }
    function tone(f, d, type, vol, delay, to) {
      var c = ctx(); if (!c) return;
      var t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain();
      o.type = type || "sine"; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + d + 0.05);
    }
    function noise(d, vol, freq, delay) {
      var c = ctx(); if (!c) return;
      var t = c.currentTime + (delay || 0), n = Math.max(1, Math.floor(c.sampleRate * d)), b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0);
      for (var i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = b; f.type = "bandpass"; f.frequency.value = freq || 1200; g.gain.value = vol || 0.2;
      src.connect(f); f.connect(g); g.connect(c.destination); src.start(t);
    }
    return { tone: tone, noise: noise, mute: function (v) { muted = !!v; }, muted: function () { return muted; } };
  })();
  var PIANO = [523, 587, 659, 523, 659, 784, 698, 659, 587, 523, 392, 523];
  var RADIO = [392, 523, 587, 659, 587, 523, 659, 784];

  function fp(type, r) { var c = CATALOG[type]; return r % 2 ? { w: c.d, d: c.w } : { w: c.w, d: c.d }; }
  function valid(layout) {
    if (!layout || typeof layout !== "object" || !Array.isArray(layout.items)) return false;
    return layout.items.every(function (it) { return Array.isArray(it) && CATALOG[it[0]]; });
  }

  /* ---------- small helpers ---------- */
  function mat(color, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.8, metalness: 0 }, o || {})); }
  function glowMat(color) { return new THREE.MeshBasicMaterial({ color: color, toneMapped: false }); }
  function box(w, h, d, m, x, y, z) { var g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); g.position.set(x || 0, (y || 0) + h / 2, z || 0); g.castShadow = g.receiveShadow = true; return g; }
  function cyl(rt, rb, h, m, x, y, z, seg) { var g = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 18), m); g.position.set(x || 0, (y || 0) + h / 2, z || 0); g.castShadow = g.receiveShadow = true; return g; }
  function sph(r, m, x, y, z, seg) { var g = new THREE.Mesh(new THREE.SphereGeometry(r, seg || 16, seg ? Math.max(6, seg - 4) : 12), m); g.position.set(x || 0, y || 0, z || 0); g.castShadow = true; return g; }
  function cone(r, h, m, x, y, z, seg) { var g = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg || 9), m); g.position.set(x || 0, (y || 0) + h / 2, z || 0); g.castShadow = true; return g; }
  function canvasTex(w, h, draw) {
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.canvas = c;
    return t;
  }
  function rnd(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  /* ---------- textures ---------- */
  function floorTex(kind) {
    return canvasTex(512, 512, function (g, W, H) {
      var r = rnd(kind.length * 99 + 7);
      if (kind === "tile") {
        for (var i = 0; i < 8; i++) for (var j = 0; j < 8; j++) {
          g.fillStyle = (i + j) % 2 ? "#d9d2c3" : "#3b4152"; g.fillRect(i * 64, j * 64, 64, 64);
          g.fillStyle = "rgba(0,0,0,.08)"; g.fillRect(i * 64, j * 64 + 62, 64, 2); g.fillRect(i * 64 + 62, j * 64, 2, 64);
        }
        return;
      }
      var base = kind === "walnut" ? [92, 58, 38] : [176, 128, 82];
      for (var y = 0; y < H; y += 32) {
        var off = r() * 200;
        for (var x = -off; x < W; x += 256) {
          var v = 0.85 + r() * 0.3;
          g.fillStyle = "rgb(" + (base[0] * v | 0) + "," + (base[1] * v | 0) + "," + (base[2] * v | 0) + ")";
          g.fillRect(x, y, 256, 32);
          g.strokeStyle = "rgba(0,0,0,.05)";
          for (var k = 0; k < 5; k++) { g.beginPath(); g.moveTo(x, y + 4 + r() * 24); g.bezierCurveTo(x + 80, y + r() * 32, x + 170, y + r() * 32, x + 256, y + 4 + r() * 24); g.stroke(); }
          g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(x, y, 2, 32);
        }
        g.fillStyle = "rgba(0,0,0,.3)"; g.fillRect(0, y + 31, W, 1);
      }
    });
  }
  function wallTex(kind) {
    var c = WALLS[kind] || WALLS.cream;
    return canvasTex(256, 256, function (g, W, H) {
      g.fillStyle = c[0]; g.fillRect(0, 0, W, H);
      g.fillStyle = "rgba(255,255,255,.07)";
      for (var x = 0; x < W; x += 32) g.fillRect(x, 0, 12, H);
      g.fillStyle = "rgba(0,0,0,.05)";
      for (var y = 16; y < H; y += 32) for (var x2 = 16; x2 < W; x2 += 32) { g.beginPath(); g.arc(x2 + (y % 64 ? 16 : 0) - 16, y, 2.2, 0, 7); g.fill(); }
    });
  }
  // Armenian carpet: red field, blue border, gold diamonds (an original pattern, not a copy of a specific rug).
  function rugTex() {
    return canvasTex(512, 344, function (g, W, H) {
      g.fillStyle = "#1f2f5c"; g.fillRect(0, 0, W, H);
      g.fillStyle = "#9c2230"; g.fillRect(26, 26, W - 52, H - 52);
      g.strokeStyle = "#e3b45a"; g.lineWidth = 4; g.strokeRect(18, 18, W - 36, H - 36); g.strokeRect(34, 34, W - 68, H - 68);
      for (var i = 0; i < 26; i++) { g.fillStyle = i % 2 ? "#e3b45a" : "#f0e2c4"; var x = 14 + i * 19; g.save(); g.translate(x, 10); g.rotate(Math.PI / 4); g.fillRect(-3, -3, 6, 6); g.restore(); g.save(); g.translate(x, H - 10); g.rotate(Math.PI / 4); g.fillRect(-3, -3, 6, 6); g.restore(); }
      function diamond(cx, cy, s, col) { g.fillStyle = col; g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx + s * 0.75, cy); g.lineTo(cx, cy + s); g.lineTo(cx - s * 0.75, cy); g.closePath(); g.fill(); }
      [[W * 0.3, H / 2], [W * 0.5, H / 2], [W * 0.7, H / 2]].forEach(function (p, i) {
        diamond(p[0], p[1], 92, "#1f2f5c"); diamond(p[0], p[1], 72, i === 1 ? "#e3b45a" : "#c96a2b"); diamond(p[0], p[1], 46, "#9c2230");
        diamond(p[0], p[1], 22, "#f0e2c4");
        g.fillStyle = "#1f2f5c"; [[-40, 0], [40, 0], [0, -64], [0, 64]].forEach(function (d) { g.save(); g.translate(p[0] + d[0], p[1] + d[1]); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore(); });
      });
    });
  }
  // The window view: night, snow, and the two peaks of Ararat.
  function viewTex() {
    var flakes = []; var r = rnd(42);
    for (var i = 0; i < 70; i++) flakes.push([r() * 256, r() * 320, 0.6 + r() * 1.6, 0.3 + r() * 0.8]);
    var t = canvasTex(256, 320, function () {});
    t.draw = function (time) {
      var g = t.canvas.getContext("2d"), W = 256, H = 320;
      var sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, "#0a1636"); sky.addColorStop(0.7, "#22325e"); sky.addColorStop(1, "#3a3f63");
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff"; for (var s = 0; s < 40; s++) { g.globalAlpha = 0.3 + 0.7 * ((s * 37) % 10) / 10; g.fillRect((s * 71) % W, (s * 43) % 150, 1.4, 1.4); }
      g.globalAlpha = 1;
      g.fillStyle = "#f6efd8"; g.beginPath(); g.arc(60, 56, 15, 0, 7); g.fill();
      // Small Sis on the left, tall Masis on the right.
      g.fillStyle = "#4b5679"; g.beginPath(); g.moveTo(-10, 300); g.lineTo(58, 214); g.lineTo(102, 250); g.lineTo(176, 112); g.lineTo(270, 280); g.lineTo(270, 330); g.lineTo(-10, 330); g.fill();
      g.fillStyle = "#e9eefc"; g.beginPath(); g.moveTo(140, 168); g.lineTo(176, 112); g.lineTo(212, 168); g.lineTo(198, 160); g.lineTo(186, 174); g.lineTo(172, 160); g.lineTo(156, 172); g.fill();
      g.beginPath(); g.moveTo(44, 232); g.lineTo(58, 214); g.lineTo(76, 230); g.lineTo(66, 226); g.fill();
      g.fillStyle = "#1a2140"; g.fillRect(0, 285, W, 40);
      g.fillStyle = "#ffd27a"; [[30, 292], [62, 296], [120, 290], [180, 295], [220, 291]].forEach(function (p) { g.fillRect(p[0], p[1], 3, 3); });
      g.fillStyle = "#fff";
      flakes.forEach(function (f) { var y = (f[1] + time * 24 * f[3]) % H, x = f[0] + Math.sin(time * f[3] + f[1]) * 6; g.globalAlpha = 0.85; g.beginPath(); g.arc(x, y, f[2], 0, 7); g.fill(); });
      g.globalAlpha = 1; t.needsUpdate = true;
    };
    t.draw(0);
    return t;
  }
  function screenTex() {
    var t = canvasTex(256, 144, function () {});
    t.mode = 0;
    t.draw = function (time) {
      var g = t.canvas.getContext("2d"), W = 256, H = 144;
      g.fillStyle = "#07060c"; g.fillRect(0, 0, W, H);
      if (t.mode === 1) { // fireworks
        for (var b = 0; b < 4; b++) { var ph = (time * 0.6 + b * 0.25) % 1, cx = 40 + b * 58, cy = 40 + (b % 2) * 30, cols = ["#ffd27a", "#ff6b57", "#7cc2ff", "#74e6a0"];
          g.strokeStyle = cols[b]; g.globalAlpha = 1 - ph; for (var k = 0; k < 12; k++) { var a = k / 12 * 6.28; g.beginPath(); g.moveTo(cx + Math.cos(a) * ph * 10, cy + Math.sin(a) * ph * 10); g.lineTo(cx + Math.cos(a) * ph * 34, cy + Math.sin(a) * ph * 34); g.stroke(); } }
        g.globalAlpha = 1; t.needsUpdate = true; return;
      }
      if (t.mode === 2) { // snowy Ararat
        var sk = g.createLinearGradient(0, 0, 0, H); sk.addColorStop(0, "#0d1a40"); sk.addColorStop(1, "#33406b"); g.fillStyle = sk; g.fillRect(0, 0, W, H);
        g.fillStyle = "#e9eefc"; g.beginPath(); g.moveTo(6, 130); g.lineTo(66, 92); g.lineTo(98, 108); g.lineTo(162, 40); g.lineTo(250, 130); g.fill();
        g.fillStyle = "#fff"; for (var q = 0; q < 40; q++) { g.fillRect((q * 53 + time * 20) % W, (q * 29 + time * 30) % H, 2, 2); }
        t.needsUpdate = true; return;
      }
      if (t.mode === 4) { // a game: a car racing into a neon sunset (the console)
        var gs = g.createLinearGradient(0, 0, 0, H * 0.55); gs.addColorStop(0, "#1b0f3a"); gs.addColorStop(1, "#ff5e7e"); g.fillStyle = gs; g.fillRect(0, 0, W, H * 0.55);
        g.fillStyle = "#ffcf5a"; g.beginPath(); g.arc(W / 2, H * 0.55, 34, Math.PI, 0); g.fill();
        g.fillStyle = "#16082a"; g.fillRect(0, H * 0.55, W, H * 0.45);
        g.strokeStyle = "#ff5ec8"; g.lineWidth = 1.5;
        for (var gl = -6; gl <= 6; gl++) { g.beginPath(); g.moveTo(W / 2 + gl * 6, H * 0.55); g.lineTo(W / 2 + gl * 48, H); g.stroke(); }
        for (var gr2 = 0; gr2 < 7; gr2++) { var yy = H * 0.55 + Math.pow(((gr2 + time * 2) % 7) / 7, 2) * H * 0.45; g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke(); }
        var cx2 = W / 2 + Math.sin(time * 1.3) * 40;
        g.fillStyle = "#7cc2ff"; g.fillRect(cx2 - 18, H - 30, 36, 12); g.fillStyle = "#ff6b57"; g.fillRect(cx2 - 16, H - 20, 6, 4); g.fillRect(cx2 + 10, H - 20, 6, 4);
        g.fillStyle = "#fff"; g.font = "bold 11px sans-serif"; g.textAlign = "left"; g.fillText(String(Math.floor(time * 37) % 10000).padStart(5, "0"), 8, 16);
        t.needsUpdate = true; return;
      }
      if (t.mode === 3) { // a countdown
        g.fillStyle = "#e9c77b"; g.font = "bold 64px Georgia, serif"; g.textAlign = "center"; g.fillText(String(10 - (Math.floor(time) % 10)), W / 2, 96);
        g.fillStyle = "rgba(255,255,255,.7)"; g.font = "bold 12px sans-serif"; g.fillText("2027", W / 2, 124); t.needsUpdate = true; return;
      }
      for (var i = 0; i < 9; i++) {
        var x = 128 + Math.sin(time * 2 + i) * 18 + (i - 4) * 9, h = 60 + Math.sin(time * 5 + i * 1.7) * 18 + (4 - Math.abs(i - 4)) * 9;
        var gr = g.createLinearGradient(0, H - h - 10, 0, H - 10); gr.addColorStop(0, "rgba(255,210,120,0)"); gr.addColorStop(0.4, "rgba(255,150,60,.85)"); gr.addColorStop(1, "rgba(255,240,190,1)");
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, H - 10 - h / 2, 14, h / 2, 0, 0, 7); g.fill();
      }
      g.fillStyle = "rgba(255,255,255,.85)"; g.font = "bold 13px sans-serif"; g.textAlign = "center"; g.fillText("2027", W / 2, 20);
      t.needsUpdate = true;
    };
    t.draw(0);
    return t;
  }
  // An original neon "sunset city" poster: palms, a striped sun, a skyline and its reflection.
  function posterTex() {
    return canvasTex(384, 256, function (g, W, H) {
      var sky = g.createLinearGradient(0, 0, 0, H * 0.62);
      sky.addColorStop(0, "#1b0f3a"); sky.addColorStop(0.45, "#7a1f6b"); sky.addColorStop(0.8, "#ff5e7e"); sky.addColorStop(1, "#ffb35c");
      g.fillStyle = sky; g.fillRect(0, 0, W, H * 0.62);
      g.fillStyle = "rgba(255,255,255,.8)"; for (var s = 0; s < 40; s++) g.fillRect((s * 97) % W, (s * 53) % (H * 0.3), 1.5, 1.5);
      var sun = g.createLinearGradient(0, 60, 0, 160); sun.addColorStop(0, "#ffe27a"); sun.addColorStop(1, "#ff4f8b");
      g.fillStyle = sun; g.beginPath(); g.arc(W / 2, 140, 62, Math.PI, 0); g.fill();
      g.fillStyle = "#ff5e7e"; for (var k = 0; k < 6; k++) g.fillRect(W / 2 - 64, 104 + k * 7 + k * k * 0.6, 128, 2 + k * 0.6);
      g.fillStyle = "#2a0f3d";
      [[10, 46], [40, 70], [64, 38], [92, 88], [120, 58], [262, 64], [290, 96], [322, 52], [350, 80]].forEach(function (b) {
        g.fillRect(b[0], H * 0.62 - b[1], 26, b[1]);
      });
      g.fillStyle = "#ffd27a"; for (var w = 0; w < 70; w++) { var bx = [10, 40, 64, 92, 120, 262, 290, 322, 350][w % 9]; g.fillRect(bx + 4 + (w * 7) % 18, H * 0.62 - 10 - (w * 13) % 70, 2, 3); }
      var sea = g.createLinearGradient(0, H * 0.62, 0, H); sea.addColorStop(0, "#3a1250"); sea.addColorStop(1, "#0d0820");
      g.fillStyle = sea; g.fillRect(0, H * 0.62, W, H * 0.38);
      g.strokeStyle = "rgba(255,120,150,.55)"; for (var r = 0; r < 9; r++) { g.lineWidth = 2; g.beginPath(); var y = H * 0.66 + r * 9; g.moveTo(W / 2 - 60 + r * 4, y); g.lineTo(W / 2 + 60 - r * 4, y); g.stroke(); }
      function palm(x, h, flip) {
        g.strokeStyle = "#12061f"; g.lineWidth = 5; g.beginPath(); g.moveTo(x, H); g.quadraticCurveTo(x + 14 * flip, H - h * 0.6, x + 6 * flip, H - h); g.stroke();
        g.fillStyle = "#12061f";
        for (var l = 0; l < 6; l++) { var a = -Math.PI + l * 0.55 + (flip < 0 ? 0.2 : 0); g.beginPath(); g.ellipse(x + 6 * flip + Math.cos(a) * 26, H - h + Math.sin(a) * 10 + 8, 30, 6, a, 0, 6.3); g.fill(); }
      }
      palm(34, 190, 1); palm(352, 170, -1);
      g.strokeStyle = "#ff5ec8"; g.lineWidth = 3; g.strokeRect(5, 5, W - 10, H - 10);
    });
  }
  function neonTex() {
    return canvasTex(512, 210, function (g, W, H) {
      g.fillStyle = "#120a24"; g.fillRect(0, 0, W, H);
      g.font = "bold 150px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.shadowColor = "#ff5fd2"; g.shadowBlur = 28; g.strokeStyle = "#ff8fe3"; g.lineWidth = 10; g.strokeText("2027", W / 2, H / 2 + 8);
      g.shadowBlur = 12; g.fillStyle = "#ffe6fa"; g.fillText("2027", W / 2, H / 2 + 8);
      g.shadowColor = "#ffd27a"; g.shadowBlur = 16; g.fillStyle = "#ffd27a";
      [[40, 40], [470, 40], [40, 172], [470, 172]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 7, 0, 7); g.fill(); });
    });
  }
  function gataTex() {
    return canvasTex(256, 256, function (g, W, H) {
      var gr = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W / 2); gr.addColorStop(0, "#e3a85a"); gr.addColorStop(1, "#a8652a");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = "rgba(90,45,15,.55)"; g.lineWidth = 5;
      g.beginPath(); g.arc(W / 2, H / 2, 40, 0, 7); g.stroke(); g.beginPath(); g.arc(W / 2, H / 2, 90, 0, 7); g.stroke();
      for (var i = 0; i < 8; i++) { var a = i / 8 * 6.28; g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * 40, H / 2 + Math.sin(a) * 40); g.lineTo(W / 2 + Math.cos(a) * 90, H / 2 + Math.sin(a) * 90); g.stroke();
        g.beginPath(); g.arc(W / 2 + Math.cos(a + 0.39) * 65, H / 2 + Math.sin(a + 0.39) * 65, 8, 0, 7); g.stroke(); }
    });
  }
  function giftTextures() {
    M.neonTex = M.neonTex || neonTex();
    if (!M.gataTop) M.gataTop = new THREE.MeshStandardMaterial({ map: gataTex(), roughness: 0.75 });
  }
  function glowSpriteTex() {
    return canvasTex(64, 64, function (g) {
      var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    });
  }

  /* ---------- item models: centred on their footprint, front facing +z ---------- */
  var M = {};
  function mats() {
    if (M.ready) return M;
    M.ready = true;
    M.wood = mat("#7a4a2b"); M.woodDark = mat("#4a2c1c"); M.woodLight = mat("#b98454");
    M.green = mat("#123d27", { flatShading: true, roughness: 0.9 }); M.green2 = mat("#1a5233", { flatShading: true, roughness: 0.9 });
    M.gold = mat("#e9c77b", { metalness: 0.6, roughness: 0.35 }); M.star = glowMat("#ffd86b");
    M.red = mat("#a3283a"); M.red2 = mat("#c8473b"); M.cream = mat("#efe4cf"); M.white = mat("#f4f1ea", { roughness: 0.9 });
    M.black = mat("#16161c", { roughness: 0.3, metalness: 0.2 }); M.stone = mat("#8b8579", { flatShading: true }); M.metal = mat("#9aa0ab", { metalness: 0.7, roughness: 0.35 });
    M.fabric = mat("#7b2433", { roughness: 0.95 }); M.fabric2 = mat("#c99a3b", { roughness: 0.95 }); M.blue = mat("#2d4f8f");
    M.consoleWhite = mat("#f1f2f5", { roughness: 0.35 }); M.consoleLight = glowMat("#5aa8ff");
    M.chair = mat("#2b3142", { roughness: 0.7 }); M.pcGlow = glowMat("#c77dff");
    M.fire = glowMat("#ff7a2a"); M.fire2 = glowMat("#ffc45a"); M.flame = glowMat("#ffd27a");
    M.orange = mat("#e58a3a"); M.brown = mat("#7a5233"); M.pot = mat("#b2643f"); M.leaf = mat("#3f8a4f", { flatShading: true });
    M.shade = new THREE.MeshBasicMaterial({ color: "#ffd59a", side: THREE.DoubleSide, toneMapped: false });
    // gifts
    M.mandarin = mat("#ff7300", { roughness: 0.5, emissive: "#ff5a00", emissiveIntensity: 0.18 }); M.santaRed = mat("#b8101c", { roughness: 0.75 }); M.skin = mat("#f1c9a5"); M.hair = mat("#d9b26a");
    M.iceBlue = mat("#8fc4ec", { roughness: 0.6 }); M.bottle = mat("#1f4a2c", { roughness: 0.2, metalness: 0.3 });
    M.glass = mat("#e8f2ff", { transparent: true, opacity: 0.35, roughness: 0.05 }); M.bubbly = mat("#f3d98a", { transparent: true, opacity: 0.8, roughness: 0.1 });
    M.glassBall = new THREE.MeshStandardMaterial({ color: "#d8ecff", transparent: true, opacity: 0.28, roughness: 0.02, metalness: 0.2, emissive: "#9cc8ff", emissiveIntensity: 0.12, depthWrite: false });
    M.gataSide = mat("#c98a3e", { roughness: 0.7 });
    // people
    M.coat = mat("#4a4f5e", { roughness: 0.95 }); M.mustard = mat("#a8803a"); M.berryCloth = mat("#7c1f33", { roughness: 0.95 }); M.leafCloth = mat("#2f7d46", { roughness: 0.9 });
    M.fur = mat("#3a2a20", { roughness: 1, flatShading: true }); M.darkHair = mat("#241812"); M.silverHair = mat("#a9c3e6", { roughness: 0.6 }); M.blush = mat("#d9796a");
    M.iceWhite = mat("#e6f1fb", { roughness: 0.45 }); M.cape = mat("#6fa6dc", { roughness: 0.6, side: THREE.DoubleSide }); M.dough = mat("#a9682f", { roughness: 0.9 });
    M.ice = mat("#c9ecff", { roughness: 0.1, emissive: "#7cc8ff", emissiveIntensity: 0.45 });
    return M;
  }
  /* A walking figure: legs, body, arms and head on pivots, so the people of the room can move.
     Returns { g, body, head, armL, armR, legs }. Everything on the body is measured from the hip. */
  var HIP = 0.36;
  function figure(o) {
    var g = new THREE.Group(), inn = new THREE.Group(), skin = o.skin || M.skin; g.add(inn); inn.scale.setScalar((o.s || 1) * 1.12);
    var legs = [-1, 1].map(function (sd) {
      var l = new THREE.Group(); l.position.set(sd * 0.09, HIP, 0); inn.add(l);
      if (!o.noLegs) { var w = o.lw || 0.07; l.add(cyl(w, w * 0.92, HIP - 0.05, o.leg, 0, 0.05 - HIP)); l.add(box(0.13, 0.08, 0.21, o.shoe, 0, -HIP, 0.035)); }
      return l;
    });
    var body = new THREE.Group(); body.position.y = HIP; inn.add(body);
    body.add(cyl(o.tt, o.tb, 0.42, o.torso));
    var arms = [-1, 1].map(function (sd) {
      var a = new THREE.Group(), w = o.aw || 0.055; a.position.set(sd * (o.tt + 0.045), 0.38, 0); a.rotation.z = sd * 0.2; body.add(a);
      a.add(cyl(w, w * 1.05, 0.28, o.sleeve || o.torso, 0, -0.28)); a.add(sph(w, o.sleeve || o.torso, 0, 0, 0, 10)); a.add(sph(w * 1.05, o.hand, 0, -0.32, 0, 10));
      return a;
    });
    var head = new THREE.Group(); head.position.y = 0.58; body.add(head);
    head.add(sph(0.17, skin)); [-0.06, 0.06].forEach(function (x) { head.add(sph(0.021, M.black, x, 0.03, 0.158, 8)); });
    g.userData.rig = { body: body, head: head, armL: arms[0], armR: arms[1], legs: legs, inn: inn };
    return { g: g, body: body, head: head, armL: arms[0], armR: arms[1], legs: legs };
  }
  // A person is made of many small parts. On a phone each part costs a draw call (twice, with shadows),
  // so the still parts of every moving piece (body, head, an arm, a leg) are baked into one mesh per material.
  function bake(g) {
    var groups = []; g.traverse(function (o) { if (o.isGroup) groups.push(o); });
    groups.forEach(function (grp) {
      var by = new Map();
      grp.children.slice().forEach(function (m) {
        if (!m.isMesh || Object.keys(m.userData).length) return; // spinning or glowing parts stay apart
        if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(m);
      });
      by.forEach(function (list, material) {
        if (list.length < 2) return;
        var pos = [], nor = [], uv = [], idx = [], base = 0;
        list.forEach(function (m) {
          m.updateMatrix(); var geo = m.geometry.clone(); geo.applyMatrix4(m.matrix);
          var p = geo.getAttribute("position"), n = geo.getAttribute("normal"), u = geo.getAttribute("uv");
          for (var i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); }
          if (geo.index) for (var j = 0; j < geo.index.count; j++) idx.push(geo.index.getX(j) + base); else for (var k = 0; k < p.count; k++) idx.push(k + base);
          base += p.count; grp.remove(m); m.geometry.dispose(); geo.dispose();
        });
        var bg = new THREE.BufferGeometry();
        bg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); bg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        bg.setIndex(base > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
        var one = new THREE.Mesh(bg, material); one.castShadow = one.receiveShadow = true; grp.add(one);
      });
    });
    return g;
  }
  function ring(r, t, m, x, y, z) { var a = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 22), m); a.rotation.x = Math.PI / 2; a.position.set(x, y, z); a.castShadow = true; return a; }
  function smile(head, m) { var s = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.011, 6, 14, Math.PI * 0.8), m); s.rotation.z = Math.PI * 1.1; s.position.set(0, -0.045, 0.158); head.add(s); }
  // a small round side table; gifts that sit on a table stand on it (top at h)
  function sideTable(h) {
    var g = new THREE.Group();
    g.add(cyl(0.2, 0.24, 0.04, M.woodDark)); g.add(cyl(0.04, 0.04, h - 0.05, M.woodDark, 0, 0.04));
    g.add(cyl(0.36, 0.36, 0.04, M.wood, 0, h - 0.04));
    return g;
  }
  // a wrapped gift box left by a guest (not a layout item): body, ribbons, bow and a lid that flies off
  var WRAPS = [["#c8243c", "#f3d27a"], ["#2d5fb8", "#f4f1ea"], ["#2a7349", "#e9c77b"], ["#7b3fa0", "#ffd27a"], ["#e9c77b", "#c8243c"]];
  function wrapped(k) {
    var c = WRAPS[Math.abs(k | 0) % WRAPS.length], body = mat(c[0], { roughness: 0.5 }), rib = mat(c[1], { metalness: 0.4, roughness: 0.35 });
    var g = new THREE.Group();
    g.add(box(0.56, 0.48, 0.56, body)); g.add(box(0.58, 0.49, 0.08, rib)); g.add(box(0.08, 0.49, 0.58, rib));
    var lid = new THREE.Group(); lid.position.y = 0.48; lid.userData.lid = true; g.add(lid);
    lid.add(box(0.62, 0.1, 0.62, body)); lid.add(box(0.64, 0.105, 0.09, rib)); lid.add(box(0.09, 0.105, 0.64, rib));
    [-1, 1].forEach(function (sd) { var l = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 16), rib); l.position.set(sd * 0.09, 0.18, 0); l.rotation.y = sd * 0.5; l.scale.y = 0.8; lid.add(l); });
    lid.add(sph(0.05, rib, 0, 0.13, 0, 10));
    return g;
  }
  function tree(scale) {
    var g = new THREE.Group(), s = scale || 1;
    g.add(cyl(0.12, 0.16, 0.35, M.woodDark));
    var layers = [[0.82, 1.0, 0.25], [0.66, 0.9, 0.85], [0.48, 0.8, 1.4], [0.3, 0.62, 1.9]];
    layers.forEach(function (l, i) { g.add(cone(l[0], l[1], i % 2 ? M.green2 : M.green, 0, l[2], 0, 10)); });
    var st = new THREE.Mesh(new THREE.OctahedronGeometry(0.15), M.star); st.position.y = 2.62; st.userData.spin = true; g.add(st);
    var cols = ["#d8344a", "#e9c77b", "#3d7bd8", "#f2f2f2", "#c74b9a"], r = rnd(7);
    for (var i = 0; i < 18; i++) {
      var h = 0.4 + r() * 1.6, rad = (1 - (h - 0.25) / 2.0) * 0.75 + 0.05, a = r() * 6.28;
      var b = sph(0.07, mat(cols[i % cols.length], { metalness: 0.5, roughness: 0.25 }), Math.cos(a) * rad, h, Math.sin(a) * rad, 10);
      g.add(b);
    }
    g.userData.lights = [];
    for (var j = 0; j < 26; j++) { var hh = 0.35 + j / 26 * 1.9, rr = (1 - (hh - 0.25) / 2.0) * 0.78 + 0.06, aa = j * 2.4; g.userData.lights.push([Math.cos(aa) * rr, hh, Math.sin(aa) * rr]); }
    g.scale.setScalar(s);
    return g;
  }
  var BUILD = {
    tree: function () { return tree(1); },
    tree_small: function () { var g = new THREE.Group(); g.add(cyl(0.22, 0.17, 0.32, M.pot)); var t = tree(0.5); t.position.y = 0.3; g.add(t); g.userData.lights = t.userData.lights.map(function (p) { return [p[0] * 0.5, p[1] * 0.5 + 0.3, p[2] * 0.5]; }); return g; },
    sofa: function () {
      var g = new THREE.Group();
      g.add(box(1.9, 0.38, 0.85, M.fabric, 0, 0.1, 0.02)); g.add(box(1.9, 0.6, 0.22, M.fabric, 0, 0.3, -0.33));
      g.add(box(0.2, 0.55, 0.85, M.fabric, -0.9, 0.1, 0.02)); g.add(box(0.2, 0.55, 0.85, M.fabric, 0.9, 0.1, 0.02));
      g.add(box(0.82, 0.12, 0.6, M.fabric2, -0.42, 0.48, 0.08)); g.add(box(0.82, 0.12, 0.6, M.fabric2, 0.42, 0.48, 0.08));
      var p = box(0.36, 0.3, 0.1, M.cream, 0.55, 0.62, -0.18); p.rotation.z = 0.2; g.add(p);
      [[-0.85, 0.35], [0.85, 0.35], [-0.85, -0.35], [0.85, -0.35]].forEach(function (q) { g.add(cyl(0.04, 0.03, 0.1, M.woodDark, q[0], 0, q[1])); });
      return g;
    },
    armchair: function () {
      var g = new THREE.Group();
      g.add(box(0.85, 0.4, 0.8, M.fabric2, 0, 0.1, 0.02)); g.add(box(0.85, 0.65, 0.2, M.fabric2, 0, 0.3, -0.32));
      g.add(box(0.16, 0.55, 0.8, M.fabric2, -0.38, 0.1, 0.02)); g.add(box(0.16, 0.55, 0.8, M.fabric2, 0.38, 0.1, 0.02));
      g.add(box(0.55, 0.1, 0.55, M.red, 0, 0.5, 0.06));
      return g;
    },
    table: function () {
      var g = new THREE.Group();
      g.add(box(1.6, 0.07, 0.75, M.woodLight, 0, 0.42));
      [[-0.72, 0.3], [0.72, 0.3], [-0.72, -0.3], [0.72, -0.3]].forEach(function (q) { g.add(box(0.07, 0.42, 0.07, M.woodDark, q[0], 0, q[1])); });
      g.add(cyl(0.2, 0.2, 0.14, M.cream, -0.3, 0.49, 0)); g.add(cyl(0.12, 0.12, 0.1, M.red2, -0.3, 0.63, 0));
      g.add(cyl(0.06, 0.05, 0.11, M.white, 0.25, 0.49, 0.1)); g.add(cyl(0.06, 0.05, 0.11, M.blue, 0.45, 0.49, -0.12));
      var c = cyl(0.025, 0.025, 0.14, M.cream, 0.05, 0.49, -0.2); g.add(c); var f = sph(0.03, M.flame, 0.05, 0.67, -0.2, 8); g.add(f); f.userData.flicker = true;
      return g;
    },
    tv: function () {
      var g = new THREE.Group();
      g.add(box(1.8, 0.45, 0.5, M.woodDark, 0, 0, -0.1));
      g.add(box(0.06, 0.12, 0.06, M.black, 0, 0.45, -0.15));
      g.add(box(1.5, 0.88, 0.06, M.black, 0, 0.57, -0.15));
      var scr = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.79), new THREE.MeshBasicMaterial({ map: M.screen, toneMapped: false }));
      scr.position.set(0, 1.01, -0.115); g.add(scr);
      return g;
    },
    fireplace: function () {
      var g = new THREE.Group();
      g.add(box(1.9, 1.25, 0.6, M.stone, 0, 0, -0.18));
      g.add(box(2.1, 0.1, 0.72, M.woodDark, 0, 1.25, -0.14));
      g.add(box(1.0, 0.75, 0.3, M.black, 0, 0.12, 0.0));
      g.add(box(0.7, 0.08, 0.14, M.woodDark, 0, 0.13, 0.05));
      [[-0.18, 0], [0.05, 0.04], [0.22, -0.02]].forEach(function (p, i) { var fl = cone(0.13 - i * 0.02, 0.42 - i * 0.06, i % 2 ? M.fire2 : M.fire, p[0], 0.2, 0.1 + p[1], 7); fl.userData.flicker = true; g.add(fl); });
      [-0.6, 0, 0.6].forEach(function (x, i) { var s = box(0.18, 0.32, 0.06, i === 1 ? M.cream : M.red, x, 0.9, 0.17); g.add(s); g.add(box(0.2, 0.06, 0.07, M.white, x, 1.18, 0.17)); });
      g.add(cyl(0.05, 0.05, 0.22, M.cream, -0.75, 1.35, -0.2)); var f = sph(0.04, M.flame, -0.75, 1.62, -0.2, 8); f.userData.flicker = true; g.add(f);
      g.userData.fire = [0, 0.55, 0.15];
      return g;
    },
    gifts: function () {
      var g = new THREE.Group(), cols = [[M.red, M.gold], [M.blue, M.white], [mat("#2a7349"), M.red2]];
      [[-0.18, 0.12, 0.38, 0.12], [0.2, -0.14, 0.3, 0.3], [0.05, 0.25, 0.22, 0.24]].forEach(function (b, i) {
        var s = b[2], c = cols[i]; g.add(box(s, s * 0.9, s, c[0], b[0], 0, b[1]));
        g.add(box(s + 0.01, s * 0.9 + 0.01, 0.05, c[1], b[0], 0, b[1])); g.add(box(0.05, s * 0.9 + 0.01, s + 0.01, c[1], b[0], 0, b[1]));
      });
      return g;
    },
    rug: function () { var m = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.9), new THREE.MeshStandardMaterial({ map: M.rugTex, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.receiveShadow = true; var g = new THREE.Group(); g.add(m); return g; },
    lamp: function () {
      var g = new THREE.Group();
      g.add(cyl(0.22, 0.25, 0.05, M.metal)); g.add(cyl(0.025, 0.025, 1.7, M.metal, 0, 0.05));
      var sh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.32, 0.38, 20, 1, true), M.shade.clone()); sh.position.y = 1.85; sh.userData.shade = true; g.add(sh);
      g.userData.lamp = [0, 1.75, 0];
      return g;
    },
    shelf: function () {
      var g = new THREE.Group(), r = rnd(5);
      g.add(box(1.8, 2.0, 0.08, M.woodDark, 0, 0, -0.3));
      [-0.88, 0.88].forEach(function (x) { g.add(box(0.06, 2.0, 0.42, M.wood, x, 0, -0.12)); });
      [0, 0.66, 1.32, 1.96].forEach(function (y) { g.add(box(1.8, 0.05, 0.42, M.wood, 0, y, -0.12)); });
      var cols = ["#a3283a", "#2d4f8f", "#c99a3b", "#2a7349", "#efe4cf", "#5a3d7a"];
      [0.05, 0.71, 1.37].forEach(function (y) {
        var x = -0.82; while (x < 0.78) { var w = 0.06 + r() * 0.06, h = 0.38 + r() * 0.18; if (r() < 0.12) { x += 0.12; continue; } g.add(box(w, h, 0.3, mat(cols[(r() * cols.length) | 0]), x + w / 2, y, -0.12)); x += w + 0.01; }
      });
      return g;
    },
    plant: function () {
      var g = new THREE.Group(); g.add(cyl(0.24, 0.18, 0.4, M.pot));
      var r = rnd(3); for (var i = 0; i < 9; i++) { var a = r() * 6.28, d = r() * 0.18; g.add(sph(0.16 + r() * 0.08, M.leaf, Math.cos(a) * d, 0.55 + r() * 0.55, Math.sin(a) * d, 7)); }
      return g;
    },
    piano: function () {
      var g = new THREE.Group();
      g.add(box(1.7, 1.25, 0.45, M.black, 0, 0, -0.22)); g.add(box(1.7, 0.08, 0.6, M.black, 0, 0.72, -0.08));
      g.add(box(1.5, 0.03, 0.18, M.white, 0, 0.8, 0.12)); for (var i = 0; i < 18; i++) g.add(box(0.035, 0.03, 0.1, M.black, -0.7 + i * 0.083, 0.83, 0.08));
      g.add(box(0.9, 0.06, 0.35, M.black, 0, 0.42, 0.6)); [-0.4, 0.4].forEach(function (x) { g.add(box(0.05, 0.42, 0.3, M.black, x, 0, 0.6)); });
      var c = cyl(0.04, 0.04, 0.18, M.cream, 0.6, 1.25, -0.25); g.add(c); var f = sph(0.035, M.flame, 0.6, 1.47, -0.25, 8); f.userData.flicker = true; g.add(f);
      return g;
    },
    snowman: function () {
      var g = new THREE.Group();
      g.add(sph(0.36, M.white, 0, 0.34)); g.add(sph(0.27, M.white, 0, 0.85)); g.add(sph(0.2, M.white, 0, 1.25));
      var hat = new THREE.Group(); hat.add(cyl(0.16, 0.16, 0.04, M.black, 0, 0)); hat.add(cyl(0.11, 0.11, 0.22, M.black, 0, 0.02)); hat.position.y = 1.4; hat.userData.hat = true; g.add(hat);
      var n = cone(0.04, 0.2, M.orange, 0, 0, 0); n.rotation.x = Math.PI / 2; n.position.set(0, 1.25, 0.28); g.add(n);
      var sc = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.05, 8, 20), M.red); sc.rotation.x = Math.PI / 2; sc.position.y = 1.07; g.add(sc);
      [-0.07, 0.07].forEach(function (x) { g.add(sph(0.025, M.black, x, 1.3, 0.17, 6)); });
      return g;
    },
    cat: function () {
      var g = new THREE.Group(), fur = M.orange;
      var b = sph(0.22, fur, 0, 0.2, 0); b.scale.set(1, 0.8, 1.4); g.add(b);
      g.add(sph(0.15, fur, 0, 0.38, 0.27));
      [-0.08, 0.08].forEach(function (x) { var e = cone(0.05, 0.1, fur, x, 0.47, 0.27, 4); g.add(e); g.add(sph(0.022, M.black, x * 0.6, 0.4, 0.4, 6)); });
      var tail = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 14, Math.PI), fur); tail.position.set(0.15, 0.1, -0.2); tail.rotation.y = Math.PI / 2; g.add(tail);
      return g;
    },
    dog: function () {
      var g = new THREE.Group(), fur = M.brown;
      var b = sph(0.24, fur, 0, 0.3, -0.05); b.scale.set(0.9, 1.1, 1.2); g.add(b);
      g.add(sph(0.17, fur, 0, 0.62, 0.12)); var sn = box(0.12, 0.1, 0.16, fur, 0, 0.53, 0.28); g.add(sn); g.add(sph(0.03, M.black, 0, 0.6, 0.36, 6));
      [-0.14, 0.14].forEach(function (x) { var e = box(0.06, 0.18, 0.1, M.woodDark, x, 0.5, 0.1); e.rotation.z = x > 0 ? -0.3 : 0.3; g.add(e); g.add(sph(0.022, M.black, x * 0.45, 0.67, 0.27, 6)); });
      [-0.1, 0.1].forEach(function (x) { g.add(cyl(0.05, 0.05, 0.2, fur, x, 0, 0.18)); });
      var col = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 16), M.red); col.rotation.x = Math.PI / 2; col.position.set(0, 0.48, 0.1); g.add(col);
      return g;
    },
    candles: function () {
      var g = new THREE.Group(); g.add(cyl(0.34, 0.34, 0.05, M.gold));
      [[-0.14, 0.05, 0.36], [0.14, -0.06, 0.26], [0.02, 0.15, 0.2]].forEach(function (c) {
        g.add(cyl(0.06, 0.06, c[2], M.cream, c[0], 0.05, c[1])); var f = sph(0.035, M.flame, c[0], 0.11 + c[2], c[1], 8); f.scale.y = 1.6; f.userData.flicker = true; g.add(f);
      });
      g.userData.lamp = [0, 0.5, 0]; g.userData.lampColor = "#ffb45c"; g.userData.lampPower = 0.9;
      return g;
    },
    pomegranates: function () {
      var g = new THREE.Group();
      g.add(cyl(0.18, 0.22, 0.5, M.woodDark)); g.add(cyl(0.34, 0.2, 0.14, M.cream, 0, 0.5));
      var pm = mat("#b21f2e", { roughness: 0.45 });
      [[0, 0.72, 0], [-0.15, 0.68, 0.08], [0.15, 0.68, -0.05], [0.04, 0.68, 0.17], [-0.06, 0.68, -0.16]].forEach(function (p) {
        g.add(sph(0.11, pm, p[0], p[1], p[2], 12)); g.add(cone(0.035, 0.06, pm, p[0], p[1] + 0.09, p[2], 5));
      });
      return g;
    },
    // a modern game console standing upright (our own design, no brand), with its controller
    console: function () {
      var g = new THREE.Group();
      g.add(box(0.34, 0.03, 0.34, M.black, 0, 0, -0.05));
      g.add(box(0.08, 0.8, 0.52, M.consoleWhite, -0.075, 0.03, -0.05));
      g.add(box(0.08, 0.8, 0.52, M.consoleWhite, 0.075, 0.03, -0.05));
      g.add(box(0.07, 0.74, 0.48, M.black, 0, 0.06, -0.05));
      var led = box(0.012, 0.3, 0.01, M.consoleLight, -0.035, 0.42, 0.215); g.add(led);
      var pad = new THREE.Group(); pad.position.set(0.12, 0, 0.3); pad.rotation.y = -0.5;
      pad.add(box(0.26, 0.05, 0.11, M.consoleWhite, 0, 0.0, 0));
      pad.add(box(0.07, 0.05, 0.12, M.consoleWhite, -0.1, 0.0, 0.05)); pad.add(box(0.07, 0.05, 0.12, M.consoleWhite, 0.1, 0.0, 0.05));
      pad.add(box(0.1, 0.012, 0.06, M.black, 0, 0.05, 0)); pad.add(box(0.08, 0.006, 0.01, M.consoleLight, 0, 0.056, -0.05));
      g.add(pad);
      g.scale.setScalar(0.62); // real size: about half the height of the desk
      var outer = new THREE.Group(); outer.add(g); return outer; // the add-pop animation scales the outer group
    },
    // a computer desk: monitor (shows the TV picture), keyboard, mouse, a glowing PC case and a chair
    desk: function () {
      var g = new THREE.Group();
      g.add(box(1.8, 0.06, 0.78, M.woodDark, 0, 0.7, -0.6));
      [[-0.84, -0.95], [0.84, -0.95], [-0.84, -0.27], [0.84, -0.27]].forEach(function (p) { g.add(box(0.06, 0.7, 0.06, M.black, p[0], 0, p[1])); });
      g.add(box(0.3, 0.02, 0.18, M.black, -0.15, 0.76, -0.82));
      g.add(box(0.05, 0.26, 0.04, M.black, -0.15, 0.78, -0.84));
      g.add(box(0.96, 0.56, 0.04, M.black, -0.15, 0.98, -0.84));
      var scr = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.48), new THREE.MeshBasicMaterial({ map: M.screen, toneMapped: false }));
      scr.position.set(-0.15, 1.26, -0.815); g.add(scr);
      g.add(box(0.62, 0.025, 0.18, M.black, -0.15, 0.76, -0.45));
      g.add(box(0.58, 0.006, 0.012, M.consoleLight, -0.15, 0.786, -0.37));
      g.add(box(0.07, 0.03, 0.11, M.consoleWhite, 0.3, 0.76, -0.44));
      g.add(box(0.26, 0.6, 0.55, M.black, 0.6, 0.0, -0.66));
      g.add(box(0.012, 0.5, 0.012, M.pcGlow, 0.47, 0.05, -0.385));
      var fan = new THREE.Mesh(new THREE.CircleGeometry(0.08, 16), M.pcGlow); fan.position.set(0.6, 0.42, -0.383); g.add(fan);
      var chair = new THREE.Group(); chair.position.set(-0.15, 0, 0.35); chair.rotation.y = 0.15;
      chair.add(cyl(0.22, 0.26, 0.04, M.black, 0, 0, 0, 10));
      chair.add(cyl(0.035, 0.035, 0.38, M.metal, 0, 0.04, 0, 8));
      chair.add(box(0.52, 0.09, 0.5, M.chair, 0, 0.42, 0));
      chair.add(box(0.5, 0.62, 0.08, M.chair, 0, 0.5, 0.25));
      chair.add(box(0.06, 0.06, 0.36, M.black, -0.28, 0.62, 0.02)); chair.add(box(0.06, 0.06, 0.36, M.black, 0.28, 0.62, 0.02));
      g.add(chair);
      return g;
    },
    // an original neon "sunset city" poster; hangs on the wall behind its footprint
    poster: function () {
      var g = new THREE.Group();
      g.add(box(1.4, 0.98, 0.04, M.black, 0, 2.0, -0.48));
      var art = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.88), new THREE.MeshStandardMaterial({ map: M.posterTex, roughness: 0.55, emissive: "#ffffff", emissiveMap: M.posterTex, emissiveIntensity: 0.25 }));
      art.position.set(0, 2.48, -0.455); g.add(art);
      return g;
    },
    radio: function () {
      var g = new THREE.Group();
      g.add(box(0.55, 0.5, 0.45, M.woodLight, 0, 0)); g.add(box(0.55, 0.36, 0.3, M.woodDark, 0, 0.5, -0.02));
      var face = box(0.4, 0.2, 0.02, glowMat("#ffd9a0", 0.6), 0, 0.58, 0.13); g.add(face);
      g.add(box(0.4, 0.06, 0.02, M.cream, 0, 0.52, 0.14));
      return g;
    },
    // the fir wreath that used to be part of the left wall; hangs on the wall behind its footprint
    wreath: function () {
      var g = new THREE.Group();
      var w = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.11, 10, 28), M.green); w.position.set(0, 2.85, -0.44); w.castShadow = true; g.add(w);
      g.add(box(0.3, 0.16, 0.06, M.red, 0, 2.38, -0.38));
      for (var i = 0; i < 8; i++) { var a = i / 8 * 6.28; g.add(sph(0.045, M.red2, Math.cos(a) * 0.38, 2.85 + Math.sin(a) * 0.38, -0.38, 8)); }
      return g;
    },
    /* ---- gifts (room-gift) ---- */
    g_mandarins: function () {
      var g = sideTable(0.55);
      g.add(cyl(0.3, 0.18, 0.1, M.cream, 0, 0.6));
      var r = rnd(11);
      [[0, 0.78, 0], [-0.13, 0.74, 0.07], [0.13, 0.74, -0.05], [0.04, 0.74, 0.15], [-0.07, 0.74, -0.14], [0.15, 0.74, 0.1], [-0.16, 0.73, -0.04]].forEach(function (p) {
        var m = sph(0.085, M.mandarin, p[0], p[1], p[2], 12); m.scale.y = 0.85; g.add(m);
        if (r() < 0.6) { var lf = sph(0.04, M.leaf, p[0] + 0.03, p[1] + 0.07, p[2], 5); lf.scale.set(1.6, 0.4, 0.8); g.add(lf); }
      });
      return g;
    },
    g_gata: function () {
      var g = sideTable(0.55);
      g.add(cyl(0.3, 0.3, 0.02, M.white, 0, 0.6));
      var top = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.07, 28), [M.gataSide, M.gataTop, M.gataSide]);
      top.position.y = 0.66; top.castShadow = true; g.add(top);
      return g;
    },
    g_champagne: function () {
      var g = sideTable(0.55);
      g.add(cyl(0.12, 0.09, 0.26, M.metal, -0.08, 0.6));
      var b = new THREE.Group(); b.position.set(-0.08, 0.66, 0); b.rotation.z = 0.18;
      b.add(cyl(0.06, 0.06, 0.32, M.bottle)); b.add(cyl(0.025, 0.06, 0.08, M.bottle, 0, 0.32)); b.add(cyl(0.028, 0.028, 0.08, M.gold, 0, 0.4));
      g.add(b);
      [[0.14, 0.1], [0.18, -0.1]].forEach(function (p) {
        g.add(cyl(0.05, 0.05, 0.01, M.glass, p[0], 0.6, p[1])); g.add(cyl(0.008, 0.008, 0.12, M.glass, p[0], 0.6, p[1]));
        // cone() centres the cone; turned over it is a glass bowl, point down
        var bowl = cone(0.045, 0.12, M.glass, p[0], 0.72, p[1], 12); bowl.rotation.x = Math.PI; g.add(bowl);
        var wine = cone(0.035, 0.08, M.bubbly, p[0], 0.74, p[1], 12); wine.rotation.x = Math.PI; g.add(wine);
      });
      return g;
    },
    // a snow globe with Ararat inside: Sis (the small peak) on the left, Masis on the right
    g_globe: function () {
      var g = new THREE.Group();
      g.add(cyl(0.3, 0.34, 0.3, M.woodDark)); g.add(cyl(0.32, 0.3, 0.1, M.gold, 0, 0.3));
      var inner = new THREE.Group(); inner.position.y = 0.4; inner.scale.setScalar(1.6); g.add(inner);
      inner.add(cyl(0.2, 0.2, 0.03, M.white));
      inner.add(cone(0.08, 0.13, M.stone, -0.07, 0.03, -0.02, 8)); inner.add(cone(0.035, 0.05, M.white, -0.07, 0.11, -0.02, 8));
      inner.add(cone(0.12, 0.2, M.stone, 0.06, 0.03, -0.04, 8)); inner.add(cone(0.055, 0.08, M.white, 0.06, 0.15, -0.04, 8));
      var n = 50, pos = new Float32Array(n * 3), r = rnd(5);
      for (var i = 0; i < n; i++) { var a = r() * 6.28, d = r() * 0.17; pos[i * 3] = Math.cos(a) * d; pos[i * 3 + 1] = 0.04 + r() * 0.3; pos[i * 3 + 2] = Math.sin(a) * d; }
      var pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      var snow = new THREE.Points(pg, new THREE.PointsMaterial({ color: "#ffffff", size: 0.04 })); snow.userData.snow = true; inner.add(snow);
      var glass = sph(0.24, M.glassBall, 0, 0.17, 0, 28); glass.castShadow = false; inner.add(glass);
      var shine = sph(0.04, glowMat("#ffffff"), -0.1, 0.3, 0.14, 8); shine.scale.set(1, 1.6, 0.4); inner.add(shine);
      return g;
    },
    /* ----- people who live in the room (they walk: see "the people" in create) -----
       Folk and fairy-tale characters whose stories are in the public domain, drawn our own way.
       No characters owned by a studio or a publisher. */
    // Santa Claus: a round belly, a short red coat, a floppy hat and a sack of gifts
    p_santa: function () {
      var p = figure({ torso: M.santaRed, leg: M.santaRed, shoe: M.black, hand: M.white, tt: 0.17, tb: 0.23 });
      var belly = sph(0.21, M.santaRed, 0, 0.14, 0.05); p.body.add(belly);
      p.body.add(cyl(0.24, 0.25, 0.07, M.white, 0, -0.05)); p.body.add(cyl(0.225, 0.235, 0.06, M.black, 0, 0.08, 0.02)); p.body.add(box(0.1, 0.08, 0.03, M.gold, 0, 0.07, 0.255));
      var sack = sph(0.2, M.brown, 0.02, 0.24, -0.25); sack.scale.y = 1.2; p.body.add(sack); p.body.add(box(0.12, 0.12, 0.12, M.green2, 0.05, 0.42, -0.24)); p.body.add(box(0.1, 0.1, 0.1, M.gold, -0.08, 0.42, -0.26));
      var beard = sph(0.15, M.white, 0, -0.1, 0.08); beard.scale.set(1, 1.05, 0.7); p.head.add(beard); p.head.add(sph(0.032, M.red2, 0, -0.005, 0.175, 8));
      [-1, 1].forEach(function (sd) { var mu = sph(0.045, M.white, sd * 0.045, -0.045, 0.165, 8); mu.scale.set(1.5, 0.7, 0.7); p.head.add(mu); });
      p.head.add(cyl(0.18, 0.18, 0.07, M.white, 0, 0.06)); p.head.add(cone(0.165, 0.26, M.santaRed, 0, 0.12, 0, 16));
      var tip = cone(0.075, 0.2, M.santaRed, 0, 0, 0, 12); tip.position.set(0.09, 0.36, -0.02); tip.rotation.z = -1.7; p.head.add(tip); p.head.add(sph(0.05, M.white, 0.2, 0.33, -0.02, 10));
      return bake(p.g);
    },
    // Ebenezer Scrooge (Dickens, 1843): the grumpy one, in a top hat, with a cane and a red scarf
    p_scrooge: function () {
      var coat = M.coat, p = figure({ torso: coat, leg: M.chair, shoe: M.black, hand: M.skin, tt: 0.14, tb: 0.2 });
      p.body.add(cyl(0.19, 0.23, 0.22, coat, 0, -0.18)); p.body.add(box(0.12, 0.34, 0.03, M.mustard, 0, 0.03, 0.165));
      [0.08, 0.18, 0.28].forEach(function (y) { p.body.add(sph(0.014, M.gold, 0, y, 0.19, 6)); });
      p.body.add(ring(0.13, 0.05, M.red, 0, 0.42, 0)); p.body.add(box(0.09, 0.28, 0.04, M.red, 0.09, 0.14, 0.18));
      var nose = cone(0.035, 0.13, M.skin, 0, 0, 0, 8); nose.rotation.x = Math.PI / 2 + 0.25; nose.position.set(0, -0.02, 0.21); p.head.add(nose);
      [-1, 1].forEach(function (sd) {
        var br = box(0.085, 0.022, 0.03, M.white, sd * 0.06, 0.068, 0.155); br.rotation.z = sd * 0.45; p.head.add(br); // frown
        var wh = sph(0.065, M.white, sd * 0.155, -0.04, 0.02, 10); wh.scale.set(0.6, 1.5, 1); p.head.add(wh);
      });
      p.head.add(box(0.08, 0.014, 0.02, M.woodDark, 0, -0.095, 0.145));
      p.head.add(cyl(0.24, 0.24, 0.025, M.black, 0, 0.1)); p.head.add(cyl(0.155, 0.145, 0.27, M.black, 0, 0.12)); p.head.add(cyl(0.15, 0.15, 0.05, M.red, 0, 0.125));
      p.armR.add(cyl(0.015, 0.015, 0.52, M.wood, 0, -0.76, 0.05)); p.armR.add(sph(0.032, M.gold, 0, -0.24, 0.05, 10));
      return bake(p.g);
    },
    // Brave Nazar (Tumanyan, 1912): a big fur hat, a bigger moustache and a sword
    p_nazar: function () {
      var p = figure({ torso: M.berryCloth, leg: M.blue, shoe: M.woodDark, hand: M.skin, tt: 0.16, tb: 0.2, lw: 0.09 });
      p.body.add(cyl(0.205, 0.26, 0.2, M.berryCloth, 0, -0.16)); p.body.add(cyl(0.21, 0.215, 0.08, M.gold, 0, 0.02)); p.body.add(box(0.05, 0.32, 0.02, M.gold, 0, 0.1, 0.17));
      [-1, 1].forEach(function (sd) { for (var i = 0; i < 3; i++) p.body.add(box(0.022, 0.07, 0.02, M.cream, sd * (0.055 + i * 0.03), 0.24, 0.155 - i * 0.012)); });
      p.head.add(sph(0.045, M.skin, 0, -0.01, 0.175, 10));
      [-1, 1].forEach(function (sd) {
        var mu = cone(0.036, 0.2, M.darkHair, 0, 0, 0, 8); mu.rotation.z = -sd * 1.35; mu.position.set(sd * 0.09, -0.045, 0.16); p.head.add(mu);
        var br = box(0.08, 0.026, 0.03, M.darkHair, sd * 0.06, 0.07, 0.15); br.rotation.z = -sd * 0.2; p.head.add(br);
      });
      p.head.add(cyl(0.2, 0.185, 0.22, M.fur, 0, 0.08));
      var fr = rnd(17); for (var f = 0; f < 22; f++) { var a = f / 22 * 6.28; p.head.add(sph(0.045 + fr() * 0.015, M.fur, Math.cos(a) * 0.185, 0.11 + fr() * 0.18, Math.sin(a) * 0.185, 6)); }
      var sw = new THREE.Group(); sw.add(box(0.045, 0.5, 0.025, M.metal, 0, -0.5)); sw.add(box(0.16, 0.03, 0.05, M.gold, 0, 0)); sw.add(cyl(0.02, 0.02, 0.1, M.woodDark, 0, 0.03)); sw.position.set(-0.25, 0.06, 0); sw.rotation.x = 0.35; p.body.add(sw);
      return bake(p.g);
    },
    // The Snow Queen (Andersen, 1844): a white gown, a cape and a crown of ice
    p_snowqueen: function () {
      var p = figure({ torso: M.iceWhite, sleeve: M.iceWhite, hand: M.skin, tt: 0.12, tb: 0.15, noLegs: true });
      p.body.add(cyl(0.15, 0.33, 0.38, M.iceWhite, 0, -0.36, 0, 24)); p.body.add(cyl(0.335, 0.345, 0.045, M.iceBlue, 0, -0.36, 0, 24)); p.body.add(ring(0.15, 0.022, M.metal, 0, 0.03, 0));
      var cape = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.41, 0.74, 20, 1, true, Math.PI * 0.55, Math.PI * 0.9), M.cape); cape.position.set(0, 0.03, -0.02); p.body.add(cape);
      p.body.add(ring(0.13, 0.045, M.white, 0, 0.4, 0));
      var hair = sph(0.183, M.silverHair, 0, 0.045, -0.028); p.head.add(hair); var long = sph(0.13, M.silverHair, 0, -0.16, -0.12); long.scale.set(1, 1.7, 0.6); p.head.add(long);
      for (var i = 0; i < 7; i++) { var a = -1.2 + i * 0.4, h = i === 3 ? 0.24 : 0.13 + (i % 2) * 0.04, ic = cone(0.032, h, M.ice, Math.sin(a) * 0.15, 0.13, Math.cos(a) * 0.15 - 0.02, 5); p.head.add(ic); }
      p.head.add(ring(0.155, 0.018, M.metal, 0, 0.135, -0.02));
      p.armR.add(cyl(0.014, 0.014, 0.95, M.metal, 0, -0.72, 0.05)); var st = new THREE.Mesh(new THREE.OctahedronGeometry(0.075), M.ice); st.position.set(0, 0.3, 0.05); st.userData.spin = true; p.armR.add(st);
      return bake(p.g);
    },
    // The Nutcracker (Hoffmann, 1816): a painted wooden soldier
    p_nutcracker: function () {
      var p = figure({ torso: M.santaRed, leg: M.white, shoe: M.black, hand: M.white, tt: 0.17, tb: 0.17 });
      p.body.add(cyl(0.18, 0.18, 0.05, M.black, 0, 0)); p.body.add(box(0.07, 0.055, 0.03, M.gold, 0, 0, 0.17));
      [0.1, 0.19, 0.28].forEach(function (y) { p.body.add(box(0.2, 0.02, 0.02, M.gold, 0, y, 0.165)); });
      [-1, 1].forEach(function (sd) { p.body.add(cyl(0.075, 0.085, 0.035, M.gold, sd * 0.18, 0.39)); p.legs[sd < 0 ? 0 : 1].add(cyl(0.076, 0.07, 0.17, M.black, 0, -0.33)); });
      p.head.add(box(0.13, 0.13, 0.05, M.white, 0, -0.2, 0.13)); p.head.add(box(0.12, 0.045, 0.03, M.white, 0, -0.075, 0.155)); p.head.add(box(0.1, 0.012, 0.035, M.black, 0, -0.045, 0.155));
      [-1, 1].forEach(function (sd) { p.head.add(sph(0.035, M.blush, sd * 0.1, -0.03, 0.125, 8)); var hr = box(0.05, 0.18, 0.13, M.white, sd * 0.165, -0.12, -0.01); p.head.add(hr); });
      p.head.add(sph(0.026, M.blush, 0, 0, 0.17, 8));
      p.head.add(cyl(0.16, 0.175, 0.3, M.black, 0, 0.09)); p.head.add(cyl(0.18, 0.18, 0.035, M.gold, 0, 0.09)); p.head.add(cyl(0.165, 0.165, 0.025, M.gold, 0, 0.37));
      var em = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), M.star); em.position.set(0, 0.24, 0.17); p.head.add(em); var pl = sph(0.05, M.santaRed, 0, 0.45, 0.06, 10); pl.scale.y = 1.6; p.head.add(pl);
      return bake(p.g);
    },
    // Santa's helper: small and quick, striped tights and a bell on the hat
    p_elf: function () {
      var p = figure({ torso: M.leafCloth, leg: M.white, shoe: M.red, hand: M.skin, tt: 0.13, tb: 0.17, s: 0.88 });
      p.legs.forEach(function (l) { [0.06, 0.14, 0.22].forEach(function (y) { l.add(cyl(0.073, 0.073, 0.035, M.red, 0, -y - 0.03)); }); l.add(sph(0.026, M.gold, 0, -0.29, 0.16, 8)); });
      p.body.add(cyl(0.185, 0.24, 0.12, M.leafCloth, 0, -0.1)); p.body.add(cyl(0.178, 0.182, 0.05, M.woodDark, 0, 0.02)); p.body.add(box(0.07, 0.06, 0.03, M.gold, 0, 0.015, 0.17));
      for (var i = 0; i < 9; i++) { var a = i / 9 * 6.28, co = cone(0.05, 0.12, M.red, 0, 0, 0, 4); co.rotation.x = Math.PI; co.position.set(Math.sin(a) * 0.13, 0.36, Math.cos(a) * 0.13); p.body.add(co); }
      [-1, 1].forEach(function (sd) { var e = cone(0.05, 0.16, M.skin, 0, 0, 0, 8); e.rotation.z = -sd * 1.2; e.position.set(sd * 0.2, 0.02, 0); p.head.add(e); p.head.add(sph(0.032, M.blush, sd * 0.1, -0.045, 0.125, 8)); });
      p.head.add(sph(0.028, M.skin, 0, -0.01, 0.175, 8)); smile(p.head, M.woodDark);
      p.head.add(cyl(0.178, 0.178, 0.055, M.red, 0, 0.07)); p.head.add(cone(0.165, 0.34, M.leafCloth, 0, 0.12, 0, 16)); p.head.add(sph(0.042, M.gold, 0, 0.47, 0, 10));
      return bake(p.g);
    },
    // The gingerbread man (an old folk tale): cookie dough, white icing, sweet buttons
    p_gingerbread: function () {
      var d = M.dough, p = figure({ torso: d, leg: d, shoe: d, hand: d, skin: d, tt: 0.17, tb: 0.18, lw: 0.085, aw: 0.07, s: 0.95 });
      [[0.31, M.red2], [0.2, M.leafCloth], [0.09, M.red2]].forEach(function (b) { p.body.add(sph(0.032, b[1], 0, b[0], 0.17, 10)); });
      [p.armL, p.armR].forEach(function (a) { a.add(ring(0.072, 0.014, M.white, 0, -0.24, 0)); });
      p.legs.forEach(function (l) { l.add(ring(0.086, 0.014, M.white, 0, -0.22, 0)); });
      p.head.scale.set(1.15, 1.1, 0.9); smile(p.head, M.white);
      [-1, 1].forEach(function (sd) { p.head.add(sph(0.034, M.blush, sd * 0.1, -0.03, 0.128, 8)); });
      for (var i = 0; i < 7; i++) { var a = -0.95 + i * 0.32; p.head.add(sph(0.026, M.white, Math.sin(a) * 0.13, 0.115 + Math.abs(i % 2) * 0.02, Math.cos(a) * 0.12, 8)); }
      p.body.add(box(0.1, 0.06, 0.04, M.red2, -0.07, 0.38, 0.15)); p.body.add(box(0.1, 0.06, 0.04, M.red2, 0.07, 0.38, 0.15)); p.body.add(sph(0.032, M.red2, 0, 0.41, 0.17, 8));
      return bake(p.g);
    },
    // Ձմեռ պապ: long red coat, white beard, round fur hat and a staff with a star
    g_santa: function () {
      var g = new THREE.Group();
      g.add(cyl(0.16, 0.36, 1.0, M.santaRed)); g.add(cyl(0.37, 0.37, 0.08, M.white));
      var trim = box(0.06, 0.95, 0.02, M.white, 0, 0.05, 0.27); trim.rotation.x = -0.19; g.add(trim);
      g.add(sph(0.14, M.skin, 0, 1.13)); var beard = cone(0.13, 0.3, M.white, 0, 0.78, 0.07, 12); beard.rotation.x = Math.PI; beard.position.y = 1.08; g.add(beard);
      g.add(sph(0.06, M.white, 0, 1.1, 0.12, 8));
      g.add(cyl(0.15, 0.15, 0.06, M.white, 0, 1.2)); var hat = sph(0.13, M.santaRed, 0, 1.27, 0, 14); hat.scale.y = 0.7; g.add(hat);
      [-0.045, 0.045].forEach(function (x) { g.add(sph(0.016, M.black, x, 1.16, 0.13, 6)); });
      g.add(cyl(0.018, 0.018, 1.4, M.metal, 0.38, 0)); var st = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), M.star); st.position.set(0.38, 1.46, 0); st.userData.spin = true; g.add(st);
      [-1, 1].forEach(function (sd) { var arm = cyl(0.06, 0.07, 0.42, M.santaRed, sd * 0.2, 0.55); arm.rotation.z = sd * 0.5; arm.position.y = 0.78; g.add(arm); g.add(sph(0.05, M.white, sd * 0.31, 0.6, 0, 8)); });
      return g;
    },
    // Ձյունանուշ: light blue coat with white trim, a crown and a long braid
    g_snowmaiden: function () {
      var g = new THREE.Group();
      g.add(cyl(0.13, 0.3, 0.92, M.iceBlue)); g.add(cyl(0.31, 0.31, 0.06, M.white));
      var trim = box(0.05, 0.88, 0.02, M.white, 0, 0.04, 0.22); trim.rotation.x = -0.17; g.add(trim);
      g.add(sph(0.13, M.skin, 0, 1.04));
      [-0.04, 0.04].forEach(function (x) { g.add(sph(0.014, M.black, x, 1.06, 0.12, 6)); });
      var hair = sph(0.135, M.hair, 0, 1.07, -0.02, 14); hair.scale.set(1, 1, 0.95); g.add(hair);
      var crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.14, 0.12, 16, 1, true, -1.3, 2.6), M.iceBlue); crown.material.side = THREE.DoubleSide; crown.position.y = 1.18; g.add(crown);
      g.add(sph(0.025, M.star, 0, 1.22, 0.14, 8));
      var braid = cyl(0.035, 0.045, 0.55, M.hair, 0, 0.5, -0.17); braid.rotation.x = 0.15; g.add(braid);
      [-1, 1].forEach(function (sd) { var arm = cyl(0.05, 0.06, 0.38, M.iceBlue, sd * 0.17, 0.5); arm.rotation.z = sd * 0.45; arm.position.y = 0.7; g.add(arm); });
      return g;
    },
    // a glowing neon "2027" on the wall behind its footprint
    g_sign2027: function () {
      var g = new THREE.Group();
      g.add(box(1.5, 0.66, 0.04, M.black, 0, 2.05, -0.48));
      var art = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.58), new THREE.MeshBasicMaterial({ map: M.neonTex, toneMapped: false, transparent: true }));
      art.position.set(0, 2.38, -0.455); art.userData.neon = true; g.add(art);
      g.userData.lamp = [0, 2.3, -0.2]; g.userData.lampColor = "#ff7ad9"; g.userData.lampPower = 0.6;
      return g;
    },
    g_sparklers: function () {
      var g = new THREE.Group();
      g.add(cyl(0.12, 0.16, 0.5, M.blue)); g.add(cyl(0.14, 0.12, 0.06, M.gold, 0, 0.5));
      var tips = [];
      [[-0.07, 0.3], [0, 0], [0.07, -0.3]].forEach(function (s) {
        var st = cyl(0.007, 0.007, 0.55, M.metal, 0, 0.45); st.rotation.z = s[1]; st.position.x = s[0] - Math.sin(s[1]) * 0.27; g.add(st);
        tips.push([s[0] - Math.sin(s[1]) * 0.55, 0.45 + Math.cos(s[1]) * 0.55, 0]);
      });
      var n = 90, pos = new Float32Array(n * 3), rs = rnd(4);
      for (var q = 0; q < n; q++) { var tq = tips[q % tips.length], rq = rs() * 0.12, aq = rs() * 6.28, bq = rs() * 3.14; pos[q * 3] = tq[0] + Math.cos(aq) * Math.sin(bq) * rq; pos[q * 3 + 1] = tq[1] + Math.cos(bq) * rq; pos[q * 3 + 2] = tq[2] + Math.sin(aq) * Math.sin(bq) * rq; }
      var pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      var sp = new THREE.Points(pg, new THREE.PointsMaterial({ color: "#ffe08a", size: 0.055, toneMapped: false })); sp.userData.sparks = tips; g.add(sp);
      tips.forEach(function (p) { g.add(sph(0.022, M.flame, p[0], p[1], p[2], 6)); });
      g.userData.lamp = [0, 1.0, 0]; g.userData.lampColor = "#ffd27a"; g.userData.lampPower = 0.7;
      return g;
    },
    // Ձմեռ պապի սահնակ: a red sled on gold runners, loaded with wrapped gifts
    g_sled: function () {
      var g = new THREE.Group();
      [-0.24, 0.24].forEach(function (x) {
        g.add(box(0.05, 0.04, 0.8, M.gold, x, 0, 0.02));
        var curl = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 6, 14, Math.PI), M.gold);
        curl.rotation.y = Math.PI / 2; curl.position.set(x, 0.1, 0.42); curl.rotation.z = Math.PI / 2; g.add(curl);
        [-0.25, 0.2].forEach(function (z) { g.add(box(0.04, 0.16, 0.04, M.gold, x, 0.04, z)); });
      });
      g.add(box(0.6, 0.06, 0.72, M.santaRed, 0, 0.2, 0));
      g.add(box(0.6, 0.32, 0.06, M.santaRed, 0, 0.2, -0.36)); g.add(box(0.62, 0.04, 0.08, M.gold, 0, 0.52, -0.36));
      [-0.3, 0.3].forEach(function (x) { g.add(box(0.04, 0.14, 0.72, M.santaRed, x, 0.26, 0)); });
      var wraps = [[M.blue, M.white, -0.13, 0.05, 0.24], [mat("#2a7349"), M.gold, 0.13, -0.08, 0.2], [M.gold, M.red2, 0.02, -0.02, 0.16]];
      wraps.forEach(function (w, i) {
        var y = 0.26 + (i === 2 ? 0.2 : 0), sz = w[4];
        g.add(box(sz, sz * 0.9, sz, w[0], w[2], y, w[3])); g.add(box(sz + 0.01, sz * 0.9 + 0.01, 0.03, w[1], w[2], y, w[3])); g.add(box(0.03, sz * 0.9 + 0.01, sz + 0.01, w[1], w[2], y, w[3]));
      });
      g.add(sph(0.035, M.gold, -0.27, 0.44, 0.33, 8)); g.add(sph(0.035, M.gold, 0.27, 0.44, 0.33, 8));
      g.scale.setScalar(1.35);
      var outer = new THREE.Group(); outer.add(g); return outer; // the add-pop animation scales the outer group
    },
    g_wreath: function () {
      var g = new THREE.Group(), r = rnd(9);
      var w = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.14, 10, 30), M.green); w.position.set(0, 2.35, -0.42); w.castShadow = true; g.add(w);
      for (var i = 0; i < 20; i++) {
        var a = i / 20 * 6.28, rr = 0.42 + (r() - 0.5) * 0.12;
        var m = sph(0.07, i % 2 ? M.green2 : M.leaf, Math.cos(a) * rr, 2.35 + Math.sin(a) * rr, -0.35, 6); m.scale.z = 0.6; g.add(m);
        if (i % 3 === 0) g.add(sph(0.04, M.red2, Math.cos(a + 0.15) * (0.42 + 0.1), 2.35 + Math.sin(a + 0.15) * (0.42 + 0.1), -0.3, 8));
        if (i % 2 === 0) { var bl = sph(0.025, M.flame, Math.cos(a + 0.3) * 0.36, 2.35 + Math.sin(a + 0.3) * 0.36, -0.28, 6); bl.userData.flicker = true; g.add(bl); }
      }
      [-1, 1].forEach(function (sd) { var l = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.035, 6, 14), M.red); l.position.set(sd * 0.1, 1.94, -0.28); l.scale.x = 1.4; g.add(l); });
      g.add(sph(0.05, M.red, 0, 1.94, -0.27, 8));
      [-1, 1].forEach(function (sd) { var t = box(0.06, 0.3, 0.02, M.red, sd * 0.07, 1.62, -0.29); t.rotation.z = sd * 0.25; g.add(t); });
      return g;
    },
    clock: function () {
      var g = new THREE.Group();
      g.add(box(0.6, 2.1, 0.38, M.woodDark, 0, 0, -0.1));
      var face = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), M.cream); face.position.set(0, 1.75, 0.095); g.add(face);
      var hand1 = box(0.02, 0.15, 0.01, M.black, 0, 1.75, 0.1); hand1.geometry.translate(0, 0, 0); g.add(hand1);
      var hand2 = box(0.015, 0.18, 0.01, M.black, 0, 1.75, 0.1); hand2.rotation.z = -0.2; g.add(hand2);
      var pend = box(0.25, 0.6, 0.02, glowMat("#e9c77b", 0.25), 0, 0.6, 0.095); pend.userData.swing = true; g.add(pend);
      return g;
    }
  };


  /* ---------- catalogue thumbnails: each model rendered once into a small image ---------- */
  var thumbCache = null;
  function thumbnails(size) {
    if (thumbCache) return thumbCache;
    mats();
    M.screen = M.screen || screenTex(); M.view = M.view || viewTex(); M.rugTex = M.rugTex || rugTex(); M.posterTex = M.posterTex || posterTex(); giftTextures();
    var c = document.createElement("canvas"), px = (size || 88) * Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.height = px;
    var r;
    try { r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { return (thumbCache = {}); }
    r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    var sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight("#cfd8ff", "#3a2618", 0.55));
    var d = new THREE.DirectionalLight("#ffe2bd", 1.0); d.position.set(3, 5, 4); sc.add(d);
    var cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    thumbCache = {};
    PEOPLE.concat(ORDER, GIFT_ORDER).forEach(function (type) {
      var o = BUILD[type](); sc.add(o);
      if (CATALOG[type].person) o.rotation.y = 0.5; // face the camera
      var bb = new THREE.Box3().setFromObject(o), ctr = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
      var rad = Math.max(sz.x, sz.y, sz.z) * 0.62 + 0.05;
      cam.position.set(ctr.x + rad * 2.3, ctr.y + rad * 1.5, ctr.z + rad * 2.6); cam.lookAt(ctr);
      r.render(sc, cam);
      thumbCache[type] = c.toDataURL("image/png");
      sc.remove(o);
    });
    r.dispose();
    return thumbCache;
  }

  /* ---------- the scene ---------- */
  function create(canvas, opts) {
    opts = opts || {};
    mats();
    var renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: "high-performance" }); }
    catch (e) { return null; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.physicallyCorrectLights = false;

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    var target = new THREE.Vector3(4, 1.5, 4);
    var orbit = { az: Math.PI / 4, pol: 0.98, dist: 16, autoT: 0 };

    M.screen = M.screen || screenTex();
    M.view = M.view || viewTex();
    M.rugTex = M.rugTex || rugTex();
    M.posterTex = M.posterTex || posterTex();
    giftTextures();
    var glowTex = glowSpriteTex();

    // light: cool moonlight from the window side, warm fill, hemisphere
    scene.add(new THREE.HemisphereLight("#6f82c8", "#2a1a10", 0.2));
    var key = new THREE.DirectionalLight("#ffd6a0", 0.26);
    key.position.set(12, 14, 9); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = -8; key.shadow.camera.right = 8; key.shadow.camera.top = 8; key.shadow.camera.bottom = -8;
    key.shadow.bias = -0.0008; key.shadow.radius = 4; key.target.position.set(4, 0, 4);
    scene.add(key); scene.add(key.target);
    var moon = new THREE.DirectionalLight("#8fb0ff", 0.22); moon.position.set(3, 6, -6); moon.target.position.set(4, 0, 4); scene.add(moon); scene.add(moon.target);
    var warmPool = [0, 1, 2].map(function () { var l = new THREE.PointLight("#ffb066", 0, 11, 1.25); scene.add(l); return l; });

    // shell: floor slab and two walls
    var shell = new THREE.Group(); scene.add(shell);
    var floorMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    var floor = new THREE.Mesh(new THREE.BoxGeometry(N, 0.4, N), [mat("#2a1b12"), mat("#2a1b12"), floorMat, mat("#2a1b12"), mat("#2a1b12"), mat("#2a1b12")]);
    floor.position.set(N / 2, -0.2, N / 2); floor.receiveShadow = true; shell.add(floor);
    var wallMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    var trimMat = mat("#f3ece0");
    var back = new THREE.Mesh(new THREE.BoxGeometry(N + 0.25, WALL_H, 0.25), wallMat); back.position.set(N / 2 - 0.125, WALL_H / 2, -0.125); back.receiveShadow = true; shell.add(back);
    var left = new THREE.Mesh(new THREE.BoxGeometry(0.25, WALL_H, N), wallMat); left.position.set(-0.125, WALL_H / 2, N / 2); left.receiveShadow = true; shell.add(left);
    // wainscot and skirting
    shell.add(box(N, 1.1, 0.04, trimMat, N / 2, 0, 0.02)); shell.add(box(0.04, 1.1, N, trimMat, 0.02, 0, N / 2));
    shell.add(box(N, 0.06, 0.08, trimMat, N / 2, 1.1, 0.04)); shell.add(box(0.08, 0.06, N, trimMat, 0.04, 1.1, N / 2));
    shell.add(box(N + 0.25, 0.1, 0.3, trimMat, N / 2 - 0.125, WALL_H, -0.125)); shell.add(box(0.3, 0.1, N, trimMat, -0.125, WALL_H, N / 2));
    // window with the view (back wall)
    var win = new THREE.Group(); win.position.set(5.6, 1.6, 0.02); shell.add(win);
    var view = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.0), new THREE.MeshBasicMaterial({ map: M.view, toneMapped: false })); view.position.set(0, 1.0, 0.01); win.add(view);
    [[0, 2.02, 1.78, 0.1], [0, -0.02, 1.78, 0.1], [-0.84, 1.0, 0.1, 2.1], [0.84, 1.0, 0.1, 2.1], [0, 1.0, 0.05, 2.0], [0, 1.0, 1.6, 0.05]].forEach(function (f) {
      var b = new THREE.Mesh(new THREE.BoxGeometry(f[2], f[3], 0.08), trimMat); b.position.set(f[0], f[1], 0.04); win.add(b);
    });
    win.add(box(2.0, 0.08, 0.25, trimMat, 0, -0.1, 0.1));
    // a framed picture: the year
    var pic = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.7), new THREE.MeshStandardMaterial({ map: canvasTex(256, 180, function (g, W, H) {
      var gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#14204a"); gr.addColorStop(1, "#4a2a3a"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = "#e9c77b"; g.font = "bold 64px Georgia, serif"; g.textAlign = "center"; g.fillText("2027", W / 2, H / 2 + 22);
    }) }));
    pic.position.set(0.075, 2.7, 5.4); pic.rotation.y = Math.PI / 2; shell.add(pic);
    shell.add((function () { var f = box(0.05, 0.82, 1.12, M.gold, 0.02, 2.29, 5.4); return f; })());

    // fairy lights along the top of both walls
    var bulbs = [], bulbCols = ["#ffcf6b", "#ff6b57", "#7cc2ff", "#74e6a0", "#c7a0ff"];
    for (var i = 0; i <= 28; i++) { var t = i / 28; bulbs.push([0.3 + t * (N - 0.5), WALL_H - 0.35 - Math.sin(t * Math.PI * 4) * 0.22 * (Math.sin(t * Math.PI * 4) > 0 ? 1 : -1), 0.12]); }
    for (var j = 0; j <= 28; j++) { var u = j / 28; bulbs.push([0.12, WALL_H - 0.35 - Math.abs(Math.sin(u * Math.PI * 4)) * 0.22, 0.3 + u * (N - 0.5)]); }
    var bulbGeo = new THREE.BufferGeometry(), bp = new Float32Array(bulbs.length * 3), bc = new Float32Array(bulbs.length * 3);
    bulbs.forEach(function (b, k) { bp[k * 3] = b[0]; bp[k * 3 + 1] = b[1]; bp[k * 3 + 2] = b[2]; });
    bulbGeo.setAttribute("position", new THREE.BufferAttribute(bp, 3)); bulbGeo.setAttribute("color", new THREE.BufferAttribute(bc, 3));
    var bulbPts = new THREE.Points(bulbGeo, new THREE.PointsMaterial({ size: 0.7, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    scene.add(bulbPts);
    var wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(bulbs.map(function (b) { return new THREE.Vector3(b[0], b[1] + 0.03, b[2]); })), new THREE.LineBasicMaterial({ color: "#1d3b26" }));
    scene.add(wire);
    var bulbColor = new THREE.Color();

    // tree lights (one Points cloud for all trees)
    var treeGeo = new THREE.BufferGeometry(), treePts = new THREE.Points(treeGeo, new THREE.PointsMaterial({ size: 0.5, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    scene.add(treePts);

    // grid + selection marker (edit mode)
    var grid = new THREE.GridHelper(N, N, 0xffffff, 0xffffff); grid.position.set(N / 2, 0.015, N / 2); grid.material.transparent = true; grid.material.opacity = 0.0; scene.add(grid);
    var marker = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: "#ffc46b", transparent: true, opacity: 0.28, depthWrite: false }));
    marker.rotation.x = -Math.PI / 2; marker.position.y = 0.02; marker.visible = false; scene.add(marker);
    var markerEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: "#ffc46b" }));
    markerEdge.rotation.x = -Math.PI / 2; markerEdge.position.y = 0.025; markerEdge.visible = false; scene.add(markerEdge);

    var itemsRoot = new THREE.Group(); scene.add(itemsRoot);
    // wrapped gifts guests left (not part of the layout): [{ id, o, x, z }]
    var boxesRoot = new THREE.Group(); scene.add(boxesRoot);
    var boxes = [];
    var layout = { v: 1, wall: "cream", floor: "oak", glow: true, items: [] };
    var objs = []; // parallel to layout.items
    var flatN = 0; // rugs stacked so far (see rebuild)
    var selected = -1;

    function applySurfaces() {
      floorMat.map = floorTex(layout.floor); floorMat.map.wrapS = floorMat.map.wrapT = THREE.RepeatWrapping; floorMat.map.repeat.set(layout.floor === "tile" ? 1 : 2, layout.floor === "tile" ? 1 : 2); floorMat.needsUpdate = true;
      var wt = wallTex(layout.wall); wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(3, 2); wallMat.map = wt; wallMat.color.set("#ffffff"); wallMat.needsUpdate = true;
      bulbPts.visible = wire.visible = !!layout.glow;
    }
    function place(o, it) {
      var f = fp(it[0], it[3]);
      var on = surfaceIndex(layout.items, it, layout.items.indexOf(it)), top = on >= 0 ? SURFACES[layout.items[on][0]].top : 0;
      o.position.set(it[1] + f.w / 2, (o.userData.layer || 0) + top, it[2] + f.d / 2);
      o.userData.baseY = o.position.y; // its resting height (on a desk, a rug's layer); tap animations return here
      o.rotation.y = it[3] * Math.PI / 2; o.userData.baseRot = o.rotation.y;
      if (CATALOG[it[0]].person) walks.set(it, walkerAt(it)); // starts (again) from its own cell
    }
    function rebuild() {
      while (itemsRoot.children.length) itemsRoot.remove(itemsRoot.children[0]);
      flatN = 0;
      objs = layout.items.map(function (it) {
        var o = BUILD[it[0]](); o.userData.type = it[0];
        // Rugs may overlap. At the same height the GPU can't tell which is on top and draws a
        // striped mix of both, so each one lies a few millimetres above the one placed before it.
        if (CATALOG[it[0]].flat) o.userData.layer = 0.004 * flatN++;
        o.traverse(function (m) { if (m.isMesh) { m.castShadow = it[0] !== "rug"; } });
        var w = walks.get(it); // someone already walking stays where they are when another item is added
        place(o, it); if (w) walks.set(it, w);
        itemsRoot.add(o); return o;
      });
      updateLights(); updateMarker(); gridNow = null; // the people see the new furniture at once
    }
    function updateLights() {
      // Positions below come from each item's world matrix, which three.js only refreshes when it
      // renders. Refresh it now: right after a rebuild, rotate or drag the matrices are stale, and
      // the warm lights (and tree bulbs) landed in the wrong part of the room until the next edit.
      // small things on a desk follow its height (after the desk moved or turned)
      objs.forEach(function (o, i) { if (SMALL[layout.items[i][0]]) place(o, layout.items[i]); });
      itemsRoot.updateMatrixWorld(true);
      // tree lights
      var pts = [], cols = [], c = new THREE.Color();
      objs.forEach(function (o) {
        (o.userData.lights || []).forEach(function (p, k) {
          var v = new THREE.Vector3(p[0], p[1], p[2]); o.localToWorld(v); pts.push(v.x, v.y, v.z);
          c.set(bulbCols[k % bulbCols.length]); cols.push(c.r, c.g, c.b);
        });
      });
      treeGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      treeGeo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
      treeGeo.computeBoundingSphere();
      treePts.userData.base = cols.slice();
      // up to three warm point lights: fireplace first, then trees, lamps, candles
      var srcs = [];
      objs.forEach(function (o) { if (o.userData.fire) srcs.push([o, o.userData.fire, "#ff8a3a", 2.6, true]); });
      objs.forEach(function (o) { if (o.userData.lights) srcs.push([o, [0, 1.3, 0.6], "#ffc27a", 1.6]); });
      objs.forEach(function (o) { if (o.userData.lamp && !o.userData.off) srcs.push([o, o.userData.lamp, o.userData.lampColor || "#ffbe6a", o.userData.lampPower || 1.8]); });
      warmPool.forEach(function (l, i) {
        var s = srcs[i];
        if (!s) { l.intensity = 0; l.userData.flicker = false; return; }
        var v = new THREE.Vector3(s[1][0], s[1][1], s[1][2]); s[0].localToWorld(v);
        l.position.copy(v); l.color.set(s[2]); l.userData.base = s[3]; l.intensity = s[3]; l.userData.flicker = !!s[4];
      });
    }

    /* ---------- occupancy ---------- */
    function fits(it, ignore) { return fitsIn(layout.items, it, ignore); }
    function freeSpot(type) {
      var best = null;
      for (var r = 0; r < 4 && !best; r++) for (var d = 0; d < N * 2 && !best; d++) {
        for (var x = 0; x < N && !best; x++) for (var z = 0; z < N && !best; z++) {
          if (Math.abs(x - 3) + Math.abs(z - 3) !== d) continue;
          var it = [type, x, z, r]; if (fits(it, -1)) best = it;
        }
      }
      return best;
    }

    /* ---------- selection marker ---------- */
    function updateMarker(bad) {
      var it = layout.items[selected];
      var on = !!(opts.editable && it);
      marker.visible = markerEdge.visible = on;
      grid.material.opacity = opts.editable ? (dragging ? 0.22 : 0.08) : 0;
      if (!on) return;
      var f = fp(it[0], it[3]);
      marker.scale.set(f.w, f.d, 1); markerEdge.scale.set(f.w, f.d, 1);
      var w = !dragging && isPerson(it) && walks.get(it); // a person: where they are now
      marker.position.x = markerEdge.position.x = w ? w.x : it[1] + f.w / 2; marker.position.z = markerEdge.position.z = w ? w.z : it[2] + f.d / 2;
      // above the highest rug, so the highlight never hides under one
      var top = 0.004 * Math.max(0, flatN - 1), on = surfaceIndex(layout.items, it, selected);
      if (on >= 0) top = SURFACES[layout.items[on][0]].top; // on a desk: highlight its spot on the desktop
      marker.position.y = 0.02 + top; markerEdge.position.y = 0.025 + top;
      marker.material.color.set(bad ? "#ff6b57" : "#ffc46b"); markerEdge.material.color.set(bad ? "#ff6b57" : "#ffc46b");
    }

    /* ---------- the people: they walk around, sit, dance and use the things in the room ---------- */
    // Where a person is lives in `walks` (by layout item), not in the layout: the layout keeps only
    // the cell where they start, so walking never counts as an edit and never needs saving.
    var walks = new WeakMap(), lastWalk = 0, gridAt = 0, gridNow = null;
    var USES = { fireplace: "warm", tree: "reach", tree_small: "reach", shelf: "reach", piano: "play", desk: "play", tv: "watch",
      radio: "dance", cat: "pet", dog: "pet", gifts: "pet", snowman: "wave", g_globe: "pet", g_santa: "wave", g_snowmaiden: "wave", sofa: "sit", armchair: "sit" };
    var FRONT = { fireplace: true, shelf: true, piano: true, desk: true, tv: true, sofa: true, armchair: true }; // used from the front only
    var SOLO = ["wave", "look", "dance", "look"];
    function isPerson(it) { return !!(it && CATALOG[it[0]].person); }
    // 1 = furniture or a wrapped gift stands on that cell
    function blockedCells() {
      var g = new Uint8Array(N * N);
      layout.items.forEach(function (it) {
        var c = CATALOG[it[0]]; if (c.flat || c.wall || c.person) return;
        var f = fp(it[0], it[3]); for (var x = 0; x < f.w; x++) for (var z = 0; z < f.d; z++) g[(it[1] + x) * N + it[2] + z] = 1;
      });
      boxes.forEach(function (b) { g[b.x * N + b.z] = 1; });
      return g;
    }
    function cellAt(v) { return Math.max(0, Math.min(N - 1, Math.floor(v))); }
    // the free cell nearest to a point (or null in a completely full room); people avoid each other's cells
    function nearestFree(x, z, me) {
      var g = blockedCells(), best = null, bd = 1e9;
      layout.items.forEach(function (it) { var w = isPerson(it) && it !== me && walks.get(it); if (w && !w.seat) g[cellAt(w.x) * N + cellAt(w.z)] = 1; });
      for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) { var d = Math.hypot(i + 0.5 - x, j + 0.5 - z); if (!g[i * N + j] && d < bd) { bd = d; best = [i, j]; } }
      return best;
    }
    function walkerAt(it) {
      return { x: it[1] + 0.5, z: it[2] + 0.5, y: 0, rot: it[3] * Math.PI / 2, path: [], mode: "look", until: performance.now() + 700 + Math.random() * 1200, next: null, seat: null, step: 0 };
    }
    // Before someone is added or moved: everyone's cell in the layout becomes the one they stand on now,
    // so nobody is kept off a cell a person has already left.
    function syncPeople() {
      var g = blockedCells();
      layout.items.forEach(function (it) { var w = isPerson(it) && walks.get(it); if (!w || w.seat) return; var x = cellAt(w.x), z = cellAt(w.z); if (!g[x * N + z]) { it[1] = x; it[2] = z; } });
    }
    // The editor takes hold of a person: they stop on the nearest free cell, which becomes their place.
    function settle(i) {
      var it = layout.items[i]; if (!isPerson(it)) return;
      var w = walks.get(it), c = w && nearestFree(w.x, w.z, it); if (!c) return;
      it[1] = c[0]; it[2] = c[1]; place(objs[i], it);
    }
    // every cell reachable from c: { prev, dist }; diagonals only where no corner would be cut
    function reach(g, c) {
      var prev = new Int16Array(N * N).fill(-1), dist = new Int16Array(N * N).fill(-1), q = [c]; dist[c] = 0;
      for (var h = 0; h < q.length; h++) {
        var a = q[h], x = (a / N) | 0, z = a % N;
        [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (d) {
          var nx = x + d[0], nz = z + d[1], b = nx * N + nz;
          if (nx < 0 || nz < 0 || nx >= N || nz >= N || g[b] || dist[b] >= 0) return;
          if (d[0] && d[1] && (g[nx * N + z] || g[x * N + nz])) return;
          dist[b] = dist[a] + 1; prev[b] = a; q.push(b);
        });
      }
      return { prev: prev, dist: dist };
    }
    function seatTaken(seat, slot, me) { return layout.items.some(function (o) { var w = o !== me && isPerson(o) && walks.get(o), s = w && (w.seat || w.next && w.next.seat); return !!s && s.it === seat && s.slot === slot; }); }
    // Decide what to do next: go to something in the room and use it, or just stroll.
    function decide(it, w, g) {
      var c = cellAt(w.x) * N + cellAt(w.z), R = reach(g, c), goals = [], a = CATALOG[it[0]];
      var busy = {}; layout.items.forEach(function (o) { var ow = o !== it && isPerson(o) && walks.get(o); if (ow && !ow.seat) { var e = ow.path.length ? ow.path[ow.path.length - 1] : [cellAt(ow.x), cellAt(ow.z)]; busy[e[0] * N + e[1]] = 1; } });
      if (Math.random() < 0.7) layout.items.forEach(function (o) {
        var use = USES[o[0]]; if (!use || o === w.last || (use === "sit" && a.stands)) return;
        var f = fp(o[0], o[3]), fx = [0, 1, 0, -1][o[3]], fz = [1, 0, -1, 0][o[3]], mine = [];
        for (var x = o[1] - 1; x <= o[1] + f.w; x++) for (var z = o[2] - 1; z <= o[2] + f.d; z++) {
          var ix = x >= o[1] && x < o[1] + f.w, iz = z >= o[2] && z < o[2] + f.d;
          if (ix === iz || x < 0 || z < 0 || x >= N || z >= N) continue; // inside, a corner, or outside the room
          if (FRONT[o[0]] && !(fx ? iz && (x - o[1] - (fx > 0 ? f.w - 1 : 0)) * fx > 0 : ix && (z - o[2] - (fz > 0 ? f.d - 1 : 0)) * fz > 0)) continue;
          var k = x * N + z; if (R.dist[k] >= 0 && !busy[k]) mine.push(k);
        }
        if (!mine.length) return;
        var goal = { cell: mine[(Math.random() * mine.length) | 0], act: use, it: o };
        if (use === "sit") {
          var slots = o[0] === "sofa" ? [-0.42, 0.42] : [0], open = slots.filter(function (s) { return !seatTaken(o, s, it); }); if (!open.length) return;
          goal.seat = { it: o, slot: open[(Math.random() * open.length) | 0], at: o.join() };
        }
        goals.push(goal);
      });
      var pick = goals[(Math.random() * goals.length) | 0];
      if (!pick) {
        var far = []; for (var k2 = 0; k2 < N * N; k2++) if (R.dist[k2] >= 2 && R.dist[k2] <= 7 && !busy[k2]) far.push(k2);
        pick = { cell: far.length ? far[(Math.random() * far.length) | 0] : c, act: SOLO[(Math.random() * SOLO.length) | 0] };
      }
      w.path = []; for (var p = pick.cell; p !== c && p >= 0; p = R.prev[p]) w.path.unshift([(p / N) | 0, p % N]);
      w.next = pick; w.last = pick.it || null; w.mode = "walk";
    }
    function turn(from, to, k) { var d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return from + d * k; }
    function walkFrame(now, t) {
      var dt = Math.min(0.05, (now - lastWalk) / 1000); lastWalk = now;
      if (!gridNow || now - gridAt > 200) { gridNow = blockedCells(); gridAt = now; }
      layout.items.forEach(function (it, i) {
        if (!isPerson(it) || !objs[i]) return;
        var o = objs[i], w = walks.get(it), ud = o.userData; if (!w) return;
        var held = down && down.item === i && opts.editable, cheer = w.cheer && now < w.cheer;
        if (w.seat && (layout.items.indexOf(w.seat.it) < 0 || w.seat.it.join() !== w.seat.at)) { // the seat was moved or removed
          var fc = nearestFree(w.x, w.z, it); w.seat = null; w.y = 0; w.mode = "look"; w.until = now + 600; if (fc) { w.x = fc[0] + 0.5; w.z = fc[1] + 0.5; }
        }
        if (!held && !cheer && !ud.act) {
          if (w.mode === "walk") {
            var n = w.path[0];
            if (n && (gridNow[n[0] * N + n[1]] || gridNow[cellAt(w.x) * N + cellAt(w.z)])) { w.path = []; w.next = null; w.mode = "look"; w.until = now + 300; } // something was put in the way (or on them)
            else if (n) {
              var tx = n[0] + 0.5 - w.x, tz = n[1] + 0.5 - w.z, d = Math.hypot(tx, tz), sp = (CATALOG[it[0]].pace || 0.9) * dt;
              w.rot = turn(w.rot, Math.atan2(tx, tz), Math.min(1, dt * 9)); w.step += sp * 8;
              if (d <= sp) { w.x = n[0] + 0.5; w.z = n[1] + 0.5; w.path.shift(); } else { w.x += tx / d * sp; w.z += tz / d * sp; }
            } else {
              var g = w.next || { act: "look" }; w.next = null; w.mode = g.act; w.face = null;
              w.until = now + (g.act === "sit" ? 7000 : 3200) + Math.random() * 3500;
              if (g.it && layout.items.indexOf(g.it) >= 0) { var f = fp(g.it[0], g.it[3]); w.face = Math.atan2(g.it[1] + f.w / 2 - w.x, g.it[2] + f.d / 2 - w.z); }
              if (g.seat) {
                if (layout.items.indexOf(g.seat.it) < 0 || g.seat.it.join() !== g.seat.at) { w.mode = "look"; w.until = now + 500; }
                else {
                  var sf = fp(g.it[0], g.it[3]), a = g.it[3] * Math.PI / 2; w.seat = g.seat; w.t0 = now; w.back = [w.x, w.z]; w.face = a;
                  w.to = [g.it[1] + sf.w / 2 + Math.cos(a) * g.seat.slot + Math.sin(a) * 0.1, g.it[2] + sf.d / 2 - Math.sin(a) * g.seat.slot + Math.cos(a) * 0.1];
                }
              }
            }
          } else if (now > w.until || (!w.seat && gridNow[cellAt(w.x) * N + cellAt(w.z)])) { // done, or furniture landed on their cell
            if (w.seat) { // get up: back to the cell in front of the seat
              var bc = [cellAt(w.back[0]), cellAt(w.back[1])]; if (gridNow[bc[0] * N + bc[1]]) bc = nearestFree(w.x, w.z, it) || bc;
              w.seat = null; w.y = 0; w.x = bc[0] + 0.5; w.z = bc[1] + 0.5; w.mode = "look"; w.until = now + 400;
            } else {
              if (gridNow[cellAt(w.x) * N + cellAt(w.z)]) { var nf = nearestFree(w.x, w.z, it); if (nf) { w.x = nf[0] + 0.5; w.z = nf[1] + 0.5; } }
              decide(it, w, gridNow);
            }
          }
          if (w.mode !== "walk" && w.face != null) w.rot = turn(w.rot, w.face, Math.min(1, dt * 7));
          if (w.seat) { var ks = Math.min(1, (now - w.t0) / 450); w.x = w.back[0] + (w.to[0] - w.back[0]) * ks; w.z = w.back[1] + (w.to[1] - w.back[1]) * ks; w.y = 0.22 * ks + Math.sin(ks * Math.PI) * 0.18; }
        } else if (cheer && !w.seat) w.rot = turn(w.rot, orbit.az, Math.min(1, dt * 9)); // look at the visitor
        // ud.baseY / baseRot: where the tap animations return to
        o.position.set(w.x, w.y, w.z); o.rotation.y = w.rot; ud.baseY = w.y; ud.baseRot = w.rot;
        pose(o, w, cheer ? "cheer" : held ? "look" : w.mode, t + i * 1.7, dt);
      });
      if (selected >= 0 && !dragging && isPerson(layout.items[selected])) updateMarker(); // the highlight walks with them
    }
    // Joint angles for what they are doing, eased so one pose flows into the next.
    function pose(o, w, mode, t, dt) {
      var r = o.userData.rig, k = Math.min(1, dt * 10), s = Math.sin, sit = !!w.seat;
      var p = { aL: 0, aR: 0, zL: -0.2, zR: 0.2, lL: 0, lR: 0, lean: 0, sway: 0, hx: 0, hy: 0, y: 0 };
      if (mode === "walk") { var q = s(w.step); p.lL = q * 0.6; p.lR = -q * 0.6; p.aL = -q * 0.55; p.aR = q * 0.55; p.lean = 0.05; p.y = Math.abs(Math.cos(w.step)) * 0.035; p.sway = q * 0.04; }
      else if (mode === "warm") { p.aL = -1.25 + s(t * 5) * 0.09; p.aR = -1.25 - s(t * 5) * 0.09; p.zL = 0.12; p.zR = -0.12; p.lean = 0.1; }
      else if (mode === "reach") { p.aL = -2.1 + s(t * 2.4) * 0.45; p.aR = -2.1 - s(t * 2.4) * 0.45; p.hx = -0.25; }
      else if (mode === "play") { p.aL = -1.15 + s(t * 9) * 0.16; p.aR = -1.15 - s(t * 9 + 1) * 0.16; p.zL = -0.05 + s(t * 1.7) * 0.18; p.zR = 0.05 + s(t * 1.7) * 0.18; p.sway = s(t * 2.2) * 0.07; p.hx = 0.16; }
      else if (mode === "pet") { p.lean = 0.5; p.aR = -1.05 + s(t * 6) * 0.2; p.aL = -0.35; p.hx = 0.1; }
      else if (mode === "dance") { p.y = Math.abs(s(t * 5)) * 0.09; p.sway = s(t * 5) * 0.16; p.aL = -1.7 + s(t * 5) * 0.9; p.aR = -1.7 - s(t * 5) * 0.9; p.zL = -0.5; p.zR = 0.5; p.lL = s(t * 5) * 0.35; p.lR = -s(t * 5) * 0.35; p.hy = s(t * 2.5) * 0.3; }
      else if (mode === "wave") { p.aR = -2.7; p.zR = 0.35 + s(t * 8) * 0.35; p.hy = s(t * 1.2) * 0.2; }
      else if (mode === "cheer") { p.aL = -2.8 + s(t * 14) * 0.25; p.aR = -2.8 - s(t * 14) * 0.25; p.zL = -0.4; p.zR = 0.4; p.hx = -0.12; }
      else { p.hy = s(t * 0.9) * 0.55; p.aL = s(t * 1.3) * 0.06; p.aR = -p.aL; p.lean = s(t * 1.6) * 0.012; }
      if (sit) { p.lL = -1.42 + s(t * 2) * 0.07; p.lR = -1.42 - s(t * 2) * 0.07; p.lean = -0.08; if (mode !== "cheer") { p.aL = p.aR = -0.75; p.hy = s(t * 0.8) * 0.4; } }
      function ease(ob, ax, v) { ob.rotation[ax] += (v - ob.rotation[ax]) * k; }
      ease(r.armL, "x", p.aL); ease(r.armR, "x", p.aR); ease(r.armL, "z", p.zL); ease(r.armR, "z", p.zR);
      ease(r.legs[0], "x", p.lL); ease(r.legs[1], "x", p.lR); ease(r.body, "x", p.lean); ease(r.body, "z", p.sway); ease(r.head, "x", p.hx); ease(r.head, "y", p.hy);
      r.inn.position.y += (p.y - r.inn.position.y) * Math.min(1, k * 2);
    }

    /* ---------- camera ---------- */
    function aim() {
      var p = orbit.pol, a = orbit.az, d = orbit.dist;
      camera.position.set(target.x + d * Math.sin(p) * Math.sin(a), target.y + d * Math.cos(p), target.z + d * Math.sin(p) * Math.cos(a));
      camera.lookAt(target);
    }
    function resize() {
      var w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h;
      // fit the room: narrower screens move the camera back
      // fit the whole room: about 6 units each side of centre horizontally, 4.8 vertically
      var asp = w / h; camera.fov = asp < 0.8 ? 40 : 30;
      var tv = Math.tan(camera.fov * Math.PI / 360);
      orbit.base = Math.max(5.1 / tv, 6.6 / (tv * asp));
      if (!orbit.userZoom) orbit.dist = orbit.base;
      camera.updateProjectionMatrix(); aim();
    }

    /* ---------- pointer: orbit, select, drag ---------- */
    var ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
    var down = null, dragging = false, dragFrom = null, pinch = null, ptrs = new Map();
    function setNdc(e) { var r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); }
    function pickItem() {
      var hits = ray.intersectObjects(itemsRoot.children, true);
      for (var i = 0; i < hits.length; i++) { var o = hits[i].object; while (o.parent && o.parent !== itemsRoot) o = o.parent; var idx = objs.indexOf(o); if (idx >= 0) return idx; }
      return -1;
    }
    function pickBox() {
      var hits = ray.intersectObjects(boxesRoot.children, true);
      for (var i = 0; i < hits.length; i++) { var o = hits[i].object; while (o.parent && o.parent !== boxesRoot) o = o.parent; for (var j = 0; j < boxes.length; j++) if (boxes[j].o === o && !o.userData.opening) return boxes[j].id; }
      return null;
    }
    // things standing on item i (a desk), with where they were: [[index, x, z], ...]
    function riders(i) {
      if (!SURFACES[layout.items[i][0]]) return [];
      var out = [];
      layout.items.forEach(function (it, j) { if (surfaceIndex(layout.items, it, -1) === i) out.push([j, it[1], it[2]]); });
      return out;
    }
    // move the things that stood on a desk to its free spot again (after the desk moved or turned)
    function carry(list, di) {
      list.forEach(function (r) {
        var it = layout.items[r[0]], spot = null;
        cellsOf(layout.items[di]).forEach(function (c) {
          var xz = c.split(",").map(Number);
          if (!spot && surfaceIndex(layout.items, [it[0], xz[0], xz[1], 0], r[0]) === di) spot = xz;
        });
        if (spot) { it[1] = spot[0]; it[2] = spot[1]; place(objs[r[0]], it); }
      });
    }
    function floorCell() { if (!ray.ray.intersectPlane(plane, hit)) return null; return [hit.x, hit.z]; }
    // the point on a desktop under the pointer, if any (so small things can be dropped onto a desk)
    // Anywhere on a desk (top, monitor, edge) means "put it on this desk": the free cell of that desk.
    function surfacePoint(ignore) {
      var tops = objs.filter(function (o, i) { return i !== ignore && SURFACES[layout.items[i][0]]; });
      var hits = tops.length ? ray.intersectObjects(tops, true) : [];
      if (!hits.length) return null;
      var o = hits[0].object; while (o.parent && o.parent !== itemsRoot) o = o.parent;
      var di = objs.indexOf(o), d = layout.items[di]; if (!d) return null;
      var cells = cellsOf(d), best = null, bd = 1e9;
      cells.forEach(function (c) {
        var xz = c.split(",").map(Number), probe = [layout.items[ignore][0], xz[0], xz[1], 0];
        if (surfaceIndex(layout.items, probe, ignore) !== di) return;
        var dist = Math.hypot(xz[0] + 0.5 - hits[0].point.x, xz[1] + 0.5 - hits[0].point.z);
        if (dist < bd) { bd = dist; best = [xz[0] + 0.5, xz[1] + 0.5]; }
      });
      return best;
    }
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", function (e) {
      canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2) { var a = Array.from(ptrs.values()); pinch = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]); down = null; dragging = false; return; }
      setNdc(e);
      var bx = boxes.length ? pickBox() : null;
      down = { x: e.clientX, y: e.clientY, az: orbit.az, pol: orbit.pol, moved: 0, box: bx, item: bx != null ? -1 : pickItem() };
      if (down.item >= 0 && opts.editable) { syncPeople(); settle(down.item); select(down.item); var fc = floorCell(), it = layout.items[down.item]; dragFrom = { it: it.slice(), off: fc ? [fc[0] - it[1], fc[1] - it[2]] : [0.5, 0.5], riders: riders(down.item) }; }
      orbit.autoT = performance.now() + 6000;
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && ptrs.size === 2) { var a = Array.from(ptrs.values()), d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]); orbit.dist = Math.max(8, Math.min(40, orbit.dist * pinch / d)); orbit.userZoom = true; pinch = d; aim(); return; }
      if (!down) return;
      var dx = e.clientX - down.x, dy = e.clientY - down.y; down.moved = Math.max(down.moved, Math.abs(dx) + Math.abs(dy));
      if (down.item >= 0 && opts.editable && down.moved > 4) {
        dragging = true; setNdc(e); var fc = floorCell(); if (!fc) return;
        var it = layout.items[down.item];
        if (CATALOG[it[0]].wall) {
          var best = null, bd = 1e9;
          WALL_SPOTS.forEach(function (w) {
            var c = spotCentre(w), d = Math.hypot(c[0] - fc[0], c[1] - fc[1]);
            if (!fits([it[0], w[0], w[1], w[2]], down.item)) d += 100; // prefer a free spot
            if (d < bd) { bd = d; best = w; }
          });
          it[1] = best[0]; it[2] = best[1]; it[3] = best[2]; place(objs[down.item], it);
          updateMarker(!fits(it, down.item));
          return;
        }
        var sp = SMALL[it[0]] ? surfacePoint(down.item) : null;
        var nx = sp ? Math.floor(sp[0]) : Math.round(fc[0] - dragFrom.off[0]), nz = sp ? Math.floor(sp[1]) : Math.round(fc[1] - dragFrom.off[1]);
        var cand = [it[0], nx, nz, it[3]];
        var f = fp(it[0], it[3]); cand[1] = Math.max(0, Math.min(N - f.w, cand[1])); cand[2] = Math.max(0, Math.min(N - f.d, cand[2]));
        // Move only through free spots: over a taken one the item waits at the last free spot
        // (and stays there when released) instead of jumping back to where the drag started.
        if (fits(cand, down.item)) {
          it[1] = cand[1]; it[2] = cand[2]; place(objs[down.item], it);
          if (dragFrom.riders.length) carry(dragFrom.riders, down.item);
          updateMarker(false);
        } else updateMarker(true);
        return;
      }
      if ((down.item < 0 || !opts.editable) && down.moved > 3) {
        orbit.az = Math.max(0.2, Math.min(Math.PI / 2 - 0.2, down.az - dx * 0.006));
        orbit.pol = Math.max(0.55, Math.min(1.25, down.pol - dy * 0.004)); aim();
      }
    });
    function up(e) {
      ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
      if (!down) return;
      if (dragging && down.item >= 0) {
        var it = layout.items[down.item];
        if (!fits(it, down.item)) {
          it[1] = dragFrom.it[1]; it[2] = dragFrom.it[2]; it[3] = dragFrom.it[3]; place(objs[down.item], it);
          dragFrom.riders.forEach(function (r) { var ri = layout.items[r[0]]; ri[1] = r[1]; ri[2] = r[2]; place(objs[r[0]], ri); });
        }
        updateLights(); changed();
      } else if (down.moved <= 4 && down.box != null) { tapBox(down.box); }
      else if (down.moved <= 4 && down.item >= 0) interact(down.item);
      else if (down.moved <= 4 && opts.editable && down.item < 0) select(-1);
      dragging = false; down = null; updateMarker();
    }
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", function (e) { e.preventDefault(); orbit.dist = Math.max(8, Math.min(40, orbit.dist * Math.exp(e.deltaY * 0.001))); orbit.userZoom = true; aim(); }, { passive: false });

    /* ---------- things react when you tap them ---------- */
    var bursts = [], boost = { tree: 0, fire: 0 };
    function confetti(o, cols, n) {
      var top = new THREE.Box3().setFromObject(o), c = top.getCenter(new THREE.Vector3()); c.y = top.max.y;
      var g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = [], cc = new THREE.Color();
      for (var i = 0; i < n; i++) {
        pos[i * 3] = c.x; pos[i * 3 + 1] = c.y; pos[i * 3 + 2] = c.z;
        var a = Math.random() * 6.28, sp = 1.2 + Math.random() * 2.2; vel.push([Math.cos(a) * sp, 3 + Math.random() * 3, Math.sin(a) * sp]);
        cc.set(cols[i % cols.length]); col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
      }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      var pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.13, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
      scene.add(pts); bursts.push({ pts: pts, vel: vel, t0: performance.now() });
    }
    var pianoI = 0;
    function interact(i) {
      var o = objs[i]; if (!o) return;
      var type = o.userData.type, now = performance.now();
      o.userData.act = { t0: now, kind: "bounce" };
      if (isPerson(layout.items[i])) { var pw = walks.get(layout.items[i]); o.userData.act.kind = "hop2"; if (pw) pw.cheer = now + 1700; }
      if (opts.onInteract) opts.onInteract(type);
      switch (type) {
        case "tree": case "tree_small":
          boost.tree = now + 2200; [784, 988, 1175, 1568, 1976].forEach(function (f, k) { Snd.tone(f, 0.6, "sine", 0.08, k * 0.09); }); break;
        case "fireplace":
          boost.fire = now + 1800; for (var k = 0; k < 9; k++) Snd.noise(0.05, 0.25, 2200 + Math.random() * 1500, Math.random() * 0.9); break;
        case "tv": M.screen.mode = (M.screen.mode + 1) % 4; Snd.tone(880, 0.06, "square", 0.04); Snd.tone(1320, 0.08, "square", 0.04, 0.07); break;
        case "piano": Snd.tone(PIANO[pianoI % PIANO.length], 0.9, "triangle", 0.16); Snd.tone(PIANO[pianoI % PIANO.length] * 2, 0.5, "sine", 0.04); pianoI++; break;
        case "desk": M.screen.mode = 4; for (var kk = 0; kk < 8; kk++) Snd.noise(0.02, 0.25, 3000 + Math.random() * 1500, kk * 0.07); break;
        case "console": M.screen.mode = 4; [523, 659, 784, 1047].forEach(function (f, k) { Snd.tone(f, 0.12, "square", 0.04, k * 0.08); }); break;
        case "radio": RADIO.forEach(function (f, k) { Snd.tone(f, 0.22, "square", 0.035, k * 0.2); }); break;
        case "clock": [659, 523, 587, 392].forEach(function (f, k) { Snd.tone(f, 1.3, "sine", 0.1, k * 0.45); }); o.userData.fastUntil = now + 2200; break;
        case "cat": o.userData.act.kind = "jump"; Snd.tone(780, 0.38, "sawtooth", 0.035, 0, 430); Snd.tone(1560, 0.3, "sine", 0.02, 0, 860); break;
        case "dog": o.userData.act.kind = "hop2"; Snd.noise(0.09, 0.5, 700); Snd.tone(220, 0.08, "square", 0.04); Snd.noise(0.09, 0.5, 650, 0.22); Snd.tone(200, 0.08, "square", 0.04, 0.22); break;
        case "snowman": o.userData.act.kind = "jump"; Snd.tone(523, 0.15, "sine", 0.08); Snd.tone(784, 0.2, "sine", 0.08, 0.12); break;
        case "gifts": confetti(o, ["#ffd27a", "#ff6b57", "#7cc2ff", "#74e6a0", "#c7a0ff", "#fff4e2"], 90); Snd.tone(300, 0.14, "sine", 0.12, 0, 900); Snd.noise(0.08, 0.3, 3200); break;
        case "pomegranates": confetti(o, ["#b21f2e", "#e0384a", "#ff6b78"], 60); Snd.tone(420, 0.12, "sine", 0.1, 0, 820); break;
        case "g_globe": o.userData.shakeUntil = now + 2600; [1568, 1319, 1175, 1568, 1976].forEach(function (f, k) { Snd.tone(f, 0.5, "sine", 0.05, k * 0.12); }); break;
        case "g_sparklers": o.userData.sparkUntil = now + 2000; for (var s2 = 0; s2 < 14; s2++) Snd.noise(0.02, 0.2, 5000 + Math.random() * 2000, s2 * 0.08); break;
        case "g_champagne": confetti(o, ["#fff4c2", "#ffe08a", "#ffffff"], 70); Snd.noise(0.06, 0.6, 900); Snd.tone(1200, 0.25, "sine", 0.06, 0.05, 500); break;
        case "g_santa": o.userData.act.kind = "jump"; [196, 196, 196].forEach(function (f, k) { Snd.tone(f, 0.22, "triangle", 0.12, k * 0.26, 150); }); break;
        case "p_santa": [196, 196, 196].forEach(function (f, k) { Snd.tone(f, 0.22, "triangle", 0.12, k * 0.26, 150); }); confetti(o, ["#c8243c", "#ffffff", "#ffd27a"], 40); break;
        case "p_scrooge": Snd.tone(150, 0.28, "sawtooth", 0.05, 0, 105); Snd.tone(128, 0.4, "sawtooth", 0.05, 0.34, 85); confetti(o, ["#e9c77b", "#ffd86b"], 36); break;
        case "p_nazar": [392, 523, 659, 784].forEach(function (f, k) { Snd.tone(f, 0.16, "square", 0.045, k * 0.13); }); Snd.noise(0.12, 0.25, 5200, 0.5); break;
        case "p_snowqueen": [2093, 1760, 1568, 1319, 1568].forEach(function (f, k) { Snd.tone(f, 0.5, "sine", 0.045, k * 0.1); }); confetti(o, ["#ffffff", "#c9ecff", "#8fc4ec"], 80); break;
        case "p_nutcracker": for (var dr = 0; dr < 7; dr++) Snd.noise(0.045, 0.4, 1500, [0, 0.12, 0.24, 0.3, 0.36, 0.48, 0.6][dr]); break;
        case "p_elf": for (var eb = 0; eb < 8; eb++) Snd.tone(eb % 2 ? 2637 : 3136, 0.1, "sine", 0.035, eb * 0.07); break;
        case "p_gingerbread": [659, 784, 659, 988].forEach(function (f, k) { Snd.tone(f, 0.12, "triangle", 0.08, k * 0.1); }); confetti(o, ["#a9682f", "#ffffff", "#c8473b"], 40); break;
        case "g_snowmaiden": o.userData.act.kind = "jump"; [1319, 1568, 1760, 2093].forEach(function (f, k) { Snd.tone(f, 0.4, "sine", 0.05, k * 0.1); }); break;
        case "g_mandarins": confetti(o, ["#f08a1c", "#ffb347", "#3f8a4f"], 50); Snd.tone(500, 0.1, "sine", 0.1, 0, 900); break;
        case "g_gata": confetti(o, ["#e3a85a", "#c98a3e", "#fff4e2"], 45); Snd.tone(392, 0.12, "triangle", 0.08); Snd.tone(523, 0.16, "triangle", 0.08, 0.1); break;
        case "g_sled": o.userData.act.kind = "hop2"; for (var jb = 0; jb < 10; jb++) Snd.tone(jb % 2 ? 2637 : 3136, 0.12, "sine", 0.035, jb * 0.07); break;
        case "g_sign2027": o.userData.blinkUntil = now + 1600; Snd.tone(110, 0.3, "sawtooth", 0.03); Snd.noise(0.05, 0.2, 6000); break;
        case "wreath": case "g_wreath": [1047, 1319, 1568, 2093].forEach(function (f, k) { Snd.tone(f, 0.45, "sine", 0.05, k * 0.11); }); break;
        case "lamp": case "candles":
          o.userData.off = !o.userData.off;
          o.traverse(function (m) { if (m.userData.flicker) m.visible = !o.userData.off; if (m.userData.shade) m.material.color.set(o.userData.off ? "#6b5a48" : "#ffd59a"); });
          updateLights(); Snd.noise(0.03, 0.4, 4200); break;
        default: Snd.tone(440, 0.1, "sine", 0.07, 0, 660);
      }
    }

    /* ---------- editing API ---------- */
    function changed() { gridNow = null; if (opts.onChange) opts.onChange(getLayout()); }
    function select(i) { selected = i; updateMarker(); if (opts.onSelect) opts.onSelect(i >= 0 ? layout.items[i][0] : null); }
    function add(type) {
      if (!CATALOG[type] || layout.items.length >= 40) return false;
      if (CATALOG[type].person && layout.items.filter(isPerson).length >= MAX_PEOPLE) return false;
      syncPeople();
      var it = freeSpot(type); if (!it) return false;
      layout.items.push(it); rebuild(); select(layout.items.length - 1); changed();
      var o = objs[objs.length - 1]; o.scale.setScalar(0.01); o.userData.pop = performance.now();
      return true;
    }
    function rotate() {
      if (selected < 0) return;
      settle(selected);
      var it = layout.items[selected];
      if (CATALOG[it[0]].wall) {
        var here = spotCentre([it[1], it[2], it[3]]), pick = null, pd = 1e9;
        WALL_SPOTS.forEach(function (w) {
          if (w[2] === it[3]) return;
          var c = [it[0], w[0], w[1], w[2]], wc = spotCentre(w), d = Math.hypot(wc[0] - here[0], wc[1] - here[1]);
          if (fits(c, selected) && d < pd) { pd = d; pick = c; }
        });
        if (pick) { layout.items[selected] = pick; place(objs[selected], pick); updateMarker(); changed(); }
        return;
      }
      for (var k = 1; k <= 4; k++) {
        var c = [it[0], it[1], it[2], (it[3] + k) % 4];
        var f = fp(c[0], c[3]); c[1] = Math.min(c[1], N - f.w); c[2] = Math.min(c[2], N - f.d);
        if (fits(c, selected)) {
          var rs = riders(selected);
          layout.items[selected] = c; place(objs[selected], c);
          if (rs.length) carry(rs, selected);
          updateLights(); updateMarker(); changed(); return;
        }
      }
    }
    function remove() {
      if (selected < 0) return;
      layout.items.splice(selected, 1); selected = -1; rebuild(); select(-1); changed();
    }
    function setStyle(k, v) {
      if (k === "wall" && WALLS[v]) layout.wall = v;
      if (k === "floor" && FLOORS.indexOf(v) >= 0) layout.floor = v;
      if (k === "glow") layout.glow = !!v;
      if (k === "music") { if (v) layout.music = String(v); else delete layout.music; }
      applySurfaces(); changed();
    }
    function setLayout(l) {
      var src = valid(l) ? l : (opts.seed != null ? randomRoom(opts.seed) : DEFAULT);
      layout = { v: 2, wall: WALLS[src.wall] ? src.wall : "cream", floor: FLOORS.indexOf(src.floor) >= 0 ? src.floor : "oak", glow: src.glow !== false,
        items: src.items.filter(function (it) { return CATALOG[it[0]]; }).slice(0, 40).map(function (it) { return [it[0], it[1] | 0, it[2] | 0, (it[3] | 0) % 4]; }) };
      if (typeof src.music === "string" && src.music) layout.music = src.music; // the song visitors hear (roomui.js SONGS)
      // Before version 2 every room had the wreath fixed on the wall: such a room gets it as an item, once.
      if (src.v !== 2 && layout.items.length < 40 && !layout.items.some(function (it) { return it[0] === "wreath"; }) && fitsIn(layout.items, WREATH_SPOT, -1)) layout.items.push(WREATH_SPOT.slice());
      selected = -1; applySurfaces(); rebuild();
    }
    function getLayout() { return JSON.parse(JSON.stringify(layout)); }

    /* ---------- gifts: wrapped boxes guests left, opened by the owner ---------- */
    // Boxes stand on free floor spots nearest the tree (else the middle of the room).
    function setBoxes(list) {
      boxes.forEach(function (b) { boxesRoot.remove(b.o); }); boxes = [];
      var tr = null; layout.items.forEach(function (it) { if (!tr && (it[0] === "tree" || it[0] === "tree_small")) tr = it; });
      var cx = tr ? tr[1] + 0.5 : 3.5, cz = tr ? tr[2] + 0.5 : 3.5, cells = [];
      for (var x = 0; x < N; x++) for (var z = 0; z < N; z++) cells.push([x, z, Math.hypot(x + 0.5 - cx, z + 0.5 - cz)]);
      cells.sort(function (a, b) { return a[2] - b[2]; });
      (list || []).forEach(function (id, k) {
        var spot = null;
        for (var i = 0; i < cells.length && !spot; i++) {
          var c = cells[i]; if (boxes.some(function (b) { return b.x === c[0] && b.z === c[1]; })) continue;
          if (fits(["gifts", c[0], c[1], 0], -1)) spot = c;
        }
        if (!spot) spot = cells[k % cells.length];
        var o = wrapped(id); o.position.set(spot[0] + 0.5, 0, spot[1] + 0.5); o.rotation.y = (id * 0.7) % 1.2 - 0.6; o.userData.baseRot = o.rotation.y;
        o.scale.setScalar(1.2); o.userData.bobT = id; boxesRoot.add(o); boxes.push({ id: id, o: o, x: spot[0], z: spot[1] });
      });
    }
    // A box that was just left: it pops in with confetti, so the guest sees where it landed.
    function celebrateBox(id) {
      var b = boxes.filter(function (x) { return x.id === id; })[0]; if (!b) return;
      b.o.userData.pop = performance.now(); b.o.scale.setScalar(0.01);
      confetti(b.o, ["#ffd27a", "#ff6b57", "#7cc2ff", "#74e6a0", "#c7a0ff", "#fff4e2"], 110);
      [523, 659, 784, 1047].forEach(function (f, k) { Snd.tone(f, 0.3, "sine", 0.07, k * 0.08); });
    }
    function tapBox(id) {
      var b = boxes.filter(function (x) { return x.id === id; })[0]; if (!b) return;
      b.o.userData.wiggle = performance.now(); Snd.tone(660, 0.08, "sine", 0.06); Snd.tone(990, 0.1, "sine", 0.05, 0.07);
      if (opts.onInteract) opts.onInteract("box");
      if (opts.onBox) opts.onBox(id);
    }
    // Opens box `id`: the lid flies off and `item` takes its place. Answers "" (opening; onDone(layout) follows),
    // "full" (40 items already) or "nospace" (no free spot for it).
    function openBox(id, item, onDone) {
      var b = boxes.filter(function (x) { return x.id === id; })[0];
      if (!b || !CATALOG[item]) return "nospace";
      if (layout.items.length >= 40) return "full";
      boxesRoot.remove(b.o); // free its spot for the item, then put the box back for the show
      var spot = !CATALOG[item].wall && fits([item, b.x, b.z, 0], -1) ? [item, b.x, b.z, 0] : freeSpot(item);
      boxesRoot.add(b.o);
      if (!spot) return "nospace";
      b.o.userData.opening = performance.now();
      confetti(b.o, ["#ffd27a", "#ff6b57", "#7cc2ff", "#74e6a0", "#c7a0ff", "#fff4e2"], 120);
      Snd.noise(0.12, 0.35, 2600); [523, 659, 784, 1047, 1319].forEach(function (f, k) { Snd.tone(f, 0.35, "sine", 0.08, 0.15 + k * 0.08); });
      setTimeout(function () {
        boxesRoot.remove(b.o); boxes = boxes.filter(function (x) { return x !== b; });
        layout.items.push(spot); rebuild();
        var o = objs[objs.length - 1]; o.scale.setScalar(0.01); o.userData.pop = performance.now();
        if (onDone) onDone(getLayout());
      }, 750);
      return "";
    }

    /* ---------- loop ---------- */
    var running = false, visible = true, t0 = performance.now(), lastTex = 0;
    function frame(now) {
      if (!running) return;
      var t = (now - t0) / 1000;
      if (!opts.editable && !down && now > orbit.autoT) { orbit.az = Math.PI / 4 + Math.sin(t * 0.18) * 0.32; aim(); }
      // twinkle
      var cAttr = bulbGeo.getAttribute("color");
      for (var k = 0; k < bulbs.length; k++) {
        bulbColor.set(bulbCols[k % bulbCols.length]);
        var tw = 0.55 + 0.45 * Math.sin(t * 2.2 + k * 1.7);
        cAttr.setXYZ(k, bulbColor.r * tw, bulbColor.g * tw, bulbColor.b * tw);
      }
      cAttr.needsUpdate = true;
      var tc = treeGeo.getAttribute("color"), base = treePts.userData.base, tb = now < boost.tree, fb = now < boost.fire;
      if (tc && base) { for (var q = 0; q < tc.count; q++) { var w = tb ? (Math.sin(t * 22 + q * 2.1) > 0 ? 1 : 0.25) : 0.5 + 0.5 * Math.sin(t * 3 + q * 2.1); tc.setXYZ(q, base[q * 3] * w, base[q * 3 + 1] * w, base[q * 3 + 2] * w); } tc.needsUpdate = true; }
      treePts.material.size = tb ? 0.7 : 0.5;
      warmPool.forEach(function (l) { if (l.userData.flicker) l.intensity = l.userData.base * (fb ? 1.9 : 1) * (0.85 + 0.15 * Math.sin(t * 13) * Math.sin(t * 7.3)); });
      bursts = bursts.filter(function (b) {
        var k = (now - b.t0) / 1000; if (k > 1.8) { scene.remove(b.pts); b.pts.geometry.dispose(); return false; }
        var pa = b.pts.geometry.getAttribute("position");
        for (var i = 0; i < b.vel.length; i++) { b.vel[i][1] -= 9.8 * 0.016; pa.setXYZ(i, pa.getX(i) + b.vel[i][0] * 0.016, Math.max(0.03, pa.getY(i) + b.vel[i][1] * 0.016), pa.getZ(i) + b.vel[i][2] * 0.016); }
        pa.needsUpdate = true; b.pts.material.opacity = Math.min(1, (1.8 - k) * 2); return true;
      });
      boxes.forEach(function (b) {
        var o = b.o, ud = o.userData;
        if (ud.opening) {
          var k = Math.min(1, (now - ud.opening) / 700), lid = o.children.filter(function (c) { return c.userData.lid; })[0];
          if (lid) { lid.position.y = 0.48 + k * 2.2; lid.rotation.y = k * 7; lid.rotation.z = k * 1.2; }
          o.scale.set(1.2 + k * 0.25, Math.max(0.01, 1.2 * (1 - k)), 1.2 + k * 0.25);
          return;
        }
        if (ud.pop) { var kp = Math.min(1, (now - ud.pop) / 500); o.scale.setScalar(1.2 * (kp < 1 ? 1 + Math.sin(kp * Math.PI) * 0.25 - (1 - kp) * 0.9 : 1)); if (kp >= 1) ud.pop = 0; }
        var w = ud.wiggle ? Math.max(0, 1 - (now - ud.wiggle) / 600) : 0;
        o.position.y = Math.abs(Math.sin(t * 2.2 + ud.bobT)) * 0.06 + w * Math.abs(Math.sin(w * 18)) * 0.25;
        o.rotation.y = ud.baseRot + Math.sin(t * 1.3 + ud.bobT) * 0.08 + w * Math.sin(w * 30) * 0.3;
      });
      walkFrame(now, t);
      objs.forEach(function (o) {
        if (o.userData.pop) { var k2 = Math.min(1, (now - o.userData.pop) / 380); o.scale.setScalar(k2 < 1 ? 1 + Math.sin(k2 * Math.PI) * 0.15 - (1 - k2) * 0.9 : 1); if (k2 >= 1) o.userData.pop = 0; }
        else if (o.userData.act) {
          var A2 = o.userData.act, k3 = (now - A2.t0) / (A2.kind === "hop2" ? 700 : A2.kind === "jump" ? 600 : 420);
          var by = o.userData.baseY || 0;
          if (k3 >= 1) { o.scale.set(1, 1, 1); o.position.y = by; o.userData.act = null; }
          else if (A2.kind === "bounce") { var sq = Math.sin(k3 * Math.PI); o.scale.set(1 + sq * 0.08, 1 - sq * 0.14 + Math.sin(k3 * Math.PI * 2) * 0.06, 1 + sq * 0.08); }
          else { var arc = A2.kind === "hop2" ? Math.abs(Math.sin(k3 * Math.PI * 2)) * 0.45 : Math.sin(k3 * Math.PI) * 0.75; o.position.y = by + arc; o.rotation.y = o.userData.baseRot + (A2.kind === "jump" ? k3 * Math.PI * 2 : 0); if (k3 > 0.98) o.rotation.y = o.userData.baseRot; }
        }
        var fast = o.userData.fastUntil && now < o.userData.fastUntil;
        o.traverse(function (m) {
          if (m.userData.flicker) { m.scale.y = (fb && o.userData.fire ? 1.7 : 1) * (1 + 0.18 * Math.sin(t * 12 + m.id)); if (fb && o.userData.fire) { m.scale.x = m.scale.z = 1.35; } else { m.scale.x = m.scale.z = 1; } }
          if (m.userData.spin) m.rotation.y = tb ? t * 9 : t;
          if (m.userData.swing) m.rotation.z = fast ? Math.sin(t * 9) * 0.4 : Math.sin(t * 2) * 0.15;
          if (m.userData.hat && o.userData.act) m.rotation.y = t * 12;
          if (m.userData.snow) {
            var sa = m.geometry.getAttribute("position"), fastS = o.userData.shakeUntil && now < o.userData.shakeUntil;
            for (var si = 0; si < sa.count; si++) {
              var sy = sa.getY(si) - (fastS ? 0.012 : 0.0012);
              if (fastS) { sa.setX(si, Math.max(-0.17, Math.min(0.17, sa.getX(si) + (Math.random() - 0.5) * 0.03))); }
              sa.setY(si, sy < 0.04 ? 0.34 : sy);
            }
            sa.needsUpdate = true;
          }
          if (m.userData.sparks) {
            var pa2 = m.geometry.getAttribute("position"), tips = m.userData.sparks, big = o.userData.sparkUntil && now < o.userData.sparkUntil ? 2.2 : 1;
            for (var pi = 0; pi < pa2.count; pi++) {
              var tp = tips[pi % tips.length], ra = Math.random() * 0.14 * big, an = Math.random() * 6.28, an2 = Math.random() * 3.14;
              pa2.setXYZ(pi, tp[0] + Math.cos(an) * Math.sin(an2) * ra, tp[1] + Math.cos(an2) * ra, tp[2] + Math.sin(an) * Math.sin(an2) * ra);
            }
            pa2.needsUpdate = true;
          }
          if (m.userData.neon) m.material.opacity = o.userData.blinkUntil && now < o.userData.blinkUntil ? (Math.sin(t * 40) > 0 ? 1 : 0.15) : 0.88 + 0.12 * Math.sin(t * 3);
        });
      });
      if (now - lastTex > 50) { lastTex = now; M.view.draw(t); M.screen.draw(t); }
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    }
    function start() { if (running || !visible) return; running = true; requestAnimationFrame(frame); }
    function stop() { running = false; }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas); else window.addEventListener("resize", resize);
    if (window.IntersectionObserver) new IntersectionObserver(function (en) { visible = en[0].isIntersecting; if (visible) start(); else stop(); }).observe(canvas);
    document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });

    setLayout(opts.layout);
    resize(); aim(); start();

    return {
      useTemplate: function (name) {
        // A starting point changes the furniture, not the song.
        if (TEMPLATES[name]) { var song = layout.music; setLayout(JSON.parse(JSON.stringify(TEMPLATES[name]))); if (song) layout.music = song; changed(); select(-1); }
      },
      mute: Snd.mute, muted: Snd.muted,
      poke: function (type) { for (var i = 0; i < objs.length; i++) if (objs[i].userData.type === type) { interact(i); return true; } return false; },
      setBoxes: setBoxes, openBox: openBox, celebrateBox: celebrateBox,
      add: add, rotate: rotate, remove: remove, select: select, setStyle: setStyle, setLayout: setLayout, getLayout: getLayout,
      zoom: function (f) { orbit.dist = Math.max(8, Math.min(40, orbit.dist * f)); orbit.userZoom = true; aim(); },
      count: function () { return layout.items.length; },
      snapshot: function () { renderer.render(scene, camera); return canvas.toDataURL("image/jpeg", 0.9); },
      dispose: function () { stop(); renderer.dispose(); },
      start: start, stop: stop
    };
  }

  window.Room = { create: create, thumbnails: thumbnails, randomRoom: randomRoom, TEMPLATES: Object.keys(TEMPLATES), CATALOG: CATALOG, ORDER: ORDER, PEOPLE: PEOPLE, MAX_PEOPLE: MAX_PEOPLE, GIFT_ORDER: GIFT_ORDER, WALLS: Object.keys(WALLS), FLOORS: FLOORS, DEFAULT: DEFAULT };
})();
