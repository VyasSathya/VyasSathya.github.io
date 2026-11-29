/* Doors - the end-of-demo ask, "More Thumbyard games" and the iPhone ratings prompt (plain JS, CSS inside, palette C).
 *
 *   <script src="doors/doors.js"></script>
 *   await Doors.load("date-ninja", { base: "doors/" });   // reads doors/doors.json (one game's copy from build.py --for)
 *   Doors.row(document.getElementById("end-actions"));    // two buttons: the ask and "More Thumbyard games"
 *   Doors.rateAfterFirstWin();                            // once, after the player's first win
 *
 * Every call that opens something runs from a tap on one of these buttons; nothing opens on a timer, at launch or at
 * the end of a run by itself. Doors.ask() and Doors.moreGames() are for your own buttons.
 *
 * In the shipped iPhone or Android web-view game the ask is `ask_in_app` (never "Get it on iPhone" inside the iPhone
 * game); on the web, Steam or a demo page it is `ask`. Doors.options.inApp forces either way.
 * More games: the Toybox panel (MFT) when it is loaded and the game is an iOS web-view app, else more_games_url.
 * Ratings: posts {rate: 1} to window.webkit.messageHandlers.rate (swift/RateBridge.swift); once per install.
 * Options: Doors.options = { inApp: null|true|false, theme: "light"|"dark"|null, base: "" }.
 */
(function () {
  "use strict";
  var CSS = [
    ".doors-row{--d-primary:#4E6A1C;--d-on-primary:#FFF8EC;--d-ink:#2A231C;--d-line:rgba(42,35,28,.18);--d-hover:rgba(42,35,28,.06);",
    "display:flex;flex-wrap:wrap;gap:10px;justify-content:center;align-items:stretch;width:100%;box-sizing:border-box;",
    "font-family:Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased}",
    ".doors-row[data-theme=dark]{--d-primary:#8DAA4A;--d-on-primary:#1E1A15;--d-ink:#FFF8EC;--d-line:rgba(255,248,236,.22);--d-hover:rgba(255,248,236,.08)}",
    ".doors-btn{flex:1 1 200px;max-width:320px;min-height:48px;padding:12px 18px;border-radius:12px;font:inherit;font-size:16px;",
    "font-weight:600;letter-spacing:-.005em;line-height:1.2;cursor:pointer;box-sizing:border-box;border:1px solid var(--d-line);",
    "background:transparent;color:var(--d-ink);-webkit-tap-highlight-color:transparent;touch-action:manipulation}",
    ".doors-btn:hover{background:var(--d-hover)}",
    ".doors-btn:focus-visible{outline:2px solid var(--d-primary);outline-offset:2px}",
    ".doors-btn.doors-ask{background:var(--d-primary);border-color:var(--d-primary);color:var(--d-on-primary)}",
    ".doors-btn.doors-ask:hover{filter:brightness(1.06)}",
    ".doors-btn[hidden]{display:none}"
  ].join("");

  var state = { doc: null, slug: null };
  var D = { options: { inApp: null, theme: null, base: "" } };

  function handlers() { return (window.webkit && window.webkit.messageHandlers) || null; }
  function isIOSApp() { var h = handlers(); return !!(h && (h.mft || h.rate)); }
  function isAndroidApp() { return !!window.MFTAndroid; }
  function isNative() {
    if (isIOSApp() || isAndroidApp()) return true;
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  }
  function inApp() { return D.options.inApp === null ? isNative() : !!D.options.inApp; }
  function store(op, key, val) {
    try { return op === "get" ? window.localStorage.getItem(key) : window.localStorage.setItem(key, val); }
    catch (e) { return null; }
  }
  function openUrl(url) {
    if (!url) return false;
    var w = null;
    try { w = window.open(url, "_blank", "noopener"); } catch (e) { w = null; }
    if (!w) window.location.href = url;
    return true;
  }

  D.use = function (doc) { state.doc = doc || null; state.slug = doc && doc.slug || null; return D; };

  /* slugOrUrl: a game's slug (reads <base>doors.json) or the URL of a doors.json. The file may be one game's copy
     (build.py --for) or the whole list (then the slug picks the game). Resolves to true when a game was found. */
  D.load = function (slugOrUrl, opts) {
    if (opts) for (var k in opts) D.options[k] = opts[k];
    var isUrl = /[\/.]/.test(slugOrUrl);
    var url = isUrl ? slugOrUrl : (D.options.base || "") + "doors.json";
    return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      var doc = j.games ? j.games[slugOrUrl] : j;
      if (doc && doc.enabled === false) doc = null;
      D.use(doc || null);
      return !!state.doc;
    }).catch(function () { D.use(null); return false; });
  };

  function theAsk() {
    var d = state.doc; if (!d) return null;
    var a = (inApp() && d.ask_in_app && d.ask_in_app.kind) ? d.ask_in_app : d.ask;
    return a && a.kind ? a : null;
  }
  D.gameName = function () { return state.doc ? state.doc.name : ""; };
  D.askLabel = function () { var a = theAsk(); return a ? a.label : ""; };
  D.askKind = function () { var a = theAsk(); return a ? a.kind : ""; };
  D.ask = function () { var a = theAsk(); return a ? openUrl(a.url) : false; };
  D.moreGamesAvailable = function () { return !!(state.doc && state.doc.more_games !== false && state.doc.more_games_url); };

  D.moreGames = function () {
    if (!D.moreGamesAvailable()) return false;
    var h = handlers();
    if (window.MFT && window.MFT.available && window.MFT.available() && h && h.mft) { window.MFT.show(); return true; }
    return openUrl(state.doc.more_games_url);
  };

  /* Join the players list from your own form. The caller asks the birth year first and never shows this to an
     under-13 (COPPA): age13 must be true or the endpoint refuses. Resolves to true on 200. */
  D.join = function (email, source) {
    var d = state.doc; if (!d) return Promise.resolve(false);
    return fetch(d.players_list_url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: email, app: d.players_list_app, source: String(source || "end-screen").slice(0, 40), age13: true })
    }).then(function (r) { return r.ok; }).catch(function () { return false; });
  };

  /* Once per install, iPhone web-view only. Call after the player's first win, never at launch. */
  D.rateAfterFirstWin = function () {
    var h = handlers();
    if (!h || !h.rate) return false;
    var key = "thumbyard.doors.rated" + (state.slug ? "." + state.slug : "");
    if (store("get", key)) return false;
    store("set", key, String(Date.now()));
    h.rate.postMessage({ rate: 1 });
    return true;
  };

  function injectCss() {
    if (document.getElementById("doors-css")) return;
    var s = document.createElement("style"); s.id = "doors-css"; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  function theme() {
    if (D.options.theme) return D.options.theme;
    var t = document.documentElement.getAttribute("data-theme");
    if (t === "dark" || t === "light") return t;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  /* Builds the two buttons inside `el` (replacing what was there). Returns the row, or null when this game has
     neither door. */
  D.row = function (el) {
    injectCss();
    var row = document.createElement("div");
    row.className = "doors-row"; row.setAttribute("data-theme", theme());
    var label = D.askLabel();
    if (label) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "doors-btn doors-ask"; b.textContent = label;
      b.addEventListener("click", D.ask); row.appendChild(b);
    }
    if (D.moreGamesAvailable()) {
      var m = document.createElement("button");
      m.type = "button"; m.className = "doors-btn doors-more"; m.textContent = "More Thumbyard games";
      m.addEventListener("click", D.moreGames); row.appendChild(m);
    }
    if (!row.childNodes.length) return null;
    el.textContent = ""; el.appendChild(row);
    return row;
  };

  window.Doors = D;
})();
