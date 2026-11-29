/* Thumbyard analytics: the web, Capacitor and Expo/React Native client (one file, no dependencies).
 *
 * Sends only the events in ../events.json to PostHog's /batch/ endpoint with fetch. No posthog-js, no autocapture, no
 * replay, no heatmaps, no surveys, no person profiles, GeoIP off on every event. A random install id made on the
 * device is the only id. Events wait in a queue saved in storage and go out in batches; offline, they wait.
 *
 * Web page or Capacitor (key and host come from analytics-config.js, written at build time by ../inject.py):
 *   <script src="analytics-config.js"></script>   <!-- sets window.THUMBYARD_ANALYTICS = {key, host}; not in git -->
 *   <script src="thumbyard-analytics.js"></script>
 *   const tya = ThumbyardAnalytics.web({ app: 'seed-brawl', appVersion: '0.3', actions: ['match_finished'] });
 *   tya.start();                                   // app_open (+ first_open on the first ever) and session_start
 *   tya.coreAction('match_finished');
 *   tya.paywallView('shop');  tya.purchase('coins_100', '0.99');
 *   tya.setEnabled(false);                         // the Settings switch; remembered; clears the queue and the id
 *
 * Inside an iPhone web view whose app runs swift/ThumbyardAnalytics.swift, web() sees the native handler
 * (window.webkit.messageHandlers.tya) and hands every call to the app instead of sending itself.
 *
 * Expo / React Native: see ../expo/analytics.ts, which calls create() with AsyncStorage.
 */
(function (root) {
  'use strict';

  var EVENTS = { app_open: 1, session_start: 1, core_action: 1, paywall_view: 1, purchase: 1 };
  // The game-design set (GAME-ANALYTICS.md): sent only by a game that passes design: true.
  var DESIGN = { session_end: 1, level_result: 1, choice: 1, run_result: 1, spot: 1, economy: 1 };
  var FLOWS = { earn: 1, spend: 1 };
  var RESULTS = { win: 1, loss: 1, quit: 1 };
  var SPOTS = { death: 1, quit: 1, stuck: 1 };
  var ID = /^[a-z0-9][a-z0-9_.-]{0,39}$/;      // ids come from the game's own content, never from typed text
  var MAX_LIST = 24;

  function isId(v) { return typeof v === 'string' && ID.test(v); }
  function ids(list) {
    if (!Array.isArray(list) || list.length > MAX_LIST || !list.every(isId)) return null;
    return list.join(',');
  }
  function whole(v, lo, hi) { v = Math.round(Number(v)); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null; }

  /* The same arm for the same install every time, on every engine (FNV-1a, 32 bit, of "id:test"). */
  function armIndex(installId, test, count) {
    var s = installId + ':' + test, h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) & 255; h = Math.imul(h, 0x01000193) >>> 0; }
    return h % count;
  }
  var SESSION_GAP_MS = 30 * 60 * 1000;
  var MAX_QUEUE = 500;
  var K_ID = 'tya.id', K_OFF = 'tya.off', K_QUEUE = 'tya.queue', K_SEEN = 'tya.seen';

  function uuid() {
    var c = root.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    var b = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(b); else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function countryOf(locale) {
    var m = /[-_]([A-Za-z]{2})(?:$|[-_@.])/.exec(String(locale || ''));
    return m ? m[1].toUpperCase() : null;
  }

  /* opts: key, host, app, appVersion, platform, osMajor, country, storage {get,set,remove} (sync or async),
   *       fetch, now, actions (allowed core_action names), flushAt (default 20), flushMs (default 30000),
 *       design (true: also send the game-design events), sink (bot and test runs: every event goes to this function
 *       and nothing is ever sent; no key needed), botId (the sink's install id) */
  function create(opts) {
    var o = opts || {};
    var store = o.storage, doFetch = o.fetch || (root.fetch && root.fetch.bind(root));
    var now = o.now || function () { return Date.now(); };
    var host = String(o.host || 'https://us.i.posthog.com').replace(/\/+$/, '');
    var flushAt = o.flushAt || 20, flushMs = o.flushMs === undefined ? 30000 : o.flushMs;
    var allowed = o.actions || null;
    var sink = o.sink || null;
    var st = { id: null, off: false, queue: [], ready: null, sending: false, lastActive: 0, timer: null, backoff: 0,
               fresh: false, ab: {}, sessionAt: 0 };
    var base = {
      app: o.app || null, app_version: o.appVersion || null, platform: o.platform || 'web',
      os_major: o.osMajor == null ? null : String(o.osMajor), country: o.country || null,
      $process_person_profile: false, $geoip_disable: true, $lib: 'thumbyard-analytics'
    };

    function get(k) { return Promise.resolve(store ? store.get(k) : null); }
    function set(k, v) { return Promise.resolve(store ? store.set(k, v) : null); }
    function del(k) { return Promise.resolve(store ? store.remove(k) : null); }
    function save() { return set(K_QUEUE, JSON.stringify(st.queue)); }

    function load() {
      if (!st.ready) {
        st.ready = Promise.all([get(K_ID), get(K_OFF), get(K_QUEUE)]).then(function (v) {
          st.id = sink ? (o.botId || uuid()) : (v[0] || null);
          st.off = !sink && v[1] === '1';
          try { st.queue = JSON.parse(v[2] || '[]') || []; } catch (e) { st.queue = []; }
        });
      }
      return st.ready;
    }

    function capture(event, props) {
      return load().then(function () {
        if (st.off || (!o.key && !sink) || !(EVENTS[event] || (o.design && DESIGN[event]))) return false;
        var first = false;
        var made = st.id ? Promise.resolve() : (st.id = uuid(), first = true, set(K_ID, st.id));
        return made.then(function () {
          var p = {};
          Object.keys(base).forEach(function (k) { if (base[k] !== null) p[k] = base[k]; });
          Object.keys(st.ab).forEach(function (k) { p['ab_' + k] = st.ab[k]; });
          Object.keys(props || {}).forEach(function (k) { p[k] = props[k]; });
          p.distinct_id = st.id;
          var item = { event: event, properties: p, timestamp: new Date(now()).toISOString(), uuid: uuid() };
          if (sink) { p.source = 'bot'; sink(item); return first; }
          st.queue.push(item);
          if (st.queue.length > MAX_QUEUE) st.queue.splice(0, st.queue.length - MAX_QUEUE);
          return save().then(function () {
            if (st.queue.length >= flushAt) flush(); else arm();
            return first;
          });
        });
      });
    }

    function arm() {
      if (st.timer || !flushMs || !root.setTimeout) return;
      st.timer = root.setTimeout(function () { st.timer = null; flush(); }, flushMs + st.backoff);
    }

    function flush() {
      return load().then(function () {
        if (st.sending || st.off || !o.key || !st.queue.length || !doFetch) return false;
        st.sending = true;
        var batch = st.queue.slice(0, 100);
        var body = JSON.stringify({ api_key: o.key, historical_migration: false, batch: batch });
        return doFetch(host + '/batch/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
          .then(function (r) {
            var s = r && r.status;
            // 2xx: sent. 400/413: PostHog will never take this batch, drop it. Anything else: keep and retry later.
            if ((s >= 200 && s < 300) || s === 400 || s === 413) {
              st.queue.splice(0, batch.length); st.backoff = 0;
              return save().then(function () { return s < 300; });
            }
            throw new Error('status ' + s);
          })
          .catch(function () { st.backoff = Math.min((st.backoff || 5000) * 2, 10 * 60 * 1000); return false; })
          .then(function (ok) {
            st.sending = false;
            if (ok && st.queue.length) return flush();
            if (st.queue.length) arm();
            return ok;
          });
      });
    }

    var api = {
      /* Call once at launch: app_open (first_open true on the first ever) and session_start. */
      start: function () {
        st.lastActive = st.sessionAt = now();
        return load().then(function () {
          var firstEver = !st.id || st.fresh || !!sink;
          st.fresh = false;
          return capture('app_open', { first_open: firstEver }).then(function () { return capture('session_start'); });
        });
      },
      /* Call when the app comes back to the front; a new session_start only after 30+ minutes away. */
      foreground: function () {
        var away = now() - st.lastActive;
        st.lastActive = now();
        if (away < SESSION_GAP_MS) return Promise.resolve(false);
        st.sessionAt = now();
        return capture('session_start');
      },
      /* Call when the app goes to the back: remembers the time and sends what is queued. */
      background: function () {
        st.lastActive = now();
        return capture('session_end', { secs: whole((now() - st.sessionAt) / 1000, 0, 86400) }).then(flush);
      },
      /* Game design (design: true). A bad id drops the whole event. result: 'win' | 'loss' | 'quit'. */
      levelResult: function (level, result, secs, tries) {
        if (!isId(level) || !RESULTS[result]) return Promise.resolve(false);
        return capture('level_result', { level: level, result: result, secs: whole(secs, 0, 86400), tries: whole(tries || 1, 1, 999) });
      },
      /* What was on offer and what was taken (an upgrade, a card, a hero, a mode). */
      choice: function (point, picked, offered) {
        var all = ids(offered);
        if (!isId(point) || !isId(picked) || all === null || offered.indexOf(picked) < 0) return Promise.resolve(false);
        return capture('choice', { point: point, picked: picked, offered: all });
      },
      runResult: function (result, secs, picks) {
        var all = ids(picks || []);
        if (!RESULTS[result] || all === null) return Promise.resolve(false);
        return capture('run_result', { result: result, secs: whole(secs, 0, 86400), picks: all });
      },
      /* A place on a map, as a coarse grid cell the game chooses (about 20 to 60 cells across). */
      spot: function (map, what, x, y) {
        var cx = whole(x, -999, 999), cy = whole(y, -999, 999);
        if (!isId(map) || !SPOTS[what] || cx === null || cy === null) return Promise.resolve(false);
        return capture('spot', { map: map, what: what, cx: cx, cy: cy });
      },
      /* In-game money and items, never real money. flow: 'earn' | 'spend'; why: what paid it or what it bought. */
      economy: function (currency, flow, amount, why) {
        var n = whole(amount, 0, 1000000000);
        if (!isId(currency) || !FLOWS[flow] || !isId(why) || n === null) return Promise.resolve(false);
        return capture('economy', { currency: currency, flow: flow, amount: n, why: why });
      },
      /* A/B test: this install's arm; every later event carries it. arms[0] is the game as it is, and is what an
       * opted-out or keyless install gets (untagged). Register the test in events.json ab_tests first. */
      variant: function (test, arms) {
        return load().then(function () {
          if (st.off || (!o.key && !sink) || !o.design || !isId(test) || !arms.every(isId)) return arms[0];
          var made = Promise.resolve();
          if (!st.id) { st.id = uuid(); st.fresh = true; made = set(K_ID, st.id); }
          return made.then(function () { return (st.ab[test] = arms[armIndex(st.id, test, arms.length)]); });
        });
      },
      coreAction: function (name) {
        if (allowed && allowed.indexOf(name) < 0) return Promise.resolve(false);
        return capture('core_action', { action: String(name) });
      },
      paywallView: function (placement) { return capture('paywall_view', placement ? { placement: String(placement) } : {}); },
      /* productId: the store product id; priceTier: the USD list price from the app's IAP catalog, e.g. '2.99'. */
      purchase: function (productId, priceTier) {
        return capture('purchase', { product_id: String(productId), price_tier: String(priceTier) });
      },
      /* The Settings switch. Off: nothing is sent, the queue and the install id are deleted. Remembered. */
      setEnabled: function (on) {
        return load().then(function () {
          st.off = !on;
          if (st.off) { st.queue = []; st.id = null; st.ab = {}; st.fresh = false; return Promise.all([set(K_OFF, '1'), del(K_QUEUE), del(K_ID)]); }
          return set(K_OFF, '0');
        });
      },
      isEnabled: function () { return load().then(function () { return !st.off; }); },
      flush: flush,
      _state: st
    };
    return api;
  }

  function localStore() {
    function ls() { try { return root.localStorage; } catch (e) { return null; } }
    return {
      get: function (k) { try { return ls() ? ls().getItem(k) : null; } catch (e) { return null; } },
      set: function (k, v) { try { if (ls()) ls().setItem(k, v); } catch (e) {} },
      remove: function (k) { try { if (ls()) ls().removeItem(k); } catch (e) {} }
    };
  }

  function nativeBridge() {
    var h = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.tya;
    if (!h) return null;
    function post(m) { try { h.postMessage(m); } catch (e) {} return Promise.resolve(true); }
    function design(name, props) { return post({ e: 'design', name: name, props: props }); }
    return {
      start: function () { return Promise.resolve(false); },          // the app sends app_open itself
      foreground: function () { return Promise.resolve(false); },
      background: function () { return Promise.resolve(false); },
      coreAction: function (name) { return post({ e: 'core_action', action: String(name) }); },
      paywallView: function (p) { return post({ e: 'paywall_view', placement: p ? String(p) : '' }); },
      purchase: function (id, tier) { return post({ e: 'purchase', product_id: String(id), price_tier: String(tier) }); },
      levelResult: function (l, r, secs, tries) { return design('level_result', { level: l, result: r, secs: Math.round(secs), tries: tries || 1 }); },
      choice: function (point, picked, offered) { return design('choice', { point: point, picked: picked, offered: offered.join(',') }); },
      runResult: function (r, secs, picks) { return design('run_result', { result: r, secs: Math.round(secs), picks: (picks || []).join(',') }); },
      economy: function (c, flow, amount, why) { return design('economy', { currency: c, flow: flow, amount: Math.round(amount), why: why }); },
      spot: function (map, what, x, y) { return design('spot', { map: map, what: what, cx: Math.round(x), cy: Math.round(y) }); },
      variant: function (test, arms) { return Promise.resolve(arms[0]); },   // no A/B inside a Swift web view yet
      setEnabled: function (on) { return post({ e: 'enabled', on: !!on }); },
      isEnabled: function () { return Promise.resolve(root.__tyaOn !== false); },
      flush: function () { return Promise.resolve(false); },
      native: true
    };
  }

  function web(opts) {
    var o = opts || {};
    var bridge = o.noNative ? null : nativeBridge();
    if (bridge) return bridge;
    var cfg = root.THUMBYARD_ANALYTICS || {};
    var nav = root.navigator || {};
    var ua = String(nav.userAgent || '');
    var m = /(?:iPhone OS|CPU OS) (\d+)/.exec(ua) || /Android (\d+)/.exec(ua);
    var platform = o.platform || (/iPhone|iPad/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : 'web');
    var locale = nav.language || (root.Intl && Intl.DateTimeFormat().resolvedOptions().locale);
    var a = create({
      key: o.key || cfg.key, host: o.host || cfg.host, app: o.app, appVersion: o.appVersion, actions: o.actions,
      platform: platform, osMajor: m ? m[1] : null, country: countryOf(locale), storage: localStore(),
      flushAt: o.flushAt, flushMs: o.flushMs, design: o.design, sink: o.sink, botId: o.botId
    });
    if (root.document && root.document.addEventListener) {
      root.document.addEventListener('visibilitychange', function () {
        if (root.document.visibilityState === 'hidden') a.background(); else a.foreground();
      });
    }
    return a;
  }

  var ThumbyardAnalytics = { create: create, web: web, countryOf: countryOf, uuid: uuid, armIndex: armIndex, SESSION_GAP_MS: SESSION_GAP_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = ThumbyardAnalytics;
  root.ThumbyardAnalytics = ThumbyardAnalytics;
})(typeof globalThis !== 'undefined' ? globalThis : this);
