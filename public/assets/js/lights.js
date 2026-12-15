/* Map page: explore Armenia, see lights, pick a free plot, design a light, pay (or save until payments open). */
(function () {
  "use strict";
  var A = window.APP, D = A.D, t = A.t, esc = A.esc, MC = window.MapCore;
  var $ = function (id) { return document.getElementById(id); };
  // "դեկտեմբերի 21" / "21 декабря" / "December 21" in Yerevan time, from the site's own month names:
  // some browsers have no Armenian month names and would print "December 21".
  function dayMonth(iso) {
    var d = new Date(new Date(iso).getTime() + 4 * 3600 * 1000), m = t("common.months");
    if (!Array.isArray(m)) return new Date(iso).toLocaleDateString();
    return t("common.day_month", { d: d.getUTCDate(), m: m[d.getUTCMonth()] });
  }
  var stage = $("stage"), panel = $("panel"), form = $("designForm");
  var lang = D.lang, wide = function () { return window.innerWidth >= 980; };
  var PHONE_CELL = 16; // plot size in px after flying to it on a phone: close enough to see icons, not lost
  var prices = {}; (D.lightProducts || []).forEach(function (p) { prices[p.code] = p.price; });
  var m = null, view = null, state = { id: -1, mode: "hint", busy: false, cellReq: 0 }, litRows = [], heldRows = [];

  /* ---------- panel views ---------- */
  var TAB_OF = { hint: "map", lit: "map", held: "map", design: "map", saved: "map", mine: "mine", fire: "fire", fireSaved: "fire", top: "top", help: "help" };
  function showView(name) {
    state.mode = name;
    // Someone who has a place doesn't need the introduction: "closed" really hides the side panel.
    panel.classList.toggle("away", name === "hint" && Object.keys(mine()).length > 0);
    var tab = TAB_OF[name] || "map";
    document.querySelectorAll("#dock [data-tab]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-tab") === tab)); });
    try { history.replaceState(null, "", location.pathname + location.search + (tab === "map" ? "" : "#" + tab)); } catch (e) {}
    panel.querySelectorAll("[data-view]").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
    panel.classList.toggle("open", name !== "hint");
    stage.classList.toggle("panel-open", name !== "hint");
    $("hintPill").hidden = name !== "hint";
    if (name !== "design") view && view.setGhost(null);
    if (name !== "hint" && !wide()) panel.scrollTop = 0;
  }
  $("panelClose").addEventListener("click", function () { deselect(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && state.mode !== "hint" && !state.busy && !(window.RoomUI && window.RoomUI.isOpen())) deselect(); });
  /* ---------- the tabs: map, my rooms, fire, warmest, help ---------- */
  function openTab(tab) {
    if (tab !== "map") { state.id = -1; if (view) { view.select(-1); view.setGhost(null); } }
    if (tab === "map") return deselect();
    // Like the "My home" button at the top (it reloads the map): the whole country comes back into view.
    if (tab === "mine") { renderMine(); if (view) view.fit(false); }
    if (tab === "top") renderTop();
    if (tab === "fire") return renderFire();
    showView(tab);
  }
  document.querySelectorAll("#dock [data-tab]").forEach(function (b) { b.addEventListener("click", function () { openTab(b.getAttribute("data-tab")); }); });
  document.querySelectorAll("[data-tab-go]").forEach(function (b) { b.addEventListener("click", function () { openTab(b.getAttribute("data-tab-go")); }); });
  function row(id, right) {
    return '<div class="app-row" data-id="' + id + '"><button type="button" class="app-row-main" data-act="show"><b>' + esc(MC.provName(m, id, lang)) + "</b><span>" +
      esc(MC.townName(m, id, lang) || "") + "</span></button>" + right + "</div>";
  }
  function renderMine() {
    var ids = Object.keys(mine()).map(Number).filter(function (id) { return MC.isCell(m, id); });
    $("mineEmpty").hidden = ids.length > 0;
    $("mineCard").hidden = !ids.length;
    $("mineKey").innerHTML = ""; closeOut(); closeText();
    if (!ids.length) return;
    $("mineName").textContent = placeTitle(myId());
    window.RoomKey.render($("mineKey"), mine()[myId()]);
  }
  // My room: one card, four plain actions.
  function myId() { var last = A.store.get("lastHome"); return last && mine()[last] ? Number(last) : Number(Object.keys(mine())[0]); }
  $("myEnter").addEventListener("click", function () { var id = myId(); state.id = id; visit(id); });
  $("myShow").addEventListener("click", function () {
    var id = myId(); showView("hint"); state.id = id; view.select(id); setUrl(id);
    view.flyToCell(id, wide() ? 30 : PHONE_CELL); view.flare(id);
  });
  $("myWish").addEventListener("click", function () { openTab("fire"); });
  // Change the message and name of my home (update-light-text); same limits and checks as when it was created.
  function closeText() { $("myTextForm").hidden = true; $("myText").hidden = false; $("myTextErr").textContent = ""; }
  function countText() { $("myMsgCount").textContent = $("myMsg").value.length + "/60"; }
  $("myMsg").addEventListener("input", countText);
  $("myText").addEventListener("click", function () {
    var id = myId(); $("myTextErr").textContent = "";
    $("myMsg").value = ""; $("mySig").value = ""; countText();
    $("myText").hidden = true; $("myTextForm").hidden = false;
    A.api.rpc("get_cell", { p_cell_id: id }).then(function (c) {
      if (!c || $("myTextForm").hidden || myId() !== id) return;
      if (!$("myMsg").value) $("myMsg").value = c.message || "";
      if (!$("mySig").value) $("mySig").value = c.signature || "";
      countText();
    }).catch(function () {});
    $("myMsg").focus();
  });
  $("myTextCancel").addEventListener("click", closeText);
  $("myTextForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (state.textBusy) return;
    var id = myId(), code = mine()[id], text = clean($("myMsg").value), sig = clean($("mySig").value);
    if (!code) return;
    if (!text) { $("myTextErr").textContent = errText("EMPTY"); return $("myMsg").focus(); }
    if (!sig) { $("myTextErr").textContent = errText("SIGNATURE_REQUIRED"); return $("mySig").focus(); }
    state.textBusy = true; $("myTextSave").disabled = true; $("myTextErr").textContent = "";
    A.api.fn("update-light-text", { code: code, text: text, light_signature: sig }).then(function (r) {
      state.textBusy = false; $("myTextSave").disabled = false;
      // The map card and the room read the new text from here until the next get_cell.
      if (state.visit && state.visit.id === id && state.visit.raw) {
        state.visit.raw.message = r && r.shown ? text : null; state.visit.raw.signature = r && r.shown ? sig : null;
      }
      closeText(); A.toast(t(r && r.shown ? "app.my_text_saved" : "app.my_text_review"));
      refresh();
    }, function (err) {
      state.textBusy = false; $("myTextSave").disabled = false;
      var c = err && err.code; $("myTextErr").textContent = errText(c === "TEXT_REQUIRED" ? "EMPTY" : (c || "UNKNOWN"));
    });
  });
  $("myShare").addEventListener("click", function () { shareLight(myId()); });
  // Log out of a home: this device forgets it (the home stays on the map and its key still works anywhere).
  // The key is shown once more first, so it can be saved or sent before it is gone from here.
  $("myOut").addEventListener("click", function () {
    // Remember exactly which home is shown, so the one logged out is the one whose key was on screen.
    var id = myId(), code = mine()[id]; if (!code) return;
    state.outId = id; state.outCode = code;
    $("myOutKey").innerHTML = ""; window.RoomKey.render($("myOutKey"), code);
    $("myOutModal").hidden = false; document.body.style.overflow = "hidden";
    $("myOutModal").scrollTop = 0; $("myOutNo").focus();
  });
  function closeOut() {
    if ($("myOutModal").hidden) return;
    $("myOutModal").hidden = true; document.body.style.overflow = "";
    try { $("myOut").focus({ preventScroll: true }); } catch (e) {}
  }
  $("myOutNo").addEventListener("click", closeOut);
  // Like the picture pop-up: a tap on the dark backdrop or Esc closes it.
  $("myOutModal").addEventListener("click", function (e) { if (e.target === $("myOutModal")) closeOut(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("myOutModal").hidden) { e.stopPropagation(); closeOut(); } }, true);
  $("myOutYes").addEventListener("click", function () {
    var id = state.outId, x = mine(), code = state.outCode;
    // Only the home that was shown, and only if this device still has it with the same key.
    if (id == null || !code || x[id] !== code) { closeOut(); renderMine(); return; }
    delete x[id]; A.store.set("myLights", JSON.stringify(x));
    if (String(A.store.get("lastHome")) === String(id)) A.store.remove("lastHome");
    A.store.remove("room:" + id); if (code) A.store.remove("fire:" + code);
    try { if (sessionStorage.getItem("justPaid") === code) sessionStorage.removeItem("justPaid"); } catch (e) {}
    var papers = A.store.json("papers", []) || []; if (code && papers.indexOf(code) >= 0) A.store.set("papers", JSON.stringify(papers.filter(function (c) { return c !== code; })));
    // Reload so the header, the menu and every tab start from what this device still owns.
    var left = Object.keys(x).length;
    try { history.replaceState(null, "", D.urls.lights + (left ? "#mine" : "")); } catch (e) {}
    location.reload();
  });
  // Mystery Box for the 5 warmest homes: the owner sends the home's public link so friends visit and send warmth.
  $("myInvite").addEventListener("click", function () { shareLight(myId()); });
  function renderTop() {
    var warm = (state.lastMap && state.lastMap.warm) || [];
    $("topEmpty").hidden = warm.length > 0;
    // Row: rank, the owner's map icon, their name (approved only, from get_map; else the place), the place below.
    var list = warm.slice(0, 30);
    $("topList").innerHTML = list.map(function (w, i) {
      var id = w[0], name = typeof w[2] === "string" && w[2].trim() ? w[2].trim() : "", place = placeTitle(id);
      return '<div class="app-row" data-id="' + id + '"><span class="app-rank">' + (i + 1) + '</span><span class="app-ico" aria-hidden="true"></span>' +
        '<button type="button" class="app-row-main" data-act="show"><b>' + esc(name || place) + "</b>" + (name ? "<span>" + esc(place) + "</span>" : "") + "</button>" +
        '<span class="app-warm">❤ ' + A.fmt(w[1]) + '</span><button type="button" class="btn btn-ghost btn-sm" data-act="visit">' + esc(t("app.visit")) + "</button></div>";
    }).join("");
    $("topList").querySelectorAll(".app-ico").forEach(function (el, i) {
      var L = view && view.lights.get(list[i][0]);
      if (L) el.appendChild(MC.iconCanvas(MC.ICONS[L.i] || "star", MC.COLORS[L.c] || "amber", 34));
    });
  }
  ["topList"].forEach(function (lid) {
    $(lid).addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]"); if (!b) return;
      var id = Number(b.closest("[data-id]").getAttribute("data-id")), act = b.getAttribute("data-act");
      if (act === "edit") return editMine(id, null);
      if (act === "visit") { state.id = id; view.select(id); view.flyToCell(id, wide() ? 26 : PHONE_CELL); return visit(id); }
      select(id, true);
    });
  });
  $("randomRoom").addEventListener("click", function () { nextRoom(); });
  window.addEventListener("hashchange", function () { if (location.hash === "#mine") openTab("mine"); });

  /* ---------- the fire, inside the map: every place comes with one wish, no extra payment ---------- */
  var fForm = $("fireForm");
  function fireOf(code) { return A.store.json("fire:" + code, null); }
  function setFire(code, f) { A.store.set("fire:" + code, JSON.stringify(f)); }
  function placeLabel(id) { return MC.townName(m, id, lang) || MC.provName(m, id, lang); }
  function showFireDone(f) {
    $("fSavedText").textContent = f.text || "";
    $("fSavedNote").textContent = f.n ? t("app.fire_done_n", { n: A.fmt(f.n) }) : t("app.fire_wait");
    showView("fireSaved");
  }
  // Which of my places still has its wish? Server state wins over what this browser remembers.
  function renderFire() {
    var mineMap = mine(), ids = Object.keys(mineMap).map(Number).filter(function (id) { return MC.isCell(m, id); });
    $("fErr").textContent = "";
    if (!ids.length) { $("fireNeed").hidden = false; fForm.hidden = true; showView("fire"); return; }
    $("fireNeed").hidden = true;
    var open = ids.filter(function (id) { return !fireOf(mineMap[id]); });
    if (!open.length) { showFireDone(fireOf(mineMap[ids[0]])); return; }
    $("fPlace").innerHTML = open.map(function (id) { return '<option value="' + id + '">' + esc(placeLabel(id)) + "</option>"; }).join("");
    $("fPlaceWrap").hidden = open.length < 2;
    fForm.hidden = false; showView("fire");
    ids.forEach(function (id) {
      var code = mineMap[id];
      A.api.fn("order-status", null, { code: code }).then(function (o) {
        // The server is the truth: a wish saved before payment gets its final number once the place is paid.
        if (!o || !o.fire) return;
        var had = fireOf(code), f = { n: o.status === "paid" ? o.fire.burn_number : null, text: o.fire.text };
        if (!had || had.n !== f.n || had.text !== f.text) { setFire(code, f); if (state.mode === "fire" || state.mode === "fireSaved") renderFire(); }
      }).catch(function () {});
    });
  }
  $("fNote").addEventListener("input", function () { $("fCount").textContent = $("fNote").value.length + "/120"; });
  fForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (state.fbusy) return;
    var text = clean($("fNote").value), id = Number($("fPlace").value), code = mine()[id];
    if (!text) { $("fErr").textContent = errText("EMPTY"); $("fNote").focus(); return; }
    if (!code) { renderFire(); return; }
    $("fErr").textContent = ""; state.fbusy = true; $("fSubmit").disabled = true;
    A.api.fn("burn-wish", { code: code, text: text, show_on_stream: $("fShow").checked, lang: lang }).then(function (res) {
      state.fbusy = false; $("fSubmit").disabled = false;
      var f = { n: res.burn_number, text: text };
      A.api.fn("order-status", null, { code: code }).then(function (o) { if (o && o.status !== "paid") { f.n = null; setFire(code, f); if (state.mode === "fireSaved") showFireDone(f); } }).catch(function () {});
      if (res.already) { var known = fireOf(code); if (known) f = known; }
      setFire(code, f); $("fNote").value = ""; $("fCount").textContent = "0/120";
      showFireDone(f);
    }).catch(function (err) {
      state.fbusy = false; $("fSubmit").disabled = false;
      var c = (err && err.code) || "UNKNOWN"; if (c === "TEXT_REQUIRED") c = "EMPTY";
      $("fErr").textContent = errText(c);
    });
  });

  function deselect() {
    // On a phone, closing the sheet returns the map to where it was before the tap.
    var back = state.back; state.back = null;
    if (back && view && !wide()) view.flyTo(back, 700);
    state.id = -1; if (view) { view.select(-1); view.setGhost(null); }
    showView("hint"); setUrl(-1);
  }
  function setUrl(id) {
    try {
      var u = new URL(location.href);
      if (id >= 0) u.searchParams.set("cell", id); else u.searchParams.delete("cell");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (e) {}
  }
  function cellUrl(id) { return new URL(D.urls.lights + "?cell=" + id, location.href).href; }

  /* ---------- selecting a plot ---------- */
  function placeHtml(id) {
    return esc(MC.provName(m, id, lang));
  }
  function nearText(id) { var tn = MC.townName(m, id, lang); return tn ? t("lights.near", { town: tn }) : ""; }
  function select(id, fly) {
    if (!MC.isCell(m, id)) return;
    if (!wide() && state.mode === "hint") state.back = { s: view.view.s, x: view.view.x, y: view.view.y };
    state.id = id; view.select(id); setUrl(id);
    if (!wide()) {
      var r = stage.getBoundingClientRect();
      if (r.top < 40 || r.top > innerHeight * 0.3) window.scrollTo({ top: scrollY + r.top - 64, behavior: A.reduceMotion ? "auto" : "smooth" });
    }
    var lit = view.lights.get(id);
    if (lit) showLit(id, lit);
    else if (view.held.has(id)) { $("heldPlace").innerHTML = placeHtml(id); showView("held"); }
    else showDesign(id);
    // After the sheet is open, so the plot lands above it on a phone.
    if (fly || !wide()) view.flyToCell(id, wide() ? 30 : PHONE_CELL);
  }
  function showLit(id, L) {
    var req = ++state.cellReq;
    $("litIcon").innerHTML = ""; $("litIcon").appendChild(MC.iconCanvas(MC.ICONS[L.i] || "star", MC.COLORS[L.c] || "amber", L.b ? 96 : 72));
    $("litPlace").innerHTML = placeHtml(id); $("litNear").textContent = nearText(id);
    $("litMsg").textContent = ""; $("litSig").textContent = ""; $("litDate").textContent = "";
    $("litMsg").hidden = true;
    $("litEdit").hidden = !mine()[id];
    showView("lit");
    A.api.rpc("get_cell", { p_cell_id: id }).then(function (c) {
      if (req !== state.cellReq || !c) return;
      if (c.message) { $("litMsg").textContent = (lang === "en" ? "“" : "«") + c.message + (lang === "en" ? "”" : "»"); $("litMsg").hidden = false; }
      else { $("litMsg").textContent = t("lights.nolight"); $("litMsg").hidden = false; $("litMsg").classList.add("muted"); }
      if (c.signature) $("litSig").textContent = t("lights.lit_by", { name: c.signature });
      state.visit = { id: id, raw: c };
      if (c.lit_at) $("litDate").textContent = t("lights.lit_on", { date: dayMonth(c.lit_at) });
    }).catch(function () {});
  }
  $("litShare").addEventListener("click", function () { shareLight(state.id); });
  $("litCopy").addEventListener("click", function () { A.copy(cellUrl(state.id)); });
  // Step into a lit plot's room. "Next room" hops to another random lit plot.
  function visit(id, data) {
    var go = function (c) {
      c = c || {};
      var own = !!mine()[id];
      window.RoomUI.open({
        mode: "view", cellId: id, layout: c.room || (mine()[id] ? loadRoom(id) : null), title: placeTitle(id), message: c.message || "", signature: c.signature || "",
        warmth: c.warmth || 0, visits: c.visits || 0, own: own, kicker: own ? t("room.kicker_own") : null,
        // Warmth is sent from one of my homes (the one My home shows); without a home, take one first.
        warmCode: own ? null : (mine()[myId()] || null), onNeedHome: function () { deselect(); randomFree(); },
        // Gifts (0023): wrapped boxes from other homes; the owner opens them into the room.
        gifts: Array.isArray(c.gifts) ? c.gifts : [], ownCode: own ? mine()[id] : null,
        giftFrom: function (cell, sig) { var p = MC.isCell(m, cell) ? placeTitle(cell) : ""; return sig ? sig + (p ? " · " + p : "") : (p || t("room.gift_someone")); },
        canVisitHome: function (cell) { return MC.isCell(m, cell) && cell !== id; },
        onVisitHome: function (cell) { state.id = cell; if (view) view.select(cell); setUrl(cell); visit(cell); },
        onGiftOpened: function (layout) { saveRoom(id, layout); c.room = layout; if (state.visit && state.visit.id === id && state.visit.raw) state.visit.raw.room = layout; },
        nextLabel: own ? "✎ " + t("room.edit_mine") : null, onNext: own ? function () { editMine(id, c.room); } : nextRoom
      });
    };
    if (data) go(data);
    else A.api.rpc("get_cell", { p_cell_id: id }).then(go, function () { go(null); });
  }
  function nextRoom() {
    var ids = Array.from(view.lights.keys()).filter(function (x) { return x !== state.id; });
    if (!ids.length) return;
    var id = ids[Math.floor(Math.random() * ids.length)];
    state.id = id; view.select(id); setUrl(id);
    var L = view.lights.get(id); if (L) showLit(id, L);
    visit(id);
  }
  $("litVisit").addEventListener("click", function () {
    var v = state.visit && state.visit.id === state.id ? state.visit : null;
    visit(state.id, v && v.raw);
  });
  function shareLight(id) {
    var L = view.lights.get(id) || { i: 0, c: 0, b: 0 };
    var card = MC.storyCard(m, litRows, { id: id, icon: MC.ICONS[L.i] || "star", color: MC.COLORS[L.c] || "amber" }, {
      title: t("lights.story_t"), place: MC.placeName(m, id, lang), sub: MC.townName(m, id, lang) ? MC.provName(m, id, lang) : "",
      cta: t("lights.story_sub"), brand: D.brand
    });
    A.shareCanvas(card, "light-" + id + ".png", cellUrl(id));
  }

  // "Տավուշ · Դիլիջան"; just "Երևան" when the town and the province are the same.
  function placeTitle(id) { var p = MC.provName(m, id, lang), tn = MC.townName(m, id, lang); return tn && tn !== p ? p + " · " + tn : p; }

  /* ---------- the room of the plot being designed (draft kept per plot in this browser) ---------- */
  function roomKey(id) { return "room:" + id; }
  function loadRoom(id) { return A.store.json(roomKey(id), null); }
  function saveRoom(id, l) { A.store.set(roomKey(id), JSON.stringify(l)); }
  var roomImgs = {};
  function paintRoomButton(id) {
    var img = roomImgs[id], has = !!loadRoom(id);
    $("dRoomImg").hidden = !img; if (img) $("dRoomImg").src = img;
    $("dRoomT").textContent = t(has ? "room.edit_again" : "room.open_editor");
  }
  $("dRoom").addEventListener("click", function () {
    var id = state.id;
    window.RoomUI.open({ mode: "edit", cellId: id, layout: loadRoom(id), title: placeTitle(id), onDone: function (layout, img) {
      saveRoom(id, layout); if (img) roomImgs[id] = img; if (state.id === id) paintRoomButton(id);
    } });
  });

  /* ---------- designer ---------- */
  form.querySelectorAll(".lt-ic").forEach(function (s) { s.appendChild(MC.iconCanvas(s.getAttribute("data-icon"), "amber", 40)); });
  function val(name) { var r = form.querySelector('input[name="' + name + '"]:checked'); return r ? r.value : null; }
  function recolorIcons() {
    var c = val("color");
    form.querySelectorAll(".lt-ic").forEach(function (s) { s.innerHTML = ""; s.appendChild(MC.iconCanvas(s.getAttribute("data-icon"), c, 40)); });
  }
  function clean(s) { return (s || "").replace(/\s+/g, " ").trim(); }
  function sync() {
    var product = "light", p = prices[product] || 0;
    $("lMsgCount").textContent = $("lMsg").value.length + "/60";
    $("lGift").textContent = t("burn.of_which");
    $("lSubmit").textContent = D.paymentsOpen || state.demo ? t("lights.pay", { price: A.price(p) }) : t("lights.save");
    if (state.mode === "design" && view) view.setGhost({ id: state.id, icon: val("icon"), color: val("color"), big: product === "light_big" });
  }
  function showDesign(id) {
    $("dPlace").innerHTML = placeHtml(id); $("dNear").textContent = nearText(id);
    paintRoomButton(id);
    $("lErr").textContent = "";
    showView("design"); sync();
    if (wide()) setTimeout(function () { try { form.querySelector('input[name="icon"]:checked').focus({ preventScroll: true }); } catch (e) {} }, 50);
  }
  form.addEventListener("change", function (e) { if (e.target.name === "color") recolorIcons(); sync(); });
  // Demo while payments are closed (demo.js): open the rest of the form and finish without paying.
  if ($("demoBtn")) {
    if (!window.DemoMode) $("demoBtn").hidden = true;
    $("demoBtn").addEventListener("click", function () {
      state.demo = true; $("lBuy").hidden = false; $("ltSoon").hidden = true; sync();
    });
  }
  form.addEventListener("input", sync);

  function errText(code) {
    var k = "lights.errors." + code, v = t(k);
    if (v !== k) return v;
    k = "burn.errors." + code; v = t(k);
    return v === k ? t("burn.errors.UNKNOWN") : v;
  }
  function validate() {
    var msg = clean($("lMsg").value), em = clean($("lEmail").value);
    if (!msg) return ["EMPTY", $("lMsg")];
    if (msg.length > 60) return ["TEXT_TOO_LONG", $("lMsg")];
    if (!clean($("lSig").value)) return ["SIGNATURE_REQUIRED", $("lSig")];
    if (clean($("lSig").value).length > 30) return ["SIGNATURE_TOO_LONG", $("lSig")];
    if (!em) return ["EMAIL_REQUIRED", $("lEmail")];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return ["EMAIL_INVALID", $("lEmail")];
    if (!$("lConsent").checked) return ["CONSENT_REQUIRED", $("lConsent")];
    return null;
  }
  function setBusy(b) {
    state.busy = b; var btn = $("lSubmit"); btn.disabled = b;
    if (b) { btn.setAttribute("aria-busy", "true"); btn.innerHTML = '<span class="spinner" aria-hidden="true"></span><span class="sr-only">' + esc(t("common.loading")) + "</span>"; }
    else { btn.removeAttribute("aria-busy"); sync(); }
  }
  /* ---------- plots I own (order code per plot, kept in this browser) ---------- */
  function mine() { return A.store.json("myLights", {}) || {}; }
  function setMine(id, code) { var x = mine(); x[id] = code; A.store.set("myLights", JSON.stringify(x)); }
  // The editor starts from the room saved on the server (it has gifts opened on any device);
  // this device's copy only when the server has none or can't be reached.
  function editMine(id, current) {
    var code = mine()[id]; if (!code) return;
    if (state.editLoading) return; state.editLoading = true;
    A.api.rpc("get_cell", { p_cell_id: id }).then(function (c) {
      state.editLoading = false; openEditor(id, code, (c && c.room) || loadRoom(id) || current || null);
    }, function () { state.editLoading = false; openEditor(id, code, loadRoom(id) || current || null); });
  }
  function openEditor(id, code, start) {
    window.RoomUI.open({ mode: "edit", cellId: id, layout: start, title: placeTitle(id), onDone: function (layout, img) {
      saveRoom(id, layout); if (img) roomImgs[id] = img;
      if (state.visit && state.visit.id === id && state.visit.raw) state.visit.raw.room = layout;
      A.api.fn("update-room", { code: code, room: layout }).then(function () { A.toast(t("room.saved")); }, function (err) {
        A.toast(errText((err && err.code) || "UNKNOWN"));
      });
    } });
  }
  $("litEdit").addEventListener("click", function () { editMine(state.id, state.visit && state.visit.id === state.id && state.visit.raw ? state.visit.raw.room : null); });
  $("savedEnter").addEventListener("click", function () { visit(state.savedId, state.savedData); });
  $("savedFire").addEventListener("click", function () { openTab("fire"); });

  function remember(code) {
    try {
      var list = JSON.parse(localStorage.getItem("papers") || "[]");
      if (list.indexOf(code) < 0) list.unshift(code);
      localStorage.setItem("papers", JSON.stringify(list.slice(0, 20)));
    } catch (e) {}
  }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("lBuy").hidden || state.busy || !MC.isCell(m, state.id)) return;
    var bad = validate();
    if (bad) { $("lErr").textContent = errText(bad[0]); bad[1].focus(); return; }
    $("lErr").textContent = "";
    var body = {
      product: "light", cell_id: state.id, text: clean($("lMsg").value),
      light_icon: val("icon"), light_color: val("color"), light_signature: clean($("lSig").value),
      email: clean($("lEmail").value), lang: lang, consent: true, room: loadRoom(state.id)
    };
    if (state.demo) body.demo = true;
    var id = state.id;
    setBusy(true);
    A.api.fn("create-order", body).then(function (res) {
      remember(res.code); state.savedId = id;
      state.savedData = { room: body.room, message: body.text, signature: body.light_signature };
      var pay = res.payment || { mode: "disabled" };
      if (pay.mode === "demo") {
        // As after the bank: the order page confirms the payment, then the room is yours (on this device only).
        setMine(id, res.code);
        try { sessionStorage.setItem("justPaid", res.code); } catch (e) {}
        location.href = D.urls.paper + "?c=" + encodeURIComponent(res.code) + "&result=success";
      } else if ((pay.mode === "redirect" || pay.mode === "mock") && A.safePaymentUrl(pay.url)) {
        try { sessionStorage.setItem("justPaid", res.code); } catch (e) {}
        location.href = pay.url;
      } else if (pay.mode === "form" && A.safePaymentUrl(pay.action)) {
        try { sessionStorage.setItem("justPaid", res.code); } catch (e) {}
        A.postForm(pay.action, pay.fields);
      } else if (pay.mode === "redirect" || pay.mode === "mock" || pay.mode === "form") {
        setBusy(false); $("lErr").textContent = errText("UNKNOWN");
      } else {
        // No bank step (payments disabled): the place is saved right here.
        setMine(id, res.code); A.showMyRoom(); window.RoomKey.render($("savedKey"), res.code);
        setBusy(false);
        $("savedText").innerHTML = t("lights.saved_d", { email: esc(body.email || "") });
        view.flare(id);
        showView("saved"); refresh();
      }
    }).catch(function (err) {
      setBusy(false);
      var code = (err && err.code) || "UNKNOWN";
      if (code === "TEXT_REQUIRED") code = "EMPTY";
      if (code === "INVALID_PRODUCT") code = "PRODUCT_UNAVAILABLE";
      if (code === "PAYMENT_MISCONFIGURED") code = "PAYMENT_UNAVAILABLE";
      $("lErr").textContent = errText(code);
      if (code === "CELL_TAKEN") refresh();
    });
  });
  window.addEventListener("pageshow", function (e) { if (e.persisted && state.busy) setBusy(false); });

  /* ---------- random free plot: anywhere when zoomed out, near the view when zoomed in ---------- */
  function randomFree() {
    if (!m || !view) return;
    var c = view.toWorld(view.W / 2 - (wide() && state.mode !== "hint" ? 200 : 0), view.H / 2), free = [];
    m.ids.forEach(function (id) {
      if (view.lights.has(id) || view.held.has(id)) return;
      var p = MC.cellCenter(m, id); free.push([id, Math.hypot(p[0] - c[0], p[1] - c[1])]);
    });
    if (!free.length) return;
    // Zoomed out (the whole country on screen): any free place in Armenia. Zoomed in: one of the
    // 40 closest to where you are looking, so it stays in the area you chose.
    var zoomedOut = view.view.s <= view.fitS * 1.3;
    if (!zoomedOut) free.sort(function (a, b) { return a[1] - b[1]; });
    var pick = free[Math.floor(Math.random() * (zoomedOut ? free.length : Math.min(40, free.length)))][0];
    select(pick, true);
  }
  $("randomBtn").addEventListener("click", randomFree);
  panel.querySelectorAll("[data-random]").forEach(function (b) { b.addEventListener("click", randomFree); });

  /* ---------- live data ---------- */
  var tickQ = [], tickOn = false;
  function tick() {
    if (tickOn || !tickQ.length) return;
    tickOn = true;
    var el = $("ticker"); el.textContent = "✦ " + t("lights.ticker", { place: tickQ.shift() }); el.classList.add("on");
    setTimeout(function () { el.classList.remove("on"); setTimeout(function () { tickOn = false; tick(); }, 500); }, 3800);
  }
  function paintProgress() {
    var n = view.lights.size, total = m.total;
    $("ltCount").innerHTML = t("lights.progress", { n: A.fmt(n), total: A.fmt(total) });
    $("ltBar").style.width = Math.max(n ? 0.6 : 0, n / total * 100) + "%";
  }
  function refresh() {
    return A.api.rpc("get_map").then(function (r) {
      state.lastMap = r || {};
      var u = MC.unpack(r); litRows = u.lit; heldRows = u.held;
      var fresh = view.setLights(litRows, heldRows);
      fresh.slice(0, 5).forEach(function (id) { tickQ.push(MC.placeName(m, id, lang)); }); tick();
      paintProgress();
      // An open card may have changed state (the plot just got taken).
      if (state.id >= 0 && state.mode === "design" && (view.lights.has(state.id) || view.held.has(state.id)) && !state.busy) select(state.id, false);
    }).catch(function (err) {
      if (err && err.code === "NETWORK" && !view.loadedOnce) A.toast(t("lights.map_err"));
      if (!view.loadedOnce) { view.setLights([], []); paintProgress(); }
    });
  }
  var pollT = null;
  function poll() { clearTimeout(pollT); pollT = setTimeout(function () { if (!document.hidden) refresh().then(poll, poll); else poll(); }, 15000); }

  /* ---------- boot ---------- */
  MC.loadMap(stage.getAttribute("data-map")).then(function (map) {
    m = map;
    view = new MC.MapView($("map"), m, {
      interactive: true, lang: lang, pad: 18,
      offsetX: function () { return wide() && !panel.classList.contains("away") ? 400 : 0; },
      // On phones the bottom sheet covers the lower part: keep the chosen plot in the upper quarter.
      offsetY: function (H) { return wide() || state.mode === "hint" ? 0 : H * 0.27; },
      onTap: function (id) { if (id < 0) { if (state.mode !== "design") deselect(); return; } select(id, false); }
    });
    var sel = $("townPick");
    m.towns.map(function (tw, i) { return [tw[lang], i]; }).sort(function (a, b) { return a[0].localeCompare(b[0], lang); })
      .forEach(function (x) { var o = document.createElement("option"); o.value = x[1]; o.textContent = x[0]; sel.appendChild(o); });
    sel.addEventListener("change", function () {
      if (sel.value === "") return;
      var tw = m.towns[+sel.value];
      // Close any open sheet (without flying back) so the town isn't hidden under it,
      // and reset the picker so the same town can be chosen again.
      state.back = null; if (state.mode !== "hint") deselect();
      sel.value = ""; sel.blur();
      view.flyTo(view.target(tw.x, tw.y, 12), 1100);
    });
    $("zIn").addEventListener("click", function () { view.zoomAt(1.6, view.W / 2, view.H / 2); });
    $("zOut").addEventListener("click", function () { view.zoomAt(1 / 1.6, view.W / 2, view.H / 2); });
    $("zFit").addEventListener("click", function () { view.fit(false); });
    var startTab = (location.hash || "").slice(1);
    // On a wide screen an owner opens on their room; everyone else on the introduction.
    if (wide() && Object.keys(mine()).length && !startTab) { renderMine(); showView("mine"); } else showView("hint");
    refresh().then(function () {
      if (["mine", "fire", "top", "help"].indexOf(startTab) >= 0 && !new URLSearchParams(location.search).get("cell")) openTab(startTab);
      var qs = new URLSearchParams(location.search), want = parseInt(qs.get("cell"), 10), editCode = qs.get("edit"), enter = qs.get("enter");
      // Coming from my personal page with "Edit my room": remember the plot as mine and drop the code from the address bar.
      if (MC.isCell(m, want) && editCode && /^[a-z0-9]{8,40}$/i.test(editCode)) {
        setMine(want, editCode);
        try { qs.delete("edit"); history.replaceState(null, "", location.pathname + "?" + qs.toString()); } catch (e) {}
      }
      if (MC.isCell(m, want)) setTimeout(function () {
        select(want, true);
        if (enter && mine()[want]) visit(want);
        if (editCode && mine()[want]) A.api.rpc("get_cell", { p_cell_id: want }).then(function (c) { editMine(want, c && c.room); }, function () { editMine(want, null); });
      }, 500);
      poll();
    });
  }).catch(function () { A.toast(t("lights.map_err")); });
})();
