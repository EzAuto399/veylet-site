/*
 * First touch & cookieless funnel telemetry: keeps the first campaign link's utm labels, click source
 * ('meta' or 'google', never raw fbclid/gclid), and landing path in sessionStorage, plus a random
 * 32-hex session key (veylet.funnelSession) for first-party funnel, engagement, and tap-grid
 * events. No cookies, no localStorage, no PII.
 */
(function () {
  'use strict';
  var KEY = 'veylet.firstTouch';
  var SESSION_KEY = 'veylet.funnelSession';
  var LABELS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  var STAGES = [
    'landing_view',
    'sample_tour_open',
    'cta_click',
    'client_context',
    'scroll_depth',
    'dwell_bucket',
    'control_click',
    'tap_cell',
  ];
  var LANDING_VIEW_PAGES = ['/', '/see', '/offer', '/start', '/short-stay', '/waitlist', '/request', '/guides/3d-tour-cost-australia'];
  var LABEL = /^[A-Za-z0-9._~+:-]{1,100}$/;
  var LANDING = /^\/(?!\/)[A-Za-z0-9\/_.-]{0,199}$/;
  var PAGE = /^\/[a-z0-9\/_-]{0,120}$/;
  var HEX32 = /^[0-9a-f]{32}$/;
  var DEFAULT_SUPABASE = {
    url: 'https://ntupgokxauegrnnvacqt.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im50dXBnb2t4YXVlZ3JubnZhY3F0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk1Mjk3MzUsImV4cCI6MjEwNTEwNTczNX0.ymMAg0162Sn8J0rhrfho7q5dZ5KjIlq5SmttLYf-Skg',
  };
  var fallbackSession = '';

  function keep(pattern, value) { return typeof value === 'string' && pattern.test(value) ? value : ''; }
  function orNull(value) { return value ? value : null; }

  /** Only the allowed shapes survive, whatever was stored or typed into a link. */
  function clean(raw) {
    var touch = {};
    LABELS.forEach(function (name) { touch[name] = keep(LABEL, raw[name]); });
    touch.click = raw.click === 'meta' || raw.click === 'google' ? raw.click : '';
    touch.landing = keep(LANDING, raw.landing);
    return touch;
  }

  /** The clean campaign labels of a query string, or null when none survive. */
  function fromSearch(search, landing) {
    var query = {};
    String(search || '').replace(/^\?/, '').split('&').forEach(function (pair) {
      var at = pair.indexOf('=');
      try {
        var name = decodeURIComponent((at === -1 ? pair : pair.slice(0, at)).replace(/\+/g, ' '));
        var value = at === -1 ? '' : decodeURIComponent(pair.slice(at + 1).replace(/\+/g, ' '));
        if (!Object.prototype.hasOwnProperty.call(query, name)) query[name] = value;
      } catch (malformed) { /* an undecodable pair is ignored */ }
    });
    var raw = { click: query.fbclid ? 'meta' : query.gclid ? 'google' : '', landing: landing };
    LABELS.forEach(function (name) { raw[name] = query[name]; });
    var touch = clean(raw);
    // Only a surviving label or click source makes a touch; a landing path alone never does.
    return touch.click || LABELS.some(function (name) { return touch[name]; }) ? touch : null;
  }

  /** The stored first touch of this visit, or null. */
  function read(win) {
    try {
      var stored = JSON.parse(win.sessionStorage.getItem(KEY) || 'null');
      return stored && typeof stored === 'object' ? clean(stored) : null;
    } catch (unavailable) { return null; }
  }

  /** Keeps this page's campaign labels unless the visit already has a first touch. */
  function capture(win) {
    try {
      var touch = fromSearch(win.location.search, win.location.pathname);
      if (!touch || win.sessionStorage.getItem(KEY) !== null) return null;
      win.sessionStorage.setItem(KEY, JSON.stringify(touch));
      return touch;
    } catch (unavailable) { return null; }
  }

  function randomHex32(win) {
    var bytes = [];
    var i;
    try {
      if (win && win.crypto && typeof win.crypto.getRandomValues === 'function') {
        var buf = new Uint8Array(16);
        win.crypto.getRandomValues(buf);
        for (i = 0; i < 16; i += 1) bytes.push(('0' + buf[i].toString(16)).slice(-2));
        return bytes.join('');
      }
    } catch (unavailable) { /* fall back below */ }
    for (i = 0; i < 16; i += 1) bytes.push(('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2));
    return bytes.join('');
  }

  function sessionId(win) {
    try {
      var existing = win.sessionStorage.getItem(SESSION_KEY);
      if (typeof existing === 'string' && HEX32.test(existing)) return existing;
      var created = randomHex32(win);
      win.sessionStorage.setItem(SESSION_KEY, created);
      var checked = win.sessionStorage.getItem(SESSION_KEY);
      return typeof checked === 'string' && HEX32.test(checked) ? checked : created;
    } catch (unavailable) {
      if (!fallbackSession) fallbackSession = randomHex32(win);
      return fallbackSession;
    }
  }

  function normalizePage(pathname) {
    var path = String(pathname || '/').split('?')[0].split('#')[0].trim().toLowerCase();
    if (!path || path === '/index.html') return '/';
    if (path.slice(-11) === '/index.html') path = path.slice(0, -11) || '/';
    if (path.length > 1 && path.charAt(path.length - 1) === '/') path = path.slice(0, -1);
    return PAGE.test(path) ? path : '';
  }

  function surfaceAllowed(win) {
    try {
      if (win.top !== undefined && win.self !== undefined && win.top !== win.self) return false;
      if (win.navigator && /VeyletCapture|PropertyCapture/i.test(win.navigator.userAgent || '')) return false;
      return true;
    } catch (blocked) { return false; }
  }

  function supabaseConfig(win) {
    var cfg = win && win.VEYLET_SUPABASE;
    if (cfg && typeof cfg.url === 'string' && cfg.url && typeof cfg.anonKey === 'string' && cfg.anonKey) return cfg;
    return DEFAULT_SUPABASE;
  }

  /** Sends a cookieless first-party funnel event without blocking navigation. */
  function record(win, stage, extra) {
    try {
      if (!win || !surfaceAllowed(win) || STAGES.indexOf(stage) === -1 || typeof win.fetch !== 'function') return false;
      var page = normalizePage(win.location && win.location.pathname);
      if (!page) return false;
      var key = sessionId(win);
      if (!HEX32.test(key)) return false;
      var info = extra && typeof extra === 'object' ? extra : {};
      var touch = read(win) || fromSearch(win.location && win.location.search, page) || clean({});
      var click = touch.click || (info.click_kind === 'meta' || info.click_kind === 'google' ? info.click_kind
        : info.p_click_kind === 'meta' || info.p_click_kind === 'google' ? info.p_click_kind : '');
      var cfg = supabaseConfig(win);
      var payload = {
        p_session_key: key,
        p_stage: stage,
        p_page: page,
        p_destination: orNull(keep(LABEL, info.destination != null ? info.destination : info.p_destination)),
        p_placement: orNull(keep(LABEL, info.placement != null ? info.placement : info.p_placement)),
        p_utm_source: orNull(touch.utm_source || keep(LABEL, info.utm_source != null ? info.utm_source : info.p_utm_source)),
        p_utm_medium: orNull(touch.utm_medium || keep(LABEL, info.utm_medium != null ? info.utm_medium : info.p_utm_medium)),
        p_utm_campaign: orNull(touch.utm_campaign || keep(LABEL, info.utm_campaign != null ? info.utm_campaign : info.p_utm_campaign)),
        p_utm_content: orNull(touch.utm_content || keep(LABEL, info.utm_content != null ? info.utm_content : info.p_utm_content)),
        p_click_kind: orNull(click),
      };
      var pending = win.fetch(cfg.url.replace(/\/+$/, '') + '/rest/v1/rpc/record_funnel_event', {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: 'Bearer ' + cfg.anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        keepalive: true,
      });
      if (pending && typeof pending.catch === 'function') pending.catch(function () {});
      return true;
    } catch (ignored) { return false; }
  }

  function decorateAppStoreHref(href, touch, providerToken) {
    if (typeof href !== 'string' || !/^https:\/\/apps\.apple\.com\/[^?#]*\/id6814273913(?:[/?#]|$)/.test(href)) return href;
    var hashAt = href.indexOf('#');
    var baseAndQuery = hashAt === -1 ? href : href.slice(0, hashAt);
    var hash = hashAt === -1 ? '' : href.slice(hashAt);
    var qAt = baseAndQuery.indexOf('?');
    var base = qAt === -1 ? baseAndQuery : baseAndQuery.slice(0, qAt);
    var existingQuery = qAt === -1 ? '' : baseAndQuery.slice(qAt + 1);
    var parts = existingQuery ? existingQuery.split('&').filter(Boolean) : [];
    var i;
    for (i = 0; i < parts.length; i += 1) {
      var eq = parts[i].indexOf('=');
      var key = eq === -1 ? parts[i] : parts[i].slice(0, eq);
      if (key === 'ct') return href;
    }
    var rawTag = touch && (touch.utm_content || touch.utm_campaign);
    // Apple reports on the ad. First-party events still distinguish the two carousel cards.
    if (touch && touch.utm_source === 'facebook' && touch.utm_medium === 'paid_social' &&
        touch.utm_campaign === 'seq_leasing_offices_pilot' &&
        (rawTag === 'carousel_vacancy' || rawTag === 'carousel_price')) rawTag = 'seq_leasing_carousel';
    var ct = String(rawTag || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40);
    if (!ct) return href;
    var pt = typeof providerToken === 'string' && /^[0-9]{1,20}$/.test(providerToken) ? providerToken : '';
    var nextParts = parts.filter(function (part) {
      var eqIdx = part.indexOf('=');
      var k = eqIdx === -1 ? part : part.slice(0, eqIdx);
      return k !== 'pt' && k !== 'ct' && k !== 'mt';
    });
    if (pt) nextParts.push('pt=' + pt);
    nextParts.push('ct=' + ct);
    nextParts.push('mt=8');
    return base + '?' + nextParts.join('&') + hash;
  }

  function decorateAppStoreLinks(win) {
    try {
      var touch = read(win) || fromSearch(win.location && win.location.search, (win.location && win.location.pathname) || '/');
      var doc = win && win.document;
      if (!touch || !doc || typeof doc.querySelectorAll !== 'function') return;
      var apply = function () {
        var anchors = doc.querySelectorAll('a[href*="id6814273913"]') || [];
        var i;
        for (i = 0; i < anchors.length; i += 1) {
          var anchor = anchors[i];
          var current = anchor && typeof anchor.getAttribute === 'function' ? anchor.getAttribute('href') : '';
          var next = decorateAppStoreHref(current, touch, win.VEYLET_APP_STORE_PT);
          if (next && next !== current && typeof anchor.setAttribute === 'function') anchor.setAttribute('href', next);
        }
      };
      if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') doc.addEventListener('DOMContentLoaded', apply);
      else apply();
    } catch (ignored) { /* never break links */ }
  }

  function closestMatch(node, selector) {
    return node && typeof node.closest === 'function' ? node.closest(selector) : null;
  }

  function cleanSectionName(raw) {
    var s = String(raw || '').replace(/[^A-Za-z0-9._~+:-]/g, '').slice(0, 60);
    return s || '';
  }

  function detectClientContext(win) {
    var nav = win && win.navigator;
    var ua = String((nav && nav.userAgent) || '');
    var touchPoints = nav && typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;
    var platform = 'other';
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) platform = 'ios';
    else if (/Android/i.test(ua)) platform = 'android';
    else if (/Macintosh|Windows NT|X11|Linux/i.test(ua)) platform = 'desktop';

    var browser = 'browser';
    if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) browser = 'fb_inapp';
    else if (/Instagram/i.test(ua)) browser = 'ig_inapp';

    var viewport = (platform === 'ios' || platform === 'android') ? 'mobile' : 'desktop';
    if (typeof win.innerWidth === 'number' && win.innerWidth > 0) {
      if (win.innerWidth < 768) viewport = 'mobile';
      else if (win.innerWidth < 1024) viewport = 'tablet';
      else viewport = 'desktop';
    }
    return { destination: platform, placement: browser + ':' + viewport };
  }

  function dwellBucket(ms) {
    if (ms < 3000) return 'lt_3s';
    if (ms < 10000) return '3_10s';
    if (ms < 30000) return '10_30s';
    if (ms < 90000) return '30_90s';
    return '90s_plus';
  }

  function tapSectionName(target) {
    if (closestMatch(target, '[data-see-stage]')) return 'stage';
    if (closestMatch(target, 'header')) return 'header';
    if (closestMatch(target, 'footer')) return 'footer';
    var sec = closestMatch(target, 'section[id]');
    if (sec) {
      var id = (typeof sec.getAttribute === 'function' ? sec.getAttribute('id') : '') || sec.id || '';
      var cleaned = cleanSectionName(id);
      if (cleaned) return cleaned;
      return 'section';
    }
    if (closestMatch(target, 'main')) return 'main';
    return 'body';
  }

  function bindCtaClicks(win) {
    try {
      var doc = win && win.document;
      if (!doc || typeof doc.addEventListener !== 'function') return;
      doc.addEventListener('click', function (event) {
        var target = event && event.target;
        var link = closestMatch(target, 'a[data-analytics-cta]');
        if (!link) return;
        record(win, 'cta_click', {
          destination: link.getAttribute('data-analytics-cta') || '',
          placement: link.getAttribute('data-analytics-placement') || '',
        });
      });
    } catch (ignored) { /* never block page clicks */ }
  }

  function bindEngagement(win) {
    try {
      var doc = win && win.document;
      if (!doc || !surfaceAllowed(win) || !normalizePage(win.location && win.location.pathname)) return;

      // 1. Scroll milestones (25/50/75/100) + named section visibility
      var sentScroll = {};
      var checkScroll = function () {
        try {
          var docEl = doc.documentElement;
          var body = doc.body;
          var scrollH = Math.max((docEl && docEl.scrollHeight) || 0, (body && body.scrollHeight) || 0);
          var vh = win.innerHeight || (docEl && docEl.clientHeight) || 0;
          if (!(scrollH > 0 && vh > 0)) return;
          var sy = typeof win.scrollY === 'number' ? win.scrollY : (win.pageYOffset || (docEl && docEl.scrollTop) || 0);
          var pct = scrollH <= vh ? 100 : Math.min(100, Math.round(((sy + vh) / scrollH) * 100));
          var marks = [25, 50, 75, 100];
          for (var i = 0; i < marks.length; i += 1) {
            var m = String(marks[i]);
            if (pct >= marks[i] && !sentScroll[m]) {
              sentScroll[m] = true;
              record(win, 'scroll_depth', { destination: m, placement: 'milestone' });
            }
          }
        } catch (ignored) { /* ignore scroll measurement errors */ }
      };
      if (typeof win.addEventListener === 'function') {
        win.addEventListener('scroll', checkScroll, { passive: true });
      }

      var observeSections = function () {
        try {
          if (typeof win.IntersectionObserver !== 'function' || typeof doc.querySelectorAll !== 'function') return;
          var sections = doc.querySelectorAll('section[id]') || [];
          if (!sections.length) return;
          var observer = new win.IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i += 1) {
              var entry = entries[i];
              if (!entry || !entry.isIntersecting || !entry.target) continue;
              var rawId = (typeof entry.target.getAttribute === 'function' ? entry.target.getAttribute('id') : '') || entry.target.id || '';
              var cleanId = cleanSectionName(rawId);
              if (!cleanId) continue;
              var key = 'sec_' + cleanId;
              if (!sentScroll[key]) {
                sentScroll[key] = true;
                record(win, 'scroll_depth', { destination: key.slice(0, 100), placement: 'section' });
              }
              if (typeof observer.unobserve === 'function') observer.unobserve(entry.target);
            }
          }, { threshold: 0.35 });
          for (var j = 0; j < sections.length; j += 1) observer.observe(sections[j]);
        } catch (ignored) { /* IntersectionObserver optional */ }
      };
      if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') {
        doc.addEventListener('DOMContentLoaded', observeSections);
      } else {
        observeSections();
      }

      // 2. Active visible dwell buckets (10s milestone timer + exit bucket)
      var nowMs = function () { return Date.now(); };
      var visibleMs = 0;
      var startedAt = doc.visibilityState === 'hidden' ? 0 : nowMs();
      var sentTenSec = false;
      var sentExit = false;
      var dwellTimer = null;

      var currentVisibleMs = function () {
        return visibleMs + (startedAt ? Math.max(0, nowMs() - startedAt) : 0);
      };
      var clearDwellTimer = function () {
        if (dwellTimer && typeof win.clearTimeout === 'function') {
          win.clearTimeout(dwellTimer);
          dwellTimer = null;
        }
      };
      var armTenSecTimer = function () {
        clearDwellTimer();
        if (sentTenSec || !startedAt || typeof win.setTimeout !== 'function') return;
        var remaining = Math.max(1, 10000 - currentVisibleMs());
        dwellTimer = win.setTimeout(function () {
          dwellTimer = null;
          if (!sentTenSec && doc.visibilityState !== 'hidden' && currentVisibleMs() >= 10000) {
            sentTenSec = true;
            record(win, 'dwell_bucket', { destination: '10_30s', placement: 'timer' });
          }
        }, remaining);
      };
      armTenSecTimer();

      var flushExit = function () {
        clearDwellTimer();
        var elapsed = currentVisibleMs();
        if (startedAt) {
          visibleMs = elapsed;
          startedAt = 0;
        }
        if (sentExit) return;
        sentExit = true;
        record(win, 'dwell_bucket', { destination: dwellBucket(elapsed), placement: 'exit' });
      };

      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', function () {
          if (doc.visibilityState === 'hidden') {
            flushExit();
          } else {
            if (!startedAt) startedAt = nowMs();
            sentExit = false;
            armTenSecTimer();
          }
        });
      }
      if (typeof win.addEventListener === 'function') {
        win.addEventListener('pagehide', flushExit);
      }

      // 3. Controls & FAQ interactions + 10x20 tap/dead-click grid (max 10 taps/page)
      var tapCount = 0;
      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('click', function (event) {
          var target = event && event.target;
          if (!target) return;

          var showBtn = closestMatch(target, '[data-show]');
          if (showBtn) {
            var mode = keep(LABEL, typeof showBtn.getAttribute === 'function' ? showBtn.getAttribute('data-show') : '');
            if (mode) record(win, 'control_click', { destination: ('mode_' + mode).slice(0, 100), placement: 'stage' });
          }

          var cutBtn = closestMatch(target, '[data-cut-choice]');
          if (cutBtn) {
            var cut = keep(LABEL, typeof cutBtn.getAttribute === 'function' ? cutBtn.getAttribute('data-cut-choice') : '');
            if (cut) record(win, 'control_click', { destination: ('cut_' + cut).slice(0, 100), placement: 'stage' });
          }

          if (closestMatch(target, '[data-video-toggle]')) {
            record(win, 'control_click', { destination: 'video_toggle', placement: 'stage' });
          }

          var summaryEl = closestMatch(target, 'summary');
          if (summaryEl) {
            var detailsEl = closestMatch(summaryEl, 'details');
            if (detailsEl && !detailsEl.open) {
              var idx = 1;
              if (typeof doc.querySelectorAll === 'function') {
                var allDetails = doc.querySelectorAll('details') || [];
                for (var d = 0; d < allDetails.length; d += 1) {
                  if (allDetails[d] === detailsEl) { idx = d + 1; break; }
                }
              }
              record(win, 'control_click', { destination: 'faq_open', placement: 'faq_' + idx });
            }
          }

          if (tapCount < 10 && typeof event.clientX === 'number' && typeof event.clientY === 'number' &&
              Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
            var docEl = doc.documentElement;
            var body = doc.body;
            var vw = win.innerWidth || (docEl && docEl.clientWidth) || 0;
            var docH = Math.max((docEl && docEl.scrollHeight) || 0, (body && body.scrollHeight) || 0, win.innerHeight || 0);
            if (vw > 0 && docH > 0) {
              var sy = typeof win.scrollY === 'number' ? win.scrollY : (win.pageYOffset || (docEl && docEl.scrollTop) || 0);
              var gx = Math.max(0, Math.min(9, Math.floor((event.clientX / vw) * 10)));
              var gy = Math.max(0, Math.min(19, Math.floor(((event.clientY + sy) / docH) * 20)));
              var section = tapSectionName(target);
              var interactive = !!closestMatch(target, 'a,button,summary,input,label,select,textarea,[data-explore],[role="button"]');
              tapCount += 1;
              record(win, 'tap_cell', {
                destination: 'x' + gx + '_y' + gy,
                placement: interactive ? section : section + ':dead',
              });
            }
          }
        });
      }
    } catch (ignored) { /* never break page behavior */ }
  }

  if (typeof window !== 'undefined') {
    window.VeyletFirstTouch = {
      KEY: KEY,
      SESSION_KEY: SESSION_KEY,
      read: read,
      capture: capture,
      record: record,
      decorateAppStoreHref: decorateAppStoreHref,
    };
    capture(window);
    decorateAppStoreLinks(window);
    if (LANDING_VIEW_PAGES.indexOf(normalizePage(window.location && window.location.pathname)) !== -1) {
      record(window, 'landing_view');
      if ((window.navigator && typeof window.navigator.userAgent === 'string') || typeof window.innerWidth === 'number') {
        record(window, 'client_context', detectClientContext(window));
      }
      bindEngagement(window);
    }
    bindCtaClicks(window);
  }
})();
