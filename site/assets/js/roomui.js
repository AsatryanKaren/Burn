/* The room overlay: decorate your plot's room, or step into someone else's.
   RoomUI.open({ mode: "edit"|"view", layout, cellId, title, kicker, message, signature, warmth, visits, own, nextLabel, onDone(layout, imageUrl), onNext() })
   three.js and room.js are loaded only when a room is first opened. */
(function () {
  "use strict";
  var A = window.APP, t = A.t, esc = A.esc;
  var $ = function (id) { return document.getElementById(id); };
  var ov = $("roomOverlay");
  if (!ov) return;
  var room = null, cur = null, loading = null, lastFocus = null, muted = false;

  // A random, anonymous id of this browser, so a room's visit counter counts people,
  // not openings. Kept in localStorage; without storage, one per page load.
  var visitorMem = null;
  function visitorId() {
    function make() {
      var b = new Uint8Array(16), s = "";
      try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
      for (var j = 0; j < 16; j++) s += (b[j] < 16 ? "0" : "") + b[j].toString(16);
      return s;
    }
    try {
      var v = localStorage.getItem("visitorId");
      if (!v || !/^[A-Za-z0-9_-]{16,64}$/.test(v)) { v = make(); localStorage.setItem("visitorId", v); }
      return v;
    } catch (e) { return visitorMem || (visitorMem = make()); }
  }
  muted = A.store.get("roomMuted") === "1";

  function loadScript(src) {
    return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function ensure() {
    if (window.Room) return Promise.resolve();
    if (!loading) {
      loading = (window.THREE ? Promise.resolve() : loadScript(ov.getAttribute("data-three")))
        .then(function () { return loadScript(ov.getAttribute("data-room")); })
        .catch(function (e) { loading = null; throw e; });
    }
    return loading;
  }

  /* ---------- editor dock ---------- */
  var built = false;
  function buildDock() {
    if (built) return; built = true;
    var thumbs = window.Room.thumbnails(84);
    $("rmItems").innerHTML = window.Room.ORDER.map(function (k) {
      return '<button type="button" class="rm-item" data-add="' + k + '">' +
        (thumbs[k] ? '<img src="' + thumbs[k] + '" alt="">' : "") + "<span>" + esc(t("room.items." + k)) + "</span></button>";
    }).join("");
    $("rmItems").addEventListener("click", function (e) {
      var b = e.target.closest("[data-add]"); if (!b || !room) return;
      if (!room.add(b.getAttribute("data-add"))) A.toast(t("room.full"));
      syncStyles();
    });
    ov.querySelectorAll("[data-tpl]").forEach(function (b) { b.addEventListener("click", function () { if (room) { room.useTemplate(b.getAttribute("data-tpl")); syncStyles(); } }); });
    ov.querySelectorAll("[data-wall]").forEach(function (b) { b.addEventListener("click", function () { room && room.setStyle("wall", b.getAttribute("data-wall")); syncStyles(); }); });
    ov.querySelectorAll("[data-floor]").forEach(function (b) { b.addEventListener("click", function () { room && room.setStyle("floor", b.getAttribute("data-floor")); syncStyles(); }); });
    $("rmGlow").addEventListener("change", function () { room && room.setStyle("glow", $("rmGlow").checked); });
    $("rmRotate").addEventListener("click", function () { room && room.rotate(); });
    $("rmRemove").addEventListener("click", function () { room && room.remove(); syncStyles(); });
  }
  function syncStyles() {
    if (!room) return;
    var l = room.getLayout();
    ov.querySelectorAll("[data-wall]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-wall") === l.wall)); });
    ov.querySelectorAll("[data-floor]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-floor") === l.floor)); });
    $("rmGlow").checked = !!l.glow;
    $("rmCount").textContent = l.items.length + "/40";
  }
  function onSelect(type) {
    $("rmSel").hidden = !type;
    if (type) $("rmSelName").textContent = t("room.items." + type);
  }

  /* ---------- visiting: warmth, visits, next room ---------- */
  // Warmth comes from a home: remembered per sender home and room (o.warmCode is the visitor's own home key).
  function warmedKey(id, code) { return "warmed:" + id + ":" + (code || ""); }
  function hasWarmed(o) { return !!o.warmCode && A.store.get(warmedKey(o.cellId, o.warmCode)) === "1"; }
  function paintVisit(o) {
    $("rmWarmN").textContent = o.warmth ? A.fmt(o.warmth) : "";
    var done = hasWarmed(o);
    $("rmWarm").classList.toggle("is-on", done);
    $("rmWarmT").textContent = t(done ? "room.warmed" : "room.warm");
    $("rmVisits").textContent = o.visits ? t("room.visits", { n: A.fmt(o.visits) }) : "";
  }
  function hearts(btn) {
    if (A.reduceMotion) return;
    var r = btn.getBoundingClientRect();
    for (var i = 0; i < 9; i++) {
      var h = document.createElement("span"); h.className = "rm-heart"; h.textContent = "❤";
      h.style.left = (r.left + r.width * (0.2 + Math.random() * 0.6)) + "px"; h.style.top = (r.top) + "px";
      h.style.setProperty("--dx", ((Math.random() - 0.5) * 120).toFixed(0) + "px"); h.style.animationDelay = (i * 60) + "ms";
      document.body.appendChild(h); setTimeout(function (n) { n.remove(); }.bind(null, h), 1600);
    }
  }
  $("rmWarm").addEventListener("click", function () {
    var o = cur; if (!o || o.mode !== "view" || o.cellId == null) return;
    // Only home owners send warmth: a visitor without a home is asked to take one.
    if (!o.warmCode) { $("rmNeed").hidden = false; return; }
    hearts($("rmWarm"));
    if (hasWarmed(o)) return;
    var key = warmedKey(o.cellId, o.warmCode);
    A.store.set(key, "1");
    o.warmth = (o.warmth || 0) + 1; paintVisit(o);
    A.api.fn("room-warmth", { cell_id: o.cellId, action: "warm", code: o.warmCode }).then(function (r) {
      if (r && typeof r.warmth === "number" && cur === o) { o.warmth = r.warmth; paintVisit(o); }
    }).catch(function (err) {
      // Not counted (say, the home is not paid yet): undo, and say why.
      A.store.set(key, ""); o.warmth = Math.max(0, (o.warmth || 1) - 1); if (cur === o) paintVisit(o);
      var c = (err && err.code) || "UNKNOWN", k = "room.errors." + c, v = t(k);
      A.toast(v !== k ? v : t("burn.errors.UNKNOWN"));
    });
  });
  $("rmNext").addEventListener("click", function () { if (cur && cur.onNext) cur.onNext(); });
  $("rmNeedGo").addEventListener("click", function () { var o = cur; close(); if (o && o.onNeedHome) o.onNeedHome(); });

  /* ---------- open / close ---------- */
  function paintMute() { $("rmMute").textContent = muted ? "🔇" : "🔊"; $("rmMute").setAttribute("aria-pressed", String(muted)); }
  $("rmMute").addEventListener("click", function () {
    muted = !muted; A.store.set("roomMuted", muted ? "1" : "0");
    if (room) room.mute(muted); paintMute();
  });

  function open(o) {
    var wasOpen = !ov.hidden;
    cur = o; if (!wasOpen) lastFocus = document.activeElement;
    var edit = o.mode === "edit";
    ov.hidden = false; ov.classList.toggle("is-edit", edit); ov.classList.toggle("is-view", !edit);
    document.body.style.overflow = "hidden";
    $("rmKicker").textContent = o.kicker || t(edit ? "room.kicker_edit" : "room.kicker_visit");
    $("rmTitle").textContent = o.title || "";
    $("rmDone").hidden = !edit; $("rmDock").hidden = !edit; $("rmSel").hidden = true;
    $("rmVisit").hidden = edit; $("rmNext").hidden = !o.onNext;
    $("rmWarm").hidden = !!o.own; $("rmNeed").hidden = true;
    $("rmNext").textContent = o.nextLabel || t("room.next") + " →";
    var hasMsg = !edit && (o.message || o.signature);
    $("rmMsg").hidden = !hasMsg;
    if (hasMsg) { $("rmMsgText").textContent = o.message || ""; $("rmMsgSig").textContent = o.signature ? t("lights.lit_by", { name: o.signature }) : ""; }
    if (!edit) {
      paintVisit(o);
      // The owner's own visits don't count; everyone else counts once per room (visitorId).
      if (o.cellId != null && !o.own) A.api.fn("room-warmth", { cell_id: o.cellId, action: "visit", visitor: visitorId() }).then(function (r) {
        if (r && typeof r.visits === "number" && cur === o) { o.visits = r.visits; paintVisit(o); }
      }).catch(function () {});
    }
    $("rmTap").classList.remove("gone"); clearTimeout(open.tapT);
    open.tapT = setTimeout(function () { $("rmTap").classList.add("gone"); }, 4500);
    paintMute();
    $("rmLoading").hidden = false;
    if (edit && window.Room) buildDock();
    ov.style.setProperty("--dock-h", (edit ? $("rmDock").offsetHeight : 0) + "px");
    ensure().then(function () {
      if (cur !== o) return;
      $("rmLoading").hidden = true;
      if (room) { room.dispose(); room = null; }
      var c = $("roomCanvas"), fresh = c.cloneNode(false); c.parentNode.replaceChild(fresh, c);
      room = window.Room.create(fresh, {
        editable: edit, layout: o.layout, seed: o.cellId, onSelect: onSelect, onChange: syncStyles,
        onInteract: function () { $("rmTap").classList.add("gone"); }
      });
      if (!room) { close(); A.toast(t("lights.map_err")); return; }
      room.mute(muted);
      if (edit) { buildDock(); syncStyles(); }
      ov.style.setProperty("--dock-h", (edit ? $("rmDock").offsetHeight : 0) + "px");
      if (!wasOpen) (edit ? $("rmDone") : $("rmClose")).focus();
    }).catch(function () { close(); A.toast(t("burn.errors.NETWORK")); });
  }
  function close(save) {
    var o = cur; cur = null;
    if (save && o && o.onDone && room) {
      var img = null; try { img = room.snapshot(); } catch (e) {}
      o.onDone(room.getLayout(), img);
    }
    if (room) { room.dispose(); room = null; }
    ov.hidden = true; document.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $("rmDone").addEventListener("click", function () { close(true); });
  $("rmClose").addEventListener("click", function () { close(cur && cur.mode === "edit"); });
  ov.querySelectorAll("[data-zoom]").forEach(function (b) { b.addEventListener("click", function () { room && room.zoom(Number(b.getAttribute("data-zoom"))); }); });
  document.addEventListener("keydown", function (e) {
    if (ov.hidden) return;
    if (e.key === "Escape") { e.stopImmediatePropagation(); close(cur && cur.mode === "edit"); }
    if (cur && cur.mode === "edit" && room && (e.key === "Delete" || e.key === "Backspace") && document.activeElement === document.body) room.remove();
    if (cur && cur.mode === "edit" && room && (e.key === "r" || e.key === "R")) room.rotate();
  }, true);

  window.RoomUI = { open: open, close: close, isOpen: function () { return !ov.hidden; } };
})();
