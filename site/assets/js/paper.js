/* Personal paper page: status, the burn on return from the bank, number, story card, share.
   Also the payment result pages (/payment/success|failed|pending/?c=CODE), where the bank
   return lands. Their address is only a hint: the status always comes from the server, and
   the address follows it (a pending page turns into success or failed by itself).
   The order code in the URL is private (it opens this page). Shared links never contain it,
   except for "For a friend" papers, whose page is meant for the friend. */
(function () {
  "use strict";
  var A = window.APP, D = A.D, t = A.t, esc = A.esc;
  var view = document.getElementById("view");
  // The fire behind the result is decoration: three.js and the scene load only once the result
  // is on screen, so the buyer sees "paid" first and the ~200 KB and 3D setup come after.
  var scene = null, sceneReady = null, sceneAsked = false, flareWhenReady = false;
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script"); s.src = src; s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
    });
  }
  function whenScene() {
    if (!sceneReady) {
      var gl = document.getElementById("gl");
      sceneReady = !gl || !gl.getAttribute("data-scene") ? Promise.resolve(null)
        : (window.THREE ? Promise.resolve() : loadScript(gl.getAttribute("data-three")))
          .then(function () { return window.FireScene ? null : loadScript(gl.getAttribute("data-scene")); })
          .then(function () {
            scene = A.mountScene({ layout: "hero" });
            if (scene && flareWhenReady) scene.flare(0.8);
            return scene;
          })
          .catch(function () { return null; });
    }
    return sceneReady;
  }
  function sceneSoon() {
    if (sceneAsked) return;
    sceneAsked = true;
    if (window.requestIdleCallback) window.requestIdleCallback(whenScene, { timeout: 1500 }); else setTimeout(whenScene, 300);
  }

  function codeFromUrl() {
    var q = new URLSearchParams(location.search).get("c");
    if (q && /^[a-z0-9]{8,40}$/i.test(q)) return q;
    var m = location.pathname.match(/\/p\/([a-z0-9]{8,40})\/?$/i);
    return m ? m[1] : null;
  }
  // Payment pages with a fixed return address (Idram) come back without the code: use the one saved before leaving.
  function savedCode() {
    try { return sessionStorage.getItem("justPaid") || (JSON.parse(localStorage.getItem("papers") || "[]")[0] || null); } catch (e) { return null; }
  }
  var code = codeFromUrl() || savedCode();
  var PAY_PAGES = { pay_success: "success", pay_failed: "failed", pay_pending: "pending" };
  var payPage = PAY_PAGES[D.page] || null;  // which result page this is, or null on /p/
  // What the bank return says (old /p/?result= links too); the server status decides.
  var result = payPage || new URLSearchParams(location.search).get("result");
  var privateUrl = location.origin + D.urls.paper + "?c=" + encodeURIComponent(code || "");
  function publicUrl(n) { return location.origin + D.urls.fire + (n ? "?n=" + n : ""); }
  var pollTimer = null, polls = 0, errors = 0, lastStatus = null;

  // Switching language keeps the order code.
  if (code) document.querySelectorAll("[data-lang-link]").forEach(function (a) {
    a.setAttribute("href", a.getAttribute("href").split("?")[0] + "?c=" + encodeURIComponent(code));
  });

  /* ---------- payment result pages ---------- */
  var PAY_TITLE = { success: "payment.ok_t", failed: "paper.failed_t", pending: "paper.pending_t" };
  // Keeps the address, the tab title and the language links in step with the real status.
  function syncPayPage(status) {
    if (!payPage) return;
    var want = status === "paid" ? "success" : status === "failed" || status === "cancelled" ? "failed" : status === "pending" ? "pending" : null;
    if (!want || want === payPage) return;
    try { history.replaceState(null, "", D.urls["pay_" + want] + "?c=" + encodeURIComponent(code)); } catch (e) {}
    document.querySelectorAll("[data-lang-link]").forEach(function (a) {
      a.setAttribute("href", a.getAttribute("href").replace("/payment/" + payPage + "/", "/payment/" + want + "/"));
    });
    document.title = t(PAY_TITLE[want]) + " · " + D.brand;
    payPage = result = want;
  }
  var ICON_OK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var ICON_FAIL = '<svg viewBox="0 0 24 24"><path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/></svg>';
  // The status card at the top of a result: "ok", "fail" or "wait".
  function statusHead(kind, o) {
    var title = kind === "ok" ? t("payment.ok_t") : kind === "fail" ? t("paper.failed_t") : t("paper.pending_t");
    var line = kind === "ok" ? (o && o.amount_amd ? t("payment.ok_d", { amount: A.price(o.amount_amd) }) : "")
      : kind === "fail" ? t("paper.failed_d") : t("paper.pending_d");
    return '<div class="pay-state pay-state-' + kind + '">' +
      '<span class="pay-state-icon" aria-hidden="true">' + (kind === "ok" ? ICON_OK : kind === "fail" ? ICON_FAIL : '<span class="spinner"></span>') + "</span>" +
      '<div><p class="pay-state-t">' + esc(title) + "</p>" + (line ? '<p class="pay-state-d">' + esc(line) + "</p>" : "") + "</div></div>";
  }
  function helpLink() {
    return '<p class="pay-help"><a class="link-arrow" href="' + esc(D.urls.contact) + '">' + esc(t("payment.help")) + " →</a></p>";
  }

  function msg(key, fallbackKey) {
    var v = A.t(key);
    return v === key ? A.t(fallbackKey) : v;
  }
  function render(html, cls) {
    view.className = "result" + (cls ? " " + cls : "");
    view.innerHTML = html;
    if (window.gsap && !A.reduceMotion) window.gsap.fromTo(view.children, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.1, ease: "power2.out" });
  }
  function simple(titleKey, bodyKey, actions) {
    render('<h1 class="result-title" style="font-size:clamp(2.2rem,9vw,4rem)">' + esc(t(titleKey)) + "</h1>" +
      '<p class="lead">' + esc(t(bodyKey)) + "</p>" + (actions || ""));
  }
  function paperCard(text) {
    return text ? '<div class="paper" style="max-width:420px;transform:rotate(-1deg)"><span class="paper-year">' + D.year + '</span><div class="paper-text" style="font-size:20px">' + esc(text) + "</div></div>" : "";
  }
  function spinnerRow() { return '<div class="row"><span class="spinner" style="border-color:rgba(255,255,255,.2);border-top-color:#ffc46b"></span></div>'; }

  function payButton(o) {
    if (!D.paymentsOpen) return "";
    return '<div class="row"><button type="button" class="btn btn-fire" id="payNow">' + esc(t("burn.pay", { price: A.price(o.amount_amd) })) + "</button></div>";
  }
  function bindPay() {
    var b = document.getElementById("payNow");
    if (!b) return;
    b.addEventListener("click", function () {
      b.disabled = true; b.setAttribute("aria-busy", "true");
      A.api.fn("start-payment", { code: code, lang: D.lang }).then(function (res) {
        var pay = res.payment || {};
        try { sessionStorage.setItem("justPaid", code); } catch (e) {}
        if ((pay.mode === "redirect" || pay.mode === "mock") && A.safePaymentUrl(pay.url)) location.href = pay.url;
        else if (pay.mode === "form" && A.safePaymentUrl(pay.action)) A.postForm(pay.action, pay.fields);
        else { b.disabled = false; b.removeAttribute("aria-busy"); A.toast(t("burn.soon_t")); }
      }).catch(function (err) {
        b.disabled = false; b.removeAttribute("aria-busy");
        if (err && err.code === "ALREADY_PAID") { load(); return; }
        A.toast(msg("burn.errors." + ((err && err.code) || "UNKNOWN"), "burn.errors.UNKNOWN"));
      });
    });
  }

  function showBurned(o) {
    var lines = [];
    if (o.recipient_name) lines.push(esc(t("paper.gift_for", { name: o.recipient_name })));
    if (o.has_wish || o.wish_text) lines.push(esc(t("paper.wish_kept")));
    if (o.gift_share_amd) lines.push(esc(t("paper.gift_share", { amount: A.price(o.gift_share_amd) })));
    var isGift = !!o.recipient_name;
    render(
      (payPage === "success" ? statusHead("ok", o) : "") +
      '<h1 class="result-title">' + esc(t("paper.burned_t")) + "</h1>" +
      '<p class="result-line">' + t("paper.burned_line", { n: "<span class=\"nw\">" + A.fmt(o.burn_number) + "</span>" }) + "</p>" +
      paperCard(o.text) +
      (lines.length ? '<div class="meta">' + lines.map(function (l) { return "<p>" + l + "</p>"; }).join("") + "</div>" : "") +
      '<div class="row">' +
      '<button type="button" class="btn btn-paper" id="shareBtn">' + esc(t("paper.share")) + "</button>" +
      '<button type="button" class="btn btn-ghost" id="copyBtn">' + esc(t("paper.copy_link")) + "</button>" +
      '<button type="button" class="btn btn-ghost" id="replayBtn">' + esc(t("paper.replay")) + "</button>" +
      "</div>"
    );
    // Story and copied links point to the public home page with the number, never to this private page
    // (except "For a friend", where the link is meant for the friend).
    var shareUrl = isGift ? privateUrl : publicUrl(o.burn_number);
    document.getElementById("shareBtn").addEventListener("click", function () {
      whenScene().then(function (s) { if (s) A.shareStory(s, o.burn_number, shareUrl); });
    });
    document.getElementById("copyBtn").addEventListener("click", function () { A.copy(shareUrl); });
    document.getElementById("replayBtn").addEventListener("click", function () { playBurn(o); });
  }

  function playBurn(o) {
    view.style.visibility = "hidden";
    whenScene().then(function (s) {
      if (!s) { view.style.visibility = ""; showBurned(o); return; }
      s.burnPaper({
        text: o.text || "",
        onCatch: function () { if (window.FireScene) window.FireScene.Sound.whoosh(); }
      }).then(function () { view.style.visibility = ""; showBurned(o); });
    });
  }


  /* ---------- light orders (the map) ---------- */
  var MC = window.MapCore;
  function isLight(o) { return o && /^light/.test(o.product || ""); }
  function lightView(o, paid, fromBank) {
    var mapUrl = view.getAttribute("data-map");
    return MC.loadMap(mapUrl).then(function (m) {
      var id = o.cell_id, icon = o.light_icon || "star", color = o.light_color || "amber";
      // Opening the private link is what makes this device remember the room.
      var mine = A.store.json("myLights", {}) || {};
      if (MC.isCell(m, id) && mine[id] !== code) { mine[id] = code; A.store.set("myLights", JSON.stringify(mine)); A.showMyRoom(); }
      if (MC.isCell(m, id)) A.store.set("lastHome", String(id)); // My home opens on the home whose key was opened last
      // One place for everything: the room key goes straight to My room. Only a return from the bank stays here to confirm.
      if (paid && !fromBank && MC.isCell(m, id)) { location.replace(D.urls.lights + "#mine"); return; }
      var place = MC.isCell(m, id) ? MC.provName(m, id, D.lang) : "";
      var town = MC.isCell(m, id) ? MC.townName(m, id, D.lang) : null;
      var mapLink = D.urls.lights + "?cell=" + encodeURIComponent(id);
      // Wide screens: the result on the left, the home key on the right (above the fire).
      render('<div class="lv-main">' +
        (paid && fromBank ? statusHead("ok", o) : "") +
        '<h1 class="result-title" style="font-size:clamp(2.2rem,9vw,4rem)">' + esc(paid ? t("lights.paper_t") : t("paper.awaiting_t")) + "</h1>" +
        '<p class="result-line">' + esc(paid ? t("lights.paper_line") : t("paper.awaiting_d")) + "</p>" +
        '<div class="card" style="display:flex;gap:16px;align-items:center;max-width:460px"><span id="lIc"></span><div>' +
        '<p style="margin:0;font-family:var(--serif);font-weight:600;font-size:1.2rem">' + esc(place) + "</p>" +
        (town ? '<p class="muted" style="margin:2px 0 0;font-size:14px">' + esc(t("lights.near", { town: town })) + "</p>" : "") +
        (o.text ? '<p style="margin:8px 0 0;font-family:var(--serif)">' + (D.lang === "en" ? "“" : "«") + esc(o.text) + (D.lang === "en" ? "”" : "»") + "</p>" : "") +
        (o.light_signature ? '<p style="margin:4px 0 0;color:var(--flame);font-size:14px">' + esc(t("lights.lit_by", { name: o.light_signature })) + "</p>" : "") +
        "</div></div>" +
        (paid && o.gift_share_amd ? '<div class="meta"><p>' + esc(t("lights.gift_share", { amount: A.price(o.gift_share_amd) })) + "</p></div>" : "") +
        (paid ? '<div class="row"><button type="button" class="btn btn-paper" id="lShare">' + esc(t("lights.share")) + "</button>" +
          '<button type="button" class="btn btn-ghost" id="lCopy">' + esc(t("lights.copy")) + "</button>" +
          '<a class="btn btn-ghost" href="' + esc(mapLink) + '">' + esc(t("lights.paper_see")) + "</a></div>" : payButton(o)) +
        '<p><a class="btn btn-fire" href="' + esc(D.urls.lights + "#mine") + '">' + esc(t("app.tab_mine")) + " →</a></p>" +
        '<p><a class="link-arrow" href="' + esc(D.urls.lights) + '#fire">🔥 ' + esc(t("lights.fire_cta")) + " →</a></p>" +
        '</div><aside class="lv-side"><div id="lKey"></div></aside>', "is-light"
      );
      var ic = document.getElementById("lIc"); if (ic) ic.appendChild(MC.iconCanvas(icon, color, 72));
      window.RoomKey.render(document.getElementById("lKey"), code);
      if (!paid) { bindPay(); return; }
      var shareUrl = new URL(mapLink, location.href).href;
      document.getElementById("lCopy").addEventListener("click", function () { A.copy(shareUrl); });
      document.getElementById("lShare").addEventListener("click", function () {
        A.api.rpc("get_map").catch(function () { return null; }).then(function (r) {
          var card = MC.storyCard(m, MC.unpack(r).lit, { id: id, icon: icon, color: color }, {
            title: t("lights.story_t"), place: town || place, sub: town ? place : "", cta: t("lights.story_sub"), brand: D.brand
          });
          A.shareCanvas(card, "light-" + id + ".png", shareUrl);
        });
      });
    }).catch(function () { simple("paper.check_t", "burn.errors.NETWORK"); });
  }

  function schedule() {
    clearTimeout(pollTimer);
    if (polls >= 40) {
      var row = document.getElementById("pendingRow");
      if (row) row.innerHTML = '<button type="button" class="btn btn-ghost" id="checkAgain">' + esc(t("paper.retry")) + "</button>";
      var b = document.getElementById("checkAgain");
      if (b) b.addEventListener("click", function () { polls = 0; errors = 0; load(); });
      return;
    }
    polls++;
    pollTimer = setTimeout(load, Math.min(15000, (polls < 10 ? 2000 : 5000) * Math.pow(1.5, errors)));
  }

  function handle(o) {
    errors = 0;
    syncPayPage(o.status);
    if (isLight(o) && (o.status === "paid" || o.status === "awaiting_launch")) {
      clearTimeout(pollTimer);
      var fromBank = false;
      try { fromBank = sessionStorage.getItem("justPaid") === code; if (fromBank) sessionStorage.removeItem("justPaid"); } catch (e) {}
      lightView(o, o.status === "paid", fromBank || result === "success");
      if (o.status === "paid") { if (scene) scene.flare(0.8); else flareWhenReady = true; }
    } else if (o.status === "paid") {
      clearTimeout(pollTimer);
      var just = null;
      try { just = sessionStorage.getItem("justPaid"); if (just === code) sessionStorage.removeItem("justPaid"); } catch (e) {}
      if (just === code) playBurn(o); else showBurned(o);
      A.loadStats(true);
    } else if (o.status === "pending") {
      // Render once; later polls only keep the spinner going (no re-render, no repeated announcements).
      if (lastStatus !== "pending") {
        if (payPage) { if (!view.querySelector(".pay-state-wait")) render(statusHead("wait") + '<div id="pendingRow"></div>'); }
        else simple("paper.pending_t", "paper.pending_d", '<div id="pendingRow">' + spinnerRow() + "</div>");
      }
      schedule();
    } else if (o.status === "failed" || o.status === "cancelled") {
      var back = '<p><a class="link-arrow" href="' + esc(D.urls.lights) + '">' + esc(t("paper.failed_map")) + " →</a></p>";
      if (payPage) render(statusHead("fail") + payButton(o) + back + helpLink());
      else simple("paper.failed_t", "paper.failed_d", payButton(o) + back);
      bindPay();
    } else if (o.status === "awaiting_launch") {
      simple("paper.awaiting_t", "paper.awaiting_d", paperCard(o.text) + payButton(o));
      bindPay();
    } else {
      simple("paper.notfound_t", "paper.notfound_d");
    }
    lastStatus = o.status;
    sceneSoon();
  }

  function load() {
    if (!code) { simple("paper.notfound_t", "paper.notfound_d"); return; }
    A.api.fn("order-status", null, { code: code }).then(handle).catch(function (err) {
      if (err && (err.status === 404 || err.code === "NOT_FOUND")) { simple("paper.notfound_t", "paper.notfound_d"); return; }
      // A network blip or rate limit is not a failed payment: keep checking quietly while waiting for the bank.
      errors++;
      if (lastStatus === "pending" || lastStatus === null && errors < 4) {
        if (lastStatus === null && !payPage) simple("paper.pending_t", "paper.pending_d", '<div id="pendingRow">' + spinnerRow() + "</div>");
        lastStatus = lastStatus || "pending";
        schedule();
        return;
      }
      simple("paper.check_t", "burn.errors.NETWORK", '<div class="row"><button type="button" class="btn btn-ghost" id="retry">' + esc(t("paper.retry")) + "</button></div>");
      document.getElementById("retry").addEventListener("click", function () { errors = 0; load(); });
    });
  }
  // Never show a result before the server confirms it.
  if (code && payPage) render(statusHead("wait") + '<div id="pendingRow"></div>');
  load();
})();
