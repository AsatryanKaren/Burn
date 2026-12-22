/* The room overlay: decorate your plot's room, or step into someone else's.
   RoomUI.open({ mode: "edit"|"view", layout, cellId, title, kicker, message, signature, warmth, visits, own, nextLabel, onDone(layout, imageUrl), onNext(),
                 gifts: [[id, item, senderCell, senderSignature], ...], warmCode (my home key, as a guest), ownCode (this home's key, as its owner),
                 giftFrom(senderCell, senderSignature) -> "who it is from", onGiftOpened(layout) })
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
    var people = window.Room.PEOPLE; // the people come first: they live in the home and walk around
    $("rmItems").innerHTML = people.concat(window.Room.ORDER).map(function (k) {
      return '<button type="button" class="rm-item' + (people.indexOf(k) >= 0 ? " is-person" : "") + '" data-add="' + k + '">' +
        (thumbs[k] ? '<img src="' + thumbs[k] + '" alt="">' : "") + "<span>" + esc(t("room.items." + k)) + "</span></button>";
    }).join("");
    $("rmItems").addEventListener("click", function (e) {
      var b = e.target.closest("[data-add]"); if (!b || !room) return;
      var type = b.getAttribute("data-add"), R = window.Room;
      if (!room.add(type)) {
        var many = R.PEOPLE.indexOf(type) >= 0 && room.getLayout().items.filter(function (it) { return R.PEOPLE.indexOf(it[0]) >= 0; }).length >= R.MAX_PEOPLE;
        A.toast(many ? t("room.people_full", { n: R.MAX_PEOPLE }) : t("room.full"));
      }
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
    if (!audio.src || chosen !== (song(l.music) ? l.music : null)) { chosen = song(l.music) ? l.music : null; paintVinyl(); }
    $("rmCount").textContent = l.items.length + "/40";
  }
  function onSelect(type) {
    $("rmSel").hidden = !type;
    if (type) $("rmSelName").textContent = t("room.items." + type);
  }

  /* ---------- music: a song for the home, from our own files ---------- */
  // Holiday music by Kevin MacLeod (incompetech.com), CC BY 4.0: free for any site with a credit,
  // which is on the Terms page (content/legal/terms.*.md, "Music").
  // Files live in /assets/music/<id>.m4a and load only when a song plays. The server accepts only
  // these ids (validation.ts ROOM_MUSIC).
  var SONGS = [
    ["jingle-bells", "Jingle Bells"], ["jingle-bells-upbeat", "Jingle Bells (upbeat)"], ["jingle-bells-calm", "Jingle Bells (calm)"],
    ["we-wish-you", "We Wish You a Merry Christmas"], ["deck-the-halls", "Deck the Halls"], ["christmas-tree", "Oh, Christmas Tree"],
    ["up-on-a-housetop", "Up on a Housetop"], ["sugar-plum", "Dance of the Sugar Plum Fairies"], ["silent-night", "Silent Night"],
    ["midnight-clear", "It Came Upon a Midnight Clear"], ["adeste-waltz", "Adeste Fideles Waltz"], ["christmas-rap", "Christmas Rap"],
    ["holiday-weasel", "Holiday Weasel"], ["nouvelle-noel", "Nouvelle Noel"], ["winter-chimes", "Winter Chimes"],
    ["winter-reflections", "Winter Reflections"], ["frost-waltz", "Frost Waltz"], ["snow-queen", "The Snow Queen"]
  ];
  function song(id) { for (var i = 0; i < SONGS.length; i++) if (SONGS[i][0] === id) return SONGS[i]; return null; }
  var audio = new Audio(); audio.loop = true; audio.preload = "none"; audio.volume = 0.6;
  var chosen = null; // the song shown on the record (the editor’s choice, or the home’s song)
  // The record: in the editor it shows the choice (or "choose music") and opens the list;
  // for visitors it shows the home's song (every home has one), and a tap pauses or resumes it.
  function editing() { return !!(cur && cur.mode === "edit"); }
  function paintVinyl() {
    var s = song(chosen), on = !!s && !audio.paused;
    $("rmVinyl").hidden = !(editing() || s);
    ov.classList.toggle("has-vinyl", !$("rmVinyl").hidden);
    $("rmVinyl").classList.toggle("is-on", on);
    $("rmVinyl").classList.toggle("is-empty", !s);
    $("rmVinylT").textContent = s ? "🎵 " + s[1] : "🎵 " + t("room.music_pick");
    $("rmDisc").setAttribute("aria-label", editing() ? t("room.music") : t(on ? "room.music_pause" : "room.music_play"));
  }
  audio.addEventListener("play", paintVinyl); audio.addEventListener("pause", paintVinyl);
  function playSong(id) {
    stopSong(); chosen = song(id) ? id : null; paintVinyl(); if (!chosen) return;
    audio.src = "/assets/music/" + chosen + ".m4a"; audio.muted = muted;
    // A phone may refuse to start sound on its own: then a tap on the record starts it.
    var p = audio.play(); if (p && p.catch) p.catch(function () { paintVinyl(); });
  }
  function stopSong() { audio.pause(); audio.removeAttribute("src"); try { audio.load(); } catch (e) {} chosen = null; closeSongs(); paintVinyl(); }
  function muteSong(m) { audio.muted = m; }
  function openSongs() {
    var list = [["", t("room.music_none")]].concat(SONGS.map(function (s) { return [s[0], s[1]]; }));
    $("rmSongs").innerHTML = list.map(function (s) {
      var sel = (s[0] || null) === chosen;
      return '<button type="button" role="option" aria-selected="' + sel + '" data-song="' + esc(s[0]) + '">' + (s[0] ? "♪ " : "") + esc(s[1]) + "</button>";
    }).join("");
    $("rmSongs").hidden = false; $("rmDisc").setAttribute("aria-expanded", "true");
  }
  function closeSongs() { $("rmSongs").hidden = true; $("rmDisc").setAttribute("aria-expanded", "false"); }
  // The whole player is one button (record and song name); only the song list keeps its own clicks.
  $("rmVinyl").addEventListener("click", function (e) {
    if (e.target.closest("#rmSongs")) return;
    if (editing()) { if ($("rmSongs").hidden) openSongs(); else closeSongs(); return; }
    if (!chosen) return;
    if (audio.paused) { var p = audio.play(); if (p && p.catch) p.catch(function () {}); } else audio.pause();
  });
  $("rmSongs").addEventListener("click", function (e) {
    var b = e.target.closest("[data-song]"); if (!b || !room) return;
    var id = b.getAttribute("data-song");
    room.setStyle("music", id); closeSongs();
    if (id) playSong(id); else stopSong(); // a preview of the choice
  });
  document.addEventListener("click", function (e) { if (!$("rmSongs").hidden && !e.target.closest("#rmVinyl")) closeSongs(); });

  /* ---------- visiting: warmth, visits, next room ---------- */
  // Warmth comes from a home: remembered per sender home and room (o.warmCode is the visitor's own home key).
  function warmedKey(id, code) { return "warmed:" + id + ":" + (code || ""); }
  function hasWarmed(o) { return !!o.warmCode && A.store.get(warmedKey(o.cellId, o.warmCode)) === "1"; }
  function paintVisit(o) {
    $("rmWarmN").textContent = o.warmth ? A.fmt(o.warmth) : "";
    var done = hasWarmed(o);
    $("rmWarm").classList.toggle("is-on", done);
    $("rmWarmT").textContent = t(done ? "room.warmed" : "room.warm");
    // Under every room (the owner's too): how much warmth it has, and how many guests.
    $("rmVisits").textContent = [o.warmth ? t("room.warmth_n", { n: A.fmt(o.warmth) }) : "", o.visits ? t("room.visits", { n: A.fmt(o.visits) }) : ""]
      .filter(Boolean).join(" · ");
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
  /* ---------- gifts between homes ---------- */
  // A guest (with a home) leaves one wrapped gift per home; the owner taps a box and opens it.
  function giftedKey(id, code) { return "gifted:" + id + ":" + (code || ""); }
  // After leaving a gift (one per home) the button goes away; the box in the room shows it.
  function hasGifted(o) { return !!o.warmCode && A.store.get(giftedKey(o.cellId, o.warmCode)) === "1"; }
  function paintGift(o) { $("rmGift").hidden = !!o.own || hasGifted(o); }
  function waitingIds(o) { return (o.gifts || []).map(function (g) { return g[0]; }); }
  function giftOf(o, id) { return (o.gifts || []).filter(function (g) { return g[0] === id; })[0] || null; }
  function errToast(err) {
    var c = (err && err.code) || "UNKNOWN", k = "room.gift_errors." + c, v = t(k);
    if (v === k) { k = "burn.errors." + c; v = t(k); }
    A.toast(v !== k ? v : t("burn.errors.UNKNOWN"));
  }
  // While a gift panel is open it takes the place of the message and the buttons, so the room stays in view.
  function hidePanels() { $("rmGiftPick").hidden = true; $("rmGiftCard").hidden = true; $("rmNeed").hidden = true; $("rmVisit").classList.remove("has-panel"); }
  function showPanel(id) { hidePanels(); $(id).hidden = false; $("rmVisit").classList.add("has-panel"); }
  var giftsBuilt = false;
  function buildGiftItems() {
    if (giftsBuilt || !window.Room) return; giftsBuilt = true;
    var thumbs = window.Room.thumbnails(84);
    $("rmGiftItems").innerHTML = window.Room.GIFT_ORDER.map(function (k) {
      return '<button type="button" class="rm-item" data-gift="' + k + '">' +
        (thumbs[k] ? '<img src="' + thumbs[k] + '" alt="">' : "") + "<span>" + esc(t("room.items." + k)) + "</span></button>";
    }).join("");
  }
  $("rmGift").addEventListener("click", function () {
    var o = cur; if (!o || o.mode !== "view" || o.own || !room) return;
    if (!o.warmCode) { hidePanels(); $("rmNeed").hidden = false; return; }
    if (hasGifted(o)) { A.toast(t("room.gift_already")); return; }
    buildGiftItems(); showPanel("rmGiftPick");
  });
  $("rmGiftCancel").addEventListener("click", hidePanels);
  $("rmGiftItems").addEventListener("click", function (e) {
    var b = e.target.closest("[data-gift]"), o = cur; if (!b || !o || !room) return;
    var item = b.getAttribute("data-gift"), key = giftedKey(o.cellId, o.warmCode);
    hidePanels(); A.store.set(key, "1"); paintGift(o);
    A.api.fn("room-gift", { action: "give", cell_id: o.cellId, item: item, code: o.warmCode }).then(function (r) {
      if (!r || !r.id) throw { code: "UNKNOWN" };
      if (r.already) { A.toast(t("room.gift_already")); return; } // given before (another device): the button stays hidden
      o.gifts = (o.gifts || []).concat([[r.id, item, null, null]]);
      if (cur === o && room) { room.setBoxes(waitingIds(o)); room.celebrateBox(r.id); }
      A.toast(t("room.gift_left"));
    }).catch(function (err) { A.store.set(key, ""); if (cur === o) paintGift(o); errToast(err); });
  });
  var cardGift = null;
  function onBox(id) {
    var o = cur, g = o && giftOf(o, id); if (!g) return;
    cardGift = id;
    var from = o.giftFrom ? o.giftFrom(g[2], g[3]) : "";
    $("rmGiftCardT").textContent = from ? t("room.gift_from", { name: from }) : t("room.gift_wrapped");
    $("rmGiftCardD").textContent = o.own ? t("room.gift_open_d") : t("room.gift_owner_only");
    $("rmGiftOpen").hidden = !(o.own && o.ownCode);
    // The giver's home is one tap away (lights.js decides whether that place can be visited).
    $("rmGiftHome").hidden = !(o.onVisitHome && o.canVisitHome && o.canVisitHome(g[2]));
    $("rmGiftCardX").textContent = t(o.own ? "room.gift_later" : "room.gift_ok"); // a guest can't open it: just close
    showPanel("rmGiftCard");
  }
  $("rmGiftCardX").addEventListener("click", hidePanels);
  $("rmGiftHome").addEventListener("click", function () {
    var o = cur, g = o && giftOf(o, cardGift); if (!g || !o.onVisitHome) return;
    hidePanels(); o.onVisitHome(g[2]);
  });
  $("rmGiftOpen").addEventListener("click", function () {
    var o = cur, id = cardGift, g = o && giftOf(o, id); if (!g || !room || !o.ownCode) return;
    hidePanels();
    var res = room.openBox(id, g[1], function (layout) {
      o.gifts = o.gifts.filter(function (x) { return x[0] !== id; });
      A.api.fn("room-gift", { action: "open", gift_id: id, room: layout, code: o.ownCode }).then(function () {
        o.layout = layout; if (o.onGiftOpened) o.onGiftOpened(layout);
        A.toast(t("room.gift_opened", { item: t("room.items." + g[1]) }));
      }).catch(function (err) {
        // Not saved: the gift waits wrapped again next time.
        o.gifts = o.gifts.concat([g]); errToast(err);
      });
    });
    if (res === "full") A.toast(t("room.gift_room_full"));
    else if (res === "nospace") A.toast(t("room.gift_no_space"));
  });

  $("rmNext").addEventListener("click", function () { if (cur && cur.onNext) cur.onNext(); });
  $("rmNeedGo").addEventListener("click", function () { var o = cur; close(); if (o && o.onNeedHome) o.onNeedHome(); });

  /* ---------- open / close ---------- */
  function paintMute() { $("rmMute").textContent = muted ? "🔇" : "🔊"; $("rmMute").setAttribute("aria-pressed", String(muted)); }
  $("rmMute").addEventListener("click", function () {
    muted = !muted; A.store.set("roomMuted", muted ? "1" : "0");
    if (room) room.mute(muted); muteSong(muted); paintMute();
  });

  function open(o) {
    var wasOpen = !ov.hidden;
    stopSong();
    cur = o; if (!wasOpen) lastFocus = document.activeElement;
    var edit = o.mode === "edit";
    ov.hidden = false; ov.classList.toggle("is-edit", edit); ov.classList.toggle("is-view", !edit);
    document.body.style.overflow = "hidden";
    $("rmKicker").textContent = o.kicker || t(edit ? "room.kicker_edit" : "room.kicker_visit");
    $("rmTitle").textContent = o.title || "";
    $("rmDone").hidden = !edit; $("rmDock").hidden = !edit; $("rmSel").hidden = true;
    $("rmVisit").hidden = edit; $("rmNext").hidden = !o.onNext;
    $("rmWarm").hidden = !!o.own; $("rmGift").hidden = edit || !!o.own; hidePanels();
    $("rmNext").textContent = o.nextLabel || t("room.next") + " →";
    var hasMsg = !edit && (o.message || o.signature);
    $("rmMsg").hidden = !hasMsg;
    if (hasMsg) { $("rmMsgText").textContent = o.message || ""; $("rmMsgSig").textContent = o.signature ? t("lights.lit_by", { name: o.signature }) : ""; }
    if (!edit) {
      paintVisit(o); paintGift(o);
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
        onInteract: function () { $("rmTap").classList.add("gone"); }, onBox: onBox
      });
      if (!room) { close(); A.toast(t("lights.map_err")); return; }
      if (!edit && o.gifts && o.gifts.length) {
        room.setBoxes(waitingIds(o));
        if (o.own) A.toast(t(o.gifts.length === 1 ? "room.gift_have_1" : "room.gift_have", { n: o.gifts.length }));
      }
      room.mute(muted);
      if (edit) { buildDock(); syncStyles(); }
      // In the editor a song plays only when one is picked. Every home has music for its guests: the owner's song, or else one that belongs to this
      // home (the same song every visit, different homes sound different).
      if (!edit) playSong(o.layout && song(o.layout.music) ? o.layout.music : SONGS[Math.abs(o.cellId | 0) % SONGS.length][0]);
      else { chosen = o.layout && song(o.layout.music) ? o.layout.music : null; paintVinyl(); }
      ov.style.setProperty("--dock-h", (edit ? $("rmDock").offsetHeight : 0) + "px");
      if (!wasOpen) (edit ? $("rmDone") : $("rmClose")).focus();
    }).catch(function () { close(); A.toast(t("burn.errors.NETWORK")); });
  }
  function close(save) {
    var o = cur; cur = null; stopSong();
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
