'use strict';
/*
 * Veylet desk: email sign-in plus the operator's own spaces and handoffs.
 * supabase-js loads from /vendor before this file, so there is no CDN module
 * import that can fail silently.
 */
(async () => {
  const { settled, failed, firstRow, missingFunction } = window.VeyletLib;
  const cfg = window.VEYLET_SUPABASE;
  // The page the iPhone app opens (/app/account) carries data-app-mode="true" on
  // <html>: the same desk with every money block left out (plan purchase, card
  // forms, bundles, fast renders, referral bonuses and links to the public
  // offer), and the plan said in state words only. tests/app-pages.test.cjs
  // renders it and fails on any amount or purchase word.
  const APP_MODE = document.documentElement?.dataset?.appMode === 'true';
  // Subscriptions are Apple-only: this page never starts, resumes or shows a website
  // card plan (owner decision, 29 September 2026). Square takes only one-off
  // Super fast payments; the hooks service enforces the same at its boundary.
  const statusEl = document.getElementById('account-status');
  const signInForm = document.getElementById('account-sign-in');
  const verifyForm = document.getElementById('account-verify');
  const verifyEmail = document.getElementById('account-verify-email');
  const verifyRestart = document.getElementById('account-verify-restart');
  const verifyResend = document.getElementById('account-verify-resend');
  const signInSubmit = document.getElementById('account-sign-in-submit');
  // Sign in with Apple, above the email form and hidden with it.
  const appleButton = document.getElementById('account-apple');
  // Signed in: the account's sign-in methods (email, Apple), and linking an Apple ID.
  const methodsPanel = document.getElementById('account-methods');
  const methodsList = document.getElementById('account-methods-list');
  const methodsStatus = document.getElementById('account-methods-status');
  let methodsVersion = 0;
  let linkingApple = false;
  // Apple's JS, loaded only on the sign-in pages (appleWarm, below), and the web Services ID.
  const APPLE_JS = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
  const APPLE_CLIENT_ID = 'com.veylet.web';
  let appleBusy = false;
  let appleSdk = null;
  let appleWarmed = false;
  let applePreparedNonce = null;
  const verifySubmit = verifyForm?.querySelector('button[type="submit"]');
  const gateTitle = document.getElementById('account-gate-title');
  const gateBody = document.getElementById('account-gate-body');
  const spaceForm = document.getElementById('account-space');
  const home = document.getElementById('account-home');
  const journey = window.VeyletJourney;
  let activity = null;
  const who = document.getElementById('account-who');
  const idEl = document.getElementById('account-id');
  const copyId = document.getElementById('account-copy-id');
  const list = document.getElementById('account-properties');
  const signOut = document.getElementById('account-sign-out');
  const targetStatus = document.getElementById('account-target-status');
  const nextStep = document.getElementById('account-next-step');
  /*
   * Signed in, the desk has its own bar and four views (Walkthroughs, Plan, Team,
   * Account) chosen by the URL hash, so a reload and Back/Forward keep the view. A
   * view is a region of this page: showing one hides the others and changes no data.
   * The page the app opens has neither the bar nor the views; everything here is
   * then a no-op and that page reads as one column, as before.
   */
  const siteHeader = document.getElementById('site-header');
  const deskBar = document.getElementById('desk-bar');
  const deskMenu = document.getElementById('desk-menu');
  const deskOfficeEl = document.getElementById('desk-office');
  const openingEl = document.getElementById('account-opening');
  const needsEl = document.getElementById('account-needs');
  const needsList = document.getElementById('account-needs-list');
  const planLine = document.getElementById('account-plan-line');
  const addSpaceEl = document.getElementById('account-add-space');
  const addSpaceOpen = document.getElementById('account-add-open');
  const VIEWS = ['walkthroughs', 'plan', 'team', 'account'];
  const VIEW_HEADINGS = { walkthroughs: 'account-work-title', plan: 'account-plan-title', team: 'view-team-title', account: 'account-self-title' };
  const VIEW_TITLES = { walkthroughs: 'Walkthroughs', plan: 'Plan', team: 'Your team', account: 'Account' };
  // Anchors from before the views (and the ids this page links to itself): each opens its view.
  const VIEW_OF_ANCHOR = { 'account-home': 'walkthroughs', 'account-properties': 'walkthroughs', 'account-add-space': 'walkthroughs', 'requested-tour': 'walkthroughs',
    'account-plan': 'plan', 'account-trial': 'plan', 'account-packs': 'plan', 'account-referral': 'plan',
    'account-team': 'team', 'account-contact': 'team',
    'account-methods': 'account', 'account-email': 'account', 'account-leaving': 'account', 'account-deletion': 'account', 'account-export': 'account', 'account-gate': 'account' };
  const viewEls = new Map(VIEWS.map(name => [name, document.getElementById('view-' + name)]).filter(([, el]) => el));
  let currentView = 'walkthroughs';
  // Today first: the web desk opens on what waits, the totals and one row per space;
  // a space opens on its own at #space-<id>, with a way back to all of them.
  const spaceIndex = document.getElementById('account-space-index');
  const spaceList = document.getElementById('account-space-list');
  const spaceFilterWrap = document.getElementById('account-space-filter-wrap');
  const spaceFilterInput = document.getElementById('account-space-filter');
  const spaceStateFilters = document.getElementById('account-space-states');
  const spaceFilterStatus = document.getElementById('account-space-filter-status');
  const spaceFilterClear = document.getElementById('account-space-filter-clear');
  let spaceStateFilter = 'all';
  // The empty desk's sample walkthrough (design spec v2, 6.16): the buyer's view, with this person's own card.
  const sampleEl = document.getElementById('account-sample');
  const APP_STORE_URL = 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913';
  const spaceTotals = document.getElementById('account-totals');
  const workView = document.getElementById('view-walkthroughs');
  const spaceEls = new Map(), spaceHeads = new Map(), spaceOfTour = new Map();
  let spaceShown = null;
  const spaceMode = () => Boolean(spaceIndex && spaceList && deskBar);
  function spaceApply() {
    const on = spaceMode() && spaceShown && spaceEls.has(spaceShown) ? spaceShown : null;
    if (workView) { if (on) workView.setAttribute('data-space', on); else workView.removeAttribute('data-space'); }
    for (const [id, el] of spaceEls) el.hidden = Boolean(on) && id !== on;
  }
  function spaceGo(id, { focus = false } = {}) {
    if (!spaceMode() || !id || !spaceEls.has(id)) return false;
    try { if (typeof history !== 'undefined' && history.pushState && location.hash !== '#space-' + id) history.pushState(null, '', '#space-' + id); } catch { /* the space still shows */ }
    viewShow('walkthroughs', { focus, space: id });
    return true;
  }
  function viewFromHash() {
    let raw = '';
    try { raw = decodeURIComponent(String(location.hash || '').replace(/^#/, '')); } catch { return null; }
    if (VIEWS.includes(raw)) return { view: raw, anchor: null };
    if (raw.startsWith('space-') && raw.length > 6) return { view: 'walkthroughs', anchor: null, space: raw.slice(6) };
    return Object.prototype.hasOwnProperty.call(VIEW_OF_ANCHOR, raw) ? { view: VIEW_OF_ANCHOR[raw], anchor: raw } : null;
  }
  // `focus`: the view was chosen by the person, so its heading takes focus and the page starts at its top.
  function viewShow(name, { focus = false, anchor = null, space = null } = {}) {
    if (!viewEls.has(name)) return false;
    currentView = name;
    spaceShown = name === 'walkthroughs' ? space : null; spaceApply();
    for (const [key, el] of viewEls) el.hidden = key !== name;
    for (const key of VIEWS) {
      const link = document.getElementById('desk-link-' + key);
      if (!link) continue;
      if (key === name) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    if (deskMenu) deskMenu.open = false;
    try { if (typeof document.title === 'string') document.title = VIEW_TITLES[name] + ' — Veylet'; } catch { /* a title is a courtesy */ }
    const target = anchor ? document.getElementById(anchor) : null;
    if (target) {
      // A disclosure asked for by name is opened; its summary is where the keyboard lands.
      if (target.tagName === 'DETAILS') target.open = true;
      const land = (target.tagName === 'DETAILS' && target.querySelector?.('summary')) || target;
      if (land === target && !/^(BUTTON|A|INPUT|SUMMARY)$/.test(target.tagName)) target.tabIndex = -1;
      land.focus?.({ preventScroll: true }); target.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    } else if (focus) {
      const heading = (spaceShown && spaceHeads.get(spaceShown)) || document.getElementById(VIEW_HEADINGS[name]);
      try { window.scrollTo?.(0, 0); } catch { /* nothing to scroll */ }
      heading?.focus?.({ preventScroll: true });
    }
    return true;
  }
  // Go to a view from a control on this page: the hash changes, so Back returns.
  function viewGo(name, options = {}) {
    if (!viewEls.has(name)) return false;
    try { if (typeof history !== 'undefined' && history.pushState && location.hash !== '#' + name) history.pushState(null, '', '#' + name); } catch { /* the view still shows */ }
    return viewShow(name, options);
  }
  let addSpaceLeads = false;
  function addSpaceSync() {
    if (!addSpaceOpen || !addSpaceEl) return;
    addSpaceOpen.setAttribute('aria-expanded', addSpaceEl.open ? 'true' : 'false');
    // The one filled button of the view when nothing waits and no walkthrough exists yet
    // (and its form, which has its own filled Save, is closed).
    addSpaceOpen.className = 'tour-action' + (addSpaceLeads && !addSpaceEl.open ? ' tour-action-primary' : '');
  }
  // The session check has answered (or cannot): the page may paint the form or the desk.
  function sessionChecked() {
    try { document.body?.classList?.remove('session-checking'); } catch { /* no body in a stand-in */ }
    if (openingEl) openingEl.hidden = true;
  }
  function deskChrome(signedIn) {
    if (!deskBar) return;
    deskBar.hidden = !signedIn;
    if (siteHeader) siteHeader.hidden = signedIn;
    // The marketing footer after it gives way in the stylesheet.
    const deskFooter = document.getElementById('desk-footer');
    if (deskFooter) deskFooter.hidden = !signedIn;
    if (!signedIn && deskMenu) deskMenu.open = false;
  }
  // A stored sign-in on this browser is only a hint for which header to paint while the
  // real check runs; it shows no account data and grants nothing. The check decides.
  try {
    const storage = window.localStorage;
    let stored = false;
    for (let index = 0; storage && index < storage.length; index += 1) if (/^sb-[a-z0-9]+-auth-token$/.test(storage.key(index) || '')) stored = true;
    if (stored && !location.pathname.startsWith('/auth/')) deskChrome(true);
  } catch { /* no storage: the header waits for the check */ }
  // The URL selects an already-authorized row; it never grants access or
  // supplies a storage path, review revision, or publication permission.
  const tourTargets = new URLSearchParams(location.search || '').getAll('tour');
  let requestedTour = tourTargets.length === 1 && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(tourTargets[0])
    ? tourTargets[0] : null;
  const invalidTourTarget = tourTargets.length > 0 && !requestedTour;
  const panelTargets = new URLSearchParams(location.search || '').getAll('panel');
  let requestedPanel = panelTargets.length === 1 && panelTargets[0] === 'insights' && requestedTour ? 'insights' : null;
  const spaceTargets = new URLSearchParams(location.search || '').getAll('space');
  let requestedSpace = spaceTargets.length === 1 && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(spaceTargets[0]) ? spaceTargets[0] : null;
  let tourQuery = requestedTour ? '?tour=' + encodeURIComponent(requestedTour) + (requestedPanel ? '&panel=insights' : '') : requestedSpace ? '?space=' + encodeURIComponent(requestedSpace) : '';
  let focusedTourForUser = null;
  // The walkthrough the link asked for, or, once a later version replaced it, that
  // walkthrough's current version. Worked out again on every desk load.
  let deskTarget = requestedTour;
  // Another office's referral link (/account?ref=<code>). The code only names that
  // office; it is kept for this browser session so it survives signing in, and it is
  // recorded only when the new office's owner presses Record (claim_workspace_referral).
  const REFERRAL_CODE = /^[0-9a-f]{12}$/;
  const REFERRAL_KEY = 'veylet-referred-by';
  const referralTargets = new URLSearchParams(location.search || '').getAll('ref');
  const referralFromLink = !APP_MODE && referralTargets.length === 1 && REFERRAL_CODE.test(referralTargets[0].toLowerCase())
    ? referralTargets[0].toLowerCase() : null;
  function referredKept() {
    try { const kept = window.sessionStorage?.getItem(REFERRAL_KEY); return kept && REFERRAL_CODE.test(kept) ? kept : null; } catch { return null; }
  }
  let referredBy = APP_MODE ? null : referralFromLink || referredKept();
  if (referralFromLink) { try { window.sessionStorage?.setItem(REFERRAL_KEY, referralFromLink); } catch { /* this page load still has it */ } }
  // Signing in to accept a team invite (/join sends the person here as /account?join=1):
  // the email link comes back through /auth/callback?join=1, and either way a signed-in
  // session goes straight back to /join, which keeps the invite itself out of every address.
  const joinReturn = !APP_MODE && new URLSearchParams(location.search || '').get('join') === '1';
  // The edition a sign-in belongs to (App Review): the app's pages (/app/account) name no
  // price, so an email link sent from there comes back there, never to the priced desk. The
  // edition rides in the link's own address (app=1, with ?tour= and ?join=), and in this
  // browser session as a fallback; /auth/callback reads either.
  const AUTH_EDITION_KEY = 'veylet-auth-edition';
  const authParams = new URLSearchParams(location.search || '');
  const appJoin = APP_MODE && authParams.get('join') === '1';
  function authCallbackQuery() {
    const parts = [];
    if (APP_MODE) parts.push('app=1');
    if (joinReturn || appJoin) parts.push('join=1');
    else if (requestedTour) { parts.push('tour=' + encodeURIComponent(requestedTour)); if (requestedPanel) parts.push('panel=insights'); }
    else if (requestedSpace) parts.push('space=' + encodeURIComponent(requestedSpace));
    return parts.length ? '?' + parts.join('&') : '';
  }
  function authEditionKeep() {
    try { if (APP_MODE) window.sessionStorage?.setItem(AUTH_EDITION_KEY, 'app'); else window.sessionStorage?.removeItem(AUTH_EDITION_KEY); } catch { /* the link's address carries it */ }
  }
  function authReturnsToApp() {
    if (authParams.get('app') === '1') return true;
    try { return window.sessionStorage?.getItem(AUTH_EDITION_KEY) === 'app'; } catch { return false; }
  }
  // Where a landed email link goes: the edition it began in, keeping ?tour= and ?join=.
  function authReturnPath() {
    if (!authReturnsToApp()) return joinReturn ? '/join' : '/account' + tourQuery;
    try { window.sessionStorage?.removeItem(AUTH_EDITION_KEY); } catch { /* nothing kept */ }
    const parts = [];
    if (requestedTour) { parts.push('tour=' + encodeURIComponent(requestedTour)); if (requestedPanel) parts.push('panel=insights'); }
    else if (requestedSpace) parts.push('space=' + encodeURIComponent(requestedSpace));
    if (authParams.get('join') === '1') parts.push('join=1');
    return '/app/account' + (parts.length ? '?' + parts.join('&') : '');
  }
  // Back to where this sign-in began, signed out: the page and query that build the same
  // authCallbackQuery(), so a second try returns to the same tour, invite and edition.
  function authRetryPath() {
    const parts = [];
    if (authParams.get('join') === '1') parts.push('join=1');
    else if (requestedTour) { parts.push('tour=' + encodeURIComponent(requestedTour)); if (requestedPanel) parts.push('panel=insights'); }
    else if (requestedSpace) parts.push('space=' + encodeURIComponent(requestedSpace));
    return (authReturnsToApp() ? '/app/account' : '/account') + (parts.length ? '?' + parts.join('&') : '');
  }
  const APPLE_UNAVAILABLE = 'Apple sign-in isn’t available right now. Use email instead.';
  // What Apple or Supabase said on the way back (?error= or #error=), in fixed words. The
  // description itself is never shown: anyone can put words in a link.
  function authReturnProblem() {
    const hash = new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
    const said = ['error', 'error_code', 'error_description'].map(key => authParams.get(key) || hash.get(key) || '').join(' ').trim().toLowerCase();
    if (!said) return null;
    if (/otp_expired|expired/.test(said)) return 'That sign-in link has expired or was already used. Sign in again for a new one.';
    if (/cancel/.test(said)) return 'Sign-in was cancelled. Nothing changed. Sign in again when you’re ready.';
    if (/provider_disabled|provider is not enabled|unsupported provider|oauth_provider_not_supported/.test(said)) return APPLE_UNAVAILABLE;
    return 'Sign-in did not complete. Sign in again, or use email instead.';
  }
  function referredForget() {
    referredBy = null;
    try { window.sessionStorage?.removeItem(REFERRAL_KEY); } catch { /* nothing kept to clear */ }
  }
  function takeAuthHandoffCode() {
    try {
      if (location.pathname.startsWith('/auth/')) return '';
      const rawHash = String(location.hash || '').replace(/^#/, '');
      if (!rawHash) return '';
      const rawCode = (new URLSearchParams(rawHash).get('handoff') || '').trim();
      if (!rawCode) return '';
      // Scrub immediately so the single-use 30 s code never lingers in URL or history.
      const cleanUrl = (location.pathname || '') + (location.search || '');
      const hist = typeof history !== 'undefined' && history?.replaceState ? history : window.history;
      try { hist?.replaceState?.(null, '', cleanUrl); } catch { /* ignore */ }
      if (rawCode.length > 2048 || /[\s]/.test(rawCode)) return '';
      return rawCode;
    } catch {
      return '';
    }
  }
  const viewStatsCache = new Map();
  let lastHostingRows = null;
  const authHandoffCode = takeAuthHandoffCode();
  let authHandoffFailed = false;
  async function exchangeAuthHandoff(client, code) {
    if (!code || !client?.auth || typeof client.auth.setSession !== 'function') return null;
    const fetchFn = window.fetch || (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) { authHandoffFailed = true; return null; }
    let endpoint = '';
    try {
      const parsed = new URL(String(window.VEYLET_HOOKS?.url || 'https://hooks.veylet.com'));
      const loopback = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
      if (parsed.protocol !== 'https:' && !loopback) { authHandoffFailed = true; return null; }
      endpoint = parsed.origin + '/auth/handoff/exchange';
    } catch {
      authHandoffFailed = true;
      return null;
    }
    try {
      const reply = await settled(Promise.resolve().then(() =>
        fetchFn(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ code }),
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        })
      ), 15000);
      if (reply.timedOut || reply.error || !reply.value?.ok) { authHandoffFailed = true; return null; }
      const body = await reply.value.json().catch(() => null);
      const accessToken = typeof body?.access_token === 'string' ? body.access_token : '';
      const refreshToken = typeof body?.refresh_token === 'string' ? body.refresh_token : '';
      if (!accessToken || !refreshToken) { authHandoffFailed = true; return null; }
      const applied = await settled(Promise.resolve().then(() =>
        client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      ), 15000);
      if (failed(applied)) { authHandoffFailed = true; return null; }
      return applied.value?.data?.session || null;
    } catch {
      authHandoffFailed = true;
      return null;
    }
  }

  // A tour's state belongs in a pill, not in a sentence nobody reads twice. The
  // words are the render-status contract's, the same in the app (property-3d-studio
  // docs/render-status-contract-20260925.md, "After review, and one vocabulary"):
  // a draft is at its automatic quality check (Rendering, step 5), a processing job is
  // rendering; no person checks a walkthrough. A ready walkthrough's
  // chip waits for its review answer (Ready for your review, Sharing off) or its
  // link (Live, Hosting ended).
  const TOUR_STATE = {
    draft: { label: 'Rendering', tone: 'busy' },
    processing: { label: 'Rendering', tone: 'busy' },
    revoked: { label: 'Unavailable', tone: 'quiet' },
  };
  // The contract's words after review, said once each.
  const LIVE_SAID = 'Live. Anyone with the link can open it.';
  const LIVE_LINE = 'Anyone with the link can open it.';
  // Approved and never shared: what turning sharing on does, never said as if it were already on.
  const UNSHARED_LINE = 'Turning sharing on makes a link, QR code and embed code that anyone can open.';
  const READY_TITLE = 'Ready for your review';
  const SHARE_UNCONFIRMED = 'Approved. Sharing didn’t turn on. Try again.';
  // Paused sharing keeps the link (pause_tour_share / resume_tour_share). The tours
  // Worker caches a link's lookup for up to 50 s, so a pause or a resume reaches
  // viewers within a minute, and the words say so.
  const PAUSED_LINE = 'Paused. Within a minute, the link, embed and QR show "not available" until you resume; the link stays the same.';
  const PAUSED_SAID = 'Sharing paused. Resume sharing opens the same link again.';
  const RESUMED_SAID = 'Sharing resumed. Within a minute, the same link, embed and QR open the walkthrough again.';
  const PAUSE_HINT = 'Stops the link, embed and QR for now and keeps the same link, so printed QR codes work again when you resume.';
  // Where each link is handed out, so the walkthrough's views can say which one was
  // opened (record_tour_view's src). The token stays the only secret in the link.
  const LISTING_BASE = 'https://veylet.com/tour?t=';
  function tagged(url, src) { return url + '&src=' + src; }
  // enable_tour_share's refusals (20260920120000, 20260923150000), by the words it
  // raises: "Approved. Sharing waits for {reason}." and the one fix for it.
  // The listing gate's two (release-2 drafts, not released) also refuse resume_tour_share
  // and request_listing_exports; their fix is the listing's question or consent form.
  // "tour uploader membership is no longer active" is retired (walkthroughs belong to the
  // office, draft 20260926126000): an old backend's refusal reads as the generic one.
  const SHARE_REFUSALS = [
    ['review this tour before sharing', 'review'],
    ['sharing permission required', 'permission'],
    ['occupancy not declared', 'occupancy'],
    ['tenant consent required', 'consent'],
    // Property variety (launch review #10, 26 September 2026): a business or workplace
    // recorded as its own occupancy value, blocked on the business's own written permission.
    ['business permission required', 'business'],
    // The office's plan ended more than 14 days ago (hosting enforcement, draft 20260926132000).
    ['restart your plan to share this walkthrough', 'plan'],
  ];
  const SHARE_WAITS = {
    review: 'a fresh review of this version',
    permission: 'someone with sharing permission',
    occupancy: 'you to say whether anyone lives here',
    consent: 'the tenant’s signed consent',
    business: 'the business’s written permission',
  };
  // Approvals whose sharing did not turn on, until their card is drawn again.
  const sharePending = new Map();
  // Each walkthrough's state chip, so a space's render status can stand in for it.
  const tourChips = new Map();
  // Each drawn walkthrough's review answer (get_tour_review), for the next step.
  const tourApproval = new Map();
  let renderCovered = new Map();

  let lastEmail = '';
  let lastRoleIntent = 'owner';
  let currentUserId = null;
  // The signed-in email and when the account was first confirmed: the email
  // preferences use them to find a tick given on the sign-in form.
  let currentUserEmail = '';
  let currentUserConfirmedAt = null;
  let deskVersion = 0;
  let authVersion = 0;
  let signInVersion = 0;
  let verifyingCode = false;
  let savingSpace = false;
  let resendTimer = null;
  // Feedback belongs beside the control that caused it. The page-level status
  // stays the single live region; a row repeats the text where the person is looking.
  let rowNotice = null;
  let lastDesk = null;
  let deskDirty = false;
  // When this account's spaces were last drawn from a successful read: offline, the
  // desk stays as it was and says how old it is.
  let deskShownAt = 0;
  // A desk read in flight. A reload of a drawn desk reads first and redraws only
  // when the read works, so a lost connection never empties the page.
  let deskReadVersion = 0;
  // The release review is the desk's real job, so the guidance opens it rather
  // than dropping the reader beside a closed disclosure. Rebuilt every load.
  const reviewOpeners = new Map();
  let pollTimer = null;
  let realtimeChannel = null;
  let realtimeUserId = null;
  let realtimeRefreshTimer = null;
  let realtimeRenderTimer = null;
  let realtimeLastDeskAt = 0;
  let realtimeLastRenderAt = 0;
  const REALTIME_COOLDOWN_MS = 500;
  const updatedEl = document.getElementById('account-updated');
  const exportButton = document.getElementById('account-export');

  const generalLocationProblem = (value) => window.VeyletPlace.generalLocationProblem(value);

  /** Turn a provider error into something a person can act on. */
  function signInProblem(error, phase) {
    const message = String((error && (error.message || error.error_description)) || '').toLowerCase();
    const status = (error && (error.status || error.code)) || '';
    if (message.includes('rate') || message.includes('too many') || status === 429) {
      return 'Too many sign-in emails have been requested for that address. Wait about an hour and try again — the six-digit code in the email you already have still works.';
    }
    // Address problems are about the request, not about a code the person never received.
    if (message.includes('validate email') || message.includes('invalid format') || message.includes('unable to validate')) {
      return 'That email address was rejected. Check it for a typo and try again.';
    }
    if (phase === 'code') {
      return 'That code is wrong or has expired. Send a new link, or use the six-digit code from the newest email.';
    }
    return 'Could not send the link. Check the email address and try again.';
  }

  function startResendCooldown(seconds) {
    if (!verifyResend) return;
    let remaining = seconds;
    verifyResend.disabled = true;
    verifyResend.textContent = `Send a new link (${remaining}s)`;
    if (resendTimer) clearInterval(resendTimer);
    resendTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(resendTimer);
        resendTimer = null;
        verifyResend.disabled = verifyingCode;
        verifyResend.textContent = 'Send a new link';
        return;
      }
      verifyResend.textContent = `Send a new link (${remaining}s)`;
    }, 1000);
  }

  function stopResendCooldown() {
    if (resendTimer) clearInterval(resendTimer);
    resendTimer = null;
    if (verifyResend) {
      verifyResend.disabled = false;
      verifyResend.textContent = 'Send a new link';
    }
  }

  // Email requests can finish after another tab signs in or the person changes
  // their email. Retire that intent before allowing any response to update UI.
  function resetSignInAttempt() {
    signInVersion += 1;
    verifyingCode = false;
    lastEmail = '';
    lastRoleIntent = 'owner';
    stopResendCooldown();
    if (signInSubmit) signInSubmit.disabled = false;
    if (verifySubmit) verifySubmit.disabled = false;
    if (verifyRestart) verifyRestart.disabled = false;
    verifyForm?.reset();
  }

  async function requestLink(email, roleIntent = lastRoleIntent) {
    authEditionKeep();
    const result = await settled(
      supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: 'https://veylet.com/auth/callback' + authCallbackQuery(),
          data: { role_intent: roleIntent === 'operator' ? 'operator' : 'owner' },
        },
      })
    );
    return result.error || (result.value && result.value.error) || (result.timedOut ? new Error('timeout') : null);
  }

  function setStatus(value) {
    const copied = journey && /\bcopied\b/i.test(value || '') && !/not|couldn|could not|failed/i.test(value);
    if (copied) journey.toast(document, value);
    if (statusEl) statusEl.textContent = copied ? '' : value;
    return copied;
  }

  /**
   * A request can fail because the session died rather than because the call was
   * wrong. Those need sign-in, not a retry, so they are classified separately.
   */
  function sessionGone(result) {
    const candidates = [result && result.error, result && result.value && result.value.error];
    return candidates.some((error) => {
      if (!error) return false;
      const text = String(error.message || error.error_description || '').toLowerCase();
      const code = String(error.code || error.status || '');
      return (
        code === '401' ||
        code === 'PGRST301' ||
        text.includes('jwt expired') ||
        text.includes('invalid jwt') ||
        text.includes('token is expired') ||
        text.includes('not signed in') ||
        text.includes('refresh token')
      );
    });
  }

  /*
   * Offline is not an outage. The browser saying so (navigator.onLine false), or a
   * read that never reached the server (fetch's network TypeError, which supabase-js
   * reports as "TypeError: Failed to fetch" and similar), keeps the last status on
   * the page with its time. A server's own error keeps its own words.
   */
  const NETWORK_WORDS = /failed to fetch|networkerror|network request failed|load failed|fetch failed|network connection was lost|internet connection appears to be offline/i;
  function offlineNow() {
    try { return typeof navigator !== 'undefined' && navigator?.onLine === false; } catch { return false; }
  }
  function networkFailed(result) {
    return [result?.error, result?.value?.error].some(error => {
      if (!error) return false;
      const text = String(error.message || '');
      return (error.name === 'TypeError' || /TypeError|FetchError/.test(text)) && NETWORK_WORDS.test(text);
    });
  }
  function offlineWords(at) {
    return at ? 'You’re offline. Showing the status from ' + new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + '.'
      : 'You’re offline. Your spaces load when you’re back online.';
  }

  function sessionHeading(signedIn) {
    const title = document.getElementById('account-title');
    const intro = document.getElementById('account-intro');
    const access = document.getElementById('account-access-note');
    // "Sign in" is where a signed-in person already is. Say where they are.
    const navLink = document.querySelector?.('header nav a[aria-current="page"]');
    if (navLink) navLink.textContent = signedIn ? 'Account' : 'Sign in';
    // Signed in, the page is the account; "Your walkthroughs" heads its work
    // section, so the page heading does not repeat it.
    if (title) title.textContent = signedIn ? 'Your account.' : 'Sign in to your account.';
    if (intro) intro.textContent = signedIn ? (APP_MODE ? 'Check your walkthroughs, review them and share them.' : 'Save a space, check its progress and share the reviewed walkthrough.')
      : joinReturn ? 'Sign in to accept your team invite. Use the email address the invite was sent to.' : 'Use the same sign-in on the website and capture app: Apple, or the same email.';
    if (access) access.hidden = signedIn;
    // On the desk each view has its own heading; the page heading is for the sign-in screen.
    deskChrome(signedIn);
    if (deskBar) { if (title) title.hidden = signedIn; if (intro) intro.hidden = signedIn; }
    if (!signedIn) { try { if (typeof document.title === 'string' && viewEls.size) document.title = 'Account — Veylet'; } catch { /* a title is a courtesy */ } }
    // Arrived through another office's link: one line at the sign-in gate; the desk records it after sign-in.
    const referred = document.getElementById('account-referred');
    if (referred) {
      referred.textContent = referredBy ? 'An office referred you to Veylet. When your office first pays, you and that office each get ' +
        REFERRAL_ROOMS + ' bonus rooms.' : '';
      referred.hidden = signedIn || !referredBy;
    }
  }
  function showSignedOut(message) {
    sessionChecked();
    activity?.setUser(null); journey?.clearToast(document);
    needsCtx = null; needsDraw(); planLineSay('');
    stopPolling(); stopRealtime(); closeCaptureHandoffDialog(); lastDesk = null; lastHostingRows = null; rowNotice = null; deskShownAt = 0;
    sharePending.clear(); tourChips.clear(); tourApproval.clear(); renderCovered = new Map();
    listingGates.clear(); gateNotices.clear(); gateFocus = null;
    clientsHide();
    teamHide();
    emailHide();
    methodsHide();
    if (updatedEl) updatedEl.textContent = '';
    resetSignInAttempt();
    sessionHeading(false);
    currentUserId = null;
    currentUserEmail = ''; currentUserConfirmedAt = null;
    focusedTourForUser = null;
    deskVersion += 1;
    list?.replaceChildren();
    nextStep?.replaceChildren();
    planBody?.replaceChildren();
    planPanel?.setAttribute('aria-busy', 'false');
    planCapacityRefresh = null; planRoomsLimit = null; planRoomsWorkspaceID = null;
    trialHide();
    expressHide();
    renderForget();
    packsHide();
    referralHide();
    deletionPanel?.replaceChildren();
    deletionPanel?.setAttribute('aria-busy', 'false');
    if (signInForm) {
      signInForm.dataset.awaitingCode = 'no';
      signInForm.hidden = false;
    }
    if (verifyForm) verifyForm.hidden = true;
    if (home) home.hidden = true;
    signupTipsOffer(supabase);
    setStatus(message);
  }

  function pill(text, tone) {
    const span = document.createElement('span');
    span.className = 'pill' + (tone ? ' pill-' + tone : '');
    span.textContent = text;
    return span;
  }

  /* A walkthrough is one job for the account, whatever number of packages it
   * takes. A correction the studio recorded is a later version of the same
   * walkthrough (walkthrough_id, revision); a version a later approved one
   * replaced (superseded_at) is not shown. Before the lineage columns exist,
   * every tour is version 1 of its own walkthrough. */
  function walkthroughOf(tour) { return typeof tour?.walkthrough_id === 'string' && tour.walkthrough_id ? tour.walkthrough_id : tour?.id; }
  function revisionOf(tour) { return Number.isInteger(tour?.revision) && tour.revision >= 1 ? tour.revision : 1; }
  // The short reference the studio, the corrections email and this desk all use.
  function walkthroughRef(tour) { return 'walkthrough ' + String(walkthroughOf(tour) || '').slice(0, 8); }

  // Owner decision 26 September 2026: live while the office's plan is active; 14
  // days after it ends the link goes offline until the plan restarts (same link).
  // The member hosting read's state when get_tour_hosting carries it, else derived
  // from plan_active and the day the plan ended, which the plan panel reads.
  let deskPlanEndedAt = null;
  // Live cards whose words depend on that day: refreshed once the plan answers.
  const hostingCards = new Map();
  function hostingPhase(row, now = Date.now()) {
    if (!row || typeof row !== 'object' || !row.released_at) return null;
    return window.VeyletSharing?.hostingState?.(row, now, deskPlanEndedAt)?.state || null;
  }
  // Offline: the plan ended more than 14 days ago. The card keeps its controls.
  // A shared walkthrough's chip: Live, "Offline on {date}" once the plan has ended and its
  // offline day is known (never a green Live then), or Offline.
  function hostingChip(row, now = Date.now()) {
    const state = row && typeof row === 'object' && row.released_at ? window.VeyletSharing?.hostingState?.(row, now, deskPlanEndedAt) : null;
    if (state?.state === 'offline') return { label: 'Offline', tone: 'quiet' };
    const day = state?.state === 'offline_on' && state.date ? window.VeyletSharing.hostingDate(state.date) : '';
    return day ? { label: 'Offline on ' + day, tone: 'busy' } : { label: 'Live', tone: 'good' };
  }
  // One state chip per walkthrough, first in its row. A later answer (its review)
  // replaces it; a space's render status that already says the same words hides it.
  function tourChip(tour, text, tone) {
    const entry = tourChips.get(tour.id);
    if (!entry) return;
    const chip = text ? pill(text, tone) : null;
    if (chip) chip.dataset.chip = 'state';
    const rest = [...entry.row.children].filter(child => child.dataset?.chip !== 'state');
    entry.row.replaceChildren(...(chip ? [chip] : []), ...rest);
    entry.chip = chip;
    chipsSync();
  }
  function chipsSync() {
    for (const [id, entry] of tourChips) {
      if (entry.chip) entry.chip.hidden = renderCovered.get(id) === entry.chip.textContent;
    }
  }
  // A link kept but paused (tours.share_paused_at, set by pause_tour_share).
  function sharePaused(tour) { return Boolean(tour?.share_token) && Boolean(tour?.share_paused_at); }
  // The hosting line in the words the app uses. The pages the app opens state no
  // amount: a sentence that names one is left out there.
  function hostingWords(row, live) {
    const line = window.VeyletSharing.hostingLine(row, live, Date.now(), { app: APP_MODE, planEndedAt: deskPlanEndedAt, office: officeLabel(row?.property_id) });
    if (!APP_MODE || !/\$/.test(line)) return line;
    return (line.replace(/\s*\([^)]*\$[^)]*\)/g, '').match(/[^.]+\./g) || []).filter(sentence => !/\$/.test(sentence)).join('').trim();
  }
  function tourMeta(tour, hosting) {
    const wrap = document.createElement('p');
    wrap.className = 'tour-meta-row';
    tourChips.set(tour.id, { row: wrap, chip: null });
    // A walkthrough whose link works is live; that one word is its state. A ready
    // one without a link waits for its review answer before it says anything.
    let state = null;
    if (tour.status === 'ready' && sharePaused(tour)) state = { label: 'Paused', tone: 'quiet' };
    else if (tour.status === 'ready' && tour.share_token) state = hostingChip(hosting);
    else if (tour.status !== 'ready') state = TOUR_STATE[tour.status] || null;
    if (state) { const chip = pill(state.label, state.tone); chip.dataset.chip = 'state'; wrap.append(chip); tourChips.get(tour.id).chip = chip; }
    if (revisionOf(tour) > 1) wrap.append(pill('Correction', 'quiet'));
    if (tour.created_at) {
      const when = document.createElement('span');
      when.className = 'tour-when';
      // Same day format as the hosting line on this card, so two dates never disagree in style.
      const added = window.VeyletSharing?.hostingDate?.(tour.created_at);
      if (added) { when.textContent = 'Added ' + added; wrap.append(when); }
    }
    return wrap;
  }

  /*
   * One-press approval (owner decision 26 September 2026; draft 20260926128000): the review
   * shows the quality check's advice, then ONE required tick, then Approve and share. The new
   * server takes p_checks {right_to_share: true} and no permission parameters (they default to
   * null there; false refuses). A server that still wants the five attestations answers that
   * call with its own refusal ("complete every quality and permission check before approval"),
   * or, since its two permission parameters have no defaults, PGRST202 (no function takes
   * those arguments); the desk then sends the old shape, five checks and both permissions
   * true, which is what the one tick stands for, so the same screen works on both servers.
   */
  const RIGHT_TO_SHARE = 'I have the right to share this walkthrough.';
  const REVIEW_CHECKS_NEW = Object.freeze({ right_to_share: true });
  const REVIEW_CHECKS_OLD = Object.freeze({ coverage: true, alignment: true, navigation: true, privacy: true, mobile: true });
  function reviewOldShapeRefusal(result) {
    const error = result?.value?.error || null;
    return Boolean(error) && /complete every quality and permission check/i.test(String(error.message || ''));
  }
  /*
   * Needs you: what waits on the reader, one line each with its one action, from the
   * same records as the cards below (a review answer, a hosting state, a status). Up
   * to three rows show; the rest sit behind "n more". Only the first row's button is
   * filled. With nothing waiting, the next step below speaks instead. A row never
   * approves, shares or buys: it opens the place where that is done.
   */
  const NEEDS_SHOWN = 3;
  let needsCtx = null, needsMore = false;
  const possessive = name => name + (/s$/i.test(name) ? '’' : '’s');
  function needsRows() {
    if (!needsCtx || needsCtx.pending) return [];
    const { properties, rows, items, roles, hosting } = needsCtx;
    const visible = rows.filter(row => items.has(row.id));
    const spaceOf = row => properties.find(space => space.id === row.property_id) || null;
    const nameOf = row => { const title = spaceOf(row)?.title; return typeof title === 'string' && title.trim() ? title.trim() : 'A walkthrough'; };
    // Two walkthroughs of one space are told apart by the day they were added.
    const named = row => {
      const twin = visible.some(other => other !== row && other.property_id === row.property_id);
      const added = twin ? window.VeyletSharing?.hostingDate?.(row.created_at) : '';
      return nameOf(row) + (added ? ' (added ' + added + ')' : '');
    };
    const openCard = (row, control) => () => {
      if (!spaceGo(row.property_id)) viewGo('walkthroughs');
      const item = items.get(row.id);
      const inner = control ? item.querySelector?.('[data-control="' + control + '"]:not([hidden])') : null;
      if (!inner) item.tabIndex = -1;
      (inner || item).focus({ preventScroll: true }); item.scrollIntoView({ block: 'start', behavior: 'auto' });
    };
    const waiting = row => row.status === 'ready' && !row.share_token;
    const out = [];
    for (const row of visible) {
      if (!waiting(row) || !tourApproval.has(row.id) || tourApproval.get(row.id) === true) continue;
      const reviews = ['owner', 'reviewer'].includes(roles?.get(spaceOf(row)?.workspace_id));
      out.push(reviews ? { kind: 'review', name: named(row), words: 'is ready for your review', label: 'Review walkthrough',
        run: () => { openCard(row)(); reviewOpeners.get(row.id)?.(); } }
        : { kind: 'review', name: named(row), words: 'is ready for the workspace owner’s review', label: 'Open its card', run: openCard(row) });
    }
    // An ended plan: its live walkthroughs, counted per office and day.
    const ending = new Map();
    for (const row of visible) {
      if (row.status !== 'ready' || !row.share_token) continue;
      const state = hosting ? hosting.get(row.id) || null : null;
      const phase = hostingPhase(state);
      if (phase !== 'offline' && phase !== 'offline_on') continue;
      const date = window.VeyletSharing.hostingState(state, Date.now(), deskPlanEndedAt)?.date;
      const day = date ? window.VeyletSharing.hostingDate(date) : '';
      const office = officeIdOfProperty.get(row.property_id) || '';
      const key = [office, phase, day].join('|');
      if (!ending.has(key)) ending.set(key, { phase, day, office, rows: [] });
      ending.get(key).rows.push(row);
    }
    for (const group of ending.values()) {
      const many = group.rows.length > 1;
      const officeName = group.office && officeNames.has(group.office) ? officeNames.get(group.office) : '';
      const when = group.phase === 'offline' ? (many ? 'have been' : 'has been') + ' offline' + (group.day ? ' since ' + group.day : '')
        : group.day ? (many ? 'go' : 'goes') + ' offline on ' + group.day : (many ? 'go' : 'goes') + ' offline soon';
      // Where Restart plan lands when the Plan view shows another office: said here, once.
      const route = APP_MODE || !planAnswered ? 'panel' : restartRoute(group.rows[0]);
      const shown = planShownOffice ? officeNames.get(planShownOffice) || 'another office' : '';
      out.push({ kind: 'plan', name: many ? group.rows.length + ' walkthroughs' : named(group.rows[0]),
        note: route === 'switch' ? 'The Plan view shows ' + shown + ', not this office. Restart plan opens it so you can make this your main office.'
          : route === 'offer' ? 'The Plan view shows ' + shown + ', not this office. Restart plan opens the offer instead.' : '',
        words: when + ': ' + (officeName ? possessive(officeName) + ' plan has ended' : 'the plan has ended'),
        label: APP_MODE ? 'Open its card' : 'Restart plan', run: APP_MODE ? openCard(group.rows[0]) : () => restartPlanFor(group.rows[0]) });
    }
    // Approved and never shared. Sharing that was turned off on purpose is not a job waiting.
    for (const row of visible) {
      if (!waiting(row) || tourApproval.get(row.id) !== true) continue;
      const gate = gateBlock(row.property_id);
      if (gate && gateCanOpen(row.property_id)) {
        out.push({ kind: 'share', name: named(row), words: 'is approved; sharing waits for ' + (SHARE_WAITS[gate] || 'one more answer'),
          label: gateFixLabel(gate), run: () => { if (!spaceGo(row.property_id)) viewGo('walkthroughs'); gateOpen(row.property_id, gate); } });
      } else if (!(hosting && hosting.get(row.id)?.released_at)) {
        out.push({ kind: 'share', name: named(row), words: 'is approved, not shared yet', label: 'Go to sharing', run: openCard(row, 'share-on') });
      }
    }
    for (const row of visible) {
      if (row.status === 'revoked') out.push({ kind: 'problem', name: named(row), words: 'is unavailable for new access', label: 'Open its card', run: openCard(row) });
    }
    return out;
  }
  function needsDraw() {
    if (!needsEl || !needsList) return;
    const rows = needsRows();
    needsEl.hidden = rows.length === 0;
    addSpaceLeads = Boolean(needsCtx) && rows.length === 0 && needsCtx.rows.length === 0 && needsCtx.properties.length > 0; addSpaceSync();
    // One place says what is next: the rows when something waits, else the next step.
    if (nextStep) nextStep.hidden = rows.length > 0;
    if (rows.length <= NEEDS_SHOWN) needsMore = false;
    const nodes = rows.map((row, index) => {
      const item = document.createElement('li'); item.className = 'needs-row'; item.dataset.need = row.kind;
      item.hidden = index >= NEEDS_SHOWN && !needsMore;
      const words = document.createElement('p'); words.className = 'needs-words';
      const name = document.createElement('strong'); name.textContent = row.name;
      const rest = document.createElement('span'); rest.textContent = ' ' + row.words + '.';
      words.append(name, rest);
      if (row.note) { const note = document.createElement('span'); note.className = 'needs-note'; note.textContent = ' ' + row.note; words.append(note); }
      const act = button(row.label, row.run);
      act.className = index === 0 ? 'tour-action tour-action-primary' : 'tour-action'; act.dataset.control = 'needs-' + row.kind;
      item.append(words, act);
      return item;
    });
    if (rows.length > NEEDS_SHOWN) {
      const rest = rows.length - NEEDS_SHOWN;
      const item = document.createElement('li'); item.className = 'needs-more';
      const toggle = button(needsMore ? 'Show fewer' : rest + ' more', () => { needsMore = !needsMore; needsDraw(); needsList.querySelector?.('.needs-more button')?.focus?.({ preventScroll: true }); });
      toggle.className = 'tour-disclosure'; toggle.dataset.control = 'needs-more';
      toggle.setAttribute('aria-expanded', needsMore ? 'true' : 'false');
      item.append(toggle); nodes.push(item);
    }
    needsList.replaceChildren(...nodes);
  }
  // The plan in one line above the list, in the Plan view's own words, with the way there.
  function planLineSay(text) {
    if (!planLine) return;
    if (!text) { planLine.replaceChildren(); planLine.hidden = true; return; }
    const words = document.createElement('span'); words.className = 'plan-line-words'; words.textContent = text;
    const link = document.createElement('a'); link.className = 'text-link'; link.href = '#plan'; link.textContent = 'Plan details';
    planLine.replaceChildren(words, link); planLine.hidden = false;
  }
  // `extra`: a secondary link beside the action ({ label, href, control }), never filled.
  function guide(title, body, label, action, extra = null) {
    if (!nextStep) return;
    // The heading carries the panel; a tracked-caps kicker above it says nothing.
    const heading = document.createElement('h2'); heading.textContent = title;
    const detail = document.createElement('p'); detail.textContent = body;
    nextStep.replaceChildren(heading, detail);
    if (!label) return;
    // The app's pages link only to one another: a page on the public site is left out.
    if (typeof action === 'string' && APP_MODE && !action.startsWith('/app/')) return;
    if (typeof action === 'string') {
      const link = document.createElement('a'); link.className = 'button button-ghost'; link.href = action; link.textContent = label; nextStep.append(link);
    } else nextStep.append(button(label, action));
    if (extra) nextStep.append(extensionLinkNode(extra));
  }

  /*
   * The empty desk's first card (design spec v2, 6.16 and 3.8): the sample walkthrough as a
   * buyer sees it (/handoff?sample=1), labelled as a sample, carrying this person's own
   * contact card the way the Team view's "Open sample walkthrough with your card" link does:
   * the card this page already read for them, otherwise their sign-in email. An empty desk
   * asks the backend for nothing more. Its link is quiet: Add your first space stays the one
   * filled button. Not in the app, whose pages link only to one another.
   */
  function sampleDraw(show) {
    if (!sampleEl) return;
    const share = window.VeyletSharing;
    if (!show || APP_MODE || typeof share?.appraisalPreviewUrl !== 'function') { sampleEl.hidden = true; sampleEl.replaceChildren(); return; }
    const poster = document.createElement('img'); poster.className = 'sample-poster';
    poster.alt = ''; poster.width = 1600; poster.height = 900; poster.decoding = 'async'; poster.hidden = true;
    const media = document.createElement('div'); media.className = 'sample-media';
    const status = document.createElement('span'); status.setAttribute('role', 'status');
    status.textContent = 'Loading preview…';
    media.append(poster, status);
    poster.addEventListener('load', () => { poster.hidden = false; status.hidden = true; }, { once: true });
    poster.addEventListener('error', () => { status.textContent = 'Preview unavailable'; }, { once: true });
    poster.src = '/samples/eyeful-apartment/poster.webp';
    const label = document.createElement('p'); label.className = 'sample-label';
    const glyph = document.createElement('span'); glyph.className = 'portal'; glyph.setAttribute('aria-hidden', 'true');
    label.append(glyph, 'Sample walkthrough');
    const heading = document.createElement('h2'); heading.className = 'sample-title';
    const link = document.createElement('a'); link.className = 'sample-link'; link.dataset.control = 'sample-walkthrough';
    const saved = clients?.saved || {};
    const card = { ...saved, email: saved.email || currentUserEmail };
    link.href = share.appraisalPreviewUrl(card); link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.textContent = 'See what your buyers get';
    heading.append(link);
    const note = document.createElement('p'); note.className = 'sample-note';
    note.textContent = 'A research apartment, not a client listing. It opens as your buyers see it, with your contact details.';
    const words = document.createElement('div'); words.className = 'sample-words';
    words.append(label, heading, note);
    sampleEl.replaceChildren(media, words); sampleEl.hidden = false;
  }

  // Guidance describes already-visible records. It never approves, uploads,
  // publishes or infers a payment from a tour's status or share token.
  // `desk` carries the roles, hosting rows and whether review answers are still on
  // their way; a ready walkthrough's next step waits for its review answer rather
  // than guessing whether it is approved.
  function guideDesk(properties, rows, production, items, supabase, desk = {}) {
    if (!properties.length) {
      if (APP_MODE) { guide('Start with one space.', 'Create a space in the Veylet app and capture it room by room. Its walkthrough appears here, ready for your review.'); return; }
      guide('Start with one space.', 'Save a name and general location. This prepares your desk for its first capture.', 'Add your first space', () => {
        document.getElementById('account-add-space').open = true; addSpaceSync();
        spaceForm?.querySelector('input[name="title"]')?.focus();
      });
      return;
    }
    const visible = rows.filter(row => items.has(row.id));
    const waiting = row => row.status === 'ready' && !row.share_token;
    // The reader's turn first (a walkthrough to review, then one to share), then as before:
    // live work, the automatic work, the unavailable.
    const order = [row => waiting(row) && tourApproval.get(row.id) !== true, row => waiting(row) && tourApproval.get(row.id) === true,
      row => row.status === 'ready', row => row.status === 'draft', row => row.status === 'processing', row => row.status === 'revoked'];
    const selected = visible.find(row => row.id === deskTarget) || order.flatMap(test => visible.filter(test))[0] || visible[0];
    if (selected) {
      const open = () => { spaceGo(selected.property_id); const item = items.get(selected.id); item.tabIndex = -1; item.focus({ preventScroll: true }); item.scrollIntoView({ block: 'start', behavior: 'auto' }); };
      const hosting = desk.hosting ? desk.hosting.get(selected.id) || null : undefined;
      // A shared walkthrough is finished work, not a job still waiting on you.
      if (selected.status === 'ready' && sharePaused(selected)) {
        guide('Sharing is paused.', 'Its link, embed and QR show "not available" until you resume it from its card below. The link stays the same.', 'Open its sharing controls', open);
        return;
      }
      if (selected.status === 'ready' && selected.share_token) {
        const phase = hostingPhase(hosting);
        // The fix is the plan: the website's filled action goes to the plan panel; the app's
        // pages name no purchase path, so there the line itself says where.
        if (phase === 'offline' || phase === 'offline_on') {
          guide(phase === 'offline' ? 'Your walkthrough is offline.' : 'Your plan has ended.', hostingWords(hosting, true),
            APP_MODE ? 'Open its sharing controls' : 'Restart your plan', APP_MODE ? open : () => restartPlanFor(selected),
            APP_MODE ? null : extensionRequest(selected));
        } else guide('Your walkthrough is live.',
          'Share it from its card below: the link, a QR code or your website’s embed code. Anyone with the link can open it; Turn off sharing, under More then Manage, stops it working.',
          'Open its sharing controls', open);
        return;
      }
      if (waiting(selected)) {
        // Its review has not answered yet: keep "Checking your next step…" until it does.
        if (!tourApproval.has(selected.id) && desk.reviewsPending) return;
        const space = properties.find(row => row.id === selected.property_id);
        const listing = typeof space?.title === 'string' && space.title.trim() ? space.title.trim() : '';
        if (tourApproval.get(selected.id) === true) {
          // Sharing waits for the listing's answer or the tenant's consent: that is the next step.
          const gate = gateBlock(selected.property_id);
          if (gate && gateCanOpen(selected.property_id)) {
            guide(shareWords(gate), gate === 'business' ? GATE_BUSINESS.guide : gate === 'consent' ? GATE_WORDS.guideConsent : GATE_WORDS.guideOccupancy,
              gateFixLabel(gate), () => gateOpen(selected.property_id, gate));
            return;
          }
          if (hosting?.released_at) guide('Sharing is off.', 'The link and embed show "not available" until you turn sharing back on from its card below.', 'Open its sharing controls', open);
          else guide('Approved. Sharing isn’t on yet.', 'Turn sharing on from its card below. Nobody else can see it until you do.', 'Open its sharing controls', open);
          return;
        }
        const reviews = ['owner', 'reviewer'].includes(desk.roles?.get(space?.workspace_id));
        // The same words as the space's render status, for the same press.
        if (reviews) guide((listing || 'Your walkthrough') + ' is ready for your review.', 'Open it, check each stop, then approve and share. Nobody else can see it until you do.', 'Review walkthrough', () => {
          open();
          // Where a review is actually available, open it and land on it.
          reviewOpeners.get(selected.id)?.();
        });
        else guide((listing || 'Your walkthrough') + ' is ready for review.', 'The workspace owner opens it, checks it stop by stop, then approves and shares it.', 'Open walkthrough details', open);
        return;
      }
      const actions = {
        draft: ['Your walkthrough is being built.', 'Rendering and the quality check are automatic. When it’s ready for your review, check it stop by stop and review any flagged areas before approving and sharing. You can open its preview below.', 'Open walkthrough details'],
        processing: ['Your walkthrough is being built.', 'You can leave this page and return later. Leaving does not cancel the work. We’ll email you when it’s ready. Refresh to check for an update.', 'Refresh progress'],
        revoked: ['This walkthrough is unavailable.', 'New access is blocked, so its old links and embeds no longer open it. Email Veylet support for the next step.', APP_MODE ? 'Open walkthrough details' : 'Email Veylet support'],
      };
      const [title, body, label] = actions[selected.status] || ['Check the status with Veylet support.', 'The current walkthrough needs an update from Veylet support before you continue.', 'Open walkthrough details'];
      guide(title, body, label, selected.status === 'processing' ? () => loadDesk(supabase)
        : selected.status === 'revoked' && !APP_MODE ? unavailableMail(selected) : open);
    } else if (failed(production)) {
      guide('Check your capture access.', 'Your space is saved, but production approval could not be checked. Keep your existing capture and refresh before starting production work.', 'Refresh access', () => loadDesk(supabase));
    } else if (production.value?.data === true) {
      guide('Prepare one agreed capture.', 'Use your assessed device and the agreed scope, and check the saved route before you send. Send from the app: it uploads in the background. Check your account for rendering status.', 'See capture preparation', '/start#capture-preparation');
    } else {
      guide('Prepare your first capture.', 'Your space is saved. Use the Veylet app on a LiDAR iPhone or iPad to capture it; the practice room is optional. Send from the app: it uploads in the background. Check your account for rendering status.', 'See your first-walkthrough steps', '/start');
    }
  }
  function button(label, fn) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'tour-action'; el.textContent = label;
    el.addEventListener('click', fn); return el;
  }
  function message(parent, value, className = 'tour-state-help') {
    const p = document.createElement(parent.tagName === 'UL' ? 'li' : 'p'); p.className = className; p.textContent = value; parent.append(p); return p;
  }
  /*
   * A space with nothing captured yet (design spec v2, 6.16). Capture happens only on the
   * phone, so the space offers the app itself: a QR code drawn in this browser by the
   * vendored generator (no QR service is called), which is also a link for a reader already
   * on their iPhone. `lead` says what is missing; the line names the one way on.
   */
  function appCapture(className, lead, lineClass, noteClass) {
    const kit = document.createElement('div'); kit.className = className;
    let svg = '';
    try { svg = window.VeyletQR?.svg ? window.VeyletQR.svg(APP_STORE_URL, { label: 'QR code that opens the Veylet app on the App Store' }) : ''; } catch { svg = ''; }
    const scan = /^<svg[\s>]/.test(svg);
    const store = document.createElement('a'); store.href = APP_STORE_URL; store.dataset.control = 'capture-app';
    if (scan) {
      store.className = 'capture-app-code tour-qr-code'; store.innerHTML = svg;
      store.setAttribute('aria-label', 'Get the Veylet app on the App Store');
    } else { store.className = 'text-link capture-app-link'; store.textContent = 'Get the Veylet app'; }
    const words = document.createElement('div'); words.className = 'capture-app-words';
    const line = document.createElement('p'); line.className = lineClass; line.textContent = 'Capture it with the Veylet app.';
    const note = document.createElement('p'); note.className = noteClass;
    note.textContent = lead + (scan ? ' Scan the code with your iPhone camera to get the app.' : ' Get the app on your iPhone.') + ' Send the capture from it and this space shows its progress.';
    words.append(line, note);
    if (scan) kit.append(store, words); else { words.append(store); kit.append(words); }
    return kit;
  }
  /** Say it once for assistive technology, and once where the action happened. */
  function rowSay(tour, item) {
    const line = document.createElement('p'); line.className = 'tour-row-status'; line.hidden = true;
    item.append(line);
    // A notice about a version that is no longer shown lands on its walkthrough's current version.
    if (rowNotice && (rowNotice.tourId === tour.id || (rowNotice.walkthroughId && rowNotice.walkthroughId === walkthroughOf(tour)))) {
      line.textContent = rowNotice.text; line.hidden = false; rowNotice = null;
    }
    return (value, keepAfterReload = false) => {
      const toasted = setStatus(value);
      line.textContent = toasted ? '' : value; line.hidden = toasted || !value;
      rowNotice = !toasted && keepAfterReload && value ? { tourId: tour.id, text: value } : null;
    };
  }
  function stopPolling() { if (pollTimer) clearTimeout(pollTimer); pollTimer = null; }
  function stopRealtime() {
    if (realtimeRefreshTimer) { clearTimeout(realtimeRefreshTimer); realtimeRefreshTimer = null; }
    if (realtimeRenderTimer) { clearTimeout(realtimeRenderTimer); realtimeRenderTimer = null; }
    const ch = realtimeChannel;
    realtimeChannel = null;
    realtimeUserId = null;
    if (!ch) return;
    try {
      if (typeof supabase?.removeChannel === 'function') void supabase.removeChannel(ch);
      else ch.unsubscribe?.();
    } catch { /* safe teardown */ }
  }
  function scheduleRealtimeRefresh(kind) {
    if (!currentUserId || realtimeUserId !== currentUserId) return;
    if (typeof document.hidden === 'boolean' && document.hidden) return;
    if (offlineNow()) return;
    const now = Date.now();
    if (kind === 'render') {
      const run = () => {
        realtimeLastRenderAt = Date.now();
        if (render && render.ticket === deskVersion) void renderRead();
        else if (!deskDirty) void loadDesk(supabase);
      };
      if (now - realtimeLastRenderAt >= REALTIME_COOLDOWN_MS && !realtimeRenderTimer) { run(); return; }
      if (realtimeRenderTimer) return;
      realtimeRenderTimer = setTimeout(() => {
        realtimeRenderTimer = null;
        if (!currentUserId || realtimeUserId !== currentUserId || (typeof document.hidden === 'boolean' && document.hidden) || offlineNow()) return;
        run();
      }, REALTIME_COOLDOWN_MS);
      return;
    }
    const runDesk = () => {
      if (deskDirty) return;
      realtimeLastDeskAt = Date.now();
      void loadDesk(supabase);
    };
    if (!deskDirty && now - realtimeLastDeskAt >= REALTIME_COOLDOWN_MS && !realtimeRefreshTimer) { runDesk(); return; }
    if (realtimeRefreshTimer) return;
    realtimeRefreshTimer = setTimeout(() => {
      realtimeRefreshTimer = null;
      if (!currentUserId || realtimeUserId !== currentUserId || (typeof document.hidden === 'boolean' && document.hidden) || offlineNow() || deskDirty) return;
      runDesk();
    }, REALTIME_COOLDOWN_MS);
  }
  function startRealtime(userId) {
    if (!userId || !supabase || typeof supabase.channel !== 'function') return;
    if (realtimeUserId === userId && realtimeChannel) return;
    stopRealtime();
    realtimeUserId = userId;
    try {
      const channel = supabase.channel('desk-sync-' + userId);
      if (!channel || typeof channel.on !== 'function') { realtimeUserId = null; return; }
      channel
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tours' }, () => scheduleRealtimeRefresh('tours'));
      if (typeof channel.subscribe === 'function') {
        channel.subscribe(status => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (realtimeChannel === channel) stopRealtime();
          }
        });
      }
      realtimeChannel = channel;
    } catch {
      stopRealtime();
    }
  }
  /*
   * An approved walkthrough's third row: its buttons on the left and, on the right,
   * quiet disclosures (Link, QR code, Website, Insights, Manage). One panel is open
   * at a time, directly under the row; Escape closes it and returns to its button.
   * `opened` runs each time a panel opens, so what an accordion drew or fetched when
   * it opened still waits for that.
   */
  const DECK_ORDER = ['link', 'qr', 'website', 'insights', 'exports', 'manage'];
  const MORE_KEYS = ['manage'];
  /*
   * Keeping place. A refresh redraws every card, so which panel was open on which
   * walkthrough is remembered here (and for this tab, so a reload keeps it too) and
   * opened again as soon as its button is back. Closing a panel forgets it.
   */
  const DECK_KEY = 'veylet-desk-open';
  const deckWanted = new Map();
  try {
    const kept = JSON.parse(window.sessionStorage?.getItem(DECK_KEY) || 'null');
    if (kept && typeof kept === 'object') for (const [id, key] of Object.entries(kept)) if (DECK_ORDER.includes(key)) deckWanted.set(id, key);
  } catch { /* nothing kept */ }
  const deckKeep = () => { try { window.sessionStorage?.setItem(DECK_KEY, JSON.stringify(Object.fromEntries(deckWanted))); } catch { /* this page load still has it */ } };
  // The control that had keyboard focus when the desk was redrawn, by id; it is focused again when it returns.
  let deskFocusWanted = '';
  function deskFocusBack(control) {
    if (!deskFocusWanted || !control || control.id !== deskFocusWanted || control.hidden) return;
    deskFocusWanted = ''; control.focus?.({ preventScroll: true });
  }
  /*
   * A read that only feeds a card far down the list waits until the card is near the
   * screen (or its view is shown). Without IntersectionObserver it runs at once.
   */
  function whenNear(item, run, now = false) {
    if (now || typeof IntersectionObserver !== 'function' || !item) { run(); return; }
    const watch = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      watch.disconnect(); run();
    }, { rootMargin: '600px 0px' });
    watch.observe(item);
  }
  function cardDeck(tour, item) {
    const row = document.createElement('div'); row.className = 'tour-card-row'; row.hidden = true;
    const nav = document.createElement('div'); nav.className = 'tour-disclosures'; nav.hidden = true;
    nav.setAttribute('role', 'group'); nav.setAttribute('aria-label', 'More for this walkthrough');
    const entries = [];
    let actions = null, placed = false;
    // Insights, Videos and stills and Manage sit behind one More when two or more are
    // offered; a lone one stays in the row. More shows their buttons, visible at rest.
    const more = button('More', () => moreSet(more.getAttribute('aria-expanded') !== 'true'));
    more.className = 'tour-disclosure tour-more'; more.dataset.disclosure = 'more'; more.hidden = true;
    more.id = 'tour-more-' + tour.id + '-toggle';
    const moreGroup = document.createElement('div'); moreGroup.className = 'tour-more-group'; moreGroup.hidden = true;
    moreGroup.id = 'tour-more-' + tour.id; moreGroup.setAttribute('role', 'group'); moreGroup.setAttribute('aria-labelledby', more.id);
    more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-controls', moreGroup.id);
    row.append(nav, moreGroup);
    const inMore = entry => MORE_KEYS.includes(entry.key) && entries.filter(each => MORE_KEYS.includes(each.key) && !each.toggle.hidden).length > 1;
    function moreSet(open) {
      more.setAttribute('aria-expanded', open ? 'true' : 'false'); moreGroup.hidden = !open;
      if (!open) for (const entry of entries) if (entry.open && inMore(entry)) set(entry, false);
    }
    const sync = () => {
      const grouped = entries.filter(inMore);
      nav.replaceChildren(...entries.filter(each => !grouped.includes(each)).map(each => each.toggle), more);
      moreGroup.replaceChildren(...grouped.map(each => each.toggle));
      more.hidden = grouped.length === 0;
      if (more.hidden) moreSet(false);
      nav.hidden = !entries.some(entry => !entry.toggle.hidden);
      row.hidden = nav.hidden && !actions;
    };
    const set = (entry, open) => {
      if (open && inMore(entry)) moreSet(true);
      entry.open = open; entry.panel.hidden = !open;
      entry.toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) deckWanted.set(tour.id, entry.key); else if (deckWanted.get(tour.id) === entry.key) deckWanted.delete(tour.id);
      deckKeep();
      if (open && entry.opened) entry.opened();
    };
    // The panel that was open before a refresh or reload opens again once its button is offered.
    const again = entry => {
      if (!entry.toggle.hidden && !entry.open && deckWanted.get(tour.id) === entry.key && !entries.some(each => each.open)) set(entry, true);
      deskFocusBack(entry.toggle);
    };
    const mount = () => { if (!placed) { placed = true; item.append(row); } };
    return {
      row,
      // The card's buttons come first in the row; the row joins the card where they would have.
      place(node) { actions = node; row.replaceChildren(node, nav, moreGroup); mount(); sync(); },
      add(key, label, panel, opened = null) {
        const entry = { key, panel, opened, open: false, toggle: null, show: null };
        const toggle = button(label, () => {
          const open = !entry.open;
          for (const other of entries) if (other.open) set(other, false);
          if (open) set(entry, true);
        });
        toggle.className = 'tour-disclosure'; toggle.dataset.disclosure = key;
        panel.id = 'tour-' + key + '-' + tour.id; toggle.id = panel.id + '-toggle';
        toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', panel.id);
        panel.setAttribute('role', 'group'); panel.setAttribute('aria-labelledby', toggle.id);
        panel.hidden = true;
        // From the row or from inside the panel: Escape closes whichever is open.
        const escape = event => {
          const open = event?.key === 'Escape' ? entries.find(each => each.open) : null;
          if (!open) return;
          event.stopPropagation?.(); set(open, false); open.toggle.focus?.({ preventScroll: true });
        };
        toggle.addEventListener('keydown', escape); panel.addEventListener('keydown', escape);
        entry.toggle = toggle;
        // Shown only once there is something behind it; hiding an open one closes it.
        entry.show = visible => { toggle.hidden = !visible; if (!visible && entry.open) set(entry, false); sync(); if (visible && placed) again(entry); };
        entries.push(entry);
        entries.sort((a, b) => DECK_ORDER.indexOf(a.key) - DECK_ORDER.indexOf(b.key));
        sync();
        return entry;
      },
      // Once the card is drawn: the row (even without buttons), then its panels in order.
      finish() { mount(); item.append(...entries.map(entry => entry.panel)); sync(); for (const entry of entries) again(entry); },
    };
  }
  function targetMessage(value) {
    if (!targetStatus) return;
    targetStatus.textContent = value;
    targetStatus.hidden = !value;
  }
  function tourPreview(tour, item, revision) {
    const preview = document.createElement('a'); preview.className = 'tour-action';
    preview.href = '/play/?id=' + encodeURIComponent(tour.id) + (revision ? '&review_revision=' + encodeURIComponent(revision) : '') + (APP_MODE ? '&from=app' : '');
    // One name for the private preview, whichever version it opens (it read "Open review preview" while in review).
    preview.textContent = 'Preview';
    if (revision) { preview.target = '_blank'; preview.rel = 'noopener noreferrer'; }
    item.append(preview); return preview;
  }

  /*
   * Sharing, in the words the app uses too. Approving a first release turns
   * sharing on in the same press (Approve and share); turning it on again after
   * it was stopped is the owner's own press; turning it off is confirmed, then
   * read back before it is announced. Stopping sits under Manage sharing so it
   * never shares a row with the share kit.
   */
  // Which of enable_tour_share's refusals this is, by the words the server raises.
  function shareRefusal(result) {
    const error = result?.value?.error || result?.error || null;
    const words = String(error?.message || '').toLowerCase();
    const match = SHARE_REFUSALS.find(([phrase]) => words.includes(phrase));
    return match ? match[1] : 'unknown';
  }
  function shareWords(reason) {
    // Not a wait on this walkthrough: the plan is the fix, and the app's pages name no purchase path.
    if (reason === 'plan') return APP_MODE ? 'Restart your plan in the app to share this walkthrough.' : 'Restart your plan to share this walkthrough.';
    return SHARE_WAITS[reason] ? 'Approved. Sharing waits for ' + SHARE_WAITS[reason] + '.' : SHARE_UNCONFIRMED;
  }
  // The plan panel, where an ended plan's filled "Restart your plan" goes to the offer.
  function focusPlan() {
    if (!planPanel) return;
    viewGo('plan');
    planPanel.tabIndex = -1; planPanel.focus({ preventScroll: true }); planPanel.scrollIntoView({ block: 'start', behavior: 'auto' });
  }
  /*
   * "Restart your plan" from a walkthrough lands on something that restarts THAT
   * walkthrough's office plan. The Plan view shows one office, the main one. When it
   * is this office and its plan has ended, that is its filled Restart your plan. When
   * it is another office, the way there is "Make this my main office" (the Plan view
   * then shows this office's plan and its restart), where the backend supports it;
   * otherwise the offer, which is where the Plan view's own restart goes too. No
   * billing call is made here.
   */
  const planPrimaryButtons = new Map();
  let planPrimarySaid = null, planRestartLink = null, planShownOffice = null;
  function restartRoute(tour) {
    const office = officeIdOfProperty.get(tour?.property_id) || null;
    if (!office || !planShownOffice || office === planShownOffice) return 'panel';
    return planPrimaryButtons.has(office) ? 'switch' : 'offer';
  }
  function restartPlanFor(tour) {
    const route = planPanel ? restartRoute(tour) : 'offer';
    if (route === 'panel') { focusPlan(); planRestartLink?.focus?.({ preventScroll: true }); return; }
    if (route === 'switch') {
      const office = officeIdOfProperty.get(tour.property_id);
      viewGo('plan');
      if (planPrimarySaid) planPrimarySaid.textContent = 'To restart ' + possessive(officeNames.get(office) || 'that office') + ' plan, make it your main office. Its plan then shows here.';
      const make = planPrimaryButtons.get(office);
      make.focus({ preventScroll: true }); make.scrollIntoView?.({ block: 'center', behavior: 'auto' });
      return;
    }
    location.assign('/offer');
  }
  function restartPlanButton(tour) {
    const fix = button('Restart your plan', () => restartPlanFor(tour)); fix.className = 'tour-action tour-action-primary'; fix.dataset.control = 'share-fix-plan';
    return fix;
  }
  // Offer 2026-09-26.2: after the plan's 14 days, a paid hosting extension keeps one
  // walkthrough online, A$49 a year, on request; the studio invoices it and records
  // it from its desk. The request is an email with the walkthrough's id: no card,
  // no form. The app's pages never name it or its price (APP_MODE draws nothing).
  const EXTENSION_LABEL = 'Keep this walkthrough online (A$49 a year)';
  function extensionRequest(tour) {
    if (APP_MODE || !tour) return null;
    return { label: EXTENSION_LABEL, control: 'hosting-extension', href: studioMail(tour, 'Veylet hosting extension', [
      'Tour ID: ' + tour.id,
      'Please keep this walkthrough online with a hosting extension (A$49 a year per walkthrough), and send the invoice to the account owner.',
    ]) };
  }
  function extensionLinkNode(extra) {
    const link = document.createElement('a'); link.className = 'text-link tour-extension-request';
    link.href = extra.href; link.textContent = extra.label;
    if (extra.control) link.dataset.control = extra.control;
    return link;
  }
  // An ended plan's fix is said once, at the top of the desk: the plan panel's filled
  // "Restart your plan". A card ends its state line with the extension request and,
  // only when that panel has no restart for this card's office (another office's plan,
  // or a plan it could not read), one quiet "Restart your plan" of its own.
  let planAnswered = false, planRestartOffice = null;
  function hostingFixRow(tour) {
    if (APP_MODE) return null;
    const row = document.createElement('span'); row.className = 'tour-hosting-fix';
    const restart = button('Restart your plan', () => restartPlanFor(tour)); restart.className = 'text-link tour-plan-restart';
    restart.dataset.control = 'share-fix-plan'; restart.hidden = true;
    row.append(restart, extensionLinkNode(extensionRequest(tour)));
    return { row, restart };
  }
  // The card's own words for an ended plan: the date and what happens, not whose plan
  // it is or what to press (the plan panel and the space's own line say those once).
  // `own`: the card carries its own "Restart your plan", so the sentence stops at the date.
  function cardHostingWords(row, own = false) {
    const phase = APP_MODE ? null : hostingPhase(row);
    if (phase !== 'offline' && phase !== 'offline_on') return hostingWords(row || null, true);
    const date = window.VeyletSharing.hostingState(row, Date.now(), deskPlanEndedAt)?.date;
    const day = date ? window.VeyletSharing.hostingDate(date) : '';
    if (phase === 'offline') return (day ? 'Offline since ' + day + '. ' : 'Offline. ') + 'The same link, embed and QR work again when the plan restarts.';
    // On the web desk the chip already says "Offline on {day}": the line does not say the day again.
    if (deskBar && day) return own ? '' : 'Stays live if the plan restarts.';
    if (own) return day ? 'Goes offline on ' + day + '.' : 'The plan has ended.';
    return day ? 'Goes offline on ' + day + ' unless the plan restarts.' : 'The plan has ended. Restart it to keep this walkthrough live.';
  }
  function hostingFixSync(entry) {
    if (!entry) return;
    const phase = hostingPhase(entry.hosting);
    const ended = phase === 'offline' || phase === 'offline_on';
    // Until the plan answers, a card waits rather than repeat a fix the panel may carry.
    const own = Boolean(entry.fix) && ended && planAnswered
      && !(planRestartOffice && planRestartOffice === officeIdOfProperty.get(entry.tour.property_id));
    entry.line.textContent = cardHostingWords(entry.hosting, own);
    if (!entry.fix) return;
    entry.fix.hidden = !ended; entry.restart.hidden = !own;
  }
  // The plan panel is drawn: `office` is the one whose ended plan it offers to restart, or null.
  function planFixKnown(office) {
    planAnswered = true; planRestartOffice = office || null;
    for (const entry of hostingCards.values()) hostingFixSync(entry);
    needsDraw();
  }
  // An unavailable walkthrough's one next step: an email to support naming it.
  function unavailableMail(tour) {
    return studioMail(tour, 'Unavailable walkthrough', ['This walkthrough shows as unavailable in my account. What is the next step?']);
  }
  function studioMail(tour, subject, lines) {
    const reference = String(walkthroughOf(tour) || '').slice(0, 8);
    return 'mailto:support@veylet.com?subject=' + encodeURIComponent(subject + ' · walkthrough ' + reference)
      + '&body=' + encodeURIComponent(['Walkthrough reference: ' + reference, '', ...lines, '', 'Leave out street addresses and access details.'].join('\n'));
  }
  // `options.label` is "Turn sharing on" (approved, never shared) or "Turn sharing
  // back on" (sharing was stopped); `options.problem` is a refusal already met, whose
  // one fix is drawn at once; `withPreview` puts the reviewer's Preview beside the
  // button, so the walkthrough's next moves read as one row rather than two.
  function turnOnSharing(tour, item, supabase, ticket, options = {}) {
    // What sharing does, said above the button until a refusal says why it waits instead.
    const note = options.note ? message(item, options.note) : null;
    const actions = document.createElement('p'); actions.className = 'tour-actions-row';
    if (options.deck) options.deck.place(actions); else item.append(actions);
    let fix = null, preview = null;
    // The one fix for a refusal is the filled control and comes first; a retry stays
    // beside it unless it cannot help.
    const showFix = reason => {
      fix = null;
      enable.hidden = false; enable.className = 'tour-action tour-action-primary';
      if (reason === 'review') {
        fix = button('Start a fresh review', () => loadDesk(supabase)); fix.className = 'tour-action tour-action-primary';
      } else if (reason === 'permission') {
        enable.hidden = true;
        fix = document.createElement('span'); fix.className = 'tour-share-ask'; fix.textContent = 'Ask the workspace owner to turn sharing on.';
      } else if (reason === 'plan' && !APP_MODE) {
        fix = restartPlanButton(tour);
      } else if ((reason === 'occupancy' || reason === 'consent' || reason === 'business') && gateCanOpen(tour.property_id)) {
        // The listing's question, or its consent form, opened where the person is.
        fix = button(gateFixLabel(reason), () => gateOpen(tour.property_id, reason));
        fix.className = 'tour-action tour-action-primary'; fix.dataset.control = 'share-fix-' + reason;
      }
      if (fix && reason !== 'permission') enable.className = 'tour-action';
      actions.replaceChildren(...[fix, enable, preview].filter(Boolean));
      if (note) note.hidden = Boolean(reason);
    };
    const enable = button(options.label || 'Turn sharing on', async () => {
      if (enable.disabled) return;
      enable.disabled = true;
      say('Turning sharing on…');
      const result = await settled(Promise.resolve().then(() => supabase.rpc('enable_tour_share', { p_tour_id: tour.id })));
      if (ticket !== deskVersion) return;
      if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in and check the walkthrough before retrying.'); return; }
      if (failed(result) || !result.value?.data) {
        const reason = shareRefusal(result);
        enable.disabled = false; showFix(reason); say(shareWords(reason));
        return;
      }
      say(LIVE_SAID, true);
      await loadDesk(supabase);
    });
    enable.className = 'tour-action tour-action-primary'; enable.dataset.control = 'share-on'; actions.append(enable);
    if (options.withPreview) preview = tourPreview(tour, actions);
    const say = rowSay(tour, item);
    if (options.problem) showFix(options.problem);
  }
  function copyField(name, tag, value) {
    const label = document.createElement('label'); label.className = 'tour-field';
    const text = document.createElement('span'); text.textContent = name;
    const field = document.createElement(tag); field.className = 'copy-field'; field.readOnly = true; field.spellcheck = false;
    if (tag === 'input') field.type = 'text'; else field.rows = 5;
    field.value = value;
    field.addEventListener('focus', () => field.select());
    label.append(text, field); return { label, field };
  }
  // A file name from the listing's title: "12 Harbour Loft" becomes "12-harbour-loft".
  function slugOf(text) {
    return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 60).replace(/-+$/, '');
  }
  // The QR code as a PNG: the vendored generator's modules drawn on a canvas, quiet zone included.
  function qrPng(qr, url, pixels = 1024) {
    const matrix = qr.matrix(url, 'M');
    const quiet = Number.isInteger(qr.quietZone) ? qr.quietZone : 4;
    const size = matrix.size + quiet * 2, scale = Math.max(1, Math.floor(pixels / size));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * scale;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#10231d';
    for (let row = 0; row < matrix.size; row++) {
      for (let col = 0; col < matrix.size; col++) {
        if (matrix.modules[row * matrix.size + col] === 1) context.fillRect((col + quiet) * scale, (row + quiet) * scale, scale, scale);
      }
    }
    return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('png-failed'))), 'image/png'));
  }
  // Print-ready open-home sign card (1200 x 1600 PNG) drawn in this browser.
  function qrSignPng(qr, url, name, brand = null) {
    const matrix = qr.matrix(url, 'M');
    const quiet = Number.isInteger(qr.quietZone) ? qr.quietZone : 4;
    const modules = matrix.size + quiet * 2;
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1600;
    const context = canvas.getContext('2d');
    const contact = brand || (clients?.saved?.show ? clients.saved : null);
    const accent = contact && /^#[0-9a-f]{6}$/i.test(String(contact.agency_brand_hex || '')) ? contact.agency_brand_hex : '#10231d';
    context.fillStyle = '#f8f6f1'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = accent; context.fillRect(80, 80, 1040, 200);
    context.fillStyle = '#ffffff'; context.fillRect(140, 320, 920, 920);
    const scale = Math.max(1, Math.floor(840 / modules));
    const offset = Math.floor((1200 - modules * scale) / 2);
    const top = 320 + Math.floor((920 - modules * scale) / 2);
    context.fillStyle = '#10231d';
    for (let row = 0; row < matrix.size; row++) {
      for (let col = 0; col < matrix.size; col++) {
        if (matrix.modules[row * matrix.size + col] === 1) {
          context.fillRect(offset + (col + quiet) * scale, top + (row + quiet) * scale, scale, scale);
        }
      }
    }
    if (typeof context.fillText === 'function') {
      const cleanName = String(name || '3D Walkthrough').trim() || '3D Walkthrough';
      const lines = [];
      let current = '';
      for (const word of cleanName.split(/\s+/)) {
        const next = current ? current + ' ' + word : word;
        if (next.length > 26 && current) {
          lines.push(current);
          current = word;
          if (lines.length === 1 && current.length > 26) { lines.push(current.slice(0, 25) + '…'); current = ''; break; }
        } else {
          current = next;
        }
      }
      if (current && lines.length < 2) lines.push(current.slice(0, 26));
      context.fillStyle = '#f8f6f1';
      context.font = '600 42px sans-serif';
      lines.slice(0, 2).forEach((line, idx) => context.fillText(line, 130, 165 + idx * 52));
      context.fillStyle = '#10231d';
      context.font = '700 48px sans-serif';
      context.fillText('Scan to see it in 3D', 140, 1340);
      context.font = '400 32px sans-serif';
      context.fillText('Open on your phone — no app needed', 140, 1410);
      if (contact) {
        const footer = [contact.display_name, contact.agency, contact.phone].filter(Boolean).join(' · ');
        if (footer) {
          context.fillStyle = accent;
          context.font = '500 28px sans-serif';
          context.fillText(footer.slice(0, 56), 140, 1480);
        }
      }
    }
    return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('png-failed'))), 'image/png'));
  }
  // QR SVG built cleanly via DOM nodes (zero innerHTML on user strings) for print sheets.
  function qrSvgNode(qr, url, label) {
    const matrix = qr.matrix(url, 'M');
    const quiet = Number.isInteger(qr.quietZone) ? qr.quietZone : 4;
    const size = matrix.size + quiet * 2;
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => {
      const node = typeof document.createElementNS === 'function' ? document.createElementNS(ns, tag) : document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    };
    const strips = [];
    for (let r = 0; r < matrix.size; r++) {
      let c = 0;
      while (c < matrix.size) {
        if (matrix.modules[r * matrix.size + c] !== 1) { c += 1; continue; }
        let run = 1;
        while (c + run < matrix.size && matrix.modules[r * matrix.size + c + run] === 1) run += 1;
        strips.push('M' + (c + quiet) + ' ' + (r + quiet) + 'h' + run + 'v1h-' + run + 'z');
        c += run;
      }
    }
    const svg = el('svg', { xmlns: ns, viewBox: '0 0 ' + size + ' ' + size, 'shape-rendering': 'crispEdges', role: 'img', 'aria-label': label });
    svg.append(el('rect', { width: size, height: size, fill: '#ffffff' }), el('path', { fill: '#10231d', d: strips.join('') }));
    return svg;
  }
  let activePrintSheet = null;
  function clearPrintSheet() {
    if (activePrintSheet) { activePrintSheet.remove?.(); activePrintSheet = null; }
  }
  function openHomePrintSheet(tour, url, name, fallbackHost) {
    const qr = window.VeyletQR;
    if (!qr?.matrix) return false;
    clearPrintSheet();
    const sheet = document.createElement('section');
    sheet.className = 'tour-print-sheet';
    sheet.dataset.printSheet = 'true';
    sheet.setAttribute('aria-label', 'Open-home QR sheet');

    const card = document.createElement('div');
    card.className = 'tour-print-card';

    const head = document.createElement('header');
    head.className = 'tour-print-head';
    const brand = document.createElement('span');
    brand.className = 'tour-print-brand';
    brand.textContent = 'VEYLET';
    head.append(brand);

    const titleEl = document.createElement('h1');
    titleEl.className = 'tour-print-title';
    titleEl.textContent = typeof name === 'string' && name.trim() ? name.trim() : 'Shared space';

    const subtitle = document.createElement('p');
    subtitle.className = 'tour-print-sub';
    subtitle.textContent = 'Walk back through every room on your phone';

    const qrWrap = document.createElement('div');
    qrWrap.className = 'tour-print-qr';
    qrWrap.append(qrSvgNode(qr, url, 'QR code that opens ' + titleEl.textContent));

    const hint = document.createElement('p');
    hint.className = 'tour-print-hint';
    hint.textContent = 'Open with your phone camera — no app needed';

    const shortUrl = document.createElement('p');
    shortUrl.className = 'tour-print-url';
    shortUrl.textContent = String(url || '').replace(/^https:\/\//, '');

    const tourWs = officeIdOfProperty.get(tour.property_id);
    const contact = clients?.saved?.show && (!tourWs || !clients.workspaceID || clients.workspaceID === tourWs) ? clients.saved : null;
    if (contact?.agency) brand.textContent = contact.agency;
    if (contact?.agency_brand_hex && /^#[0-9a-f]{6}$/i.test(String(contact.agency_brand_hex))) {
      card.style?.setProperty?.('--agent-brand', contact.agency_brand_hex);
      head.style && (head.style.borderBottomColor = contact.agency_brand_hex);
    }

    card.append(head, titleEl, subtitle, qrWrap, hint, shortUrl);

    if (contact) {
      const who = document.createElement('div');
      who.className = 'tour-print-contact';
      if (contact.display_name) {
        const whoName = document.createElement('p'); whoName.className = 'tour-print-contact-name'; whoName.textContent = contact.display_name; who.append(whoName);
      }
      if (contact.agency) {
        const whoAgency = document.createElement('p'); whoAgency.className = 'tour-print-contact-agency'; whoAgency.textContent = contact.agency; who.append(whoAgency);
      }
      const reach = [contact.phone, contact.email].filter(Boolean).join(' · ');
      if (reach) {
        const whoReach = document.createElement('p'); whoReach.className = 'tour-print-contact-reach'; whoReach.textContent = reach; who.append(whoReach);
      }
      if (who.children.length) card.append(who);
    }

    sheet.append(card);
    activePrintSheet = sheet;
    (document.body || fallbackHost).append(sheet);
    return true;
  }
  // QR code: drawn in this browser by the vendored generator (window.VeyletQR,
  // /vendor/qrcode-1.5.4.min.js) when its panel opens. No QR service is called.
  function qrKit(tour, url, name, deck) {
    const details = document.createElement('div'); details.className = 'tour-panel tour-qr';
    const body = document.createElement('div'); body.className = 'tour-qr-body';
    const code = document.createElement('div'); code.className = 'tour-qr-code';
    code.textContent = 'Preparing the QR code…';
    const caption = document.createElement('p'); caption.className = 'tour-qr-caption';
    caption.textContent = 'Scan to open the walkthrough on a phone. Print it on a window card or brochure.';
    const slug = slugOf(name) || 'veylet-walkthrough';
    const file = slug + '-qr.png';
    const signFile = slug + '-open-home-sign.png';
    const download = button('Download QR code (PNG)', async () => {
      const qr = window.VeyletQR;
      if (download.disabled || !qr?.matrix) return;
      try {
        const href = URL.createObjectURL(await qrPng(qr, url));
        const anchor = document.createElement('a'); anchor.href = href; anchor.download = file;
        anchor.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
        sayQr('QR code saved as ' + file + '.');
      } catch { sayQr('The QR code couldn’t be saved here. Take a screenshot of it instead.'); }
    });
    download.disabled = true; download.dataset.control = 'qr-download';
    const signDownload = button('Download open-home sign (PNG)', async () => {
      const qr = window.VeyletQR;
      if (signDownload.disabled || !qr?.matrix) return;
      try {
        const href = URL.createObjectURL(await qrSignPng(qr, url, name));
        const anchor = document.createElement('a'); anchor.href = href; anchor.download = signFile;
        anchor.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
        sayQr('Open-home sign saved as ' + signFile + '.');
      } catch { sayQr('The open-home sign couldn’t be saved here. Download the QR code instead.'); }
    });
    signDownload.disabled = true; signDownload.dataset.control = 'qr-sign-download';
    const printBtn = !APP_MODE ? button('Print open-home sheet', () => {
      if (printBtn.disabled || !openHomePrintSheet(tour, url, name, details)) return;
      sayQr('Open-home sheet ready to print.');
      try {
        if (typeof window.print === 'function') window.print();
      } catch {
        sayQr('Open-home sheet ready. Use your browser’s Print command to print or save as PDF.');
      }
    }) : null;
    if (printBtn) { printBtn.disabled = true; printBtn.dataset.control = 'print-open-home'; }
    const row = document.createElement('p'); row.className = 'tour-actions-row';
    if (printBtn) row.append(download, signDownload, printBtn);
    else row.append(download, signDownload);
    body.append(code, caption, row); details.append(body);
    let drawn = false;
    const draw = () => {
      if (drawn) return;
      const qr = window.VeyletQR;
      let svg = '';
      try { svg = qr?.svg ? qr.svg(url, { label: 'QR code that opens ' + name }) : ''; } catch { svg = ''; }
      if (!/^<svg[\s>]/.test(svg)) { code.textContent = 'The QR code couldn’t be made here. Copy the link instead.'; return; }
      drawn = true; code.innerHTML = svg; download.disabled = false; signDownload.disabled = false;
      if (printBtn) printBtn.disabled = false;
    };
    const entry = deck.add('qr', 'QR code', details, draw);
    const sayQr = rowSay(tour, details);
    return entry.toggle;
  }
  // The embed code the builder steps describe, with its frame and its direct link
  // tagged as the embed channel. Everything else is VeyletSharing's own code.
  function embedCodeTagged(share, token) {
    const frame = share.embedUrl(token), page = share.handoffUrl(token);
    return share.embedCode(token).split('"' + frame + '"').join('"' + tagged(frame, 'embed') + '"')
      .split('"' + page + '"').join('"' + tagged(page, 'embed') + '"');
  }
  // The share kit on a live walkthrough. In the row: Share (the device's share sheet)
  // where the browser has one, otherwise Copy link, filled; then Open as your client.
  // Behind the row's disclosures: Link (the address, Copy listing URL, and Copy link
  // when Share took its place), QR code, and Website (the builder's steps and the embed
  // code). Each handed-out address carries its channel (link, portal, qr, embed).
  function liveSharing(tour, item, title, deck) {
    const share = window.VeyletSharing;
    const page = share.handoffUrl(tour.share_token);
    // Shared links carry their channel. The explicit owner preview suppresses analytics only.
    const url = tagged(page, 'link');
    const name = typeof title === 'string' && title.trim() ? title.trim() : 'Your walkthrough';
    const link = copyField('Link', 'input', url);
    const copy = async tell => {
      await share.copy(url, link.field, statusEl, 'Link copied. Anyone with it can open or forward the walkthrough.');
      if (statusEl?.textContent) tell(statusEl.textContent);
    };
    // One direct, frameable address for a portal's or CRM's virtual tour field: the
    // walkthrough alone, with no agent card, links or QR code (/tour). No ?src= tag: portals
    // and CRMs get a plain https address with the token only, and /tour counts its views as
    // the portal channel by default (client-page.js channelFrom).
    const listingUrl = LISTING_BASE + encodeURIComponent(tour.share_token);
    const listing = copyField('Link for portals and CRM', 'input', listingUrl);
    listing.label.hidden = true;
    const copyListing = button('Copy link for portals and CRM', async () => {
      listing.label.hidden = false;
      await share.copy(listingUrl, listing.field, statusEl, 'Link for portals and CRM copied. Paste it into the portal’s virtual tour field or your CRM. It shows the walkthrough only: no agent card, links or QR code.');
      if (statusEl?.textContent) sayWeb(statusEl.textContent);
    });
    copyListing.dataset.control = 'copy-listing';
    const actions = document.createElement('p'); actions.className = 'tour-actions-row';
    const device = typeof navigator !== 'undefined' ? navigator : null;
    let sheet = false;
    try { sheet = typeof device?.share === 'function' && (typeof device.canShare !== 'function' || device.canShare({ title: name, url }) !== false); } catch { sheet = false; }
    // The row's one filled button; where that is Share, Copy link sits beside it, quiet.
    const copyLink = button('Copy link', () => { link.label.hidden = false; return copy(say); }); copyLink.dataset.control = 'copy-link';
    if (sheet) {
      const send = button('Share', async () => {
        try { await device.share({ title: name, url }); }
        catch (error) { if (error?.name !== 'AbortError') await copy(say); }
      });
      send.className = 'tour-action tour-action-primary'; send.dataset.control = 'share';
      actions.append(send, copyLink);
    } else { copyLink.className = 'tour-action tour-action-primary'; actions.append(copyLink); }
    cardShare.set(item, sheet ? actions.children[0] : copyLink);
    const open = document.createElement('a'); open.className = 'tour-action'; open.href = page + '&preview=owner'; open.textContent = 'Open as your client';
    actions.append(open);
    deck.place(actions);
    // The address shows under the row once Copy link is pressed (and to select by hand
    // where the browser refuses to copy); no Link disclosure for the common case.
    link.label.hidden = true; link.label.className = 'tour-field tour-link-address';
    item.append(link.label);
    const say = rowSay(tour, item);
    const qr = qrKit(tour, tagged(page, 'qr'), name, deck);

    // Website: the builder's own steps, then the one code.
    const web = document.createElement('div'); web.className = 'tour-panel tour-website';
    const chooser = document.createElement('fieldset'); chooser.className = 'tour-builder';
    const legend = document.createElement('legend'); legend.textContent = 'Your website builder'; chooser.append(legend);
    const steps = document.createElement('ol'); steps.className = 'tour-builder-steps';
    const paint = id => steps.replaceChildren(...share.builder(id).steps.map(text => {
      const step = document.createElement('li'); step.textContent = text; return step;
    }));
    const chosen = share.savedBuilder();
    for (const choice of share.builders) {
      const label = document.createElement('label'); label.className = 'tour-builder-choice';
      const input = document.createElement('input'); input.type = 'radio';
      input.name = 'builder-' + tour.id; input.value = choice.id; input.checked = choice.id === chosen;
      input.addEventListener('change', () => { if (!input.checked) return; share.saveBuilder(choice.id); paint(choice.id); });
      const text = document.createElement('span'); text.textContent = choice.name;
      label.append(input, text); chooser.append(label);
    }
    paint(chosen);
    const code = embedCodeTagged(share, tour.share_token);
    const embed = copyField('Embed code', 'textarea', code);
    const copyCode = button('Copy embed code', async () => {
      const feedback = { textContent: '' };
      await share.copy(code, embed.field, feedback, 'Embed code copied. Paste it into your builder’s custom HTML block, then check the published page on a phone.');
      if (feedback.textContent) sayWeb(feedback.textContent);
    });
    const codeActions = document.createElement('p'); codeActions.className = 'tour-actions-row'; codeActions.append(copyCode);
    if (typeof share.modalButtonCode === 'function') {
      const copyModal = button('Copy modal button', async () => {
        await share.copy(share.modalButtonCode(tour.share_token), null, statusEl, 'Modal button copied. Drop it onto any listing page for a lightbox overlay.');
        if (statusEl?.textContent) sayWeb(statusEl.textContent);
      });
      copyModal.dataset.control = 'copy-modal-button';
      codeActions.append(copyModal);
    }
    if (typeof share.developerBrief === 'function') {
      const copyBrief = button('Copy developer brief', async () => {
        await share.copy(share.developerBrief(tour.share_token), null, statusEl, 'Developer brief copied with widget options and CSP host list.');
        if (statusEl?.textContent) sayWeb(statusEl.textContent);
      });
      copyBrief.dataset.control = 'copy-dev-brief';
      codeActions.append(copyBrief);
    }
    if (!APP_MODE) {
      const guidePage = document.createElement('a'); guidePage.className = 'tour-action'; guidePage.href = '/website-guide'; guidePage.textContent = 'Full website guide';
      codeActions.append(guidePage);
    }
    // Portals and CRM take the unbranded link, not the embed: it sits here, after the code.
    const crmWrap = document.createElement('div'); crmWrap.className = 'tour-crm-guide';
    const crmLabel = document.createElement('label'); crmLabel.className = 'tour-field';
    const crmTitle = document.createElement('span'); crmTitle.textContent = 'Portal or CRM';
    const crmSelect = document.createElement('select'); crmSelect.className = 'tour-crm-select'; crmSelect.dataset.control = 'crm-select';
    const chosenCrm = share.savedCrm ? share.savedCrm() : 'rex';
    for (const option of (share.crms || [])) {
      const opt = document.createElement('option'); opt.value = option.id; opt.textContent = option.name;
      if (option.id === chosenCrm) opt.selected = true;
      crmSelect.append(opt);
    }
    const crmHint = document.createElement('p'); crmHint.className = 'tour-state-help'; crmHint.dataset.crmHint = '';
    const paintCrm = id => { if (share.crm) crmHint.textContent = share.crm(id).hint; };
    paintCrm(chosenCrm);
    crmSelect.addEventListener('change', () => { if (share.saveCrm) share.saveCrm(crmSelect.value); paintCrm(crmSelect.value); });
    crmLabel.append(crmTitle, crmSelect);
    crmWrap.append(crmLabel, crmHint);
    const portalActions = document.createElement('p'); portalActions.className = 'tour-actions-row tour-portal-row'; portalActions.append(copyListing);
    // One-tap buyer follow-up messages (SMS / WhatsApp / email).
    const smsRow = document.createElement('p'); smsRow.className = 'tour-actions-row tour-sms-row';
    const copyAfter = button('Copy post-inspection SMS', async () => {
      const text = share.buyerMessages ? share.buyerMessages(name, tour.share_token).afterInspection : page;
      await share.copy(text, null, statusEl, 'Post-inspection message copied. Paste it into SMS, WhatsApp or email.');
      if (statusEl?.textContent) sayWeb(statusEl.textContent);
    });
    copyAfter.dataset.control = 'copy-sms-after';
    const copyBefore = button('Copy pre-visit SMS', async () => {
      const text = share.buyerMessages ? share.buyerMessages(name, tour.share_token).beforeVisit : page;
      await share.copy(text, null, statusEl, 'Pre-visit message copied. Paste it into SMS, WhatsApp or email.');
      if (statusEl?.textContent) sayWeb(statusEl.textContent);
    });
    copyBefore.dataset.control = 'copy-sms-before';
    const copyLease = button('Copy rental pre-visit SMS', async () => {
      const text = share.buyerMessages ? share.buyerMessages(name, tour.share_token).beforeLeaseInspection : page;
      await share.copy(text, null, statusEl, 'Rental inspection message copied. Paste it into SMS, WhatsApp or email.');
      if (statusEl?.textContent) sayWeb(statusEl.textContent);
    });
    copyLease.dataset.control = 'copy-sms-lease';
    smsRow.append(copyAfter, copyBefore, copyLease);
    web.append(chooser, steps, embed.label, codeActions, crmWrap, portalActions, listing.label, smsRow);
    deck.add('website', 'Website', web);
    const sayWeb = rowSay(tour, web);
    return { copy: copyLink, qr };
  }
  // Manage: pause, turn off sharing and withdraw approval, behind the row's last disclosure.
  function manageSharing(deck) {
    const details = document.createElement('div'); details.className = 'tour-panel tour-manage';
    deck.add('manage', 'Manage', details); return details;
  }
  /* ---- Release-5 listing campaign facts & buyer enquiries (lazy on open) ---- */
  let campaignSyncAvailable = true;
  function toLocalDateTimeInput(iso) {
    if (typeof iso !== 'string' || !iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function parseOptionalCount(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return { empty: true, invalid: false, value: null };
    if (!/^\d+$/.test(trimmed)) return { empty: false, invalid: true, value: null };
    const num = Number(trimmed);
    if (!Number.isInteger(num) || num < 0 || num > 20) return { empty: false, invalid: true, value: null };
    return { empty: false, invalid: false, value: num };
  }
  function parseDateTimeInput(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { empty: true, invalid: false, ms: null, iso: null };
    const ms = Date.parse(trimmed);
    if (Number.isNaN(ms)) return { empty: false, invalid: true, ms: null, iso: null };
    return { empty: false, invalid: false, ms, iso: new Date(ms).toISOString() };
  }
  function tourCampaignSync(tour, item, supabase, role, ticket, workspaceID) {
    if (!campaignSyncAvailable) return;
    const details = document.createElement('details');
    details.className = 'account-details tour-campaign-sync';
    const summary = document.createElement('summary');
    summary.textContent = 'Listing details & enquiries';
    const body = document.createElement('div');
    body.className = 'tour-campaign-body';
    body.hidden = true;
    details.append(summary, body);
    item.append(details);

    const state = { loaded: false, loading: false, saving: false };
    const canEdit = ['owner', 'reviewer', 'operator'].includes(role);

    const drawLoading = () => {
      const msg = document.createElement('p');
      msg.className = 'tour-state-help';
      msg.textContent = 'Loading listing details…';
      body.replaceChildren(msg);
    };

    const drawError = () => {
      const msg = document.createElement('p');
      msg.className = 'tour-state-help';
      msg.textContent = 'Listing details couldn’t be loaded. Try again.';
      const retry = button('Try again', () => { state.loaded = false; void load(); });
      const row = document.createElement('p'); row.className = 'tour-actions-row'; row.append(retry);
      body.replaceChildren(msg, row);
    };

    const drawContent = (campaign, enquiries) => {
      const parts = [];
      if (campaign) {
        const form = document.createElement('form');
        form.className = 'veylet-form tour-campaign-form';
        form.noValidate = true; form.setAttribute('novalidate', '');

        const showLabel = document.createElement('label');
        showLabel.className = 'tour-campaign-check';
        const showInput = document.createElement('input');
        showInput.type = 'checkbox'; showInput.name = 'show_on_handoff';
        showInput.checked = campaign.show_on_handoff !== false;
        showInput.disabled = !canEdit;
        const showText = document.createElement('span');
        showText.textContent = 'Show campaign details on client page';
        showLabel.append(showInput, showText);
        form.append(showLabel);

        const modeLabel = document.createElement('label');
        modeLabel.className = 'tour-campaign-field';
        const modeSpan = document.createElement('span'); modeSpan.textContent = 'Status';
        const modeSelect = document.createElement('select');
        modeSelect.name = 'campaign_mode'; modeSelect.className = 'tour-campaign-select';
        modeSelect.disabled = !canEdit;
        for (const [val, label] of [['none', 'Not set'], ['sale', 'For sale'], ['lease', 'For lease']]) {
          const opt = document.createElement('option'); opt.value = val; opt.textContent = label;
          modeSelect.append(opt);
        }
        modeSelect.value = ['sale', 'lease', 'none'].includes(campaign.campaign_mode) ? campaign.campaign_mode : 'none';
        modeLabel.append(modeSpan, modeSelect);
        form.append(modeLabel);

        const headlineLabel = document.createElement('label');
        headlineLabel.className = 'tour-campaign-field';
        const headlineSpan = document.createElement('span'); headlineSpan.textContent = 'Headline';
        const headlineInput = document.createElement('input');
        headlineInput.type = 'text'; headlineInput.name = 'headline'; headlineInput.className = 'tour-campaign-input';
        headlineInput.maxLength = 140; headlineInput.readOnly = !canEdit;
        headlineInput.value = typeof campaign.headline === 'string' ? campaign.headline : '';
        headlineLabel.append(headlineSpan, headlineInput);
        form.append(headlineLabel);

        const countsGrid = document.createElement('div');
        countsGrid.className = 'tour-campaign-counts';
        const makeCount = (fieldName, labelText, initial) => {
          const lbl = document.createElement('label'); lbl.className = 'tour-campaign-field';
          const sp = document.createElement('span'); sp.textContent = labelText;
          const inp = document.createElement('input');
          inp.type = 'number'; inp.name = fieldName; inp.className = 'tour-campaign-input';
          inp.min = '0'; inp.max = '20'; inp.step = '1'; inp.readOnly = !canEdit;
          inp.value = Number.isInteger(initial) ? String(initial) : '';
          lbl.append(sp, inp);
          countsGrid.append(lbl);
          return inp;
        };
        const bedsInput = makeCount('bedrooms', 'Bedrooms', campaign.bedrooms);
        const bathsInput = makeCount('bathrooms', 'Bathrooms', campaign.bathrooms);
        const carsInput = makeCount('car_spaces', 'Car spaces', campaign.car_spaces);
        form.append(countsGrid);

        const openGrid = document.createElement('div');
        openGrid.className = 'tour-campaign-open';
        const makeTime = (fieldName, labelText, iso) => {
          const lbl = document.createElement('label'); lbl.className = 'tour-campaign-field';
          const sp = document.createElement('span'); sp.textContent = labelText;
          const inp = document.createElement('input');
          inp.type = 'datetime-local'; inp.name = fieldName; inp.className = 'tour-campaign-input';
          inp.readOnly = !canEdit;
          inp.value = toLocalDateTimeInput(iso);
          lbl.append(sp, inp);
          openGrid.append(lbl);
          return inp;
        };
        const startInput = makeTime('next_open_start', 'Next open start', campaign.next_open_start);
        const endInput = makeTime('next_open_end', 'Next open end', campaign.next_open_end);
        form.append(openGrid);

        const said = document.createElement('p');
        said.className = 'tour-campaign-said';
        said.hidden = true;

        const sayCampaign = text => {
          said.textContent = text;
          said.hidden = !text;
          if (text) setStatus(text);
        };

        if (canEdit) {
          const saveBtn = document.createElement('button');
          saveBtn.type = 'submit';
          saveBtn.className = 'tour-action';
          saveBtn.textContent = 'Save listing details';
          saveBtn.dataset.control = 'campaign-save';
          const saveRow = document.createElement('p');
          saveRow.className = 'tour-actions-row';
          saveRow.append(saveBtn);
          form.append(saveRow, said);

          form.addEventListener('submit', async event => {
            event?.preventDefault?.();
            if (state.saving || saveBtn.disabled) return;
            const mode = ['sale', 'lease', 'none'].includes(modeSelect.value) ? modeSelect.value : 'none';
            const cleanHeadline = String(headlineInput.value || '').replace(/\s+/g, ' ').trim();
            if (cleanHeadline.length > 140) {
              sayCampaign('Use 140 characters or fewer for the headline.');
              headlineInput.focus?.();
              return;
            }
            const beds = parseOptionalCount(bedsInput.value);
            const baths = parseOptionalCount(bathsInput.value);
            const cars = parseOptionalCount(carsInput.value);
            if (beds.invalid || baths.invalid || cars.invalid) {
              sayCampaign('Bedrooms, bathrooms and car spaces must be whole numbers from 0 to 20.');
              return;
            }
            const openStart = parseDateTimeInput(startInput.value);
            const openEnd = parseDateTimeInput(endInput.value);
            if (openStart.empty !== openEnd.empty) {
              sayCampaign('Enter both an open-home start and end time.');
              return;
            }
            if (openStart.invalid || openEnd.invalid || (!openStart.empty && (openEnd.ms <= openStart.ms || (openEnd.ms - openStart.ms) > 12 * 3600000))) {
              sayCampaign('Open-home end time must be within 12 hours after the start time.');
              return;
            }
            state.saving = true; saveBtn.disabled = true;
            sayCampaign('Saving listing details…');
            const reply = await settled(Promise.resolve().then(() => supabase.rpc('set_property_campaign_details', {
              p_property_id: tour.property_id,
              p_show_on_handoff: Boolean(showInput.checked),
              p_campaign_mode: mode,
              p_headline: cleanHeadline || null,
              p_bedrooms: beds.value,
              p_bathrooms: baths.value,
              p_car_spaces: cars.value,
              p_next_open_start: openStart.iso,
              p_next_open_end: openEnd.iso,
            })));
            state.saving = false; saveBtn.disabled = false;
            if (ticket !== deskVersion) return;
            if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to save listing details.'); return; }
            if (missingFunction(reply)) { campaignSyncAvailable = false; details.hidden = true; return; }
            const updated = !failed(reply) ? firstRow(reply.value?.data) : null;
            if (!updated) {
              const errMsg = String((reply.value?.error || reply.error || {}).message || '');
              sayCampaign(errMsg && !/internal|sql|postgres/i.test(errMsg) ? errMsg : 'Listing details couldn’t be saved. Try again.');
              return;
            }
            showInput.checked = updated.show_on_handoff !== false;
            modeSelect.value = ['sale', 'lease', 'none'].includes(updated.campaign_mode) ? updated.campaign_mode : 'none';
            headlineInput.value = typeof updated.headline === 'string' ? updated.headline : '';
            bedsInput.value = Number.isInteger(updated.bedrooms) ? String(updated.bedrooms) : '';
            bathsInput.value = Number.isInteger(updated.bathrooms) ? String(updated.bathrooms) : '';
            carsInput.value = Number.isInteger(updated.car_spaces) ? String(updated.car_spaces) : '';
            startInput.value = toLocalDateTimeInput(updated.next_open_start);
            endInput.value = toLocalDateTimeInput(updated.next_open_end);
            sayCampaign('Listing details saved.');
          });
        } else {
          form.append(said);
        }
        parts.push(form);
      }

      if (enquiries !== null) {
        const isLease = campaign && campaign.campaign_mode === 'lease';
        const box = document.createElement('div');
        box.className = 'tour-enquiries';
        const head = document.createElement('div');
        head.className = 'tour-enquiries-head';
        const heading = document.createElement('p');
        heading.className = 'tour-enquiries-title';
        // An enquiry stays with its walkthrough: a buyer who wrote before an approved correction replaced the
        // version they saw is still listed on the current version's card (walkthrough_id; tour_id before it existed).
        const sameID = (left, right) => String(left).toLowerCase() === String(right).toLowerCase();
        const matching = enquiries.filter(row => row && typeof row === 'object'
          && (row.walkthrough_id ? sameID(row.walkthrough_id, walkthroughOf(tour))
            : (!row.tour_id || sameID(row.tour_id, tour.id)))).slice(0, 20);
        const baseTitle = isLease ? 'Rental enquiries' : 'Buyer enquiries';
        heading.textContent = matching.length ? `${baseTitle} (${matching.length})` : baseTitle;
        head.append(heading);
        const tools = document.createElement('p');
        tools.className = 'tour-actions-row';
        const toolSaid = document.createElement('p');
        toolSaid.className = 'tour-campaign-said';
        toolSaid.setAttribute('role', 'status');
        const share = window.VeyletSharing;
        if (share && typeof share.vendorSummary === 'function') {
          const copyUpdate = button(isLease ? 'Copy landlord update' : 'Copy vendor update', async () => {
            const shareLink = tour.share_token ? share.handoffUrl(tour.share_token) : '';
            const cachedStats = viewStatsCache.get(tour.id) || {};
            const summary = share.vendorSummary({
              title: tour.space_title || campaign?.headline || 'Shared space',
              campaignMode: campaign?.campaign_mode || '',
              opens: cachedStats.opens,
              calls: cachedStats.calls,
              emails: cachedStats.emails,
              enquiries: matching.length,
              shareUrl: shareLink,
            });
            await share.copy(summary, null, toolSaid, isLease ? 'Landlord update copied.' : 'Vendor update copied.');
          });
          copyUpdate.dataset.control = 'copy-vendor-update';
          tools.append(copyUpdate);
        }
        if (matching.length && share && typeof share.enquiriesCsv === 'function') {
          const csv = share.enquiriesCsv(matching, tour.space_title || campaign?.headline || '');
          const csvLink = document.createElement('a');
          csvLink.className = 'tour-action';
          csvLink.dataset.control = 'download-enquiries-csv';
          csvLink.textContent = 'Download CSV';
          csvLink.setAttribute('href', 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv));
          csvLink.setAttribute('download', 'enquiries.csv');
          tools.append(csvLink);
        }
        if (tools.children.length) head.append(tools);
        box.append(head);
        if (tools.children.length) box.append(toolSaid);
        if (!matching.length) {
          const empty = document.createElement('p');
          empty.className = 'tour-state-help';
          empty.textContent = isLease ? 'No rental enquiries yet.' : 'No buyer enquiries yet.';
          box.append(empty);
          const zero = linkActions(item, 'enquiries');
          if (zero) box.append(zero);
        } else {
          const ul = document.createElement('ul');
          ul.className = 'tour-enquiries-list';
          const dialClean = v => {
            const raw = String(v || '').trim();
            const d = raw.replace(/\D/g, '');
            return d ? (raw.startsWith('+') ? '+' : '') + d : '';
          };
          for (const row of matching) {
            const li = document.createElement('li');
            li.className = 'tour-enquiry-item';
            const who = document.createElement('p');
            who.className = 'tour-enquiry-who';
            const when = row.created_at ? window.VeyletSharing?.hostingDate?.(row.created_at) || '' : '';
            const stopText = Number.isInteger(row.stop_number) ? 'Stop ' + row.stop_number : '';
            who.textContent = [row.visitor_name || (isLease ? 'Applicant' : 'Buyer'), stopText, when].filter(Boolean).join(' · ');
            li.append(who);
            const phone = String(row.visitor_phone || '').trim();
            const email = String(row.visitor_email || '').trim();
            if (phone || email) {
              const reachEl = document.createElement('p');
              reachEl.className = 'tour-enquiry-reach';
              const dial = dialClean(phone);
              if (phone && dial) {
                const tel = document.createElement('a');
                tel.className = 'tour-enquiry-link';
                tel.setAttribute('href', 'tel:' + dial);
                tel.textContent = phone;
                reachEl.append(tel);
              } else if (phone) {
                const span = document.createElement('span');
                span.textContent = phone;
                reachEl.append(span);
              }
              if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
                const mail = document.createElement('a');
                mail.className = 'tour-enquiry-link';
                mail.setAttribute('href', 'mailto:' + encodeURIComponent(email));
                mail.textContent = email;
                reachEl.append(mail);
              } else if (email) {
                const span = document.createElement('span');
                span.textContent = email;
                reachEl.append(span);
              }
              li.append(reachEl);
            }
            if (row.message) {
              const msgEl = document.createElement('p');
              msgEl.className = 'tour-enquiry-msg';
              msgEl.textContent = row.message;
              li.append(msgEl);
            }
            ul.append(li);
          }
          box.append(ul);
        }
        parts.push(box);
      }

      body.replaceChildren(...parts);
    };

    const load = async () => {
      if (state.loading) return;
      state.loading = true;
      drawLoading();
      const [campaignReply, enquiriesReply] = await Promise.all([
        settled(Promise.resolve().then(() => supabase.rpc('get_property_campaign_details', { p_property_id: tour.property_id }))),
        workspaceID
          ? settled(Promise.resolve().then(() => supabase.rpc('list_workspace_tour_enquiries', { p_workspace_id: workspaceID, p_limit: 200 })))
          : Promise.resolve(null),
      ]);
      state.loading = false;
      if (ticket !== deskVersion) return;
      if (sessionGone(campaignReply) || (enquiriesReply && sessionGone(enquiriesReply))) {
        showSignedOut('Your sign-in has expired. Sign in again to see listing details.');
        return;
      }
      const campMissing = missingFunction(campaignReply);
      const enqMissing = !enquiriesReply || missingFunction(enquiriesReply);
      if (campMissing && enqMissing) {
        if (!workspaceID || missingFunction(enquiriesReply)) campaignSyncAvailable = false;
        details.hidden = true;
        return;
      }
      if (campMissing) campaignSyncAvailable = false;
      const campaign = campMissing || failed(campaignReply) ? null : (firstRow(campaignReply.value?.data) || {});
      const enqErr = String((enquiriesReply?.value?.error || enquiriesReply?.error || {}).message || '').toLowerCase();
      const enquiries = !enquiriesReply || enqMissing || enqErr.includes('workspace unavailable') || failed(enquiriesReply)
        ? null
        : (Array.isArray(enquiriesReply.value?.data) ? enquiriesReply.value.data : []);
      if (!campaign && enquiries === null) {
        drawError();
        return;
      }
      state.loaded = true;
      drawContent(campaign, enquiries);
    };

    details.addEventListener('toggle', () => {
      body.hidden = !details.open;
      if (details.open && !state.loaded && !state.loading) void load();
    });
  }
  // A backend without the function answers PGRST202 ("Could not find the function") —
  // VeyletLib.missingFunction.
  /*
   * Pause keeps the link: the link, embed and QR show "not available" until Resume,
   * and then open the same walkthrough again. It needs no confirmation because it is
   * undone in one press; Turn off sharing below it stays the destructive one. Only a
   * database with tours.share_paused_at offers it (readTours), and a press answered
   * PGRST202 takes it away again without a word.
   */
  function pauseSharing(tour, supabase, ticket, parent) {
    if (!pauseAvailable) return;
    const row = document.createElement('div'); row.className = 'tour-pause';
    const hint = document.createElement('p'); hint.className = 'tour-state-help tour-pause-hint'; hint.textContent = PAUSE_HINT;
    const pause = button('Pause sharing', async () => {
      if (pause.disabled) return;
      pause.disabled = true;
      say('Pausing sharing…');
      const result = await settled(Promise.resolve().then(() => supabase.rpc('pause_tour_share', { p_tour_id: tour.id })));
      if (ticket !== deskVersion) return;
      if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in and check whether sharing was paused.'); return; }
      if (missingFunction(result)) { pauseAvailable = false; row.hidden = true; say(''); return; }
      if (failed(result)) { say('Pausing was not confirmed. Refresh the desk to check before retrying.'); pause.disabled = false; return; }
      const readback = await settled(Promise.resolve().then(() => supabase.from('tours').select('id,share_token,share_paused_at').eq('id', tour.id).single()));
      if (ticket !== deskVersion) return;
      const current = firstRow(readback.value?.data);
      say(!failed(readback) && sharePaused(current) ? PAUSED_SAID : 'The request completed, but the paused state could not be confirmed. Refresh the desk.', true);
      await loadDesk(supabase);
    });
    pause.dataset.control = 'pause-share';
    const actions = document.createElement('p'); actions.className = 'tour-actions-row'; actions.append(pause);
    row.append(actions, hint); parent.append(row);
    const say = rowSay(tour, row);
  }
  // A paused walkthrough's one filled action. `gate` is what the listing's sharing waits
  // for (its question or the tenant's consent): that fix comes first, Resume beside it.
  function resumeSharing(tour, item, supabase, ticket, gate = null, deck = null) {
    const blocked = reason => {
      say(shareWords(reason));
      if (fixed || !gateCanOpen(tour.property_id)) return;
      const fix = button(gateFixLabel(reason), () => gateOpen(tour.property_id, reason));
      fix.className = 'tour-action tour-action-primary'; fix.dataset.control = 'share-fix-' + reason;
      resume.className = 'tour-action'; actions.replaceChildren(fix, resume); fixed = true;
    };
    let fixed = false;
    const resume = button('Resume sharing', async () => {
      if (resume.disabled) return;
      resume.disabled = true;
      say('Resuming sharing…');
      const result = await settled(Promise.resolve().then(() => supabase.rpc('resume_tour_share', { p_tour_id: tour.id })));
      if (ticket !== deskVersion) return;
      if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in and check whether sharing resumed.'); return; }
      const refused = failed(result) && !missingFunction(result) ? shareRefusal(result) : null;
      if (refused === 'plan') {
        resume.disabled = false; say(shareWords('plan'));
        if (!fixed && !APP_MODE) { resume.className = 'tour-action'; actions.replaceChildren(restartPlanButton(tour), resume); fixed = true; }
        return;
      }
      if (refused === 'occupancy' || refused === 'consent' || refused === 'business') { resume.disabled = false; blocked(refused); return; }
      if (failed(result) || missingFunction(result)) { say('Resuming was not confirmed. Refresh the desk to check before retrying.'); resume.disabled = false; return; }
      const readback = await settled(Promise.resolve().then(() => supabase.from('tours').select('id,share_token,share_paused_at').eq('id', tour.id).single()));
      if (ticket !== deskVersion) return;
      const current = firstRow(readback.value?.data);
      say(!failed(readback) && current?.share_token && !current.share_paused_at ? RESUMED_SAID : 'The request completed, but the sharing state could not be confirmed. Refresh the desk.', true);
      await loadDesk(supabase);
    });
    resume.className = 'tour-action tour-action-primary'; resume.dataset.control = 'resume-share';
    const actions = document.createElement('p'); actions.className = 'tour-actions-row'; actions.append(resume);
    if (gate) message(item, shareWords(gate), 'tour-state-help tour-share-problem');
    if (deck) deck.place(actions); else item.append(actions);
    const say = rowSay(tour, item);
    if (gate && gateCanOpen(tour.property_id)) {
      const fix = button(gateFixLabel(gate), () => gateOpen(tour.property_id, gate));
      fix.className = 'tour-action tour-action-primary'; fix.dataset.control = 'share-fix-' + gate;
      resume.className = 'tour-action'; actions.replaceChildren(fix, resume); fixed = true;
    }
  }
  /*
   * How often the link was opened and the agent contacted, from get_tour_view_stats
   * (the viewer beacon's counts). Hidden while the backend has no such function, and
   * on any error or odd answer: a missing count is never shown as zero.
   */
  const CHANNEL_NAMES = Object.freeze({
    link: 'Direct link',
    qr: 'QR code',
    embed: 'Website embed',
    portal: 'Portal or CRM',
    video: 'Video',
    unknown: 'Other',
  });
  function formatDurationSeconds(seconds) {
    if (!Number.isInteger(seconds) || seconds <= 0) return '';
    if (seconds < 60) return seconds + 's';
    const mins = Math.floor(seconds / 60), rem = seconds % 60;
    return rem ? mins + 'm ' + rem + 's' : mins + 'm';
  }
  /** Seconds as a whole number: a database average arrives as 104.6 (or "104.6"), a total as an integer. */
  function wholeSeconds(value) {
    const number = typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
  }
  function positiveEntries(map) {
    if (!map || typeof map !== 'object') return [];
    return Object.entries(map).filter(([, v]) => Number.isInteger(v) && v > 0).sort((a, b) => b[1] - a[1]);
  }
  /*
   * Insights in plain words. Every sentence is built from one answer and says no more
   * than it holds (get_tour_view_stats): opens, days_with_opens, avg_dwell_seconds,
   * call_taps, email_taps, share_taps, by_src, by_host, by_room (visits per room) and
   * by_room_seconds (viewing seconds per room). A room's share is its seconds over all
   * rooms' seconds. The counts are of opens and taps, not of people: one person opening
   * twice is two opens, so nothing here says "buyers" or "viewers who".
   */
  const countTimes = count => (count === 1 ? 'once' : count === 2 ? 'twice' : count + ' times');
  function roomTimes(row) {
    const rooms = positiveEntries(row?.by_room_seconds);
    const total = rooms.reduce((sum, [, seconds]) => sum + seconds, 0);
    const visits = row?.by_room && typeof row.by_room === 'object' ? row.by_room : {};
    return rooms.map(([name, seconds]) => ({ name, seconds, share: total > 0 ? Math.round((seconds / total) * 100) : 0,
      visits: viewCount(visits[name]) }));
  }
  // Under this many opens a ranking of rooms is noise, and the sentence says so instead. Once the
  // backend counts visits (the last 90 days, the period the room times cover), the same line holds for them.
  const INSIGHTS_MIN_OPENS = 5;
  function insightsSparse(row) {
    const visits = viewCount(row?.visits);
    return (viewCount(row?.opens) || 0) < INSIGHTS_MIN_OPENS || (visits !== null && visits < INSIGHTS_MIN_OPENS);
  }
  function insightsLead(row) {
    const opens = viewCount(row?.opens) || 0;
    const days = viewCount(row?.days_with_opens);
    const calls = viewCount(row?.call_taps), emails = viewCount(row?.email_taps);
    const dwell = formatDurationSeconds(wholeSeconds(row?.avg_dwell_seconds));
    const parts = ['Opened ' + countTimes(opens) + (days !== null && days > 0 ? ' on ' + days + (days === 1 ? ' day' : ' days') : '') + (dwell ? ', for ' + dwell + ' on average' : '') + '.'];
    const rooms = roomTimes(row).slice(0, 3);
    if (rooms.length && insightsSparse(row)) parts.push('It is too early to say which rooms hold attention.');
    else if (rooms.length) {
      const said = rooms.map((room, index) => room.name + ' (' + room.share + '%' + (index === 0 ? ' of viewing time' : '') + ')');
      parts.push('Viewers spent longest in ' + said[0] + (said[1] ? ', followed by ' + said.slice(1).join(' and ') : '') + '.');
    }
    const taps = [calls ? 'the call button was tapped ' + countTimes(calls) : '', emails ? 'the email button ' + (calls ? '' : 'was tapped ') + countTimes(emails) : ''].filter(Boolean);
    if (calls !== null && emails !== null) parts.push(taps.length ? taps.join(' and ').replace(/^t/, 'T') + '.' : 'Nobody has tapped call or email yet.');
    else parts.push(taps.length ? taps.join(' and ').replace(/^t/, 'T') + '. Contact tap counts are incomplete.' : 'Contact tap counts are incomplete.');
    return parts.join(' ');
  }
  function channelWords(row) {
    const opens = viewCount(row?.opens) || 0;
    return positiveEntries(row?.by_src).map(([key, count]) => (CHANNEL_NAMES[key] || key) + ' ' + count + ' (' + Math.round((count / Math.max(1, opens)) * 100) + '%)');
  }
  function vendorReportText(title, row, lastDate) {
    const name = typeof title === 'string' && title.trim() ? title.trim() : 'Walkthrough';
    const opens = viewCount(row?.opens) || 0;
    const days = viewCount(row?.days_with_opens);
    const calls = viewCount(row?.call_taps);
    const emails = viewCount(row?.email_taps);
    const shares = viewCount(row?.share_taps);
    const dwell = formatDurationSeconds(wholeSeconds(row?.avg_dwell_seconds));
    const lines = [
      'Walkthrough update: ' + name,
      insightsLead(row),
      '',
      'Opens: ' + opens + (days !== null ? ' on ' + days + (days === 1 ? ' day' : ' days') : '') + (lastDate ? ', last opened ' + lastDate : ''),
    ];
    if (dwell) lines.push('Average time: ' + dwell);
    const tapDetail = [calls !== null ? calls + (calls === 1 ? ' call tap' : ' call taps') : 'call taps not available',
      emails !== null ? emails + (emails === 1 ? ' email tap' : ' email taps') : 'email taps not available'].join(', ');
    lines.push('Contact taps: ' + (calls !== null && emails !== null ? String(calls + emails) : 'Not available') + ' (' + tapDetail + ')' + (shares !== null ? ' · Share taps: ' + shares : ''));
    lines.push('Opens include repeats. Contact taps are not confirmed enquiries.');
    const channels = channelWords(row);
    if (channels.length) lines.push('Opened from: ' + channels.join(' · '));
    const hosts = positiveEntries(row?.by_host);
    if (hosts.length) {
      lines.push('Embedded on: ' + hosts.map(([h, c]) => h + ' (' + c + ')').join(', '));
    }
    const rooms = insightsSparse(row) ? [] : roomTimes(row);
    if (rooms.length) {
      lines.push('Time by room: ' + rooms.map(room => room.name + ' ' + formatDurationSeconds(room.seconds) + ' (' + room.share + '%' +
        (room.visits !== null ? ', ' + room.visits + (room.visits === 1 ? ' visit' : ' visits') : '') + ')').join(' · '));
    } else {
      const visited = positiveEntries(row?.by_room);
      if (visited.length) lines.push('Visits by room: ' + visited.map(([r, c]) => r + ' ' + c).join(' · '));
    }
    return lines.join('\n');
  }
  /*
   * Walkthrough stop activity, from get_tour_view_heatmap(p_tour_id):
   *   { stops: [{ stop, room, visits, seconds, bins: { "<yaw 0..11>_<pitch 0..2>": seconds } }], visits, since }
   * The viewer's page fills it (dist/client-page.js, kinds stop and look): yaw bin k is the
   * 30-degree sector 30k..30k+30 of the walkthrough's own compass, where 0 degrees looks along
   * the package's -Z axis and the angle grows turning left (anticlockwise seen from above);
   * pitch 0 is down, 1 level, 2 up. Seconds and bins are whole seconds; a bin under half a
   * second is left out, so shares are of the binned time. It answers for this version of the
   * walkthrough only, over the last 90 days, in totals: never a visit or a viewer.
   * The desk draws it twice: a floor plan with a circle per stop, and a table with a row per
   * stop, so nothing is said by a mark alone. A backend without the function (PGRST202)
   * shows no panel at all, as the view counts do. A failed read says so and offers to try again.
   */
  /*
   * Under this many visits a pattern is one or two people, so the desk shows counts
   * only: no share, no shade and no look direction, for the walkthrough as a whole
   * and for any one stop. The database draft enforces no minimum of its own
   * (get_tour_view_heatmap answers for a single visit), so the line is held here.
   */
  const HEAT_MIN_VISITS = 5;
  // The table opens on its busiest stops; a button shows the rest.
  const HEAT_ROWS_SHOWN = 8;
  // Waiting is drawn only once it has lasted this long, so a quick answer never flashes a placeholder.
  const HEAT_SKELETON_MS = 300;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  /** The answer as clean rows ranked by time, or null when it is not the shape above. */
  function heatmapFrom(data) {
    const answer = firstRow(data);
    if (!answer || typeof answer !== 'object' || !Array.isArray(answer.stops)) return null;
    const stops = [];
    for (const item of answer.stops) {
      if (!item || typeof item !== 'object' || !Number.isInteger(item.stop) || item.stop < 0 || item.stop > 63) return null;
      const seconds = wholeSeconds(item.seconds), visits = viewCount(item.visits);
      if (seconds === null || visits === null) return null;
      const cells = [];
      let binned = 0;
      for (const [key, value] of Object.entries(item.bins && typeof item.bins === 'object' ? item.bins : {})) {
        const match = /^(\d|1[01])_([0-2])$/.exec(key);
        const amount = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
        if (!match || !amount) continue;
        cells.push({ yaw: Number(match[1]), pitch: Number(match[2]), seconds: amount });
        binned += amount;
      }
      cells.sort((a, b) => b.seconds - a.seconds || a.yaw - b.yaw || a.pitch - b.pitch);
      const room = typeof item.room === 'string' && item.room.trim() ? item.room.trim().slice(0, 60) : '';
      stops.push({ stop: item.stop, room, visits, seconds, cells, binned });
    }
    stops.sort((a, b) => b.seconds - a.seconds || a.stop - b.stop);
    return { stops, visits: viewCount(answer.visits), since: typeof answer.since === 'string' ? answer.since : '' };
  }
  const heatShare = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
  /*
   * A standing spot is named by its room and its order in that room ("Kitchen, second
   * stop"); a room with one stop is just the room. The order is the walkthrough's own
   * stop order. A stop with no room name keeps its number, which is all there is.
   */
  const HEAT_ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  function heatNames(stops) {
    const names = new Map();
    const rooms = new Map();
    for (const row of [...stops].sort((a, b) => a.stop - b.stop)) {
      if (!row.room) continue;
      if (!rooms.has(row.room)) rooms.set(row.room, []);
      rooms.get(row.room).push(row);
    }
    for (const row of stops) {
      const same = row.room ? rooms.get(row.room) : null;
      const place = same ? same.indexOf(row) : -1;
      names.set(row, !row.room ? 'Stop ' + (row.stop + 1) + ' (room not named)'
        : same.length === 1 ? row.room : row.room + ', ' + (HEAT_ORDINALS[place] || (place + 1) + 'th') + ' stop');
    }
    return names;
  }
  /*
   * How people looked around at a stop, from its yaw bins (12 sectors of 30 degrees,
   * summed over down, level and up). The data says how concentrated the looking was,
   * never what was looked at, so the words stop there: fewer than five visits to the
   * stop is too few to say; under 15 seconds at the stop is too brief; 40% or more of
   * the time in one sector is mostly one direction; else 70% or more inside three
   * neighbouring sectors is mostly one side; else all around. `from` and `to` are the
   * sector's edges in degrees, anticlockwise from the package's -Z axis, for the plan.
   */
  const HEAT_MIN_SECONDS = 15;
  function heatLook(row) {
    if (!(row.binned > 0)) return { words: 'No camera direction recorded' };
    if (row.visits < HEAT_MIN_VISITS) return { words: 'Too few visits to compare directions' };
    if (row.seconds < HEAT_MIN_SECONDS) return { words: 'Too little time to compare directions' };
    const yaw = Array.from({ length: 12 }, (_, sector) => row.cells.filter(cell => cell.yaw === sector).reduce((sum, cell) => sum + cell.seconds, 0));
    const top = Math.max(...yaw);
    if (top / row.binned >= 0.4) {
      const sector = yaw.indexOf(top);
      return { words: 'Mostly one direction (' + heatShare(top, row.binned) + '% of the time)', from: sector * 30, to: sector * 30 + 30 };
    }
    const sides = yaw.map((_, sector) => yaw[sector] + yaw[(sector + 1) % 12] + yaw[(sector + 2) % 12]);
    const side = Math.max(...sides);
    if (side / row.binned >= 0.7) {
      const sector = sides.indexOf(side);
      return { words: 'Mostly one side of the room (' + heatShare(side, row.binned) + '% of the time)', from: sector * 30, to: sector * 30 + 90 };
    }
    return { words: 'Varied directions' };
  }
  /*
   * The shade scale: three steps of one hue, light to dark, by the total time looked
   * from the stop. The steps are round durations chosen so the busiest stop lands in
   * the darkest one, and the legend names each step's range.
   */
  const HEAT_BREAKS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 600, 900, 1200, 1800, 3600, 7200, 14400, 36000];
  function heatScale(stops) {
    const most = Math.max(0, ...stops.map(row => row.seconds));
    const step = HEAT_BREAKS.find(value => value * 3 >= most) || HEAT_BREAKS[HEAT_BREAKS.length - 1];
    return { level: seconds => (seconds >= step * 2 ? 3 : seconds >= step ? 2 : 1),
      labels: ['Under ' + formatDurationSeconds(step), formatDurationSeconds(step) + ' to ' + formatDurationSeconds(step * 2), formatDurationSeconds(step * 2) + ' and over'] };
  }
  /*
   * Where the stops stand, from the walkthrough's own streamed package: manifest.json
   * lists each stop's floor point (x, y, z in the package's frame, in stop order, so
   * stop n of the heat map is stops[n]) and names walkable.json, the floor a viewer
   * can walk on (a grid of cells; bit c + r * columns of the base64 mask, least
   * significant bit first, as dist/tour-player-v2.js reads it). The signed-in owner
   * finds the package through get_tour_package_base, as the preview does. A zipped
   * package, a home on more than one level, a backend without the function or any
   * unreadable answer has no plan: the table still lists every stop.
   */
  const FLOOR_READ_MS = 8000;
  const FLOOR_CELLS_MAX = 400000;
  const FLOOR_RUNS_MAX = 6000;
  // get_tour_package_base, until an answer says the backend does not have it (PGRST202).
  let floorAvailable = true;
  function floorMask(json) {
    if (!json || json.version !== 1 || !(json.cell_metres > 0) || json.cell_metres > 1
        || !Array.isArray(json.origin) || json.origin.length !== 2 || !json.origin.every(Number.isFinite)
        || !Number.isInteger(json.columns) || !Number.isInteger(json.rows) || json.columns < 1 || json.rows < 1
        || json.columns * json.rows > FLOOR_CELLS_MAX || typeof json.mask !== 'string' || typeof atob !== 'function') return null;
    let binary = '';
    try { binary = atob(json.mask); } catch { return null; }
    const { columns, rows } = json;
    if (binary.length !== Math.ceil(columns * rows / 8)) return null;
    const on = (c, r) => ((binary.charCodeAt((r * columns + c) >> 3) >> ((r * columns + c) & 7)) & 1) === 1;
    // Each row's lit cells as runs [first column, row, length], so the floor is a few hundred boxes, not thousands.
    const runs = [];
    for (let r = 0; r < rows; r++) {
      let start = -1;
      for (let c = 0; c <= columns; c++) {
        const lit = c < columns && on(c, r);
        if (lit && start < 0) start = c;
        if (!lit && start >= 0) { runs.push([start, r, c - start]); start = -1; }
      }
      if (runs.length > FLOOR_RUNS_MAX) return null;
    }
    return runs.length ? { cell: json.cell_metres, x0: json.origin[0], z0: json.origin[1], runs } : null;
  }
  function floorFrom(manifest, walkable) {
    if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.stops) || !manifest.stops.length || manifest.stops.length > 64) return null;
    const stops = [];
    for (const stop of manifest.stops) {
      const at = stop && Array.isArray(stop.floor) && stop.floor.length === 3 && stop.floor.every(Number.isFinite) ? stop.floor : null;
      if (!at) return null;
      stops.push({ x: at[0], y: at[1], z: at[2], level: typeof stop.floor_id === 'string' ? stop.floor_id : '' });
    }
    // One plan cannot hold two storeys: a home on more than one level keeps to the table.
    const heights = stops.map(stop => stop.y);
    if (new Set(stops.map(stop => stop.level)).size > 1 || Math.max(...heights) - Math.min(...heights) > 1.5) return null;
    return { stops, mask: floorMask(walkable) };
  }
  async function floorRead(url, limit) {
    if (typeof window.fetch !== 'function') return null;
    const reply = await window.fetch(url, { credentials: 'omit' });
    if (!reply || !reply.ok) return null;
    const text = await reply.text();
    return text.length > limit ? null : JSON.parse(text);
  }
  async function tourFloor(tour, supabase) {
    if (!floorAvailable || !supabase || !/\/manifest\.json$/.test(tour.storage_path || '')) return null;
    const located = await settled(Promise.resolve().then(() => supabase.rpc('get_tour_package_base', { p_tour_id: tour.id })), FLOOR_READ_MS);
    if (missingFunction(located)) { floorAvailable = false; return null; }
    if (failed(located)) return null;
    const base = firstRow(located.value?.data)?.package_base_url;
    if (typeof base !== 'string' || !/^(https:\/\/|\/(?!\/))\S*\/$/.test(base)) return null;
    const manifest = (await settled(floorRead(base + 'manifest.json', 600000), FLOOR_READ_MS)).value || null;
    const path = manifest?.walkable && typeof manifest.walkable.path === 'string' && /^[\w.-]+(\/[\w.-]+)*\.json$/.test(manifest.walkable.path)
      && !manifest.walkable.path.includes('..') ? manifest.walkable.path : '';
    const walkable = manifest && path ? (await settled(floorRead(base + path, 2000000), FLOOR_READ_MS)).value || null : null;
    return floorFrom(manifest, walkable);
  }
  const svgNode = (tag, attributes = {}) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  };
  /*
   * The plan: the walkable floor seen from above with every stop where it stands, in
   * the package's own proportions (one scale for both axes; the package itself says
   * "Not to scale", so no distance is claimed). -Z is up and +X is right, so a look
   * direction of 0 degrees points up and angles turn anticlockwise, as yaw does.
   * A circle's size is its visits; its shade is its step of the time scale; a wedge
   * points where most of the looking went, when heatLook can say. Each circle wears
   * its stop number, the same number as its table row and its circle in the
   * walkthrough. Under five visits the circles are outlines sized by visits and
   * nothing else. The plan is a picture: every stop is a row of the table beside it.
   */
  const PLAN_WIDTH = 320;
  const PLAN_PAD = 30;
  function heatPlan(heat, floor, names, scale, sparse) {
    if (!floor || typeof document.createElementNS !== 'function') return null;
    const placed = heat.stops.filter(row => floor.stops[row.stop]);
    if (!placed.length) return null;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const extend = (x, z) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); };
    for (const stop of floor.stops) extend(stop.x, stop.z);
    const mask = floor.mask;
    if (mask) for (const [c, r, length] of mask.runs) { extend(mask.x0 + c * mask.cell, mask.z0 + r * mask.cell); extend(mask.x0 + (c + length) * mask.cell, mask.z0 + (r + 1) * mask.cell); }
    const wide = Math.max(maxX - minX, 1), deep = Math.max(maxZ - minZ, 1);
    const room = PLAN_WIDTH - PLAN_PAD * 2;
    const height = Math.round(Math.min(380, Math.max(180, PLAN_PAD * 2 + room * deep / wide)));
    const k = Math.min(room / wide, (height - PLAN_PAD * 2) / deep);
    const left = (PLAN_WIDTH - (maxX - minX) * k) / 2, top = (height - (maxZ - minZ) * k) / 2;
    const px = x => Math.round((left + (x - minX) * k) * 10) / 10;
    const pz = z => Math.round((top + (z - minZ) * k) * 10) / 10;
    const svg = svgNode('svg', { class: 'tour-heat-plan', viewBox: '0 0 ' + PLAN_WIDTH + ' ' + height, role: 'img' });
    const busiest = placed.find(row => row.visits >= HEAT_MIN_VISITS);
    svg.setAttribute('aria-label', (mask ? 'Floor plan' : 'Stop positions') + ' from above with ' + placed.length + (placed.length === 1 ? ' stop' : ' stops') + ' marked'
      + (sparse || !busiest || !busiest.seconds ? '' : ', most time among shaded stops at ' + names.get(busiest)) + '. The table lists every stop.');
    if (mask) {
      const d = mask.runs.map(([c, r, length]) => 'M' + px(mask.x0 + c * mask.cell) + ' ' + pz(mask.z0 + r * mask.cell)
        + 'h' + (Math.round(length * mask.cell * k * 10) / 10) + 'v' + (Math.round(mask.cell * k * 10) / 10 + 0.4) + 'h-' + (Math.round(length * mask.cell * k * 10) / 10) + 'Z').join('');
      // Drawn twice: the outline first, then the fill over its inner edges, so only the floor's outer edge shows.
      svg.append(svgNode('path', { class: 'tour-heat-floor-edge', d }), svgNode('path', { class: 'tour-heat-floor', d }));
    }
    const seen = new Map(heat.stops.map(row => [row.stop, row]));
    floor.stops.forEach((stop, index) => {
      if (!seen.has(index)) svg.append(svgNode('circle', { class: 'tour-heat-spot-unvisited', cx: px(stop.x), cy: pz(stop.z), r: 3.5, 'data-stop': index }));
    });
    const most = Math.max(1, ...placed.map(row => row.visits));
    const radius = row => Math.round((5 + 9 * Math.sqrt(row.visits / most)) * 10) / 10;
    // Wedges under the circles; big circles under small ones, so none is hidden.
    const drawn = [...placed].sort((a, b) => radius(b) - radius(a) || a.stop - b.stop);
    if (!sparse) for (const row of drawn) {
      const look = heatLook(row);
      if (look.from === undefined) continue;
      const cx = px(floor.stops[row.stop].x), cy = pz(floor.stops[row.stop].z), reach = radius(row) + 10;
      const point = degrees => { const angle = degrees * Math.PI / 180; return (cx - reach * Math.sin(angle)).toFixed(1) + ' ' + (cy - reach * Math.cos(angle)).toFixed(1); };
      svg.append(svgNode('path', { class: 'tour-heat-look', 'data-stop': row.stop, 'data-from': look.from, 'data-to': look.to,
        d: 'M' + cx + ' ' + cy + 'L' + point(look.from) + 'A' + reach + ' ' + reach + ' 0 0 0 ' + point(look.to) + 'Z' }));
    }
    for (const row of drawn) {
      svg.append(svgNode('circle', { class: 'tour-heat-spot', cx: px(floor.stops[row.stop].x), cy: pz(floor.stops[row.stop].z), r: radius(row),
        'data-stop': row.stop, 'data-level': sparse || row.visits < HEAT_MIN_VISITS ? 'count' : scale.level(row.seconds) }));
    }
    for (const row of drawn) {
      const reach = radius(row) * 0.72 + 3;
      const x = Math.min(PLAN_WIDTH - 16, px(floor.stops[row.stop].x) + reach), y = Math.max(12, pz(floor.stops[row.stop].z) - reach);
      const label = svgNode('text', { class: 'tour-heat-number', x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, 'aria-hidden': 'true' });
      label.textContent = String(row.stop + 1);
      svg.append(label);
    }
    return { svg, hasFloor: Boolean(mask), unvisited: floor.stops.length - floor.stops.filter((_, index) => seen.has(index)).length, missing: heat.stops.length - placed.length,
      shaded: !sparse && placed.some(row => row.visits >= HEAT_MIN_VISITS), limited: !sparse && placed.some(row => row.visits < HEAT_MIN_VISITS),
      looks: sparse ? 0 : drawn.filter(row => heatLook(row).from !== undefined).length };
  }
  // The plan's key, under the plan: one line per thing a mark can say, each with its unit.
  function heatLegend(heat, plan, scale, sparse) {
    const list = document.createElement('ul'); list.className = 'tour-heat-legend';
    const part = (text, ...marks) => {
      const item = document.createElement('span'); item.className = 'tour-heat-legend-item';
      const words = document.createElement('span'); words.textContent = text;
      item.append(...marks, words); return item;
    };
    const line = (className, ...parts) => { const item = document.createElement('li'); item.className = className; item.append(...parts); list.append(item); };
    const key = () => svgNode('svg', { class: 'tour-heat-key', viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', focusable: 'false' });
    const swatch = (level, r = 5) => {
      const icon = key();
      icon.append(svgNode('circle', { class: level === 'none' ? 'tour-heat-spot-unvisited' : 'tour-heat-spot', cx: 8, cy: 8, r, ...(level === 'none' ? {} : { 'data-level': level }) }));
      return icon;
    };
    const visits = heat.stops.map(row => row.visits);
    const least = Math.min(...visits), most = Math.max(...visits);
    line('tour-heat-legend-size', part('Circle size: visits, ' + (least === most ? most + ' at each stop' : least + ' to ' + most), swatch(plan.shaded ? 2 : 'count', 3), swatch(plan.shaded ? 2 : 'count', 6.5)));
    if (plan.shaded) line('tour-heat-legend-shade', part('Shade: time at the stop'), ...scale.labels.map((label, index) => part(label, swatch(index + 1))));
    if (plan.looks) {
      const icon = key();
      icon.append(svgNode('path', { class: 'tour-heat-look', d: 'M8 13L2.5 3.5A11 11 0 0 1 13.5 3.5Z' }));
      line('tour-heat-legend-look', part('Wedge: the main direction the walkthrough camera faced, not eye movement', icon));
    }
    if (plan.unvisited) line('tour-heat-legend-none', part('Small ring: no recorded visits', swatch('none', 3.5)));
    if (plan.limited) line('tour-heat-legend-limited', part('Outline: fewer than ' + HEAT_MIN_VISITS + ' visits at this stop', swatch('count')));
    line('tour-heat-legend-note', part(plan.hasFloor ? 'Seen from above, numbered as in the walkthrough. Not to scale.' : 'Stop positions only. No floor outline is available. Not to scale.'));
    return list;
  }
  /*
   * Every stop as a row: its number, name, visits and total time, then how people
   * looked around, in words. (A level / down / up split was dropped on 11 November:
   * no decision an agent makes turns on it.) It is the plan's other reading, so nothing
   * is said by a mark alone. Rows are a grid at every width (the words run under the
   * name), so the roles a table loses to that are set by hand. Under five visits the
   * look column is left out. It never scrolls sideways.
   */
  // "Total time": the stop's time over all its visits, where the room table gives the average per visit.
  const HEAT_COLUMNS = ['No.', 'Stop', 'Visits', 'Total time', 'Camera direction'];
  function gridTable(className, captionText, columns) {
    const table = document.createElement('table'); table.className = className; table.setAttribute('role', 'table');
    const caption = document.createElement('caption'); caption.textContent = captionText;
    const head = document.createElement('thead'), headRow = document.createElement('tr'), body = document.createElement('tbody');
    head.setAttribute('role', 'rowgroup'); body.setAttribute('role', 'rowgroup'); headRow.setAttribute('role', 'row');
    for (const [text, kind] of columns) {
      const cell = document.createElement('th'); cell.setAttribute('scope', 'col'); cell.setAttribute('role', 'columnheader');
      cell.className = 'tour-cell-' + kind; cell.textContent = text; headRow.append(cell);
    }
    head.append(headRow); table.append(caption, head, body);
    const row = (className, cells) => {
      const line = document.createElement('tr'); line.className = className; line.setAttribute('role', 'row');
      cells.forEach(([text, kind, header], index) => {
        const cell = document.createElement(header ? 'th' : 'td');
        if (header) cell.setAttribute('scope', 'row');
        cell.setAttribute('role', header ? 'rowheader' : 'cell');
        cell.className = 'tour-cell-' + kind; cell.dataset.label = columns[index][0]; cell.textContent = text; line.append(cell);
      });
      body.append(line); return line;
    };
    return { table, body, row };
  }
  function heatTable(heat, names, sparse) {
    const columns = [[HEAT_COLUMNS[0], 'key'], [HEAT_COLUMNS[1], 'name'], [HEAT_COLUMNS[2], 'number'], [HEAT_COLUMNS[3], 'number']];
    if (!sparse) columns.push([HEAT_COLUMNS[4], 'words']);
    const made = gridTable('tour-heat-table', 'Most time first.', columns);
    heat.stops.forEach((row, index) => {
      const cells = [[String(row.stop + 1), 'key'], [names.get(row), 'name', true], [String(row.visits), 'number'], [formatDurationSeconds(row.seconds) || 'Under 1s', 'number']];
      if (!sparse) cells.push([heatLook(row).words, 'words']);
      const line = made.row('tour-heat-row', cells);
      line.hidden = index >= HEAT_ROWS_SHOWN;
    });
    return made;
  }
  // One name for the whole group: its heading, its busy and empty states and the
  // section's accessible name can never say different things.
  const STOP_ACTIVITY = 'Walkthrough stop activity';
  function heatTitle(text, className = 'tour-heat-title') {
    const title = document.createElement('h4'); title.className = className; title.textContent = text; return title;
  }
  // The placeholder has the answer's shape: the plan's box and its key, then three rows.
  // The version group's period line, before the answer names its visits: which period this is, always.
  function heatScope(scope, text = PERIOD_VERSION + '.') { if (scope) { scope.textContent = text; scope.hidden = false; } }
  function heatWaiting(panel, list, scope = null) {
    heatScope(scope);
    const plan = document.createElement('div'); plan.className = 'tour-heat-map tour-heat-skeleton';
    const box = document.createElement('div'); box.className = 'tour-heat-plan plan-skeleton'; box.setAttribute('aria-hidden', 'true');
    plan.append(box, skeletonLine('p', 'tour-heat-legend', 30), skeletonLine('p', 'tour-heat-legend', 44));
    const busy = document.createElement('p'); busy.className = 'tour-heat-busy'; busy.textContent = 'Loading stop activity…';
    panel.replaceChildren(heatTitle(STOP_ACTIVITY), busy, plan);
    panel.setAttribute('aria-busy', 'true'); panel.hidden = false;
    const rows = [0, 1, 2].map(() => skeletonLine('p', 'tour-heat-row tour-heat-skeleton', 40));
    list.replaceChildren(heatTitle('Time per stop'), ...rows); list.hidden = false;
  }
  function heatProblem(panel, list, retry, scope = null) {
    heatScope(scope);
    const words = document.createElement('p'); words.className = 'tour-heat-problem';
    words.textContent = 'Stop activity couldn’t be loaded. You can still read the figures above.';
    const again = button('Try again', retry); again.dataset.control = 'heat-retry';
    const actions = document.createElement('p'); actions.className = 'tour-actions-row'; actions.append(again);
    panel.replaceChildren(heatTitle(STOP_ACTIVITY), words, actions);
    panel.removeAttribute('aria-busy'); panel.hidden = false;
    list.replaceChildren(); list.hidden = true;
  }
  function renderHeat(panel, list, heat, floor, scope = null) {
    panel.removeAttribute('aria-busy');
    const title = heatTitle(STOP_ACTIVITY);
    heatScope(scope);
    if (!heat.stops.length) {
      const empty = document.createElement('p'); empty.className = 'tour-heat-empty';
      empty.textContent = 'No stop activity recorded for this version yet.';
      panel.replaceChildren(title, empty); panel.hidden = false;
      list.replaceChildren(); list.hidden = true;
      return;
    }
    const sparse = heat.visits === null || heat.visits < HEAT_MIN_VISITS;
    const since = heat.since ? window.VeyletSharing?.hostingDate?.(heat.since) || '' : '';
    // The group's one period line: this version only, its visits, from its oldest one counted.
    const said = PERIOD_VERSION + (heat.visits !== null ? ': ' + heat.visits + (heat.visits === 1 ? ' visit' : ' visits') + (since ? ' since ' + since : '') : since ? ', since ' + since : '') + '.';
    heatScope(scope, said);
    const parts = [title];
    if (sparse) {
      const few = document.createElement('p'); few.className = 'tour-heat-few';
      few.textContent = heat.visits === null
        ? 'Visit count unavailable. Time shading and camera directions are hidden.'
        : 'Fewer than ' + HEAT_MIN_VISITS + ' visits so far. Time shading and camera directions are hidden.';
      parts.push(few);
    }
    const names = heatNames(heat.stops);
    // The shade scale covers only stops with enough visits to say anything: a stop short
    // of them stays an outline next to shaded ones, never the scale's darkest end.
    const comparable = sparse ? [] : heat.stops.filter(row => row.visits >= HEAT_MIN_VISITS);
    const scale = heatScale(comparable);
    const plan = heatPlan(heat, floor, names, scale, sparse);
    if (plan) {
      const figure = document.createElement('figure'); figure.className = 'tour-heat-map';
      const key = document.createElement('figcaption'); key.append(heatLegend(heat, plan, scale, sparse));
      figure.append(plan.svg, key);
      parts.push(figure);
      if (plan.missing) {
        const off = document.createElement('p'); off.className = 'tour-heat-off';
        off.textContent = plan.missing + (plan.missing === 1 ? ' stop is' : ' stops are') + ' not on this plan. The table lists ' + (plan.missing === 1 ? 'it.' : 'them.');
        parts.push(off);
      }
    } else {
      const none = document.createElement('p'); none.className = 'tour-heat-noplan';
      none.textContent = 'There is no floor plan for this walkthrough here. The table lists every stop.';
      parts.push(none);
    }
    panel.replaceChildren(...parts); panel.hidden = false;
    const made = heatTable(heat, names, sparse);
    const rows = [heatTitle('Time per stop'), made.table];
    if (heat.stops.length > HEAT_ROWS_SHOWN) {
      const all = 'Show all ' + heat.stops.length + ' stops', fewer = 'Show the top ' + HEAT_ROWS_SHOWN;
      const more = button(all, () => {
        const open = more.getAttribute('aria-expanded') !== 'true';
        Array.from(made.body.children).forEach((line, index) => { line.hidden = !open && index >= HEAT_ROWS_SHOWN; });
        more.setAttribute('aria-expanded', open ? 'true' : 'false'); more.textContent = open ? fewer : all;
      });
      more.dataset.control = 'heat-all'; more.setAttribute('aria-expanded', 'false');
      const actions = document.createElement('p'); actions.className = 'tour-actions-row'; actions.append(more);
      rows.push(actions);
    }
    list.replaceChildren(...rows); list.hidden = false;
  }
  /** Asked once, the first time the insights are opened; until an answer says the backend does not have it. */
  function tourHeat(tour, panel, list, supabase, ticket, scope = null) {
    // Asked once: opening the panel again leaves what it drew as it is.
    if (panel.dataset.asked === 'true') return;
    panel.className = 'tour-heat'; panel.hidden = true; list.hidden = true;
    if (!heatAvailable || !supabase) return;
    panel.dataset.asked = 'true';
    let answered = false;
    setTimeout(() => { if (!answered && ticket === deskVersion) heatWaiting(panel, list, scope); }, HEAT_SKELETON_MS);
    const reads = Promise.all([
      settled(Promise.resolve().then(() => supabase.rpc('get_tour_view_heatmap', { p_tour_id: tour.id }))),
      tourFloor(tour, supabase).catch(() => null),
    ]);
    void reads.then(([reply, floor]) => {
      answered = true;
      if (ticket !== deskVersion) return;
      const clear = () => { panel.replaceChildren(); panel.removeAttribute('aria-busy'); panel.hidden = true; list.replaceChildren(); list.hidden = true; if (scope) scope.hidden = true; };
      if (missingFunction(reply)) { heatAvailable = false; clear(); return; }
      const heat = failed(reply) ? null : heatmapFrom(reply.value?.data);
      // A failed read or an answer that is not the contract's shape: said, with the one way on.
      if (!heat) { heatProblem(panel, list, () => { panel.dataset.asked = ''; clear(); tourHeat(tour, panel, list, supabase, ticket, scope); }, scope); return; }
      renderHeat(panel, list, heat, floor, scope);
    });
  }
  /*
   * The headline row: at most four figures, each with what it counts and the period
   * it covers. Opens, days and taps are counted over every stored record (the first
   * nine columns of get_tour_view_stats); the average comes from the last 90 days.
   */
  const PERIOD_ALL = 'Recorded history, every version', PERIOD_RECENT = 'Last 90 days, every version', PERIOD_VERSION = 'This version of the walkthrough';
  // The card's own share button (Share, or Copy link where there is no share sheet), for the panel that sends people to it.
  const cardShare = new WeakMap();
  // A live link's own Copy link button and QR code disclosure, while anyone can open the link (none while paused or offline).
  const cardLink = new WeakMap();
  // Beside a zero state (no opens, no enquiries): Copy link and QR code for that walkthrough's live link,
  // pressing the card's own controls rather than doing the job a second way. `lead`: a control to mirror first.
  function linkActions(item, control, lead = null, tag = 'p') {
    const link = item ? cardLink.get(item) : null;
    if (!link) return null;
    const row = document.createElement(tag); row.className = 'tour-actions-row tour-zero-actions';
    if (lead) {
      const send = button(lead.textContent, () => lead.click());
      send.dataset.control = control + '-share'; row.append(send);
    }
    if (lead !== link.copy) {
      const copy = button('Copy link', () => link.copy.click());
      copy.dataset.control = control + '-copy-link'; row.append(copy);
    }
    const qr = button('QR code', () => {
      if (link.qr.getAttribute('aria-expanded') !== 'true') link.qr.click();
      link.qr.focus?.();
    });
    qr.dataset.control = control + '-qr'; row.append(qr);
    return row;
  }
  const STOPPED_WORDS = Object.freeze({
    paused: 'Sharing is paused, so nobody can open the link and these counts stay as they are until you resume sharing.',
    offline: 'This walkthrough is offline, so nobody can open the link and these counts stay as they are. Restarting your plan brings the same link back.',
  });
  function insightsNote(className, text) {
    const note = document.createElement('p'); note.className = className; note.textContent = text; return note;
  }
  // The counts could not be read: said in the panel, with the one way on. A missing count is never shown as zero.
  function insightsProblem(entry, retry) {
    if (!entry) return;
    const body = document.createElement('div'); body.className = 'tour-insights-body';
    const again = button('Try again', () => { again.disabled = true; again.textContent = 'Trying…'; retry(); });
    again.dataset.control = 'insights-retry';
    const actions = document.createElement('p'); actions.className = 'tour-actions-row'; actions.append(again);
    body.append(insightsNote('tour-insights-problem', 'The view counts couldn’t be loaded. Nothing is lost.'), actions);
    entry.panel.replaceChildren(body);
    entry.show(true);
  }
  // `entry` is the card's Insights disclosure. `stopped` is 'paused' or 'offline' while nobody can open the link.
  function tourInsights(tour, row, title, entry, lastDate, supabase, ticket, item = null, stopped = '') {
    if (!entry) return;
    const opens = viewCount(row?.opens);
    if (opens === null) { entry.show(false); return; }
    const box = entry.panel;
    const body = document.createElement('div');
    body.className = 'tour-insights-body';
    if (opens === 0) {
      // Nothing to count yet: say so, say what will appear, and point at the one thing that changes it.
      const name = typeof title === 'string' && title.trim() ? title.trim() : 'your walkthrough';
      body.append(insightsNote('tour-insights-lead', 'No opens yet.'));
      body.append(insightsNote('tour-insights-note', stopped === 'paused' ? 'Sharing is paused, so nobody can open the link. Opens are counted once you resume sharing.'
        : stopped === 'offline' ? 'This walkthrough is offline, so nobody can open the link. Restarting your plan brings the same link back.'
        : 'Share ' + name + ' and opens show up here.'));
      const share = !stopped && item ? cardShare.get(item) : null;
      const actions = share ? linkActions(item, 'insights', share) : null;
      if (actions) body.append(actions);
      entry.opened = null;
      box.replaceChildren(body);
      entry.show(true);
      return;
    }
    const heat = document.createElement('section');
    heat.setAttribute('aria-label', STOP_ACTIVITY);
    const stops = document.createElement('div'); stops.className = 'tour-heat-list'; stops.hidden = true;
    const scope = insightsNote('tour-heat-scope', ''); scope.hidden = true;
    // Stop activity is asked for when the panel first opens, not before.
    entry.opened = () => tourHeat(tour, heat, stops, supabase, ticket, scope);
    const days = viewCount(row?.days_with_opens);
    const calls = viewCount(row?.call_taps);
    const emails = viewCount(row?.email_taps);
    const shares = viewCount(row?.share_taps);
    const dwell = formatDurationSeconds(wholeSeconds(row?.avg_dwell_seconds));
    // One sentence to repeat to a vendor and the report it opens wait behind one closed
    // disclosure; the figures and groups below answer on their own.
    const leadLine = document.createElement('p');
    leadLine.className = 'tour-insights-lead';
    leadLine.textContent = insightsLead(row);
    // While nobody can open the link, that comes first: the counts under it have stopped.
    if (STOPPED_WORDS[stopped]) body.append(insightsNote('tour-insights-stopped', STOPPED_WORDS[stopped]));
    const reportText = vendorReportText(title, row, lastDate);
    const reportFile = (slugOf(title) || 'veylet-walkthrough') + '-vendor-report.txt';
    const copyBtn = button('Copy vendor report', async () => {
      await window.VeyletSharing?.copy(reportText, null, statusEl, 'Vendor report copied. Paste it into your vendor update.');
      sayInsights('Vendor report copied. Paste it into your vendor update.');
    });
    copyBtn.dataset.control = 'copy-vendor-report';
    const downloadBtn = button('Download vendor report (.txt)', () => {
      try {
        const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8' });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = href; anchor.download = reportFile;
        anchor.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
        sayInsights('Vendor report saved as ' + reportFile + '.');
      } catch {
        sayInsights('The vendor report couldn’t be saved here. Use Copy vendor report instead.');
      }
    });
    downloadBtn.dataset.control = 'download-vendor-report';
    const actions = document.createElement('p');
    actions.className = 'tour-actions-row tour-insights-report';
    actions.append(copyBtn, downloadBtn);
    const report = document.createElement('details');
    report.className = 'account-details tour-report-details';
    const summary = document.createElement('summary');
    summary.textContent = 'Vendor report';
    report.append(summary, leadLine, actions);
    // The answers cover three periods (contract-gaps 4 and 6): opens, days and taps every
    // stored record of every version; time and rooms the last 90 days of every version;
    // stop activity this version only. Each group says its period once, first.
    body.append(insightsNote('tour-insights-scope', PERIOD_ALL + (lastDate ? ' · last opened ' + lastDate : '')));
    const figures = document.createElement('dl'); figures.className = 'tour-insights-figures';
    const figure = (term, value, detail = '') => {
      const group = document.createElement('div');
      const dt = document.createElement('dt'); dt.textContent = term;
      const dd = document.createElement('dd'); dd.textContent = value;
      group.append(dt, dd);
      if (detail) { const more = document.createElement('dd'); more.className = 'tour-insights-detail'; more.textContent = detail; group.append(more); }
      figures.append(group);
    };
    figure('Opens', String(opens));
    if (days !== null) figure('Days active', String(days));
    const tapsKnown = calls !== null && emails !== null;
    const tapBits = [calls !== null ? calls + (calls === 1 ? ' call tap' : ' call taps') : '',
      emails !== null ? emails + (emails === 1 ? ' email tap' : ' email taps') : ''].filter(Boolean).join(', ');
    figure('Contact taps', tapsKnown ? String(calls + emails) : 'Not available',
      tapsKnown ? (calls + emails > 0 ? tapBits : '') : (tapBits || 'Contact tap counts are incomplete.'));
    body.append(figures);
    body.append(insightsNote('tour-insights-disclaimer', 'Opens include repeats. Contact taps are not confirmed enquiries.'));
    body.append(report);
    const channels = channelWords(row);
    if (channels.length) body.append(insightsNote('tour-insights-channels', 'Opened from: ' + channels.join(' · ')));
    const hosts = positiveEntries(row?.by_host);
    if (hosts.length) body.append(insightsNote('tour-insights-hosts', 'Embedded on: ' + hosts.map(([h, c]) => h + ' (' + c + ')').join(', ')));
    if (shares !== null) body.append(insightsNote('tour-insights-shares', 'Share taps: ' + shares));
    /*
     * Time per room: rooms ranked by viewing time, each with its visits, its average
     * per visit (seconds over visits; the answer carries no median) and its share of
     * all rooms' time, drawn as a bar of that share. Before the time columns
     * exist, or under five visits, rooms are ranked by visits and only counts show.
     */
    const sparse = insightsSparse(row);
    const rooms = sparse ? [] : roomTimes(row);
    const visited = rooms.length ? [] : positiveEntries(row?.by_room);
    const recent = dwell || rooms.length || visited.length ? document.createElement('div') : null;
    if (recent) {
      recent.className = 'tour-insights-roomlist';
      recent.append(insightsNote('tour-insights-scope', PERIOD_RECENT));
      if (dwell) recent.append(insightsNote('tour-insights-dwell', 'Average time per visit: ' + dwell));
      body.append(recent);
    }
    if (rooms.length || visited.length) {
      const block = recent;
      const heading = document.createElement('h4'); heading.className = 'tour-insights-title';
      heading.textContent = rooms.length ? 'Time per room' : 'Rooms by visits';
      const columns = [['Room', 'name'], ['Visits', 'number']];
      if (rooms.length) columns.push(['Avg per visit', 'number'], ['Share', 'number']);
      const made = gridTable(rooms.length ? 'tour-insights-rooms' : 'tour-insights-rooms tour-insights-rooms-counts', rooms.length ? 'Share of recorded room time, most time first.' : 'Most visits first.', columns);
      for (const room of rooms) {
        const line = made.row('tour-insights-room', [[room.name, 'name', true], [room.visits !== null ? String(room.visits) : '–', 'number'],
          [room.visits ? formatDurationSeconds(Math.max(1, Math.round(room.seconds / room.visits))) : '–', 'number'], [room.share + '%', 'number']]);
        const bar = document.createElement('td'); bar.className = 'tour-insights-room-bar'; bar.setAttribute('aria-hidden', 'true'); bar.setAttribute('role', 'presentation');
        bar.dataset.share = String(room.share);
        bar.style?.setProperty?.('--share', bar.dataset.share + '%');
        line.append(bar);
      }
      for (const [name, count] of visited) made.row('tour-insights-room', [[name, 'name', true], [String(count), 'number']]);
      block.append(heading, made.table);
      if (sparse && positiveEntries(row?.by_room_seconds).length) {
        // Named for the count that is short: visits when the answer carries them, else opens.
        const visits = viewCount(row?.visits), short = visits !== null && visits < INSIGHTS_MIN_OPENS ? 'visits' : 'opens';
        // About the rooms only: the average above it is shown, and the threshold is said once.
        block.append(insightsNote('tour-insights-few', 'Rooms show visit counts only until there are ' + INSIGHTS_MIN_OPENS + ' ' + short + '; then their time and share appear.'));
      }
    }
    heat.className = 'tour-heat'; heat.hidden = true;
    // This version's group: its period (said once the answer names it), the plan and the stops.
    const version = document.createElement('div'); version.className = 'tour-insights-version';
    version.append(scope, heat, stops);
    body.append(version);
    if (entry.open) tourHeat(tour, heat, stops, supabase, ticket, scope);
    box.replaceChildren(body);
    const sayInsights = rowSay(tour, box);
    entry.show(true);
  }
  // One read of a walkthrough's counts per desk load, shared by its card and the totals.
  const viewStats = new Map(); let viewStatsTicket = null;
  function viewStatsAsk(supabase, tourId) {
    if (viewStatsTicket !== deskVersion) { viewStats.clear(); viewStatsTicket = deskVersion; }
    if (!viewStats.has(tourId)) {
      viewStats.set(tourId, Promise.resolve().then(() => supabase.rpc('get_tour_view_stats', { p_tour_id: tourId }))
      );
    }
    return viewStats.get(tourId);
  }
  // Opens and contact taps of every shared walkthrough, added up once their counts answer.
  function totalsDraw(rows, supabase, ticket) {
    if (!spaceTotals || !spaceMode()) return;
    spaceTotals.hidden = true; spaceTotals.replaceChildren();
    const shared = rows.filter(tour => tour.status === 'ready' && tour.share_token);
    if (!viewsAvailable || !shared.length) return;
    void Promise.all(shared.map(tour => settled(viewStatsAsk(supabase, tour.id)))).then(replies => {
      if (ticket !== deskVersion || !viewsAvailable) return;
      let opens = 0, calls = 0, emails = 0, read = 0, callsRead = 0, emailsRead = 0;
      for (const reply of replies) {
        if (missingFunction(reply)) { viewsAvailable = false; return; }
        if (failed(reply)) continue;
        const row = firstRow(reply.value?.data);
        const count = viewCount(row?.opens);
        if (count === null) continue;
        read += 1; opens += count;
        const rowCalls = viewCount(row?.call_taps), rowEmails = viewCount(row?.email_taps);
        if (rowCalls !== null) { calls += rowCalls; callsRead += 1; }
        if (rowEmails !== null) { emails += rowEmails; emailsRead += 1; }
      }
      if (!read) return;
      const figure = (number, one, many) => {
        const p = document.createElement('p'); p.className = 'totals-figure';
        const n = document.createElement('span'); n.className = 'totals-number'; n.textContent = String(number);
        const label = document.createElement('span'); label.className = 'totals-label'; label.textContent = number === 1 ? one : many;
        p.append(n, label); return p;
      };
      const note = document.createElement('p'); note.className = 'totals-note';
      note.textContent = 'Since sharing began, across ' + read + (read === 1 ? ' shared walkthrough.' : ' shared walkthroughs.') + (callsRead < read || emailsRead < read ? ' Some contact tap counts are incomplete.' : '');
      spaceTotals.replaceChildren(figure(opens, 'open', 'opens'),
        figure(callsRead === read ? calls : '—', 'call tap', 'call taps'),
        figure(emailsRead === read ? emails : '—', 'email tap', 'email taps'), note);
      spaceTotals.hidden = false;
    });
  }
  // A space's row in the index says its most pressing state, in the card's own words.
  const SPACE_STATES = [['review', 'Ready for your review', 'busy'], ['recapture', 'Needs recapture', 'busy'],
    ['offline_on', 'Goes offline soon', 'busy'], ['offline', 'Offline', 'busy'],
    ['share', 'Approved, not shared', 'busy'], ['uploading', 'Uploading', 'quiet'],
    ['waiting', 'In queue', 'quiet'], ['rendering', 'Rendering', 'quiet'],
    ['problem', 'Unavailable', 'quiet'], ['making', 'Being made', 'quiet'],
    ['live', 'Live', 'good'], ['paused', 'Paused', 'quiet'], ['off', 'Sharing off', 'quiet']];
  function spaceStateKey(tour, hosting) {
    if (tour.status === 'revoked') return 'problem';
    if (tour.status !== 'ready') return 'making';
    if (tour.share_token) {
      if (sharePaused(tour)) return 'paused';
      const phase = hosting ? hostingPhase(hosting.get(tour.id) || null) : null;
      return phase === 'offline' || phase === 'offline_on' ? phase : 'live';
    }
    if (tourApproval.get(tour.id) === true) return hosting?.get(tour.id)?.released_at ? 'off' : 'share';
    return 'review';
  }
  function applySpaceFilter() {
    if (!spaceList) return;
    const query = String(spaceFilterInput?.value || '').trim().toLowerCase();
    const stateGroup = spaceStateFilter || 'all';
    const active = Boolean(query) || stateGroup !== 'all';
    let shown = 0, total = 0;
    for (const row of spaceList.children || []) {
      if (row.className !== 'space-row') continue;
      total += 1;
      const hay = String(row.dataset?.search || '').toLowerCase();
      const group = String(row.dataset?.stateGroup || 'other');
      const matchText = !query || hay.includes(query);
      const matchState = stateGroup === 'all' || group === stateGroup;
      const match = matchText && matchState;
      row.hidden = !match;
      if (match) shown += 1;
    }
    if (spaceFilterStatus) {
      spaceFilterStatus.hidden = !active;
      spaceFilterStatus.textContent = !active ? '' : shown === 0 ? 'No matching spaces.' : `Showing ${shown} of ${total} spaces.`;
    }
    // Nothing matched: the one way back, beside the line that says so.
    if (spaceFilterClear) spaceFilterClear.hidden = !active || shown > 0;
  }
  function setSpaceStateFilter(next) {
    spaceStateFilter = next || 'all';
    for (const btn of spaceStateFilters?.children || []) {
      if (btn.dataset?.stateFilter) btn.setAttribute('aria-pressed', btn.dataset.stateFilter === spaceStateFilter ? 'true' : 'false');
    }
    applySpaceFilter();
  }
  spaceFilterInput?.addEventListener?.('input', applySpaceFilter);
  // Clear filter empties the words and the status pill together, and hands the keyboard back to the filter field.
  spaceFilterClear?.addEventListener?.('click', () => {
    if (spaceFilterInput) spaceFilterInput.value = '';
    setSpaceStateFilter('all');
    spaceFilterInput?.focus?.();
  });
  const SPACE_STATE_CHOICES = [['all', 'All'], ['needs', 'Needs you'], ['live', 'Live'], ['other', 'Other']];
  if (spaceStateFilters && !(spaceStateFilters.children && spaceStateFilters.children.length)) {
    for (const [key, label] of SPACE_STATE_CHOICES) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'space-state-pill';
      pill.dataset.stateFilter = key;
      pill.setAttribute('aria-pressed', key === 'all' ? 'true' : 'false');
      pill.textContent = label;
      pill.addEventListener('click', () => setSpaceStateFilter(key));
      spaceStateFilters.append(pill);
    }
  } else {
    for (const btn of spaceStateFilters?.children || []) {
      if (btn.dataset?.stateFilter) btn.addEventListener?.('click', () => setSpaceStateFilter(btn.dataset.stateFilter));
    }
  }
  function spaceIndexDraw(properties, rows, hosting, renderAnswers = render?.answers) {
    if (!spaceMode()) return;
    const nodes = properties.map(space => {
      const tours = rows.filter(tour => tour.property_id === space.id);
      const keys = tours.map(tour => spaceStateKey(tour, hosting));
      const answer = renderAnswers?.get?.(space.workspace_id);
      const job = answer?.spaces?.get?.(space.id);
      const rView = job && renderJobValid(job) ? renderView(job, render?.desk || { roles: new Map() }) : null;
      if (rView && ['uploading', 'waiting', 'rendering', 'recapture'].includes(rView.key)) keys.unshift(rView.key);
      const lead = SPACE_STATES.find(([key]) => keys.includes(key));
      const item = document.createElement('li'); item.className = 'space-row'; item.dataset.space = space.id;
      const titleText = typeof space.title === 'string' && space.title.trim() ? space.title.trim() : 'Untitled space';
      item.dataset.search = [titleText, space.location_general || '', space.category || ''].join(' ').toLowerCase();
      item.dataset.stateGroup = lead ? (lead[2] === 'busy' ? 'needs' : lead[0] === 'live' ? 'live' : 'other') : 'other';
      const name = document.createElement('p'); name.className = 'space-row-name';
      name.textContent = titleText;
      const meta = document.createElement('p'); meta.className = 'space-row-meta';
      if (lead) { const chip = document.createElement('span'); chip.className = 'pill pill-' + lead[2]; chip.textContent = lead[1]; meta.append(chip); }
      const count = document.createElement('span');
      if (rView && ['uploading', 'waiting', 'rendering'].includes(rView.key)) {
        count.textContent = rView.line || (rView.step ? `Step ${rView.step} of ${RENDER_STEPS.length}` : lead?.[1] || 'In progress');
      } else if (rView && rView.key === 'recapture') {
        count.textContent = rView.room ? `Recapture ${rView.room}` : 'Recapture needed';
      } else {
        count.textContent = tours.length ? tours.length + (tours.length === 1 ? ' walkthrough' : ' walkthroughs') : 'No walkthrough yet';
      }
      meta.append(count);
      const open = button('Open', () => spaceGo(space.id, { focus: true }));
      open.dataset.control = 'space-open'; open.setAttribute('aria-label', 'Open ' + name.textContent);
      item.append(name, meta, open);
      return item;
    });
    spaceList.replaceChildren(...nodes);
    spaceIndex.hidden = nodes.length === 0;
    const many = nodes.length > 3;
    if (spaceFilterWrap) spaceFilterWrap.hidden = !many;
    if (spaceStateFilters) spaceStateFilters.hidden = !many;
    if (!many) {
      if (spaceFilterInput) spaceFilterInput.value = '';
      spaceStateFilter = 'all';
      for (const btn of spaceStateFilters?.children || []) {
        if (btn.dataset?.stateFilter) btn.setAttribute('aria-pressed', btn.dataset.stateFilter === 'all' ? 'true' : 'false');
      }
    }
    applySpaceFilter();
  }
  function viewCount(value) { return Number.isInteger(value) && value >= 0 ? value : null; }
  // One quiet line at the end of the card's first row: "14 opens · 3 calls · 1 email · last 9 Nov 2026".
  function tourViews(tour, host, supabase, ticket, title, insights, item = null, stopped = '') {
    host.className = 'tour-views'; host.hidden = true;
    if (insights) insights.show(false);
    if (!viewsAvailable) return;
    let firstAsk = true;
    const ask = () => void settled(Promise.resolve().then(() => (firstAsk ? viewStatsAsk(supabase, tour.id) : supabase.rpc('get_tour_view_stats', { p_tour_id: tour.id })))).then(reply => {
      firstAsk = false;
      if (!viewsAvailable) return;
      if (ticket !== deskVersion) return;
      if (missingFunction(reply)) { viewsAvailable = false; return; }
      if (sessionGone(reply)) return;
      const row = failed(reply) ? null : firstRow(reply.value?.data);
      const opens = viewCount(row?.opens), calls = viewCount(row?.call_taps), emails = viewCount(row?.email_taps);
      viewStatsCache.set(tour.id, { opens, calls, emails });
      if (opens === null) { host.hidden = true; insightsProblem(insights, ask); return; }
      const last = opens > 0 ? window.VeyletSharing?.hostingDate?.(row.last_opened_at) || '' : '';
      const count = (number, one, many) => number + ' ' + (number === 1 ? one : many);
      const bits = opens === 0 ? ['No opens yet.'] : [count(opens, 'open', 'opens')];
      if (calls !== null && emails !== null && opens > 0) bits.push(count(calls, 'call tap', 'call taps'), count(emails, 'email tap', 'email taps'));
      if (last) bits.push('last ' + last);
      host.replaceChildren(); host.textContent = bits.join(' · '); host.hidden = false;
      const zero = opens === 0 && !stopped ? linkActions(item, 'views', null, 'span') : null;
      if (zero) host.append(zero);
      if (insights) tourInsights(tour, row, title, insights, last, supabase, ticket, item, stopped);
    });
    whenNear(item, ask, deckWanted.has(tour.id));
  }
  function stopSharing(tour, supabase, ticket, parent) {
    let armed = false;
    const revoke = button('Turn off sharing', async () => {
      if (revoke.disabled) return;
      if (!armed) {
        armed = true; revoke.textContent = 'Confirm: turn off sharing'; revoke.dataset.armed = 'true';
        say('Turning off sharing stops this link, its embed and any printed QR code for good. Turning it back on makes a new link. Downloaded copies cannot be recalled.' +
          (pauseAvailable && !sharePaused(tour) ? ' To stop it for now and keep the link, use Pause sharing instead.' : '') + ' Confirm to continue.');
        cancelRevoke.hidden = false; return;
      }
      revoke.disabled = true; cancelRevoke.hidden = true; revoke.dataset.armed = 'false';
      const result = await settled(supabase.rpc('revoke_tour_share', { p_tour_id: tour.id }));
      if (ticket !== deskVersion) return;
      if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in and check whether sharing was turned off.'); return; }
      if (failed(result)) { say('Turning off sharing was not confirmed. Refresh the desk to check before retrying.'); revoke.disabled = false; armed = false; revoke.textContent = 'Turn off sharing'; return; }
      const readback = await settled(supabase.from('tours').select('id,share_token').eq('id', tour.id).single());
      if (ticket !== deskVersion) return;
      const current = firstRow(readback.value?.data);
      if (failed(readback) || !current || current.share_token !== null) {
        say('The request completed, but the current sharing state could not be confirmed. Refresh the desk.', true);
      } else say('Sharing turned off. Remove the link and embed from your website and portals too.', true);
      await loadDesk(supabase);
    });
    const cancelRevoke = button('Keep link', () => { armed = false; revoke.textContent = 'Turn off sharing'; revoke.dataset.armed = 'false'; cancelRevoke.hidden = true; say('Link left unchanged.'); });
    revoke.classList.add('tour-action-danger');
    cancelRevoke.hidden = true;
    const stopping = document.createElement('p'); stopping.className = 'tour-actions-row tour-actions-stop';
    stopping.append(revoke, cancelRevoke); parent.append(stopping);
    const say = rowSay(tour, parent);
  }
  function withdrawApproval(tour, supabase, ticket, parent) {
    let armed = false;
    const withdraw = button('Withdraw approval', async () => {
      if (withdraw.disabled) return;
      if (!armed) {
        armed = true; withdraw.textContent = 'Confirm: withdraw approval'; withdraw.dataset.armed = 'true';
        say('Withdrawing approval also turns off sharing. Use this when quality or permission changes. The review history stays recorded. Confirm to continue.');
        cancelWithdraw.hidden = false; return;
      }
      withdraw.disabled = true; cancelWithdraw.hidden = true; withdraw.dataset.armed = 'false';
      const reply = await settled(supabase.rpc('withdraw_tour_review', { p_tour_id: tour.id }));
      if (ticket !== deskVersion) return;
      if (sessionGone(reply)) { showSignedOut('Your sign-in expired. Sign in and check the approval state.'); return; }
      if (failed(reply) || firstRow(reply.value?.data)?.approved !== false) { say('Withdrawal was not confirmed. Refresh to check the approval state before retrying.'); withdraw.disabled = false; armed = false; withdraw.textContent = 'Withdraw approval'; return; }
      say('Approval withdrawn. A new check is required before sharing.', true); await loadDesk(supabase);
    });
    const cancelWithdraw = button('Keep approval', () => { armed = false; withdraw.textContent = 'Withdraw approval'; withdraw.dataset.armed = 'false'; cancelWithdraw.hidden = true; say('Approval left unchanged.'); });
    withdraw.classList.add('tour-action-danger');
    cancelWithdraw.hidden = true;
    const stopping = document.createElement('p'); stopping.className = 'tour-actions-row tour-actions-stop';
    stopping.append(withdraw, cancelWithdraw); parent.append(stopping);
    const say = rowSay(tour, parent);
  }

  // What approving a later version means, from get_walkthrough_revision. Only the
  // server's answer may say that the allowance is untouched or that the link moves.
  function correctionWords(tour, lineage) {
    const lead = 'This is a correction of ' + walkthroughRef(tour) + '.';
    if (!lineage) return lead + ' Whether approving it uses your allowance couldn’t be checked. Refresh to check before you approve it.';
    const moves = lineage.link_moves_on_approval;
    if (!lineage.approval_uses_allowance) {
      return lead + (moves ? ' Approving it uses no rooms from your allowance, and your existing link and embed will show this version.'
        : ' Approving it uses no rooms from your allowance. It has no live link now, so approving it also turns sharing on.');
    }
    return lead + ' That walkthrough hasn’t been accepted yet, so approving this version uses its counted rooms from your allowance' +
      (moves ? '. Your existing link and embed will show this version.' : '; later corrections of it use none.');
  }

  /* ---- Videos and stills for your listing ---------------------------------
   * Listing exports, in the words the app uses too (the sibling repository's
   * docs/render-status-contract-20260925.md, "Listing exports (C3)", and its draft
   * supabase/drafts/release-2/20260926113000_listing_exports.sql, not released):
   * an approved walkthrough's MP4 listing cut (16:9, 60–180 s), social cut (9:16,
   * 20–45 s) and a ZIP of stills. get_listing_exports reads its one export;
   * request_listing_exports records the request with the active consent statement
   * version and the "cannot be recalled" acknowledgement, which is sent only once
   * the box beside the statement is ticked. The server names the version, never the
   * words, so the words live here by version. The draft seeds its statement
   * inactive, so until the owner approves it the version is null and the block
   * says "Exports open soon." with nothing to press. A backend without the
   * functions (PGRST202) shows no block at all.
   * Downloads never call authorize_listing_export_download from the browser (the
   * contract: it answers a storage key, not a link). They go to veylet-hooks'
   * POST /listing-exports/download (the sibling repository's
   * deploy/hooks-vercel/listing_exports/download.py; built, not deployed), which
   * calls it with this session and answers a presigned link of at most 600 s, or
   * {error} with a status the words below follow, the same in the app. Nothing
   * here states an amount: the app's page shows the same block.
   */
  const EXPORT_STATEMENTS = Object.freeze({
    // SHA-256 914257b7e13e9c960f90296bc8887a78ffd4a5b31540901ba09b34b1c27a68ee, as the draft seeds it (inactive).
    'export-consent-v0-draft': 'I confirm that the property owner, and any tenant living there, have given written consent for these videos and photos of the property to be published. I understand that Veylet cannot recall, delete or change any copy once it has been downloaded.',
  });
  const EXPORT_KINDS = Object.freeze(['video_16x9', 'video_9x16', 'stills']);
  const EXPORT_STATES = Object.freeze(['requested', 'rendering', 'needs_attention', 'ready', 'partner_only', 'failed']);
  const EXPORT_FILES = Object.freeze({ video_16x9: 'Download listing video (16:9)', video_9x16: 'Download social video (9:16)', stills: 'Download stills (ZIP)' });
  const EXPORT_WORDS = Object.freeze({
    heading: 'Videos and stills for your listing',
    // The card's tab names both kinds of file it holds: the heading's own words, without "for your listing".
    short: 'Videos and stills',
    what: 'From this walkthrough: a 16:9 listing video (60–180 seconds), a 9:16 social video (20–45 seconds) and still photos of each room. Listing videos and stills are included in your plan.',
    // realestate.com.au's residential rules (launch plan §4): no web address, QR code
    // or call to action in the frame, and an AI or rendering disclosure. It shows the
    // video; the walkthrough itself is never said to be on realestate.com.au.
    where: 'For the video field of a realestate.com.au or Domain listing, YouTube and social media. Each video carries a short line saying it’s a 3D reconstruction, and no web address, QR code or call to action.',
    soon: 'Exports open soon.',
    refresh: 'Refresh this page to make listing videos.',
    legend: 'Downloaded files can’t be recalled',
    make: 'Make listing videos',
    again: 'Try again',
    tick: 'Tick the box to confirm first.',
    asking: 'Asking for your videos…',
    preparing: 'Preparing your video and photos.',
    checking: 'We’re checking your video before it’s ready. We’ll tell you when it is.',
    ready: 'Ready to download.',
    recall: 'Downloaded files can’t be recalled.',
    locked: 'These files can be downloaded only while this version is approved. Check again.',
    partner: 'Video isn’t available for this walkthrough yet.',
    failed: 'We couldn’t make the video. Nothing was used.',
    checkAgain: 'Check again',
    readFailed: 'Listing videos couldn’t be checked. Try again.',
    approveFirst: 'Approve this walkthrough first, then make its videos.',
    notYours: 'Ask the workspace owner or a reviewer to make these videos.',
    unconfirmed: 'Your request wasn’t confirmed. Try again.',
    getting: 'Getting your download…',
    notOpen: 'Downloads aren’t open yet. Try again later.',
    notAllowed: 'Your role in this office can’t download videos. Ask an office admin.',
    gone: 'This file isn’t available any more.',
    tooMany: 'You’ve downloaded a lot in the last hour. Try again later.',
    downloadFailed: 'The download didn’t start. Try again.',
  });
  // veylet-hooks' download endpoint: POST {export_id, kind} with the member's bearer →
  // {url, filename, bytes, content_type, expires_in ≤ 600}, or {error} with 400, 401,
  // 403 (not_allowed, origin_not_allowed), 404 (unknown_export), 409 (not_ready,
  // needs_attention, partner_only), 429 (rate_limited), 502 (download_failed) or 503
  // (not_configured). Its CORS answers https://veylet.com and the local QA origin only.
  const EXPORT_DOWNLOAD_PATH = '/listing-exports/download';
  // Sizes as the app says them: decimal units, one decimal from a megabyte.
  function exportSize(bytes) {
    if (!Number.isInteger(bytes) || bytes <= 0) return '';
    if (bytes < 1e6) return Math.max(1, Math.round(bytes / 1000)) + ' KB';
    if (bytes < 1e9) return (bytes / 1e6).toFixed(1) + ' MB';
    return (bytes / 1e9).toFixed(1) + ' GB';
  }
  // The export JSON for this walkthrough, or null for any answer the contract does not describe.
  function exportAnswer(tour, data) {
    const row = firstRow(data);
    if (!row || typeof row !== 'object' || String(row.tour_id || '').toLowerCase() !== String(tour.id).toLowerCase()) return null;
    if (typeof row.requested !== 'boolean') return null;
    const state = row.state ?? null;
    if (state !== null && !EXPORT_STATES.includes(state)) return null;
    if (state !== null && typeof row.export_id !== 'string') return null;
    return { ...row, state };
  }
  function exportRefusal(result) {
    const words = String((result?.value?.error || result?.error || {}).message || '').toLowerCase();
    if (words.includes('consent statement version is not active')) return 'inactive';
    if (words.includes('approve this walkthrough')) return 'approve';
    if (words.includes('tour unavailable')) return 'unavailable';
    if (words.includes('occupancy not declared')) return 'occupancy';
    if (words.includes('tenant consent required')) return 'consent';
    if (words.includes('business permission required')) return 'business';
    return 'unknown';
  }
  /*
   * One disclosure under an approved walkthrough's sharing, for whoever may share it
   * (the request's own roles). Hidden until get_listing_exports answers; a ready
   * export puts its state on the summary so it is seen without opening it.
   */
  function listingExports(tour, item, supabase, ticket, deck) {
    if (!exportsAvailable) return;
    const box = document.createElement('div'); box.className = 'tour-panel tour-exports';
    const entry = deck.add('exports', '', box); entry.show(false);
    const summary = entry.toggle;
    const summaryText = document.createElement('span'); summaryText.className = 'tour-exports-title'; summaryText.textContent = EXPORT_WORDS.short;
    summary.append(summaryText);
    const heading = document.createElement('p'); heading.className = 'tour-exports-heading'; heading.textContent = EXPORT_WORDS.heading;
    const body = document.createElement('div'); body.className = 'tour-exports-body';
    message(body, EXPORT_WORDS.what, 'tour-state-help tour-exports-what');
    message(body, EXPORT_WORDS.where, 'tour-state-help tour-exports-where');
    // Where the export stands: focused after a press, so the result is where the reader is.
    const state = document.createElement('p'); state.className = 'tour-exports-state'; state.tabIndex = -1; state.hidden = true;
    const slot = document.createElement('div'); slot.className = 'tour-exports-slot';
    body.append(state, slot); box.append(heading, body);
    const say = rowSay(tour, body);
    const gone = () => { exportsAvailable = false; entry.show(false); say(''); };
    const actions = (...controls) => { const row = document.createElement('p'); row.className = 'tour-actions-row'; row.append(...controls); slot.append(row); return row; };
    const show = (words, focus) => {
      state.textContent = words; state.hidden = !words;
      if (focus && words) { setStatus(words); state.focus?.({ preventScroll: true }); state.scrollIntoView?.({ block: 'nearest', behavior: 'auto' }); }
    };
    const chip = text => {
      summary.replaceChildren(summaryText);
      if (text) { const mark = pill(text, 'good'); mark.className += ' tour-exports-chip'; summary.append(mark); }
    };
    let reading = false;
    async function read(focus) {
      if (reading) return;
      reading = true;
      const reply = await settled(Promise.resolve().then(() => supabase.rpc('get_listing_exports', { p_tour_id: tour.id })));
      reading = false;
      if (ticket !== deskVersion) return;
      if (missingFunction(reply)) { gone(); return; }
      if (sessionGone(reply)) {
        if (focus) showSignedOut('Your sign-in has expired. Sign in to check your listing videos.');
        else entry.show(false);
        return;
      }
      if (failed(reply)) {
        entry.show(true); chip(''); slot.replaceChildren(); say('');
        show(EXPORT_WORDS.readFailed, focus);
        const retry = button(EXPORT_WORDS.again, () => read(true)); retry.dataset.control = 'exports-retry';
        actions(retry);
        return;
      }
      const row = exportAnswer(tour, reply.value?.data);
      if (!row) { entry.show(false); return; }
      entry.show(true);
      say('');
      draw(row, focus);
    }
    // The listing's sharing waits for its question or the tenant's consent: the same
    // words as its walkthrough card, and the same one fix.
    function gateLine(reason, focus) {
      const words = shareWords(reason);
      if (state.textContent) message(slot, words, 'tour-state-help tour-exports-soon');
      else show(words, focus);
      if (!gateCanOpen(tour.property_id)) return;
      const fix = button(gateFixLabel(reason), () => gateOpen(tour.property_id, reason));
      fix.className = 'tour-action tour-action-primary'; fix.dataset.control = 'exports-fix-' + reason;
      actions(fix);
    }
    // The consent box and the one filled press: "Make listing videos", or "Try again" after a failure.
    function requestForm(row, label, focus) {
      const gate = gateBlock(tour.property_id);
      if (gate) { gateLine(gate, focus); return; }
      const version = typeof row.consent_version === 'string' && row.consent_version ? row.consent_version : null;
      const words = version ? EXPORT_STATEMENTS[version] : null;
      if (!words) {
        // No active statement (the owner has not approved one yet), or one this page
        // was built before: nothing to press. After a failure it follows the failure.
        const closed = version ? EXPORT_WORDS.refresh : EXPORT_WORDS.soon;
        if (state.textContent) message(slot, closed, 'tour-state-help tour-exports-soon');
        else show(closed, focus);
        return;
      }
      const form = document.createElement('form'); form.className = 'tour-exports-form'; form.noValidate = true;
      const fieldset = document.createElement('fieldset'); fieldset.className = 'tour-exports-consent';
      const legend = document.createElement('legend'); legend.textContent = EXPORT_WORDS.legend;
      const choice = document.createElement('label'); choice.className = 'tour-exports-choice';
      const tick = document.createElement('input'); tick.type = 'checkbox'; tick.name = 'exports-consent-' + tour.id; tick.required = true;
      tick.dataset.control = 'exports-consent';
      const text = document.createElement('span'); text.textContent = words;
      choice.append(tick, text); fieldset.append(legend, choice);
      const make = document.createElement('button'); make.type = 'submit'; make.className = 'tour-action tour-action-primary';
      make.textContent = label; make.dataset.control = 'exports-make';
      form.append(fieldset);
      const row2 = document.createElement('p'); row2.className = 'tour-actions-row'; row2.append(make); form.append(row2);
      form.addEventListener('submit', async event => {
        event?.preventDefault?.();
        if (make.disabled) return;
        if (!tick.checked) { say(EXPORT_WORDS.tick); tick.focus?.(); return; }
        make.disabled = true; say(EXPORT_WORDS.asking);
        const reply = await settled(Promise.resolve().then(() => supabase.rpc('request_listing_exports', {
          p_tour_id: tour.id, p_kinds: [...EXPORT_KINDS], p_consent_version: version, p_acknowledge_cannot_recall: true })));
        if (ticket !== deskVersion) return;
        if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in and check whether your listing videos were asked for.'); return; }
        if (missingFunction(reply)) { gone(); return; }
        if (failed(reply)) {
          const reason = exportRefusal(reply);
          // The statement was withdrawn since this was drawn: exports are closed again.
          if (reason === 'inactive') { say(''); draw({ ...row, consent_version: null }, true); return; }
          if (reason === 'occupancy' || reason === 'consent' || reason === 'business') { say(''); slot.replaceChildren(); gateLine(reason, true); return; }
          make.disabled = false;
          say(reason === 'approve' ? EXPORT_WORDS.approveFirst : reason === 'unavailable' ? EXPORT_WORDS.notYours : EXPORT_WORDS.unconfirmed);
          return;
        }
        const next = exportAnswer(tour, reply.value?.data);
        if (!next) { make.disabled = false; say(EXPORT_WORDS.unconfirmed); return; }
        say('');
        draw(next, true);
      });
      slot.append(form);
    }
    function checkAgain() {
      const again = button(EXPORT_WORDS.checkAgain, () => { again.disabled = true; void read(true); });
      again.dataset.control = 'exports-check';
      actions(again);
    }
    let exportPollTimer = null;
    function scheduleExportPoll(row) {
      if (exportPollTimer) { clearTimeout(exportPollTimer); exportPollTimer = null; }
      const activeExport = row && (row.state === 'requested' || row.state === 'rendering');
      if (!activeExport || ticket !== deskVersion || (typeof document.hidden === 'boolean' && document.hidden)) return;
      exportPollTimer = setTimeout(() => { exportPollTimer = null; if (ticket === deskVersion) void read(false); }, 15000);
    }
    async function download(row, kind, control) {
      if (control.disabled) return;
      // A page without the hooks service configured has nowhere to ask: not open.
      if (!/^https:\/\/[^/]+$/.test(String(window.VEYLET_HOOKS?.url || '').replace(/\/+$/, ''))) { say(EXPORT_WORDS.notOpen); return; }
      control.disabled = true; say(EXPORT_WORDS.getting);
      const token = await annualToken(supabase);
      if (ticket !== deskVersion) return;
      if (!token) { showSignedOut('Your sign-in has expired. Sign in to download your listing videos.'); return; }
      const reply = await settled(annualHooks(EXPORT_DOWNLOAD_PATH, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ export_id: row.export_id, kind }) }));
      if (ticket !== deskVersion) return;
      control.disabled = false;
      const status = reply.value?.status, answer = reply.value?.body;
      if (status === 401) { showSignedOut('Your sign-in has expired. Sign in to download your listing videos.'); return; }
      const url = String(answer?.url || '');
      if (reply.value?.ok && /^https:\/\/[^\s"'<>]+$/.test(url)) {
        const name = /^[A-Za-z0-9_.-]{1,80}$/.test(String(answer.filename || '')) ? answer.filename : '';
        // The link answers with the file as an attachment, so the page stays where it is.
        const anchor = document.createElement('a'); anchor.href = url; anchor.rel = 'noopener';
        if (name) anchor.download = name;
        anchor.click();
        say(name ? 'Downloading ' + name + '.' : 'Downloading.');
        return;
      }
      // Not ready after all (not_ready, needs_attention, partner_only): read the export
      // again and say its state in that state's words, focused where the reader is.
      if (status === 409) { say(''); void read(true); return; }
      say(status === 403 ? EXPORT_WORDS.notAllowed : status === 404 ? EXPORT_WORDS.gone : status === 429 ? EXPORT_WORDS.tooMany
        : status === 503 ? EXPORT_WORDS.notOpen : EXPORT_WORDS.downloadFailed);
    }
    function files(row) {
      const list = document.createElement('ul'); list.className = 'tour-exports-files';
      const kinds = Array.isArray(row.kinds) ? row.kinds : [];
      for (const kind of EXPORT_KINDS) {
        const file = row.files && typeof row.files === 'object' ? row.files[kind] : null;
        if (!file || !kinds.includes(kind)) continue;
        const size = exportSize(file.bytes);
        const control = button(EXPORT_FILES[kind] + (size ? ' · ' + size : ''), () => download(row, kind, control));
        // The agent's turn: the listing video is the one filled press.
        if (!list.children.length) control.className = 'tour-action tour-action-primary';
        control.dataset.control = 'exports-download-' + kind;
        const entry = document.createElement('li'); entry.append(control); list.append(entry);
      }
      if (list.children.length) slot.append(list);
    }
    function draw(row, focus) {
      box.dataset.exports = row.requested ? row.state || 'requested' : 'none';
      slot.replaceChildren(); state.textContent = ''; state.hidden = true;
      chip(row.requested && row.state === 'ready' && row.downloadable === true ? EXPORT_WORDS.ready.replace(/\.$/, '') : '');
      // Queued on approval before anyone asked, and not made yet: a request is refused until the files exist, so
      // say what is happening instead of showing a form that cannot work.
      if (!row.requested && (row.state === 'requested' || row.state === 'rendering')) {
        box.dataset.exports = row.state; show(EXPORT_WORDS.preparing, focus); checkAgain(); return;
      }
      if (!row.requested) { requestForm(row, EXPORT_WORDS.make, focus); return; }
      if (row.state === 'ready' && row.downloadable === true) {
        show(EXPORT_WORDS.ready, focus);
        message(slot, EXPORT_WORDS.recall, 'tour-state-help tour-exports-recall');
        files(row);
      } else if (row.state === 'ready') { show(EXPORT_WORDS.locked, focus); checkAgain(); }
      else if (row.state === 'needs_attention') { show(EXPORT_WORDS.checking, focus); checkAgain(); }
      else if (row.state === 'partner_only') show(EXPORT_WORDS.partner, focus);
      else if (row.state === 'failed') { show(EXPORT_WORDS.failed, focus); requestForm(row, EXPORT_WORDS.again, false); }
      else { show(EXPORT_WORDS.preparing, focus); checkAgain(); }
      scheduleExportPoll(row);
    }
    whenNear(item, () => void read(false), deckWanted.has(tour.id));
  }

  /* ---- Is anyone living here? --------------------------------------------
   * Tenant consent before sharing (the sibling repository's
   * docs/launch-readiness-plan-20260925.md C2: in Queensland it is an offence to use
   * advertising images showing a tenant's belongings without written consent). The
   * backend lane's release-2 drafts (not released) add
   * get_listing_sharing_readiness(p_property_id) → { occupancy, consent_recorded_at,
   * consent_reference, blocked_reason, grandfathered }, set_listing_occupancy and
   * record_tenant_consent; enable_tour_share, resume_tour_share and
   * request_listing_exports refuse with "occupancy not declared" or "tenant consent
   * required". A listing with a walkthrough asks once, before its first share. A live
   * share from before the gate is grandfathered (not revoked): no warning, one quiet
   * line. A backend without the functions (PGRST202, today's hosted project) shows
   * nothing and every card reads as before. The app says the same words, and nothing
   * here goes beyond the one sentence about Queensland.
   *
   * Property variety (launch review #10, 26 September 2026): the question is "Is anyone
   * living or working here?" with a fourth answer, "It's a business or workplace", sent as
   * its own occupancy value, 'business' (release-2 draft 20260926122000_tenant_consent_gate.sql).
   * An unanswered business reads back blocked_reason 'business_permission_required' until
   * the business's written permission is recorded (record_tenant_consent, the same reference
   * and date form as tenant consent, worded for a business); an empty business answers "No —
   * it's empty" ('vacant'). An old server without the 'business' value (its set_listing_occupancy
   * refusal names only owner_occupied, vacant, tenanted and unknown) refuses it: this browser
   * then saves 'tenanted' instead (staff or tenants occupy it, so permission is still recorded
   * before sharing) and remembers locally, per listing, that it asked the business wording for
   * it — read back from the server's own 'business' value where a current server gives one,
   * and from that local memory only for a 'tenanted' answer an old server recorded. Anywhere
   * else a 'tenanted' listing reads with the residential tenant wording, the legal default.
   */
  const GATE_WORDS = Object.freeze({
    question: 'Is anyone living or working here?',
    why: 'Veylet asks once for each listing, before its walkthrough is shared.',
    save: 'Save answer',
    change: 'Change answer',
    keep: 'Keep my answer',
    tenants: 'You said tenants live here.',
    consentTitle: 'Record the tenant’s written consent',
    consentNote: 'In Queensland you need the tenant’s written consent before advertising images show their belongings. Keep the signed form; record its reference here.',
    reference: 'Consent reference',
    referenceHint: 'For example, the consent form’s name or number.',
    signed: 'Date signed',
    record: 'Record consent',
    help: 'Privacy and permission',
    quiet: 'Answer this before sharing again.',
    choose: 'Choose one answer.',
    noReference: 'Enter the consent form’s name or number.',
    longReference: 'Use 120 characters or fewer.',
    noDate: 'Enter the date the tenant signed.',
    future: 'The date signed can’t be in the future.',
    saving: 'Saving…',
    saved: 'Saved.',
    savedTenants: 'Saved. Now record the tenant’s written consent.',
    recorded: 'Consent recorded.',
    notSaved: 'Your answer wasn’t saved. Try again.',
    notRecorded: 'The consent wasn’t recorded. Try again.',
    offline: 'You’re offline. Nothing was saved.',
    role: 'Your role can’t change this. Ask your workspace owner.',
    askFirst: 'Say whether anyone lives here first. Nothing was recorded.',
    fixOccupancy: 'Answer the question',
    fixConsent: 'Add consent',
    guideOccupancy: 'Answer the question on its listing below: is anyone living or working here? Then turn sharing on.',
    guideConsent: 'Record the tenant’s written consent on its listing below, then turn sharing on.',
  });
  // [choice, server value, label]. A server too old for 'business' refuses it; gateSave
  // then retries as 'tenanted' (see above).
  const GATE_OPTIONS = Object.freeze([['tenanted', 'tenanted', 'Yes — tenants live here'], ['owner_occupied', 'owner_occupied', 'Yes — the owner lives here'],
    ['business', 'business', 'It’s a business or workplace'], ['vacant', 'vacant', 'No — it’s empty']]);
  const GATE_SUMMARY = Object.freeze({ owner_occupied: 'The owner lives here.', vacant: 'Nobody lives or works here.' });
  // The business wording for the permission step (no Queensland tenancy sentence).
  const GATE_BUSINESS = Object.freeze({
    answer: 'You said it’s a business or workplace.',
    title: 'Record the business’s written permission',
    note: 'Get permission from the business before you capture people, screens or documents. Keep its written permission; record its reference here.',
    reference: 'Permission reference',
    referenceHint: 'For example, the email or letter that gave permission.',
    noReference: 'Enter the permission’s name or number.',
    noDate: 'Enter the date permission was given.',
    signed: 'Date given',
    saved: 'Saved. Now record the business’s written permission.',
    recorded: 'Permission recorded.',
    fix: 'Add permission',
    guide: 'Record the business’s written permission on its listing below, then turn sharing on.',
  });
  // Only needed for an old server's fallback: it keeps no 'business' value, so this browser
  // remembers, per listing, that a 'tenanted' answer it saved there was really a business.
  // A current server's own 'business' occupancy is read back directly, never from here.
  const GATE_KIND_KEY = 'veylet-listing-business';
  function gateBusiness(propertyId) {
    try { return JSON.parse(window.localStorage?.getItem(GATE_KIND_KEY) || '[]').includes(propertyId); } catch { return false; }
  }
  function gateBusinessKeep(propertyId, business) {
    try {
      const kept = new Set(JSON.parse(window.localStorage?.getItem(GATE_KIND_KEY) || '[]').filter(id => typeof id === 'string'));
      if (business) kept.add(propertyId); else kept.delete(propertyId);
      window.localStorage?.setItem(GATE_KIND_KEY, JSON.stringify([...kept].slice(-200)));
    } catch { /* this browser keeps nothing; the tenant wording stands */ }
  }
  // Whether this answer is a business: the server's own 'business' occupancy first, and
  // only for a 'tenanted' answer (an old server's fallback) this browser's local memory.
  function gateIsBusiness(answer, propertyId) {
    return answer?.occupancy === 'business' || (answer?.occupancy === 'tenanted' && gateBusiness(propertyId));
  }
  const GATE_OCCUPANCY = Object.freeze(['owner_occupied', 'vacant', 'tenanted', 'business', 'unknown']);
  // blocked_reason → the refusal it stands for (SHARE_REFUSALS).
  const GATE_REASONS = Object.freeze({ occupancy_not_declared: 'occupancy', tenant_consent_required: 'consent', business_permission_required: 'business' });
  const GATE_HELP = APP_MODE ? '/app/help/privacy-and-consent' : '/help/privacy-and-consent';
  // get_listing_sharing_readiness, until an answer says the backend does not have it.
  let gateAvailable = true;
  // Each drawn listing's gate: its answer, its slot, and `ready`, which settles once it was read.
  const listingGates = new Map();
  // Said once on a listing's next gate draw (a save reads the desk again), and whose gate takes focus then.
  const gateNotices = new Map();
  let gateFocus = null;

  // The readiness answer, or null for anything the draft does not describe.
  function gateAnswer(data) {
    const row = firstRow(data);
    if (!row || typeof row !== 'object') return null;
    const occupancy = row.occupancy ?? 'unknown';
    const reason = row.blocked_reason ?? null;
    if (!GATE_OCCUPANCY.includes(occupancy) || (reason !== null && !GATE_REASONS[reason])) return null;
    return { occupancy, reason: reason ? GATE_REASONS[reason] : null, grandfathered: row.grandfathered === true,
      reference: typeof row.consent_reference === 'string' ? row.consent_reference.trim() : '',
      recordedAt: typeof row.consent_recorded_at === 'string' ? row.consent_recorded_at : null };
  }
  // What sharing on this listing waits for ('occupancy', 'consent' or 'business'), or null.
  // A grandfathered live share keeps working, but anything shared anew still waits.
  function gateBlock(propertyId) { return gateAvailable ? listingGates.get(propertyId)?.answer?.reason || null : null; }
  function gateReady(propertyId) { return listingGates.get(propertyId)?.ready || Promise.resolve(); }
  function gateCanOpen(propertyId) { return gateAvailable && listingGates.has(propertyId); }
  function gateFixLabel(reason) { return reason === 'consent' ? GATE_WORDS.fixConsent : reason === 'business' ? GATE_BUSINESS.fix : GATE_WORDS.fixOccupancy; }
  function gateSay(entry, text, announce = false) {
    if (entry.said) { entry.said.textContent = text; entry.said.hidden = !text; }
    if (announce && text) setStatus(text);
  }
  function gateGone() {
    gateAvailable = false;
    for (const entry of listingGates.values()) { entry.slot.hidden = true; entry.slot.replaceChildren(); }
  }
  // Starts reading one listing's gate into its slot; hidden until the answer says what to ask.
  function listingGate(space, slot, supabase, ticket) {
    const entry = { space, slot, supabase, ticket, answer: undefined, changing: false, open: false, busy: false, said: null };
    listingGates.set(space.id, entry);
    slot.hidden = true;
    entry.ready = !gateAvailable ? Promise.resolve() : settled(Promise.resolve().then(() => supabase.rpc('get_listing_sharing_readiness', { p_property_id: space.id }))).then(reply => {
      if (ticket !== deskVersion || listingGates.get(space.id) !== entry) return;
      if (missingFunction(reply)) { gateGone(); return; }
      // Unreadable is not "nothing to ask": a refusal still names the fix and opens it.
      if (failed(reply)) { entry.answer = null; return; }
      entry.answer = gateAnswer(reply.value?.data);
      gateDraw(entry);
    });
    return entry.ready;
  }
  function gateDraw(entry, focus = false) {
    const { slot, answer } = entry;
    const mode = !answer || !gateAvailable ? null : entry.changing || answer.reason === 'occupancy' ? 'question'
      : (answer.reason === 'consent' || answer.reason === 'business') ? 'consent' : answer.occupancy !== 'unknown' ? 'summary' : null;
    slot.dataset.occupancy = mode || 'none';
    if (!mode) { slot.hidden = true; slot.replaceChildren(); return; }
    slot.hidden = false;
    const said = annualNode('p', 'occupancy-said'); said.hidden = true; said.tabIndex = -1; entry.said = said;
    // Behind the quiet disclosure its summary names the question, so the title inside is said, not drawn twice.
    const wrapped = Boolean(answer.grandfathered && answer.reason);
    const refs = { titleClass: wrapped ? 'occupancy-title render-sr' : 'occupancy-title' };
    const body = mode === 'summary' ? gateSummary(entry, refs) : mode === 'question' ? gateQuestion(entry, refs) : gateConsent(entry, refs);
    if (wrapped) {
      // A live share from before the gate: no warning, one quiet line, the question behind it.
      const box = annualNode('details', 'account-details occupancy-later');
      box.open = entry.open || entry.changing || focus;
      const summary = annualNode('summary');
      const laterTitle = mode !== 'consent' ? GATE_WORDS.question
        : gateIsBusiness(answer, entry.space.id) ? GATE_BUSINESS.title : GATE_WORDS.consentTitle;
      summary.append(annualNode('span', 'occupancy-later-title', laterTitle),
        annualNode('span', 'occupancy-quiet', GATE_WORDS.quiet));
      box.addEventListener('toggle', () => { entry.open = box.open; });
      box.append(summary, body, said);
      slot.replaceChildren(box);
    } else slot.replaceChildren(body, said);
    const notice = gateNotices.get(entry.space.id); gateNotices.delete(entry.space.id);
    if (notice) gateSay(entry, notice);
    if (focus || gateFocus === entry.space.id) {
      gateFocus = null;
      (refs.first || (notice ? said : null) || refs.change)?.focus?.({ preventScroll: true });
      slot.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
    }
  }
  function gateQuestion(entry, refs) {
    const { space, answer } = entry;
    const form = annualNode('form', 'veylet-form occupancy-form'); form.noValidate = true;
    const group = annualNode('fieldset', 'choice-group occupancy-choices');
    const why = annualNode('p', 'occupancy-why', GATE_WORDS.why); why.id = 'occupancy-why-' + space.id;
    group.setAttribute('aria-describedby', why.id);
    group.append(annualNode('legend', refs.titleClass, GATE_WORDS.question), why);
    const inputs = [];
    const isBusinessAnswer = gateIsBusiness(answer, space.id);
    for (const [value, occupancy, label] of GATE_OPTIONS) {
      const choice = annualNode('label', 'choice occupancy-choice');
      const input = annualNode('input'); input.type = 'radio'; input.name = 'occupancy-' + space.id; input.value = value;
      input.dataset.occupancy = occupancy;
      input.checked = entry.changing && (value === 'business' ? isBusinessAnswer
        : occupancy === 'tenanted' ? answer.occupancy === 'tenanted' && !isBusinessAnswer
        : answer.occupancy === occupancy);
      input.dataset.control = 'occupancy-' + value;
      choice.append(input, annualNode('span', 'occupancy-choice-text', label));
      group.append(choice); inputs.push(input);
    }
    const problem = annualNode('small', 'field-problem'); problem.id = 'occupancy-problem-' + space.id; problem.hidden = true;
    group.append(problem);
    const save = annualNode('button', 'tour-action tour-action-primary', GATE_WORDS.save); save.type = 'submit'; save.dataset.control = 'occupancy-save';
    const row = annualRow(save);
    if (entry.changing) {
      const keep = button(GATE_WORDS.keep, () => { entry.changing = false; gateDraw(entry, true); });
      keep.dataset.control = 'occupancy-keep'; row.append(keep);
    }
    form.append(group, row);
    refs.first = inputs.find(input => input.checked) || inputs[0];
    form.addEventListener('change', () => { problem.hidden = true; group.setAttribute('aria-describedby', why.id); });
    form.addEventListener('submit', event => {
      event?.preventDefault?.();
      const chosen = inputs.find(input => input.checked);
      if (!chosen) {
        problem.textContent = GATE_WORDS.choose; problem.hidden = false;
        group.setAttribute('aria-describedby', why.id + ' ' + problem.id); inputs[0].focus?.();
        return;
      }
      const isBusiness = chosen.value === 'business';
      gateBusinessKeep(space.id, isBusiness);
      void gateSave(entry, 'set_listing_occupancy', { p_property_id: space.id, p_occupancy: chosen.dataset.occupancy }, save,
        isBusiness ? GATE_BUSINESS.saved : chosen.value === 'tenanted' ? GATE_WORDS.savedTenants : GATE_WORDS.saved);
    });
    return form;
  }
  function gateConsentProblems(reference, signed, business = false) {
    const problems = {};
    const text = reference.trim();
    if (!text) problems.reference = business ? GATE_BUSINESS.noReference : GATE_WORDS.noReference;
    else if (text.length > 120) problems.reference = GATE_WORDS.longReference;
    if (!annualDay(signed)) problems.signed = business ? GATE_BUSINESS.noDate : GATE_WORDS.noDate;
    else if (signed > annualToday()) problems.signed = GATE_WORDS.future;
    return problems;
  }
  function gateConsent(entry, refs) {
    const { space } = entry;
    const form = annualNode('form', 'veylet-form occupancy-form occupancy-consent'); form.noValidate = true;
    // A business: permission from the business, not the Queensland tenancy sentence.
    const business = gateIsBusiness(entry.answer, space.id);
    const heading = annualNode('h4', refs.titleClass, business ? GATE_BUSINESS.title : GATE_WORDS.consentTitle);
    const note = annualNode('p', 'occupancy-note', (business ? GATE_BUSINESS.note : GATE_WORDS.consentNote) + ' ');
    const help = annualNode('a', 'occupancy-help', GATE_WORDS.help); help.href = GATE_HELP;
    note.append(help);
    const field = (key, label, input, hint) => {
      const wrap = annualNode('label', 'occupancy-field');
      input.id = 'occupancy-' + key + '-' + space.id; input.name = 'consent-' + key;
      const error = annualNode('small', 'field-problem'); error.id = input.id + '-error'; error.hidden = true;
      wrap.append(annualNode('span', 'clients-field-label', label), input);
      if (hint) { const small = annualNode('small', 'occupancy-hint', hint); small.id = input.id + '-hint'; wrap.append(small); input.setAttribute('aria-describedby', small.id); }
      wrap.append(error);
      return { wrap, input, error, hint: hint ? input.id + '-hint' : '' };
    };
    const referenceInput = annualNode('input'); referenceInput.type = 'text'; referenceInput.maxLength = 120;
    referenceInput.autocomplete = 'off'; referenceInput.setAttribute('autocomplete', 'off'); referenceInput.spellcheck = false;
    referenceInput.dataset.control = 'consent-reference';
    const signedInput = annualNode('input'); signedInput.type = 'date'; signedInput.max = annualToday(); signedInput.setAttribute('max', annualToday());
    signedInput.dataset.control = 'consent-signed';
    const reference = field('reference', business ? GATE_BUSINESS.reference : GATE_WORDS.reference, referenceInput, business ? GATE_BUSINESS.referenceHint : GATE_WORDS.referenceHint);
    const signed = field('signed', business ? GATE_BUSINESS.signed : GATE_WORDS.signed, signedInput, '');
    const record = annualNode('button', 'tour-action tour-action-primary', GATE_WORDS.record); record.type = 'submit'; record.dataset.control = 'consent-record';
    const change = button(GATE_WORDS.change, () => { entry.changing = true; gateDraw(entry, true); });
    change.dataset.control = 'occupancy-change';
    form.append(annualNode('p', 'occupancy-answer', business ? GATE_BUSINESS.answer : GATE_WORDS.tenants), heading, note, reference.wrap, signed.wrap, annualRow(record, change));
    refs.first = referenceInput; refs.change = change;
    let attempted = false;
    const paint = problems => {
      for (const [key, part] of [['reference', reference], ['signed', signed]]) {
        const text = problems[key] || '';
        part.error.textContent = text; part.error.hidden = !text;
        if (text) part.input.setAttribute('aria-invalid', 'true'); else part.input.removeAttribute('aria-invalid');
        const described = [part.hint, text ? part.error.id : ''].filter(Boolean).join(' ');
        if (described) part.input.setAttribute('aria-describedby', described); else part.input.removeAttribute('aria-describedby');
      }
    };
    form.addEventListener('input', () => { if (attempted) paint(gateConsentProblems(referenceInput.value, signedInput.value, business)); });
    form.addEventListener('submit', event => {
      event?.preventDefault?.();
      attempted = true;
      const problems = gateConsentProblems(referenceInput.value, signedInput.value, business);
      paint(problems);
      if (problems.reference) { referenceInput.focus?.(); return; }
      if (problems.signed) { signedInput.focus?.(); return; }
      void gateSave(entry, 'record_tenant_consent', { p_property_id: space.id, p_consent_reference: referenceInput.value.trim(), p_consented_on: signedInput.value },
        record, business ? GATE_BUSINESS.recorded : GATE_WORDS.recorded);
    });
    return form;
  }
  function gateSummary(entry, refs) {
    const { answer } = entry;
    const wrap = annualNode('div', 'occupancy-summary');
    let words = GATE_SUMMARY[answer.occupancy];
    if (answer.occupancy === 'tenanted' || answer.occupancy === 'business') {
      const date = window.VeyletSharing?.hostingDate?.(answer.recordedAt) || '';
      words = (gateIsBusiness(answer, entry.space.id) ? 'A business or workplace. Permission recorded' : 'Tenants live here. Written consent recorded')
        + (date ? ' on ' + date : '') + (answer.reference ? ' (reference: ' + answer.reference + ').' : '.');
    }
    const change = button(GATE_WORDS.change, () => { entry.changing = true; gateDraw(entry, true); });
    change.dataset.control = 'occupancy-change';
    wrap.append(annualNode('p', 'occupancy-summary-text', words), change);
    refs.change = change;
    return wrap;
  }
  // An old server's set_listing_occupancy names only owner_occupied, vacant, tenanted and
  // unknown: it has no 'business' value yet and refuses one asking for it by name.
  function oldOccupancyServer(reply) {
    return String((reply?.value?.error || reply?.error || {}).message || '').toLowerCase().includes('tenanted or unknown');
  }
  // Saves one answer, then reads the desk again so every card on the listing says what sharing waits for now.
  async function gateSave(entry, name, args, control, notice) {
    if (entry.busy) return;
    entry.busy = true; control.disabled = true;
    gateSay(entry, GATE_WORDS.saving);
    let reply = await settled(Promise.resolve().then(() => entry.supabase.rpc(name, args)));
    // A server too old for 'business' refuses it by name: fall back to 'tenanted' (see
    // above), keeping the business wording locally (gateBusinessKeep already ran).
    if (name === 'set_listing_occupancy' && args.p_occupancy === 'business' && failed(reply)
        && !sessionGone(reply) && !missingFunction(reply) && oldOccupancyServer(reply)) {
      reply = await settled(Promise.resolve().then(() => entry.supabase.rpc(name, { ...args, p_occupancy: 'tenanted' })));
    }
    entry.busy = false;
    if (entry.ticket !== deskVersion || listingGates.get(entry.space.id) !== entry) return;
    control.disabled = false;
    const consent = name === 'record_tenant_consent';
    if (sessionGone(reply)) {
      showSignedOut(consent ? 'Your sign-in has expired, so the consent wasn’t recorded. Sign in again to record it.'
        : 'Your sign-in has expired, so your answer wasn’t saved. Sign in again to answer it.');
      return;
    }
    if (missingFunction(reply)) { gateGone(); return; }
    if (failed(reply)) {
      const words = String((reply.value?.error || reply.error || {}).message || '').toLowerCase();
      // The home was not declared tenanted after all (another person changed it): ask that first.
      if (consent && words.includes('declare the home tenanted')) {
        entry.answer = { ...entry.answer, occupancy: 'unknown', reason: 'occupancy' }; entry.changing = false;
        gateDraw(entry, true); gateSay(entry, GATE_WORDS.askFirst, true);
        return;
      }
      gateSay(entry, /permission|not allowed/.test(words) ? GATE_WORDS.role : networkFailed(reply) || offlineNow() ? GATE_WORDS.offline
        : consent ? GATE_WORDS.notRecorded : GATE_WORDS.notSaved, true);
      return;
    }
    entry.changing = false;
    gateNotices.set(entry.space.id, notice);
    gateFocus = entry.space.id;
    setStatus(notice);
    await loadDesk(entry.supabase);
  }
  // A refusal's one fix: open this listing's question or consent form where the person is.
  function gateOpen(propertyId, reason) {
    const entry = listingGates.get(propertyId);
    if (!entry || !gateAvailable) return;
    const wanted = reason === 'consent' || reason === 'business' ? reason : 'occupancy';
    // The refusal is newer than what this page read: ask for what it says is missing.
    if (!entry.answer || entry.answer.reason !== wanted) {
      entry.answer = { reference: '', recordedAt: null, grandfathered: false, ...(entry.answer || {}),
        occupancy: wanted === 'business' ? 'business' : wanted === 'consent' ? 'tenanted' : 'unknown', reason: wanted };
    }
    entry.changing = false; entry.open = true;
    gateDraw(entry, true);
  }

  // `hosting` is this walkthrough's get_tour_hosting row: undefined when the
  // dates could not load. It only chooses words; it never gates a control.
  // `title` is its space's name, the listing title a share and a QR file carry.
  async function tourReview(tour, item, supabase, role, ticket, hosting, title) {
    const canReview = role === 'owner' || role === 'reviewer';
    const canShare = canReview || (role === 'operator' && tour.created_by === currentUserId);
    const say = rowSay(tour, item);
    const status = message(item, 'Checking approval…');
    const result = await settled(supabase.rpc('get_tour_review', { p_tour_id: tour.id }));
    if (ticket !== deskVersion) return;
    if (failed(result)) { status.textContent = 'Approval status is unavailable. Refresh to retry; this page cannot confirm that sharing is approved.'; if (canShare && tour.share_token) stopSharing(tour, supabase, ticket, item); return; }
    const review = firstRow(result.value?.data);
    // An approved walkthrough is past its review: its render status gives way to this card.
    if (review?.approved === true) renderApproved.add(tour.id); else renderApproved.delete(tour.id);
    tourApproval.set(tour.id, review?.approved === true);
    // An approval whose sharing did not turn on is said on the card it lands on, once.
    const pending = sharePending.get(tour.id); sharePending.delete(tour.id);
    if (review?.approved === true) {
      const live = Boolean(tour.share_token);
      const paused = sharePaused(tour);
      // Whether sharing anew waits for the listing's answer or the tenant's consent.
      if (canShare && (!live || paused)) {
        await gateReady(tour.property_id);
        if (ticket !== deskVersion) { if (pending) sharePending.set(tour.id, pending); return; }
      }
      const gate = canShare && (!live || paused) ? gateBlock(tour.property_id) : null;
      // The card in three rows: its chip, date and views; one state sentence; its buttons
      // and quiet disclosures, with the one open panel under them.
      const deck = cardDeck(tour, item);
      if (paused) {
        status.className = 'tour-state-help tour-hosting';
        status.textContent = PAUSED_LINE;
      } else if (live) {
        status.className = 'tour-state-help tour-hosting';
        if (hosting) {
          // The sentence, then an ended plan's quiet fixes on the same line.
          const words = document.createElement('span'); words.className = 'tour-hosting-words';
          const fix = canShare ? hostingFixRow(tour) : null;
          status.textContent = ''; status.append(words);
          if (fix) status.append(fix.row);
          const entry = { tour, hosting, line: words, fix: fix ? fix.row : null, restart: fix ? fix.restart : null };
          hostingFixSync(entry);
          hostingCards.set(tour.id, entry);
        } else status.textContent = hostingWords(null, true);
        // Approved and shared in one press, whatever the first answer said: it is live.
        if (pending) say(LIVE_SAID);
      } else {
        const off = hostingWords(hosting || null, false);
        tourChip(tour, off ? 'Sharing off' : deskBar ? 'Approved, not shared' : '', 'quiet');
        const problem = pending && canShare ? pending.reason || 'unknown' : gate;
        // On the web desk the chip says it is approved and not shared; the line only adds who can share it.
        status.textContent = problem ? shareWords(problem) : off || (deskBar
          ? (canShare ? '' : 'The workspace owner or this walkthrough’s creator can turn sharing on.')
          : canShare ? 'Approved. Sharing isn’t on yet.' : 'Approved. The workspace owner or this walkthrough’s creator can turn sharing on.');
        status.hidden = !status.textContent;
        if (problem) status.className = 'tour-state-help tour-share-problem';
        if (pending && problem) setStatus(shareWords(problem));
      }
      if (render?.answers) renderDraw();
      // While nobody can open the link, its counts stand still, and the panel says why.
      const stopped = !live ? '' : paused ? 'paused' : hostingChip(hosting).label === 'Offline' ? 'offline' : '';
      // Its views end the first row, on a live or paused link; its insights wait behind a disclosure.
      if (live) {
        const views = document.createElement('span');
        (tourChips.get(tour.id)?.row || item).append(views);
        const insights = document.createElement('div'); insights.className = 'tour-panel tour-insights';
        tourViews(tour, views, supabase, ticket, title, deck.add('insights', 'Insights', insights), item, stopped);
      }
      if (canShare) {
        if (paused) resumeSharing(tour, item, supabase, ticket, gate, deck);
        else if (live) {
          const link = liveSharing(tour, item, title, deck);
          if (!stopped) cardLink.set(item, link);
        }
        else turnOnSharing(tour, item, supabase, ticket, { label: hostingWords(hosting || null, false) ? 'Turn sharing back on' : 'Turn sharing on',
          withPreview: canReview, note: hostingWords(hosting || null, false) ? '' : UNSHARED_LINE,
          problem: pending ? pending.reason || 'unknown' : gate, deck });
      }
      // Videos and stills: an approved version, for whoever may share it (the request's roles).
      if (canShare) listingExports(tour, item, supabase, ticket, deck);
      const manage = (canShare && live) || canReview ? manageSharing(deck) : null;
      if (manage && canShare && live && !paused) pauseSharing(tour, supabase, ticket, manage);
      if (manage && canShare && live) stopSharing(tour, supabase, ticket, manage);
      if (manage && canReview) withdrawApproval(tour, supabase, ticket, manage);
      deck.finish();
      if (role) {
        tourCampaignSync(tour, item, supabase, role, ticket, officeIdOfProperty.get(tour.property_id) || null);
      }
      return;
    }
    // Not approved: "Ready for your review" to whoever reviews; anyone else reads whose it is.
    // An old link without a current review already shows "not available" (lookup_tour_share).
    tourChip(tour, canReview ? READY_TITLE : 'Ready for review', canReview ? 'good' : 'busy');
    if (render?.answers) renderDraw();
    status.textContent = !canReview ? 'Awaiting the workspace owner’s approval. This walkthrough is not approved for sharing yet.'
      : tour.share_token ? 'Its link shows "not available" until you approve and share this version again.' : 'Nobody else can see it until you approve and share it.';
    if (canShare && tour.share_token) stopSharing(tour, supabase, ticket, item);
    if (!canReview) return;
    // A later version of a walkthrough asks the server how approving it counts:
    // whether it uses the allowance, and whether the existing link moves to it.
    const correction = revisionOf(tour) > 1;
    const [targetResult, lineageResult] = await Promise.all([
      settled(supabase.rpc('get_tour_review_target', { p_tour_id: tour.id })),
      correction ? settled(Promise.resolve().then(() => supabase.rpc('get_walkthrough_revision', { p_tour_id: tour.id }))) : null,
    ]);
    if (ticket !== deskVersion) return;
    if (sessionGone(targetResult) || (lineageResult && sessionGone(lineageResult))) { showSignedOut('Your sign-in expired. Sign in before starting a fresh review.'); return; }
    const target = firstRow(targetResult.value?.data);
    if (failed(targetResult) || target?.tour_id !== tour.id || target.storage_path !== tour.storage_path || !/^[a-f0-9]{64}$/.test(target.package_revision || '')) {
      status.textContent = 'The current package version could not be confirmed. Approval is unavailable; reload to start a fresh review.';
      item.append(button('Reload package review', () => loadDesk(supabase))); return;
    }
    const lineageRow = lineageResult && !failed(lineageResult) ? firstRow(lineageResult.value?.data) : null;
    const lineage = lineageRow && lineageRow.tour_id === tour.id && typeof lineageRow.approval_uses_allowance === 'boolean'
      && typeof lineageRow.link_moves_on_approval === 'boolean' ? lineageRow : null;
    if (lineage?.superseded_at) {
      // Replaced since this page loaded: nothing here can be approved any more.
      status.textContent = 'A newer version of this walkthrough was approved and replaced this one. Reload to see the current version.';
      item.append(button('Reload walkthroughs', () => loadDesk(supabase))); return;
    }
    if (correction) message(item, correctionWords(tour, lineage), 'tour-state-help tour-correction');
    // Capture before enabling preview or checks. Never replace this snapshot
    // during submission: the authoritative RPC rejects a changed object even
    // when its storage path is reused.
    const snapshot = Object.freeze({ path: target.storage_path, revision: target.package_revision });
    // Review in three numbered steps inside the disclosure: 1 Preview (a new tab: /play
    // sends X-Frame-Options DENY, so it cannot be framed here), 2 the one required tick,
    // 3 Approve and share, the one filled button, with what it does beside it.
    const steps = document.createElement('ol'); steps.className = 'review-steps';
    const step = () => { const li = document.createElement('li'); li.className = 'review-step'; steps.append(li); return li; };
    const previewStep = step(), tickStep = step(), shareStep = step();
    const preview = tourPreview(tour, previewStep, snapshot.revision);
    const details = document.createElement('details'); details.className = 'tour-review';
    details.open = tour.id === deskTarget;
    const summary = document.createElement('summary'); summary.textContent = 'Review this walkthrough'; details.append(summary);
    const form = document.createElement('form');
    const fields = {};
    message(form, 'Open the preview and tap each numbered circle to move through it. If something needs fixing, ask for a correction instead of approving.');
    // What the one press does, before it is pressed. A correction says its own (the
    // link moves, or not); this line is for a first release only.
    const moves = lineage?.link_moves_on_approval === true;
    const terms = !correction && hosting !== undefined && !hosting?.released_at;
    // The quality check's advice first, read, never a block; then what approving uses.
    const flagSlot = document.createElement('div'); flagSlot.hidden = true; form.append(flagSlot);
    reviewFlagSlots.set(tour.id, flagSlot); paintReviewFlags(flagSlot, reviewFlags.get(tour.id));
    const unitSlot = document.createElement('p'); unitSlot.className = 'tour-state-help tour-review-units'; unitSlot.hidden = true; form.append(unitSlot);
    reviewUnitSlots.set(tour.id, unitSlot); paintReviewUnits(unitSlot, reviewUnits.get(tour.id));
    // The one required tick.
    {
      const row = document.createElement('label'); row.className = 'review-right';
      const input = document.createElement('input'); input.type = 'checkbox'; input.required = true; input.name = 'right_to_share'; fields.right_to_share = input;
      const text = document.createElement('span'); text.textContent = RIGHT_TO_SHARE;
      row.append(input, text); tickStep.append(row);
    }
    const save = document.createElement('button'); save.type = 'submit'; save.className = 'button'; save.textContent = 'Approve and share'; shareStep.append(save);
    // Progress is said beside the button that started it, not only in the page's status line.
    const progress = document.createElement('p'); progress.className = 'tour-state-help tour-share-progress'; progress.setAttribute('role', 'status'); progress.hidden = true;
    let slowTimer = null;
    const working = (label, slowLabel) => {
      clearTimeout(slowTimer); slowTimer = null;
      save.textContent = label || 'Approve and share'; progress.textContent = label || ''; progress.hidden = !label;
      if (label && slowLabel) slowTimer = setTimeout(() => { if (progress.textContent === label) progress.textContent = slowLabel; }, 8000);
    };
    if (terms) message(shareStep, 'Anyone with the link can open it and forward it while your plan is active.', 'tour-state-help tour-share-terms');
    shareStep.append(progress);
    form.append(steps);
    // A failed check needs somewhere to go: one itemised request, not a thread
    // of separate emails. The message opens in the person's own mail app; nothing
    // is sent from this page and no approval is recorded.
    const corrections = document.createElement('a'); corrections.className = 'tour-action'; corrections.textContent = 'Request corrections by email';
    const correctionsHref = () => {
      // The walkthrough reference lets the studio record the new package against this
      // walkthrough, so the correction uses no rooms from the allowance.
      const reference = String(walkthroughOf(tour)).slice(0, 8);
      const body = ['Walkthrough reference: ' + reference, 'Version: ' + revisionOf(tour), 'Tour reference: ' + String(tour.id).slice(0, 8),
        'Package: ' + snapshot.revision.slice(0, 12), '',
        'What needs correcting:', '', 'Where it happens (captured view number, room or doorway):', '', 'Leave out street addresses and access details.'].join('\n');
      return 'mailto:support@veylet.com?subject=' + encodeURIComponent('Veylet corrections · walkthrough ' + reference) + '&body=' + encodeURIComponent(body);
    };
    corrections.href = correctionsHref();
    corrections.addEventListener('click', () => { corrections.href = correctionsHref(); say('Your mail app opens with the walkthrough’s reference. List everything in one request, so corrections take a single round.'); });
    form.append(corrections);
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (save.disabled || Object.values(fields).some(field => !field.checked)) return;
      save.disabled = true; working('Approving…', 'Still approving…');
      const base = { p_tour_id: tour.id, p_expected_storage_path: snapshot.path, p_expected_package_revision: snapshot.revision };
      let reply = await settled(supabase.rpc('review_tour_versioned', { ...base, p_checks: REVIEW_CHECKS_NEW }));
      // A server before 20260926128000 wants the five attestations: the one tick stands for them.
      if ((reviewOldShapeRefusal(reply) || missingFunction(reply)) && ticket === deskVersion) {
        reply = await settled(supabase.rpc('review_tour_versioned', { ...base, p_checks: REVIEW_CHECKS_OLD, p_capture_permission: true, p_publication_permission: true }));
      }
      if (ticket !== deskVersion) { working(''); return; }
      if (sessionGone(reply)) { working(''); showSignedOut('Your sign-in expired. Sign in and check the saved review before continuing.'); return; }
      if (failed(reply) || firstRow(reply.value?.data)?.approved !== true) {
        working('');
        if (reply.value?.error?.details === 'VEYLET_REVISION_SUPERSEDED') {
          // Another approval of a later version won. Show the walkthrough as it is now,
          // and put the reason on its current version, since this one is no longer listed.
          const replaced = 'A newer version of this walkthrough was approved, so this version was not. Your walkthroughs have been reloaded to show the current one.';
          setStatus(replaced);
          rowNotice = { walkthroughId: walkthroughOf(tour), text: replaced };
          await loadDesk(supabase); return;
        }
        const changed = reply.value?.error?.details === 'VEYLET_PACKAGE_REVISION_CHANGED';
        const capacityBlocked = ['VEYLET_PLAN_NOT_ACTIVE', 'VEYLET_WALKTHROUGH_CAPACITY_EXHAUSTED'].includes(reply.value?.error?.details);
        const sandboxBlocked = reply.value?.error?.details === 'VEYLET_SANDBOX_TEST_ONLY';
        const explanation = sandboxBlocked ? 'Test purchase · real walkthroughs require a live plan. This test subscription cannot accept production work or use extra rooms.' : changed ? 'The package changed. Your previous checks were cleared. Start a fresh review and open its preview before checking it again.' : capacityBlocked ? (APP_MODE ? 'This walkthrough was not accepted. Your plan does not have enough rooms left for it; see your plan in the app, or Veylet support can confirm available capacity. No charge was created. Start a fresh review after capacity is confirmed.'
          : 'This walkthrough was not accepted. Your plan does not have enough rooms left for it. Refresh your plan allowance below; a pack adds more rooms, or Veylet support can confirm available capacity. No charge was created. Start a fresh review after capacity is confirmed.') : 'Review was not confirmed. Your previous checks were cleared. Start a fresh review to check the current package and saved review state.';
        for (const field of Object.values(fields)) { field.checked = false; field.disabled = true; }
        preview.removeAttribute('href'); preview.setAttribute('aria-disabled', 'true'); preview.tabIndex = -1;
        status.textContent = explanation; say(explanation);
        item.append(button('Start a fresh review', () => loadDesk(supabase))); return;
      }
      // A correction's first approval moves the walkthrough's link here and retires the
      // earlier version, so the desk is read again rather than patched.
      if (moves) { say('Approved. Your existing link and embed now show this version.', true); await loadDesk(supabase); return; }
      // A first release: the same press turns sharing on. The approval stands whatever
      // sharing answers; the desk is read again and the card says which it is.
      setStatus('Approved. Turning sharing on…'); working('Turning sharing on…', 'Still turning sharing on…');
      const shared = await settled(Promise.resolve().then(() => supabase.rpc('enable_tour_share', { p_tour_id: tour.id })));
      working('');
      if (sessionGone(shared)) { if (ticket === deskVersion) showSignedOut('Your sign-in expired. The walkthrough is approved; sign in and turn sharing on from its card.'); return; }
      // The desk was read again meanwhile: read it once more, so it shows what sharing did.
      if (ticket !== deskVersion) { if (currentUserId) void loadDesk(supabase); return; }
      if (failed(shared) || !shared.value?.data) {
        sharePending.set(tour.id, { reason: shareRefusal(shared) });
        setStatus(shareWords(shareRefusal(shared)));
      } else { sharePending.delete(tour.id); say(LIVE_SAID, true); }
      await loadDesk(supabase);
    });
    details.append(form); item.append(details);
    reviewOpeners.set(tour.id, () => {
      details.open = true;
      summary.focus?.({ preventScroll: true });
      summary.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    });
  }

  /* ---- Your plan -------------------------------------------------------
   * One free month with 30 rooms in total, started by activating the
   * plan with a payment method on file, then the Veylet plan unless cancelled
   * before the first charge on the day it ends (offer 2026-11-11.1, the unit is the room): monthly,
   * the same 30 rooms a month where unused ones carry over (at most 40
   * banked), or annual, a yearly pool of 360 rooms. The server's keys keep their walkthrough names and
   * carry room counts (docs/offer-rooms-contract-20261111.md, rule 5.7). This panel only reports what get_workspace_plan
   * and get_walkthrough_capacity return; the rollover and the yearly pool are
   * stated only when the capacity answer carries them. An error means the state
   * is unavailable — never that it is empty, started or approved — and nothing
   * here takes a card.
   */
  const planPanel = document.getElementById('account-plan');
  const planBody = document.getElementById('account-plan-body');
  const deletionPanel = document.getElementById('account-deletion');
  // The shared plan facts (dist/plan-terms.js, rendered from offer.json);
  // the desk keeps only its own words.
  const { PLAN_STATUSES, PLAN_SOURCES, PLAN_NAMES, APPLE_PRODUCTS, TRIAL_INCLUDED_MAX,
    TRIAL_DEFAULT_MONTHS: PLAN_DEFAULT_TRIAL_MONTHS, TRIAL_DEFAULT_ROOMS: PLAN_DEFAULT_TRIAL_ROOMS } = window.VeyletPlanTerms;
  const PLAN_TERMS = ['State', 'Free rooms', 'Renews', 'Hosting', 'Extra rooms', 'Managed in'];
  // The State row says the state in the app's own short words; the date belongs
  // to the Renews row, and the full sentence to the body.
  const PLAN_STATE_WORDS = { pending: 'Not started', trial: 'Free month', active: 'Active', ended: 'Ended' };
  const PLAN_SOURCE_WORDS = { apple: 'App Store', web: 'Website', studio: 'Studio invoice' };
  const PLAN_DASH = '—';
  const PLAN_TEST_ALLOWANCE = 'Production walkthroughs are not included in a sandbox subscription.';
  // Sandbox reads the same way on the plan and on both cards: "Test ·", then what is not live.
  const PLAN_TEST_LINE = 'Test · App Store Sandbox: a test subscription, not a live payment.';

  function planIsSandbox(row, capacity) {
    return (planSource(row) === 'apple' && row.apple_environment === 'Sandbox') || capacity?.reason_code === 'sandbox_test_only';
  }

  // An offer count, in digits as the offer writes it; anything else states nothing.
  function planMonths(value) {
    const count = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    return value !== '' && Number.isInteger(count) && count >= 1 && count <= 24 ? String(count) : '';
  }
  // A free-month room allowance: a whole number up to TRIAL_INCLUDED_MAX, the most the studio desk may set.
  function planRooms(value) {
    const count = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    return value !== '' && Number.isInteger(count) && count >= 1 && count <= TRIAL_INCLUDED_MAX ? String(count) : '';
  }
  function planCount(value) {
    if (value === null || value === undefined || value === '') return PLAN_DASH;
    const count = Number(value);
    return Number.isFinite(count) ? String(count) : PLAN_DASH;
  }
  /** Format integer cents as the server sends them, whole dollars or with cents (A$99.99). */
  function planMoney(cents) {
    const amount = Number(cents);
    if (cents === null || cents === undefined || cents === '' || !Number.isInteger(amount) || amount < 0) return '';
    const dollars = amount / 100;
    return 'A$' + dollars.toLocaleString('en-AU', {
      minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
      maximumFractionDigits: 2,
    });
  }
  /* An App Store account pays Apple's price, so that is the only price it may
   * be shown. Anything else is the website price. */
  function planSource(row) {
    const source = row && typeof row === 'object' ? row.source : null;
    return PLAN_SOURCES.includes(source) ? source : null;
  }
  // The monthly list price is not an annual renewal total. Older Apple rows
  // may supply only a product ID; an unknown invoice cadence stays unknown.
  function planInterval(row) {
    const value = row && row.billing_interval;
    const explicit = ['monthly', 'annual', 'once'].includes(value) ? value : null;
    if (planSource(row) !== 'apple') return explicit;
    const product = Object.prototype.hasOwnProperty.call(APPLE_PRODUCTS, row.apple_product_id) ? APPLE_PRODUCTS[row.apple_product_id][1] : null;
    if (explicit && product && explicit !== product) return null;
    return product || explicit;
  }
  // The plan an account is on. An App Store product names its own plan; a row
  // whose code disagrees with its product is not given either name.
  function planCode(row) {
    const code = row && Object.prototype.hasOwnProperty.call(PLAN_NAMES, row.plan_code) ? row.plan_code : null;
    if (planSource(row) !== 'apple' || !Object.prototype.hasOwnProperty.call(APPLE_PRODUCTS, row.apple_product_id)) return code;
    const product = APPLE_PRODUCTS[row.apple_product_id][0];
    return code && code !== product ? null : product;
  }
  /*
   * What the App Store charges for each product, read from the published offer itself
   * (offer.json appStore.productIds and productPlans, with that plan's appAud or annualAppAud).
   * An App Store row's own renewal or app price is the backend's record, which can lag the
   * published price, so it is never the price shown. Until the offer answers, or for a product
   * the offer does not price (a legacy Team product), an App Store row names no price.
   */
  let appStorePrices = null;
  let appStoreRead = null;
  function appStorePricesFrom(offer) {
    const ids = offer?.appStore?.productIds, plans = offer?.appStore?.productPlans;
    if (!ids || typeof ids !== 'object' || !plans || typeof plans !== 'object' || !Array.isArray(offer.plans)) return null;
    const table = {};
    for (const [key, id] of Object.entries(ids)) {
      if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(APPLE_PRODUCTS, id)) continue;
      const plan = offer.plans.find(entry => entry && entry.code === plans[key]);
      const aud = plan && (APPLE_PRODUCTS[id][1] === 'annual' ? plan.annualAppAud : plan.appAud);
      if (typeof aud === 'number' && Number.isFinite(aud) && aud > 0) table[id] = Math.round(aud * 100);
    }
    return table;
  }
  function appStorePricesLoad() {
    if (appStorePrices) return Promise.resolve(appStorePrices);
    if (!appStoreRead) {
      appStoreRead = settled(Promise.resolve()
        .then(() => window.fetch('/offer/offer.json', { credentials: 'omit', cache: 'no-cache' }))
        .then(response => (response && response.ok ? response.json() : null)), 10000)
        .then(result => {
          appStorePrices = appStorePricesFrom(result.value);
          // A failed read is tried again on the next plan read.
          appStoreRead = null;
          return appStorePrices;
        });
    }
    return appStoreRead;
  }
  function planPrice(row) {
    if (!row || !planSource(row) || !planInterval(row)) return '';
    if (planSource(row) === 'apple') {
      const cents = appStorePrices && Object.prototype.hasOwnProperty.call(appStorePrices, row.apple_product_id) ? appStorePrices[row.apple_product_id] : null;
      return cents ? planMoney(cents) : '';
    }
    if (row.renewal_price_aud_cents !== null && row.renewal_price_aud_cents !== undefined) {
      return planMoney(row.renewal_price_aud_cents);
    }
    if (planInterval(row) !== 'monthly') return '';
    return planMoney(row.price_aud_cents);
  }
  function planBilling(row) {
    const price = planPrice(row);
    return price ? price + (planInterval(row) === 'annual' ? ' a year' : planInterval(row) === 'once' ? ' once' : ' a month') : '';
  }
  function planDate(value) {
    if (!value) return '';
    const when = new Date(value);
    return Number.isNaN(when.getTime()) ? '' : when.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  // How many unused monthly rooms this account may bank: the plan row's own max_banked
  // (get_workspace_plan), the number the app shows for the same account. Absent, no cap is said.
  function planMaxBanked(row) {
    const value = row && row.max_banked;
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  /*
   * How the running plan's allowance counts, from what get_walkthrough_capacity
   * appends (offers 2026-09-25.1 and .2): allowance_kind, banked_units (already inside a
   * monthly plan's included_limit) and bonus_credits_available (already inside
   * extra_credits_available). An annual pool's included_* numbers are the plan
   * year's, and allowance_ends_at the day it resets. Each needs the row's own
   * cadence to agree; a missing or odd field states nothing rather than a guess.
   */
  function planAllowance(row, cap) {
    const bonus = cap && Number.isInteger(cap.bonus_credits_available) && cap.bonus_credits_available > 0
      && cap.bonus_credits_available <= cap.extra_credits_available ? cap.bonus_credits_available : null;
    const none = { banked: null, rollover: false, maxBanked: null, pool: false, poolEnds: '', bonus };
    if (!cap || cap.plan_status !== 'active' || planIsSandbox(row, cap)) return none;
    if (cap.allowance_kind === 'annual_pool' && planInterval(row) === 'annual') {
      return { ...none, pool: true, poolEnds: planDate(cap.allowance_ends_at) };
    }
    if (cap.allowance_kind === 'monthly' && planInterval(row) === 'monthly' && Number.isInteger(cap.banked_units)
      && cap.banked_units >= 0 && (planMaxBanked(row) === null || cap.banked_units <= planMaxBanked(row)) && cap.banked_units < cap.included_limit) {
      // Only the Veylet plan rolls over; a retired plan's row keeps its own terms.
      return { ...none, banked: cap.banked_units, rollover: planCode(row) === 'solo', maxBanked: planMaxBanked(row) };
    }
    return none;
  }
  /*
   * The same words the app and the studio desk use, from the same fields. A row
   * that cannot state its own date, price or length is unavailable rather than a
   * sentence with a hole in it.
   */
  // The server owns both counts and their unit. Unmarked historic agreements retain walkthroughs.
  function planRoomUnit(row, cap) { return (cap?.allowance_unit ?? row?.allowance_unit) === 'room'; }
  function allowanceWords(row, words, cap) {
    return planRoomUnit(row, cap) ? words : words.replace(/\bRooms\b/g, 'Walkthroughs').replace(/\broom(s?)\b/g, 'walkthrough$1');
  }
  function planVocabulary(row, sandbox = planIsSandbox(row)) {
    const unavailable = { status: 'unavailable', title: 'Plan status unavailable', body: 'Refresh to check your free month and allowance.' };
    const status = row && typeof row === 'object' && PLAN_STATUSES.includes(row.status) ? row.status : null;
    const accepted = planCount(row && row.accepted_this_period) + ' of ' + planCount(row && row.included_per_month);
    if (status === 'pending') {
      const months = planMonths(row.trial_months);
      const included = planRooms(row.trial_included_walkthroughs);
      return months && included ? { status, title: 'Plan not started',
        body: 'Review the available plan. Eligible subscribers can start with ' + months + ' free month' + (months === '1' ? '' : 's') + ' and ' + included + ' rooms in total.' } : unavailable;
    }
    if (status === 'trial') {
      const until = planDate(row.trial_ends_at);
      const billing = planBilling(row);
      const used = planCount(row.accepted_in_free_months);
      const allowance = planCount(row.trial_included_walkthroughs);
      if (!until || (!sandbox && (used === PLAN_DASH || allowance === PLAN_DASH))) return unavailable;
      // The heading is the state; the sentence is the reminder, with the price that follows.
      // No reminder email is running yet, so none is promised here.
      const free = 'Free until ' + until;
      const renewal = row.auto_renews === false
        ? 'It ends on ' + until + ' and will not renew.'
        : row.auto_renews !== true ? 'Check your renewal setting with your billing provider.'
          : billing ? free + ', then ' + billing + ' unless you cancel.'
            : 'Confirm the renewal amount and billing period with your billing provider before the free month ends.';
      return { status, title: free,
        body: (sandbox ? PLAN_TEST_ALLOWANCE + ' ' : used + ' of ' + allowance + ' free rooms used. ') + renewal };
    }
    if (status === 'active') {
      const billing = planBilling(row);
      const until = planDate(row.current_period_ends_at);
      if (!until) return unavailable;
      const renewal = row.auto_renews === false ? 'Ends ' + until + '; will not renew.'
        : row.auto_renews === true ? 'Next billing date: ' + until + '.'
          : 'Current period ends ' + until + '; check your renewal setting.';
      return { status, title: (sandbox ? 'Test · ' : '') + (PLAN_NAMES[planCode(row)] || 'Plan') + ' · ' + (billing || 'confirm billing details'),
        // How an annual allowance counts (a yearly pool) is the capacity answer's to say, below.
        body: sandbox ? PLAN_TEST_ALLOWANCE + ' ' + renewal : (planInterval(row) === 'once' ? accepted + ' rooms in this paid service period. ' : accepted + ' rooms this month. ') + renewal + ' Hosting included.' +
          (planInterval(row) === 'annual' ? ' Billed annually.' : '') };
    }
    if (status === 'ended') {
      const afterPlan = row.current_period_ends_at !== null && row.current_period_ends_at !== undefined;
      const ended = planDate(afterPlan ? row.current_period_ends_at : row.trial_ends_at);
      return ended ? { status, title: (afterPlan ? 'Plan ended ' : 'Free month ended ') + ended,
        body: 'Your released walkthroughs stay online for 14 days after the plan ends, then go offline. Restarting the plan brings the same links back at once; a second free trial is not guaranteed.' } : unavailable;
    }
    return unavailable;
  }
  function planHairline(parent, term, value, figure) {
    const group = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = term;
    const dd = document.createElement('dd');
    if (figure) dd.className = 'plan-figure';
    if (typeof value === 'string') dd.textContent = value; else dd.append(value);
    group.append(dt, dd); parent.append(group); return dd;
  }
  // Waiting for a number is not a state. Show the rows that are coming, each bar
  // as long as its words usually are and wrapped like them, in the line box of the
  // text it stands in for, so nothing moves when the answer arrives.
  function skeletonWords(length) {
    const sizes = [6, 4, 7, 3, 5, 8];
    let text = '';
    for (let i = 0; text.length < length; i += 1) text += (text ? ' ' : '') + 'n'.repeat(sizes[i % sizes.length]);
    return text.slice(0, Math.max(1, length));
  }
  function skeletonBar(length, className = 'plan-skeleton') {
    const bar = document.createElement('span'); bar.className = className;
    bar.setAttribute('aria-hidden', 'true'); bar.textContent = skeletonWords(length);
    return bar;
  }
  function skeletonLine(tag, className, length) {
    const line = document.createElement(tag); line.className = className;
    line.append(skeletonBar(length, 'plan-skeleton plan-skeleton-line'));
    return line;
  }
  // The ledger's answers at their usual lengths: state, count, date, hosting, extras, source.
  const PLAN_SKELETON_LENGTHS = [11, 24, 14, 90, 11, 14];
  function planSkeleton() {
    planLineSay('');
    if (!planPanel || !planBody) return;
    planPanel.setAttribute('aria-busy', 'true');
    if (APP_MODE) {
      // The app's page shows the state alone, so only that row is coming.
      const dl = document.createElement('dl'); dl.className = 'leaving-list plan-list';
      planHairline(dl, 'State', skeletonBar(PLAN_SKELETON_LENGTHS[0]), false);
      planBody.replaceChildren(dl);
      return;
    }
    const lead = document.createElement('p'); lead.className = 'plan-title';
    lead.append(skeletonBar(24, 'plan-skeleton plan-skeleton-lead'));
    const dl = document.createElement('dl'); dl.className = 'leaving-list plan-list';
    PLAN_TERMS.forEach((term, i) => planHairline(dl, term, skeletonBar(PLAN_SKELETON_LENGTHS[i]), false));
    const note = document.createElement('p'); note.className = 'plan-body';
    note.textContent = 'Checking your free month, what is left and when the plan renews…';
    const capacity = document.createElement('div'); capacity.className = 'plan-capacity';
    capacity.append(skeletonLine('p', 'plan-allowance', 44), skeletonLine('p', 'plan-scope', 150));
    const actions = document.createElement('p'); actions.className = 'tour-actions-row plan-actions';
    actions.append(skeletonBar(12, 'plan-skeleton plan-skeleton-link'), skeletonBar(36, 'plan-skeleton plan-skeleton-link'));
    planBody.replaceChildren(lead, dl, note, capacity, skeletonLine('p', 'plan-scope', 120), actions);
    // Whether the free months can start here depends on the plan row, so that card waits for it.
    trialHide();
    packsSkeleton();
    referralSkeleton();
  }
  function planWorkspaceName(id, props) {
    if (officeNames.has(id)) return officeNames.get(id);
    const properties = props && !failed(props) ? props.value?.data || [] : [];
    const match = properties.find(row => row.workspace_id === id);
    return match?.title || 'workspace ' + String(id || '').slice(0, 8);
  }
  // The current desk's capacity read, so a bought pack can re-read the ledger.
  let planCapacityRefresh = null;
  // The included limit of the last capacity answer, for "This uses 8 of your 30 rooms."
  let planRoomsLimit = null, planRoomsWorkspaceID = null;
  // The day an ended plan ended: its paid period, else its free months.
  function planEndDay(row) {
    if (!row || typeof row !== 'object' || row.status !== 'ended') return null;
    const value = row.current_period_ends_at !== null && row.current_period_ends_at !== undefined ? row.current_period_ends_at : row.trial_ends_at;
    return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
  }
  // Once the plan answers, live cards that could not name their offline day can.
  function planEndedKnown(row) {
    const day = planEndDay(row);
    if (day === deskPlanEndedAt) return;
    deskPlanEndedAt = day;
    // The map is cleared with each desk, so every entry is on the page drawn now.
    for (const entry of hostingCards.values()) {
      const { tour, hosting } = entry;
      hostingFixSync(entry);
      const chip = tourChips.get(tour.id)?.chip?.textContent;
      const next = hostingChip(hosting);
      if (chip && (chip === 'Live' || chip.startsWith('Offline')) && chip !== next.label) tourChip(tour, next.label, next.tone);
    }
    needsDraw();
  }
  // The office's line once the plan has ended: how many live walkthroughs go offline, and when.
  function planHostingEnded(row, view, live) {
    const day = planEndDay(row);
    if (view.status !== 'ended' || !day || !(live > 0)) return null;
    const offline = new Date(Date.parse(day) + window.VeyletSharing.hostingGraceDays * 86400000).toISOString();
    const line = document.createElement('p'); line.className = 'plan-scope plan-hosting-ended';
    line.textContent = Date.now() < Date.parse(offline)
      ? window.VeyletSharing.planEndedLine(live, offline, { app: APP_MODE })
      : 'Offline since ' + window.VeyletSharing.hostingDate(offline) + '. ' + (APP_MODE ? 'Restart your plan in the app' : 'Restart your plan')
        + ' and ' + (live === 1 ? 'this link works' : 'these links work') + ' again \u2014 same link, embed and QR.';
    return line;
  }
  /*
   * The app's page (/app/account): the plan's state in words, the rooms left and the
   * day it renews or the free month ends, and where to manage it, nothing else. The
   * free month's rooms and every date come from the same plan row the public panel
   * reads (get_workspace_plan). A running plan's rooms left depend on banked rooms or
   * the yearly pool, which only get_walkthrough_capacity knows, and this page asks no
   * money function, so it states none rather than a wrong count. It says "Renews"
   * only when the row says auto_renews is true; otherwise "Ends". No amount,
   * allowance for sale, renewal price, card form,
   * bundle, annual offer or referral is read or drawn here; the app is where a plan is bought.
   */
  function planAppRows(dl, status, row) {
    if (!row || !['trial', 'active'].includes(status) || planIsSandbox(row)) return;
    const free = status === 'trial';
    const used = row.accepted_in_free_months;
    const included = row.trial_included_walkthroughs;
    if (free && Number.isInteger(used) && used >= 0 && Number.isInteger(included) && included >= 0) {
      planHairline(dl, 'Rooms left', Math.max(0, included - used) + ' of ' + included + ' this free month', true);
    }
    const day = planDate(free ? row.trial_ends_at : row.current_period_ends_at);
    if (!day) return;
    const renews = row.auto_renews === true && planInterval(row) !== 'once';
    if (free) planHairline(dl, 'Free until', renews ? day : day + ', then ends', true);
    else planHairline(dl, renews ? 'Renews' : 'Ends', day, true);
  }
  async function renderPlanApp(supabase, ticket, members, live = 0, props = null) {
    const memberships = (failed(members) ? [] : members.value?.data || []).filter(row => row && row.workspace_id);
    const workspaceID = memberships.length ? memberships[0].workspace_id : null;
    let row = null;
    if (workspaceID) {
      const reply = await settled(Promise.resolve().then(() => supabase.rpc('get_workspace_plan', { p_workspace_id: workspaceID })));
      if (ticket !== deskVersion) return;
      row = !failed(reply) ? firstRow(reply.value?.data) : null;
      planEndedKnown(row);
    }
    planPanel.setAttribute('aria-busy', 'false');
    const status = row && typeof row === 'object' && PLAN_STATUSES.includes(row.status) ? row.status : !workspaceID && !failed(members) ? 'pending' : null;
    const dl = document.createElement('dl'); dl.className = 'leaving-list plan-list';
    planHairline(dl, 'State', status ? PLAN_STATE_WORDS[status] : 'Status unavailable', false);
    planAppRows(dl, status, row);
    const body = document.createElement('p'); body.className = 'plan-body';
    body.textContent = status ? 'See your plan in the app.' : 'Your plan’s state could not be checked. Refresh to try again.';
    const parts = [dl, body];
    const ended = status === 'ended' ? planHostingEnded(row, { status }, live) : null;
    if (ended) parts.push(ended);
    const choice = primaryChoice(supabase, memberships, workspaceID, props);
    if (choice) parts.push(choice);
    if (!status) { const actions = document.createElement('p'); actions.className = 'tour-actions-row plan-actions'; actions.append(button('Refresh plan status', () => loadDesk(supabase))); parts.push(actions); }
    planBody.replaceChildren(...parts);
  }
  async function renderPlan(supabase, ticket, props, members, live = 0) {
    // No plan panel on this page: no restart at the top, so a card keeps its own.
    if (!planPanel || !planBody) { planFixKnown(null); return; }
    planCapacityRefresh = null; planRoomsLimit = null; planRoomsWorkspaceID = null;
    planPrimaryButtons.clear(); planPrimarySaid = null; planRestartLink = null; planShownOffice = null;
    if (APP_MODE) { await renderPlanApp(supabase, ticket, members, live, props); return; }
    const memberships = (failed(members) ? [] : members.value?.data || []).filter(row => row && row.workspace_id);
    const workspaceID = memberships.length ? memberships[0].workspace_id : null;
    planShownOffice = workspaceID;
    let row = null;
    let view;
    if (!workspaceID && !failed(members)) {
      // No workspace yet is not a failed lookup. There is nothing to refresh;
      // the free months start when the plan is activated either way.
      const start = planVocabulary({ status: 'pending', trial_months: PLAN_DEFAULT_TRIAL_MONTHS,
        trial_included_walkthroughs: PLAN_DEFAULT_TRIAL_ROOMS });
      view = { ...start, body: start.body + ' Add a space to prepare your account. Saving a space does not activate the plan.' };
    } else {
      const reply = workspaceID
        ? await settled(supabase.rpc('get_workspace_plan', { p_workspace_id: workspaceID }))
        : null;
      if (ticket !== deskVersion) return;
      row = reply && !failed(reply) ? firstRow(reply.value?.data) : null;
      // An App Store row's price is the published offer's; read it before the words are drawn.
      if (planSource(row) === 'apple' && !appStorePrices) {
        await appStorePricesLoad();
        if (ticket !== deskVersion) return;
      }
      view = planVocabulary(row);
      planEndedKnown(row);
    }
    planPanel.setAttribute('aria-busy', 'false');
    // The app leads with the vocabulary title, then the rows, then the sentence.
    // This is where an active account's price is stated.
    const lead = document.createElement('p'); lead.className = 'plan-title'; lead.textContent = view.title;
    const parts = [lead];
    // A Sandbox purchase says so first, in the same "Test ·" words as the two cards below.
    if (row?.apple_environment === 'Sandbox') {
      const sandbox = document.createElement('p'); sandbox.className = 'plan-scope plan-test';
      sandbox.textContent = PLAN_TEST_LINE;
      parts.push(sandbox);
    }
    const choice = primaryChoice(supabase, memberships, workspaceID, props);
    if (choice) parts.push(choice);
    else if (memberships.length > 1) {
      const scope = document.createElement('p'); scope.className = 'plan-scope';
      scope.textContent = 'Showing ' + planWorkspaceName(workspaceID, props) + '. You are an active member of ' +
        memberships.length + ' workspaces; ask Veylet support to see another one here.';
      parts.push(scope);
    }
    const dl = document.createElement('dl'); dl.className = 'leaving-list plan-list';
    planHairline(dl, 'State', PLAN_STATE_WORDS[view.status] || PLAN_DASH, false);
    const source = planSource(row);
    const sandboxPlan = planIsSandbox(row);
    let usageCell = null;
    let usageTerm = null;
    let extraCell = null;
    let extraTerm = null;
    if (view.status === 'unavailable' || !row) {
      planHairline(dl, 'Free rooms', PLAN_DASH, true);
      planHairline(dl, 'Renews', view.status === 'pending' ? 'Not started' : PLAN_DASH, true);
      planHairline(dl, 'Hosting', PLAN_DASH, false);
      planHairline(dl, 'Extra rooms', PLAN_DASH, true);
      planHairline(dl, 'Managed in', PLAN_DASH, false);
    } else {
      // On the plan the month is the unit; before it, the free months' total is.
      if (sandboxPlan) {
        usageCell = planHairline(dl, 'Rooms', 'Test subscription', false);
      } else if (view.status === 'active') {
        usageCell = planHairline(dl, planInterval(row) === 'once' ? 'Paid service period' : 'This month', planCount(row.accepted_this_period) + ' of ' + planCount(row.included_per_month) + ' used', true);
        // An annual pool renames this row in place once the capacity answer says so.
        usageTerm = dl.children[dl.children.length - 1].children[0];
      } else {
        usageCell = planHairline(dl, 'Free rooms',
          planCount(row.accepted_in_free_months) + ' of ' + planCount(row.trial_included_walkthroughs), true);
      }
      usageTerm = dl.children[dl.children.length - 1].children[0];
      const renewsOn = planDate(view.status === 'active' ? row.current_period_ends_at : row.trial_ends_at);
      planHairline(dl, 'Renews', view.status === 'pending' ? 'Not started'
        : view.status === 'ended' ? PLAN_DASH
          : row.auto_renews === false ? 'Does not renew' : row.auto_renews === true ? renewsOn || PLAN_DASH : 'Check billing provider', true);
      planHairline(dl, 'Hosting', view.status === 'ended' ? 'Offline 14 days after the plan ends' : row.hosting_included === true ? 'Included while your plan is active'
        : row.hosting_included === false ? 'Not included' : PLAN_DASH, false);
      // Packs and any settled extras, counted by the acceptance ledger below; the
      // single A$ extra price is retired (offer 2026-09-24.2), so no price is stated.
      extraCell = planHairline(dl, 'Extra rooms', PLAN_DASH, true);
      planHairline(dl, 'Managed in', source ? PLAN_SOURCE_WORDS[source] : PLAN_DASH, false);
    }
    parts.push(dl);
    const body = document.createElement('p'); body.className = 'plan-body'; body.textContent = view.body;
    parts.push(body);
    const ended = planHostingEnded(row, view, live);
    if (ended) parts.push(ended);
    // What is left follows the sentence: one count line, rewritten in place when
    // the acceptance ledger answers, and one short note under it.
    const capacity = document.createElement('div'); capacity.className = 'plan-capacity';
    const capacityNote = document.createElement('p'); capacityNote.className = 'plan-scope';
    let allowance = null;
    let baseNote = '';
    let cadence = '';
    if (row && !sandboxPlan && ['trial', 'active'].includes(view.status)) {
      const free = view.status === 'trial';
      const once = planInterval(row) === 'once';
      const used = free ? row.accepted_in_free_months : row.accepted_this_period;
      const included = free ? row.trial_included_walkthroughs : row.included_per_month;
      if (Number.isInteger(used) && used >= 0 && Number.isInteger(included) && included >= 0) {
        const remaining = Math.max(0, included - used);
        allowance = document.createElement('p'); allowance.className = 'plan-allowance';
        allowance.textContent = remaining > 0
          ? remaining + ' included room' + (remaining === 1 ? '' : 's') + ' remaining ' + (free ? 'in your free month.' : once ? 'in this paid service period.' : 'this month.')
          : 'Your included rooms are used for ' + (free ? 'this free month.' : once ? 'this paid service period.' : 'this month.');
        // Whether unused rooms carry over (monthly) or form a yearly pool (yearly)
        // is said only from the capacity answer below; an annual row claims no monthly reset.
        cadence = free ? '' : once ? ' This single walkthrough does not reset monthly.'
          : planInterval(row) === 'annual' ? '' : ' The allowance resets monthly.';
        // A pack is named here only when it is the next step; otherwise its card follows.
        baseNote = (free ? 'Saving a space or a failed capture uses none.' : cadence.trim()) + (remaining > 0 ? ''
          : ' ' + PACKS_NOT_ON_SALE +
            ' Saving another space does not authorize a charge.' + (free ? ' Your free month’s end date stays the same.' : ''));
        capacity.append(allowance);
      }
    }
    if (workspaceID && row) {
      capacityNote.textContent = 'Checking acceptance capacity and extra rooms…';
      capacity.append(capacityNote);
    }
    if (capacity.children.length) parts.push(capacity);
    const actions = document.createElement('p'); actions.className = 'tour-actions-row plan-actions';
    const manageNote = text => { const note = document.createElement('p'); note.className = 'plan-scope'; note.textContent = text; parts.push(note); };
    if (view.status === 'unavailable') actions.append(button('Refresh plan status', () => loadDesk(supabase)));
    // The one fix once the plan has ended, filled and first: the offer, where the plan restarts.
    if (view.status === 'ended') {
      const restart = document.createElement('a'); restart.className = 'button'; restart.href = '/offer'; restart.textContent = 'Restart your plan';
      actions.append(restart); planRestartLink = restart;
    }
    if (source === 'apple') {
      const manage = document.createElement('a'); manage.className = 'text-link';
      manage.href = 'https://apps.apple.com/account/subscriptions';
      manage.textContent = 'Manage or cancel in the App Store'; actions.append(manage);
      manageNote('Manage in Settings › Subscriptions, or with the link below from the Apple Account that bought the plan; Apple confirms any change first. Packs are unavailable in this app version. In-app purchase arrives in a later app version.');
    } else if (['pending', 'ended'].includes(view.status) && source !== 'studio' && source !== 'web') {
      manageNote('Start in the app through the App Store, where Apple checks introductory-offer eligibility: install the Veylet app and sign in with this email. ' +
        'The App Store confirms the price and billing period before you subscribe, and the first charge is on the day the free month ends.');
    }
    if (view.status !== 'unavailable' && view.status !== 'ended') {
      const offer = document.createElement('a'); offer.className = 'text-link';
      offer.href = '/offer'; offer.textContent = 'See the offer';
      actions.append(offer);
    }
    if (source === 'studio' || source === 'web') {
      const ask = document.createElement('a'); ask.className = 'text-link';
      ask.href = 'mailto:support@veylet.com?subject=Veylet%20plan';
      ask.textContent = ['pending', 'ended'].includes(view.status) ? 'Ask Veylet support about a plan' : 'Request a plan change or cancellation';
      actions.append(ask);
      // A plan paid by card is a website plan, not an invoice. During the free months
      // the card on file is not charged until they end, and cancelling first charges nothing.
      const firstCharge = view.status === 'trial' && row.auto_renews === true ? planDate(row.trial_ends_at) : '';
      manageNote(source === 'web'
        ? (firstCharge ? 'Your card is charged first on ' + firstCharge + ', the day your free month ends. Cancel before then and nothing is charged. ' : '') +
          'Your card plan is managed by Veylet support: email to change or cancel it; nothing changes until Veylet confirms it in writing.'
        : 'Invoiced plans are managed by Veylet support; nothing changes until Veylet confirms it in writing.');
    }
    if (actions.children.length) parts.push(actions);
    planBody.replaceChildren(...parts);
    // The same facts in one line above the walkthroughs: the title, the count in its
    // row, and the price that follows the free months, each exactly as drawn above.
    const planLineDraw = () => {
      const term = (usageCell?.parentNode || usageCell?.parent)?.children?.[0]?.textContent || 'Rooms';
      const usage = usageCell && usageCell.textContent && usageCell.textContent !== PLAN_DASH ? term + ': ' + usageCell.textContent : '';
      const then = view.status === 'trial' && row?.auto_renews === true && planBilling(row) ? 'then ' + planBilling(row) : '';
      planLineSay([memberships.length > 1 ? planWorkspaceName(workspaceID, props) : '', view.title, usage, then].filter(Boolean).join(' · '));
    };
    planLineDraw();
    planFixKnown(view.status === 'ended' ? workspaceID : null);
    // The free-months card, walkthrough packs and the share link read their
    // own answers; none of them ever holds up the plan.
    void renderTrial(supabase, ticket, workspaceID, row);
    void renderPacks(supabase, ticket, workspaceID);
    // Recording who referred this office is for its owner, before the plan is paid for.
    const owner = memberships.length > 0 && memberships[0].role === 'owner';
    void renderReferral(supabase, ticket, workspaceID, owner && ['pending', 'trial'].includes(row?.status));
    if (!workspaceID || !row) return;
    // Read again after a pack is bought, so this panel and the packs card state
    // the same balance from the same ledger.
    const readCapacity = async () => {
      const reply = await settled(supabase.rpc('get_walkthrough_capacity', { p_workspace_id: workspaceID }));
      if (ticket !== deskVersion) return;
      const cap = !failed(reply) ? firstRow(reply.value?.data) : null;
      const roomUnit = planRoomUnit(row, cap);
      const unitWords = words => allowanceWords(row, words, cap);
      const numbers = ['included_limit', 'included_used', 'included_remaining', 'extra_credits_available'];
      const valid = cap && typeof cap === 'object' && numbers.every(key => Number.isInteger(cap[key]) && cap[key] >= 0) &&
        typeof cap.can_accept === 'boolean' && (cap.reason_code === null || typeof cap.reason_code === 'string') &&
        [...PLAN_STATUSES, 'unavailable'].includes(cap.plan_status) && cap.included_remaining === Math.max(0, cap.included_limit - cap.included_used);
      if (!valid) {
        planLineDraw();
        if (extraCell) extraCell.textContent = PLAN_DASH;
        capacityNote.textContent = sandboxPlan ? 'Test · this test subscription’s capacity could not be verified. ' + PLAN_TEST_ALLOWANCE
          : (baseNote ? baseNote + ' ' : '') + 'Live capacity and the extra-room balance could not be verified; the counts above are the last reported. Ask Veylet support before sending work beyond the included allowance.';
        capacity.replaceChildren(...[allowance, capacityNote].filter(Boolean)); return;
      }
      const capacityBody = planVocabulary({ ...row, allowance_unit: roomUnit ? 'room' : 'walkthrough' }).body;
      if (usageTerm && ['trial', 'pending', 'ended'].includes(view.status)) usageTerm.textContent = unitWords('Free rooms');
      if (extraTerm) extraTerm.textContent = unitWords('Extra rooms');
      // The acceptance ledger is authoritative. A plan count alone does not
      // distinguish an included unit from a previously settled extra.
      if (planIsSandbox(row, cap)) {
        if (usageCell) usageCell.textContent = 'Test subscription';
        body.textContent = planVocabulary(row, true).body;
        capacityNote.textContent = 'Test · real walkthroughs need a live plan. This test subscription cannot accept production work or spend extra rooms.';
        capacity.replaceChildren(capacityNote); return;
      }
      // Offer 2026-09-25.1, only where the answer carries it (older servers do not):
      // a monthly plan's banked rollover, and an annual plan's yearly pool.
      const { banked, rollover, maxBanked, pool, poolEnds, bonus } = planAllowance(row, cap);
      planRoomsLimitSet(['trial', 'active'].includes(cap.plan_status) ? cap.included_limit : null, workspaceID);
      // One count per panel, from the capacity answer (the plan row's per-month figure leaves out
      // banked rooms): the cell and the sentence say the same numbers.
      if (usageCell && ['trial', 'active'].includes(cap.plan_status)) usageCell.textContent = cap.included_used + ' of ' + cap.included_limit + ' used';
      if (pool && usageTerm) usageTerm.textContent = 'Plan year';
      if (extraCell) { extraCell.textContent = cap.extra_credits_available + ' available'; extraCell.dataset.extraSaid = 'true'; }
      planLineDraw();
      // The table's row is the count. On the web desk the sentence keeps only what the table
      // cannot say: what happens on the renewal date.
      if (cap.plan_status === 'trial') body.textContent = deskBar && usageCell ? view.body.replace(/^.*?free rooms used\.\s*/, '')
        : view.body.replace(/^.*?free rooms used\./, cap.included_used + ' of ' + cap.included_limit + ' included free rooms used.');
      if (pool) body.textContent = view.body.replace(/^.*? rooms this month\./, cap.included_used + ' of ' + cap.included_limit + ' rooms used this plan year.');
      else if (cap.plan_status === 'active' && planInterval(row) === 'monthly') {
        const perMonth = Number.isInteger(row.included_per_month) ? row.included_per_month : cap.included_limit - (banked || 0);
        body.textContent = view.body.replace(/^.*? rooms this month\./, cap.included_used + ' of ' + cap.included_limit + ' rooms used this month'
          + (banked > 0 ? ' (' + perMonth + ' a month + ' + banked + ' banked)' : '') + '.');
      }
      // Bonus rooms (referral) are extra rooms too; the line says how many.
      const extras = cap.extra_credits_available + ' extra room' + (cap.extra_credits_available === 1 ? '' : 's') + ' available' +
        (bonus ? ', including ' + bonus + ' bonus' : '') + '.';
      const balance = allowance || document.createElement('p'); balance.className = 'plan-allowance';
      balance.textContent = pool ? cap.included_remaining + ' of ' + cap.included_limit + ' rooms left this plan year · ' + extras
        : cap.included_remaining + ' included room' + (cap.included_remaining === 1 ? '' : 's') + ' remaining · ' + extras;
      const counting = pool ? ' Your ' + cap.included_limit + ' rooms are a yearly pool to use any time, with no monthly limit' +
          (poolEnds ? '; it resets on ' + poolEnds : '') + '. Unused ones do not carry into the next plan year.'
        : banked !== null && (banked > 0 || rollover)
          ? (banked > 0 ? ' This month’s ' + cap.included_limit + ' include ' + banked + ' banked from earlier months.' : '') +
            (rollover ? ' Unused monthly rooms carry over' + (maxBanked !== null ? ', up to ' + maxBanked + ' banked.' : '.') : '')
          : cadence;
      const resolve = document.createElement('a'); resolve.className = 'text-link';
      resolve.href = 'mailto:support@veylet.com?subject=Veylet%20room%20capacity';
      resolve.textContent = 'Resolve room capacity with Veylet support';
      if (cap.can_accept) {
        // Release with the authoritative one-capture counting migration; old usage is immutable.
        // The packs card follows, so an open allowance needs no link of its own.
        capacityNote.textContent = (cap.included_remaining === 0 ? 'The next new tour uses your extra rooms, the ones that expire first. ' : '') +
          'A tour uses the rooms counted in it when it passes the check and you approve it. Halls, stairs and connecting spaces are free with up to 2 standing spots. Only a correction or reprocessing of the same walkthrough, or a permitted whole recapture containing every original room, keeps the same link and uses no rooms. Saving a space or a failed capture also uses none. A partial named-room recapture is not a waiver. Previously accepted usage stays unchanged.' + counting;
        if (deskBar) {
          // The counts are the table's rows; the remaining line is kept only for what they do not
          // say (bonus, banked or yearly-pool rooms). The counting rule waits, word for word, behind a disclosure.
          const lead = cap.included_remaining === 0 ? 'The next new tour uses your extra rooms, the ones that expire first.' : '';
          const rule = document.createElement('p'); rule.className = 'plan-scope'; rule.textContent = capacityNote.textContent.slice(lead ? lead.length + 1 : 0);
          const how = document.createElement('details'); how.className = 'account-details plan-counting';
          const summary = document.createElement('summary'); summary.textContent = 'How rooms are counted';
          // The counting rules are stated once, on the offer page; the desk links to them.
          const rules = document.createElement('a'); rules.className = 'text-link'; rules.href = '/offer#counts-title'; rules.textContent = 'The counting rules';
          how.append(summary, rule, ...(APP_MODE ? [] : [rules]));
          capacityNote.textContent = lead;
          const repeats = Boolean(usageCell && extraCell) && !bonus && !pool && !(banked > 0);
          capacity.replaceChildren(...(repeats ? [] : [balance]), ...(lead ? [capacityNote] : []), how);
          return;
        }
        capacity.replaceChildren(balance, capacityNote);
        return;
      }
      capacityNote.textContent = cap.reason_code === 'allowance_exhausted'
        ? 'Your included rooms are used and no extra rooms are available, so another tour can be accepted once a pack adds more rooms. Nothing is charged automatically and no debt is created.' + (cap.plan_status === 'trial' ? ' Your free-months end date stays the same.' : '')
        : 'New walkthrough acceptance is paused until your plan and paid service dates are confirmed. Contact Veylet support; existing reviewed work is unchanged. A pack or extra rooms do not activate an expired or unverified plan.';
      capacity.replaceChildren(balance, capacityNote, resolve);
    };
    planCapacityRefresh = readCapacity;
    await readCapacity();
  }

  /* ---- Free months: why they can't start here ------------------------------
   * New free months start in the Veylet app through Apple's introductory
   * offer; the plan panel says so. Website card sign-up, and finishing an
   * unfinished one, were removed by owner decision on 29 September 2026 (the
   * backend refuses them). On a plan that has not started and is not Apple's, this
   * card reads get_trial_offer only to say why the free months can't start for this
   * workspace (not the owner, already used) and, when an older server still reports
   * an unfinished card sign-up, to point to support. It never reads the card lane,
   * and never shows a price, a plan choice, a card field or a start action.
   */
  const trialEl = document.getElementById('account-trial');
  // The codes get_trial_offer can give. `waitlist` (web_trial_state, offer 2026-09-29.2) is an
  // account Veylet has not admitted yet. A code this page does not know yet is not an outage:
  // it reads as "can't start yet", never as a hint to start in the app.
  const TRIAL_MISSING = ['not_owner', 'trial_used', 'already_started', 'waitlist'];
  // The app's own sentence for a waitlisted account, word for word.
  const TRIAL_WAITLIST = 'You’re on the waitlist. You can capture and send now; your free month can start when Veylet admits your account.';
  let trial = null;
  let trialVersion = 0;

  function trialValid(offer) {
    return Boolean(offer) && typeof offer === 'object' && typeof offer.eligible === 'boolean' && Array.isArray(offer.missing)
      && offer.missing.every(code => typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code))
      && (offer.eligible ? !offer.missing.length : offer.missing.length > 0);
  }
  function trialKind(offer) {
    if (!trialValid(offer)) return 'error';
    // Started meanwhile (another tab, or the app): the plan above says so.
    if (offer.missing.includes('already_started')) return 'hidden';
    if (offer.missing.includes('not_owner')) return 'not-owner';
    if (offer.missing.includes('trial_used')) return 'used';
    if (offer.missing.includes('waitlist')) return 'waitlist';
    if (offer.missing.some(code => !TRIAL_MISSING.includes(code))) return 'unknown';
    // An unfinished website card sign-up an older server still reports: retired, never finished here.
    if (offer.checkout_pending !== null && offer.checkout_pending !== undefined) return 'card-retired';
    return 'hidden';
  }
  function trialHead(refs) {
    const head = annualNode('div', 'annual-head');
    const title = annualNode('h3', 'annual-title', 'Start your free month');
    title.id = 'account-trial-title'; title.tabIndex = -1;
    if (refs) refs.title = title;
    head.append(title);
    return head;
  }
  function trialParts(state, refs) {
    const { kind } = state;
    if (kind === 'hidden') return null;
    const parts = [trialHead(refs)];
    const say = (className, text) => { const node = annualNode('p', className, text); parts.push(node); return node; };
    if (state.notice) say('annual-notice', state.notice);
    if (kind === 'error') {
      say('annual-lead', 'Couldn’t check how to start your free month here.');
      say('annual-note', 'Nothing has changed. You can also start it in the app through the App Store.');
      const retry = button('Try again', () => { void renderTrial(state.supabase, deskVersion, state.workspaceID, state.planRow, { focus: 'title' }); });
      refs.retry = retry; parts.push(annualRow(retry));
      return parts;
    }
    if (kind === 'not-owner') { say('annual-lead', 'Only the workspace owner can start the free month.'); return parts; }
    if (kind === 'waitlist') { say('annual-lead', TRIAL_WAITLIST); return parts; }
    if (kind === 'unknown') {
      say('annual-lead', 'Your free month can’t start for this account yet.');
      const ask = annualNode('a', 'text-link', 'Ask Veylet support why'); ask.href = 'mailto:support@veylet.com?subject=Veylet%20free%20month';
      refs.primary = ask; parts.push(annualRow(ask));
      return parts;
    }
    if (kind === 'used') {
      say('annual-lead', 'This agency or workspace has already had its free month.');
      say('annual-note', 'A second free trial is not available. Veylet support can start the plan with you.');
      const ask = annualNode('a', 'text-link', 'Ask Veylet support about the plan'); ask.href = 'mailto:support@veylet.com?subject=Veylet%20plan';
      refs.primary = ask; parts.push(annualRow(ask));
      return parts;
    }
    // card-retired: one neutral line and the way to support; nothing to finish or pay.
    say('annual-lead', 'An unfinished card sign-up on this website can’t be finished here. The free month starts in the app through the App Store.');
    const ask = annualNode('a', 'text-link', 'Ask Veylet support about this sign-up'); ask.href = 'mailto:support@veylet.com?subject=Veylet%20card%20sign-up';
    refs.primary = ask; parts.push(annualRow(ask));
    return parts;
  }
  function trialDraw(focus) {
    const state = trial;
    if (!state || !trialEl) return;
    const refs = {};
    const parts = trialParts(state, refs);
    if (!parts) { trialEl.hidden = true; trialEl.replaceChildren(); return; }
    state.refs = refs;
    trialEl.hidden = false;
    trialEl.replaceChildren(...parts);
    if (focus && refs[focus]) refs[focus].focus();
  }
  function trialHide() {
    trialVersion += 1; trial = null;
    if (!trialEl) return;
    trialEl.hidden = true; trialEl.setAttribute('aria-busy', 'false'); trialEl.replaceChildren();
  }
  async function renderTrial(supabase, ticket, workspaceID, planRow, options = {}) {
    if (!trialEl) return;
    // Only a plan that has not started, and is not Apple's, is asked about; the card
    // stays hidden while it asks, since most answers show nothing.
    trialHide();
    if (!workspaceID || !planRow || planRow.status !== 'pending' || planSource(planRow) === 'apple') return;
    const version = ++trialVersion;
    const reply = await settled(Promise.resolve().then(() => supabase.rpc('get_trial_offer', { p_workspace_id: workspaceID })));
    if (ticket !== deskVersion || version !== trialVersion) return;
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to check your free month.'); return; }
    // Before the backend has the function there is nothing to say here; that is not an outage.
    if (missingFunction(reply)) return;
    const offer = failed(reply) ? null : firstRow(reply.value?.data);
    trial = { supabase, workspaceID, planRow, kind: trialKind(offer), notice: options.notice || null };
    trialDraw(options.focus);
  }

  /* ---- Shared card helpers ------------------------------------------------
   * Dates, nodes, the Square card lane and its SDK loader, used by the
   * walkthrough-pack and Super fast cards. (The names keep their historical
   * "annual" prefix.) The website annual card, website card sign-up and their
   * server reads were removed by owner decision on 29 September 2026: plans are
   * sold only through the App Store, so this page never reads, shows or starts a
   * website plan, whatever an older server still answers.
   */
  // Card entry is Square's own Web Payments iframe. Its script comes only from
  // Square's CDN, loads only when a card form opens, and only once.
  const ANNUAL_SDK_URLS = ['https://sandbox.web.squarecdn.com/v1/square.js', 'https://web.squarecdn.com/v1/square.js'];
  const ANNUAL_SDK_FAILED = 'Card form couldn’t load. Try again.';
  let annualSdkLoad = null;

  function annualNode(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  /** A calendar day as the server sends it (Brisbane), written without a timezone shift. */
  function annualDay(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    const when = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (Number.isNaN(when.getTime()) || when.getUTCDate() !== Number(match[3])) return '';
    return when.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  function annualToday() {
    const parts = {};
    try {
      for (const part of new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date())) parts[part.type] = part.value;
    } catch { return new Date().toISOString().slice(0, 10); }
    return parts.year + '-' + parts.month + '-' + parts.day;
  }
  // The lane's public Web Payments identifiers, accepted only in Square's own shapes.
  function annualCardForm(lane) {
    const form = lane?.card_form;
    return form && typeof form === 'object' && ANNUAL_SDK_URLS.includes(form.sdk_url)
      && /^(?:sandbox-sq0idb|sq0idp)-[A-Za-z0-9_-]{8,128}$/.test(String(form.application_id || ''))
      && /^[A-Za-z0-9_-]{1,64}$/.test(String(form.location_id || '')) ? form : null;
  }
  function annualSdk(url) {
    if (window.Square && typeof window.Square.payments === 'function') return Promise.resolve(window.Square);
    if (annualSdkLoad) return annualSdkLoad;
    const script = document.createElement('script');
    annualSdkLoad = new Promise((resolve, reject) => {
      script.onload = () => (window.Square && typeof window.Square.payments === 'function' ? resolve(window.Square) : reject(new Error('Square did not start')));
      script.onerror = () => reject(new Error('Square did not load'));
    });
    // A failed load is forgotten, so Try again loads it afresh.
    annualSdkLoad.catch(() => { annualSdkLoad = null; script.remove?.(); });
    script.src = url; script.async = true;
    (document.head || document.body).append(script);
    return annualSdkLoad;
  }
  // Square's field in the desk's own edge and ink; everything else is Square's.
  const SQUARE_CARD_STYLE = { '.input-container': { borderColor: '#7a877c', borderRadius: '2px' }, '.input-container.is-focus': { borderColor: '#10231d' },
    input: { color: '#10231d', fontSize: '16px' } };
  /** veylet-hooks, configured beside the Supabase endpoint. No cookies are sent. */
  function annualHooks(path, init) {
    const base = String(window.VEYLET_HOOKS?.url || '').replace(/\/+$/, '');
    if (!/^https:\/\/[^/]+$/.test(base) || typeof window.fetch !== 'function') return Promise.reject(new Error('The payment service is not configured.'));
    return Promise.resolve()
      .then(() => window.fetch(base + path, { credentials: 'omit', cache: 'no-store', ...init }))
      .then(response => response.json().catch(() => null).then(body => ({ status: response.status, ok: response.ok, body })));
  }
  // The card lane, read once per desk load for the Super fast card; an
  // unreadable lane is not kept, and a card form with no usable identifiers asks afresh.
  let laneCache = null;
  function squareLane(fresh) {
    if (!fresh && laneCache && laneCache.ticket === deskVersion) return laneCache.read;
    const read = settled(annualHooks('/square/lane', { method: 'GET' })).then(reply => {
      const body = !reply.timedOut && !reply.error && reply.value?.ok ? reply.value.body : null;
      return body && typeof body.open === 'boolean' && typeof body.sandbox === 'boolean'
        ? { open: body.open, sandbox: body.sandbox, card_form: body.card_form || null } : null;
    });
    const entry = { ticket: deskVersion, read };
    laneCache = entry;
    read.then(lane => { if (!lane && laneCache === entry) laneCache = null; });
    return read;
  }
  async function annualToken(supabase) {
    const reply = await settled(Promise.resolve().then(() => supabase.auth.getSession()));
    return failed(reply) ? null : reply.value?.data?.session?.access_token || null;
  }
  // A version 4 UUID naming one purchase intent; it is an idempotency key, not a secret.
  function paymentAttemptID() {
    const cryptoAPI = window.crypto || globalThis.crypto;
    if (cryptoAPI && typeof cryptoAPI.randomUUID === 'function') return cryptoAPI.randomUUID();
    const bytes = new Uint8Array(16);
    if (cryptoAPI && typeof cryptoAPI.getRandomValues === 'function') cryptoAPI.getRandomValues(bytes);
    else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }
  function annualRow(...controls) {
    const row = annualNode('p', 'annual-actions'); row.append(...controls); return row;
  }
  // A warning or a failed action: an icon and words, never colour alone.
  function annualAlert(text, className = 'annual-alert', refs) {
    const box = annualNode('div', className);
    const icon = annualNode('span', 'annual-alert-icon', '!'); icon.setAttribute('aria-hidden', 'true');
    const words = annualNode('p', 'annual-alert-text', text);
    if (refs) refs.problemText = words;
    box.append(icon, words);
    return box;
  }
  function annualChoice(state, refs, legend, name, options, current, choose, sync) {
    const set = annualNode('fieldset', 'annual-choice');
    set.append(annualNode('legend', '', legend));
    for (const [value, body] of options) {
      const label = annualNode('label', 'annual-option');
      const input = annualNode('input'); input.type = 'radio'; input.name = name; input.value = value; input.checked = value === current;
      input.addEventListener('change', () => { if (!input.checked) return; choose(value); state.problem = null; sync(state, refs); });
      label.append(input, body); set.append(label);
    }
    return set;
  }

  /* ---- Top-up packs --------------------------------------------------------
   * More accepted walkthroughs for a busy month (offer 2026-09-24.2; docs/design/
   * one-plan-and-packs-20260924.md). The website sells no packs (owner decision,
   * 19 November 2026): this card says so in one line and keeps the balance of
   * rooms already bought or granted, which is the server's answer
   * (get_pack_offer). Rooms credited earlier still count.
   */
  const packsEl = document.getElementById('account-packs');
  const PACK_CODES = ['pack3', 'pack10'];
  // offer.json packs[].rooms. The codes keep their names; the server's `walkthroughs` carries the
  // same room count, with `rooms` beside it (offer 2026-11-11.1).
  const PACK_ROOMS = { pack3: 30, pack10: 100 };
  const PACK_MISSING = ['not_owner', 'not_activated'];
  // offer.json packRules.sold. While it is false, the packs card and the plan panel say so in one
  // line and offer no way to buy, by card or invoice, whatever an older server answers.
  const PACKS_NOT_ON_SALE = 'Top-up packs aren’t on sale yet.';
  let packs = null;
  let packsVersion = 0;

  function packValid(pack) {
    return Boolean(pack) && typeof pack === 'object' && PACK_CODES.includes(pack.code)
      && Number.isInteger(pack.walkthroughs) && pack.walkthroughs > 0 && Number.isInteger(pack.price_cents) && pack.price_cents > 0
      // The count is in the code, so the two must agree before either is shown.
      && pack.walkthroughs === PACK_ROOMS[pack.code] && (pack.rooms === undefined || pack.rooms === pack.walkthroughs);
  }
  function packsValid(offer) {
    if (!offer || typeof offer !== 'object' || typeof offer.available !== 'boolean' || !Array.isArray(offer.missing)
      || !Array.isArray(offer.packs) || !Number.isInteger(offer.credits_available) || offer.credits_available < 0) return false;
    if (offer.missing.some(code => !PACK_MISSING.includes(code))) return false;
    if (offer.next_expiry !== null && offer.next_expiry !== undefined && !annualDay(offer.next_expiry)) return false;
    if (!offer.packs.every(packValid) || new Set(offer.packs.map(pack => pack.code)).size !== offer.packs.length) return false;
    // Open, it names its packs and misses nothing; closed, it says why.
    return offer.available ? !offer.missing.length && offer.packs.length > 0 : offer.missing.length > 0;
  }
  function packsKind(offer) {
    if (!packsValid(offer)) return 'error';
    // The balance is shown only for a workspace that could hold packs at all.
    return offer.available ? 'open' : 'locked';
  }
  // On the web desk the plan table's "Extra rooms" row already says there are none.
  // (Marked here; the stylesheet hides it while that row is on the page.)
  function packBalanceSync(node, offer) { if (node?.dataset) node.dataset.none = offer?.credits_available ? 'false' : 'true'; }
  function packBalance(offer) {
    const count = offer.credits_available;
    if (!count) return 'No extra rooms available.';
    const next = annualDay(offer.next_expiry);
    return (count === 1 ? '1 extra room' : count + ' extra rooms') + ' available' + (next ? '; the next expiry is ' + next + '.' : '.');
  }
  function packsHead(refs) {
    const head = annualNode('div', 'annual-head');
    const title = annualNode(deskBar ? 'h2' : 'h3', 'annual-title', 'Top-up packs');
    title.id = 'account-packs-title'; title.tabIndex = -1;
    if (refs) refs.title = title;
    head.append(title);
    return head;
  }
  function packsParts(state, refs) {
    const { kind, offer } = state;
    const parts = [packsHead(refs)];
    const say = (className, text) => { const node = annualNode('p', className, text); parts.push(node); return node; };
    if (kind === 'error') {
      say('annual-lead', 'Couldn’t check packs.');
      say('annual-note', 'Nothing has changed, and your plan above is not affected.');
      const retry = button('Try again', () => { void renderPacks(state.supabase, deskVersion, state.workspaceID, { focus: 'title' }); });
      refs.retry = retry; parts.push(annualRow(retry));
      return parts;
    }
    say('annual-lead', PACKS_NOT_ON_SALE);
    // Rooms already credited (an earlier pack or a referral bonus) still count, so the balance stays.
    if (kind === 'open') { refs.balance = say('packs-balance', packBalance(offer)); packBalanceSync(refs.balance, offer); }
    return parts;
  }
  function packsDraw(focus) {
    const state = packs;
    if (!state || !packsEl) return;
    const refs = {};
    const parts = packsParts(state, refs);
    state.refs = refs;
    packsEl.hidden = false;
    packsEl.replaceChildren(...parts);
    if (focus && refs[focus]) refs[focus].focus();
  }
  function packsHide() {
    packsVersion += 1; packs = null;
    if (!packsEl) return;
    packsEl.hidden = true; packsEl.setAttribute('aria-busy', 'false'); packsEl.replaceChildren();
  }
  // Waiting keeps the card's own shape: the heading, the lead and the balance line.
  function packsSkeleton() {
    if (!packsEl) return;
    packsVersion += 1; packs = null;
    packsEl.hidden = false; packsEl.setAttribute('aria-busy', 'true');
    packsEl.replaceChildren(packsHead(), annualNode('p', 'annual-lead', 'Checking packs and how many extra rooms you have…'),
      skeletonLine('p', 'packs-balance', 32));
  }
  async function renderPacks(supabase, ticket, workspaceID, options = {}) {
    if (!packsEl) return;
    if (!workspaceID) { packsHide(); return; }
    if (options.quiet && packs) packsEl.setAttribute('aria-busy', 'true');
    else packsSkeleton();
    const version = ++packsVersion;
    const reply = await settled(Promise.resolve().then(() => supabase.rpc('get_pack_offer', { p_workspace_id: workspaceID })));
    if (ticket !== deskVersion || version !== packsVersion) return;
    packsEl.setAttribute('aria-busy', 'false');
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to check packs.'); return; }
    // Before the backend has the function there are no packs to show; that is not an outage.
    if (missingFunction(reply)) { packsHide(); return; }
    const offer = failed(reply) ? null : firstRow(reply.value?.data);
    packs = { supabase, workspaceID, offer, kind: packsKind(offer) };
    packsDraw(options.focus);
  }

  /* ---- Super fast render (code: express) ----------------------------------
   * Offer 2026-09-25.2, owner decision 25 September: a capture that has been sent
   * (queued or processing) can go first in the queue on the fastest GPU available,
   * ready in about 30 minutes any day, any time, for
   * A$29 by card on this website or with a render from the early-annual bonus. If it
   * is late the A$29 is refunded automatically, or the bonus render is returned.
   * There is no daily cap and no business hours. Which captures are open, when a
   * super fast one would be ready, the price and the credits are the server's answer
   * (get_express_offer, one per workspace); a card pays through POST
   * /square/express/checkout with Square's single-use token, and a credit through
   * use_express_credit. The offer sits on the space it belongs to, never in the
   * app. An ordered render says it is automatic and when it is due. An older answer
   * may still carry daily_cap and full_today: a full answer offers nothing to press,
   * and the words never state a cap.
   */
  const expressStatusEl = document.getElementById('account-express-status');
  const EXPRESS_OFFERED = ['queued', 'processing'];
  const EXPRESS_LISTED = ['queued', 'processing', 'awaiting_review'];
  const EXPRESS_STATES = ['open', 'met', 'missed'];
  const EXPRESS_REFUNDS = ['pending', 'refunded', 'returned'];
  const EXPRESS_CARD_FIELD = 'account-express-card-field';
  const EXPRESS_TEST_LINE = 'Test · Square Sandbox: a test payment, not a live charge.';
  // Each of these is refused before Square takes a payment or a credit is used.
  const EXPRESS_REFUSALS = {
    full_today: 'Super fast isn’t available right now, so nothing was charged. Your capture keeps its place in the queue.',
    express_full_today: 'Super fast isn’t available right now, so nothing was charged. Your capture keeps its place in the queue.',
    // Availability gate: sold only while the GPU-start probe on the fastest GPU available is green (20260926140000, reason 'capacity').
    capacity: 'Super fast isn’t available right now, so nothing was charged. Your capture keeps its place in the queue.',
    express_capacity: 'Super fast isn’t available right now, so nothing was charged. Your capture keeps its place in the queue.',
    already_express: 'This capture is already super fast, so nothing more was charged.',
    payment_declined: 'Your card was declined, so nothing was charged. Check the details or use another card, then try again.',
    not_eligible: 'This capture can’t be made super fast now, so nothing was charged.',
    no_credit: 'No super fast render is left from your bonus, so nothing was used.',
    lane_closed: 'Card payment for super fast renders is closed right now, so nothing was charged.',
    invalid_request: 'The order wasn’t accepted, so nothing was charged. Try again.',
  };
  const EXPRESS_UNCONFIRMED = 'We couldn’t confirm the super fast order. If your card was charged, this capture shows as super fast once the payment clears. Check this space again in a minute before you try again: a retry never charges twice.';
  // Per property: the element in its space that the offer is drawn into.
  const expressSlots = new Map();
  let express = null;
  let expressVersion = 0;

  /** A moment the server sent, as Brisbane reads it: "11:40 am today" or "9:30 am Mon 28 Sept". */
  function expressMoment(value) {
    const when = new Date(value || '');
    if (!value || Number.isNaN(when.getTime())) return '';
    let day, today, time, date;
    try {
      const dayOf = moment => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit' }).format(moment);
      day = dayOf(when); today = dayOf(new Date());
      time = when.toLocaleTimeString('en-AU', { timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit' });
      date = when.toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short' });
    } catch { return ''; }
    return day === today ? time + ' today' : time + ' ' + date;
  }
  function expressOrderValid(order) {
    return Boolean(order) && typeof order === 'object' && EXPRESS_STATES.includes(order.state) && ['card', 'credit'].includes(order.paid_with)
      && Boolean(expressMoment(order.due_at)) && (order.paid_with === 'credit' || (Number.isInteger(order.amount_cents) && order.amount_cents > 0))
      && (order.refund === null || order.refund === undefined || EXPRESS_REFUNDS.includes(order.refund))
      && (order.state !== 'met' || Boolean(expressMoment(order.completed_at)));
  }
  // Availability gate (20260926140000): while the GPU-start probe on the fastest GPU available is not green the answer says
  // available false, reason 'capacity', can_order false and no ready_by; nothing is offered to press.
  function expressUnavailable(offer) { return offer.full_today === true || offer.available === false; }
  function expressCaptureValid(capture, unavailable = false) {
    if (!capture || typeof capture !== 'object' || typeof capture.job_id !== 'string' || !capture.job_id
      || typeof capture.property_id !== 'string' || !EXPRESS_LISTED.includes(capture.status)) return false;
    const order = capture.express;
    if (order === null || order === undefined) return EXPRESS_OFFERED.includes(capture.status) && (unavailable || Boolean(expressMoment(capture.ready_by)));
    return expressOrderValid(order);
  }
  // An older answer still counts against a daily cap; the current one has none.
  function expressCapped(offer) { return Number.isInteger(offer.daily_cap) && offer.daily_cap > 0; }
  function expressValid(offer) {
    return Boolean(offer) && typeof offer === 'object' && Number.isInteger(offer.price_cents) && offer.price_cents > 0
      // A full answer offers nothing, so "full" must be exactly what the count says; with no cap it is never full.
      && (expressCapped(offer)
        ? Number.isInteger(offer.taken_today) && offer.taken_today >= 0 && typeof offer.full_today === 'boolean' && offer.full_today === (offer.taken_today >= offer.daily_cap)
        : (offer.daily_cap === null || offer.daily_cap === undefined) && offer.full_today !== true)
      && Number.isInteger(offer.credits_available) && offer.credits_available >= 0 && typeof offer.can_order === 'boolean'
      && (offer.available === undefined || offer.available === null || typeof offer.available === 'boolean')
      && Array.isArray(offer.captures) && offer.captures.every(capture => expressCaptureValid(capture, offer.available === false))
      && new Set(offer.captures.map(capture => capture.job_id)).size === offer.captures.length;
  }
  function expressTest() { return express && (express.lane?.sandbox === true || express.sandbox === true) ? 'Test · ' : ''; }
  function expressPromise(offer) {
    return 'First in the queue: ready in about 30 minutes, any day, any time. If it isn’t, the ' +
      planMoney(offer.price_cents) + ' is refunded automatically.';
  }
  function expressCharge(offer, capture) {
    return expressTest() + 'Charged today: ' + planMoney(offer.price_cents) + '. Ready by ' + expressMoment(capture.ready_by) +
      ', or the ' + planMoney(offer.price_cents) + ' is refunded automatically.';
  }
  function expressPrimaryLabel(offer, capture) {
    const open = express.card && express.cardJob === capture.job_id;
    return expressTest() + (express.problems.get(capture.job_id) && open ? 'Try again' : open ? 'Pay ' + planMoney(offer.price_cents) : 'Super fast for ' + planMoney(offer.price_cents));
  }
  function expressCreditLabel(offer) {
    return 'Use a super fast render (' + offer.credits_available + ' left)';
  }
  // What an ordered render says: when it is due and what happens if it is late,
  // or when it was ready, or what came back when it was missed.
  function expressOrderParts(offer, order) {
    const parts = [];
    const head = annualNode('div', 'express-head');
    const refundWords = order.paid_with === 'credit' ? 'your super fast render is returned' : 'the ' + planMoney(order.amount_cents) + ' is refunded automatically';
    if (order.state === 'open') {
      head.append(annualNode('p', 'express-title', 'Super fast · ready by ' + expressMoment(order.due_at)), pill('Automatic', 'busy'));
      parts.push(head, annualNode('p', 'express-note', 'First in the queue; nothing for you to do. If it isn’t ready by then, ' + refundWords + '.'));
    } else if (order.state === 'met') {
      head.append(annualNode('p', 'express-title', 'Super fast · ready ' + expressMoment(order.completed_at)), pill('On time', 'good'));
      parts.push(head, annualNode('p', 'express-note', 'Check it below and approve it when you are ready.'));
    } else {
      const back = order.paid_with === 'credit' ? (order.refund === 'returned' ? 'Your super fast render was returned.' : 'Your super fast render is being returned.')
        : order.refund === 'refunded' ? planMoney(order.amount_cents) + ' refunded.' : 'Your ' + planMoney(order.amount_cents) + ' refund is on its way.';
      head.append(annualNode('p', 'express-title', 'Super fast was late'));
      parts.push(head, annualNode('p', 'express-note', back + ' The walkthrough still comes, as soon as it is ready.'));
    }
    return parts;
  }
  function expressCaptureParts(workspaceID, offer, capture) {
    if (capture.express) return expressOrderParts(offer, capture.express);
    const parts = [];
    const head = annualNode('div', 'express-head');
    const say = (className, text) => { const node = annualNode('p', className, text); parts.push(node); return node; };
    const problemText = express.problems.get(capture.job_id) || '';
    if (expressUnavailable(offer)) {
      head.append(annualNode('p', 'express-title', 'Super fast render'), pill('Not available right now', 'quiet'));
      parts.push(head);
      say('express-note', 'Super fast isn’t available right now. Your capture keeps its place. We’ll email you when it’s ready.');
      // Refused as full after pressing: the reason stays beside it until the next read.
      if (problemText) parts.push(annualAlert(problemText, 'annual-alert annual-problem'));
      return parts;
    }
    head.append(annualNode('p', 'express-title', 'Need it sooner? Super fast render'));
    parts.push(head);
    const price = annualNode('p', 'express-price');
    price.append(annualNode('span', 'express-amount', expressTest() + planMoney(offer.price_cents)),
      annualNode('span', 'express-by', 'ready by ' + expressMoment(capture.ready_by)));
    parts.push(price);
    say('express-note', expressPromise(offer));
    if (!offer.can_order) { say('express-note', 'Only the workspace owner can order it.'); return parts; }
    const open = express.card && express.cardJob === capture.job_id;
    if (open) {
      const charge = say('annual-charge', expressCharge(offer, capture)); charge.id = 'account-express-charge';
      const label = annualNode('p', 'annual-card-label', 'Card details'); label.id = EXPRESS_CARD_FIELD + '-label';
      const field = annualNode('div', 'annual-card-field'); field.id = EXPRESS_CARD_FIELD;
      field.setAttribute('role', 'group'); field.setAttribute('aria-labelledby', label.id); field.tabIndex = -1;
      express.refs.field = field;
      const block = annualNode('div', 'annual-card'); block.append(label, field); parts.push(block);
      const pay = button(expressPrimaryLabel(offer, capture), () => { void expressConfirmCard(workspaceID, capture.job_id, pay); });
      pay.className = 'tour-action tour-action-primary'; pay.setAttribute('aria-describedby', 'account-express-charge');
      express.refs.pay = pay; express.refs.controls.set(capture.job_id, pay);
      parts.push(annualRow(pay, button('Not now', () => expressCloseCard())));
    } else {
      const controls = [];
      if (offer.credits_available > 0) {
        const use = button(expressCreditLabel(offer), () => { void expressUseCredit(workspaceID, capture.job_id, use); });
        controls.push(use); express.refs.controls.set(capture.job_id, use);
      } else if (express.lane?.open) {
        const buy = button(expressPrimaryLabel(offer, capture), () => { void expressOpenCard(workspaceID, capture.job_id, buy); });
        controls.push(buy); express.refs.controls.set(capture.job_id, buy);
      }
      if (controls.length) parts.push(annualRow(...controls));
      else say('express-note express-soon', express.lane ? 'Card payment for super fast renders opens soon.' : 'Card payment couldn’t be reached. Refresh spaces to try again.');
    }
    const problem = annualAlert(problemText, 'annual-alert annual-problem');
    problem.hidden = !problemText; parts.push(problem);
    if (open) say('annual-note', 'Your card goes into Square’s secure form on this page; Veylet never sees it.');
    return parts;
  }
  // Draw every space's express block from the answers held; a space without an
  // open or express capture shows none.
  function expressDraw(focusJob) {
    if (!express) return;
    express.refs = { controls: new Map() };
    let focusNode = null;
    for (const [propertyID, slot] of expressSlots) {
      const parts = [];
      for (const [workspaceID, offer] of express.offers) {
        if (!offer) continue;
        for (const capture of offer.captures.filter(item => item.property_id === propertyID)) {
          const block = annualNode('div', 'express-block'); block.dataset.job = capture.job_id; block.tabIndex = -1;
          if (expressTest() && !capture.express) block.append(annualNode('p', 'plan-scope plan-test', EXPRESS_TEST_LINE));
          block.append(...expressCaptureParts(workspaceID, offer, capture));
          if (capture.job_id === focusJob) focusNode = block;
          parts.push(block);
        }
      }
      slot.hidden = !parts.length;
      slot.replaceChildren(...parts);
    }
    // After an order, a refusal or a closed card, focus stays with that capture.
    if (focusNode) (express.refs.controls.get(focusJob) || focusNode).focus?.();
  }
  function expressDropCard() {
    const card = express?.card;
    if (!card) return;
    express.card = null; express.cardJob = null;
    Promise.resolve().then(() => card.destroy?.()).catch(() => {});
  }
  function expressCloseOther() {
    if (!express || express.busy || !express.card) return;
    const job = express.cardJob;
    expressDropCard(); express.problems.delete(job); expressDraw();
  }
  function expressHide() {
    expressDropCard();
    expressVersion += 1; express = null;
    expressSlots.clear();
    if (expressStatusEl) { expressStatusEl.hidden = true; expressStatusEl.textContent = ''; }
  }
  // One answer per workspace that has a space on this desk. A failed read says so
  // above the list; it never hides an order that was already paid for.
  async function renderExpress(supabase, ticket, workspaceIDs) {
    expressDropCard();
    const version = ++expressVersion;
    if (expressStatusEl) { expressStatusEl.hidden = true; expressStatusEl.textContent = ''; }
    if (!workspaceIDs.length) { express = null; return; }
    const [lane, ...replies] = await Promise.all([squareLane(),
      ...workspaceIDs.map(id => settled(Promise.resolve().then(() => supabase.rpc('get_express_offer', { p_workspace_id: id }))))]);
    if (ticket !== deskVersion || version !== expressVersion) return;
    if (replies.some(sessionGone)) { showSignedOut('Your sign-in has expired. Sign in again to check super fast renders.'); return; }
    const offers = new Map();
    let unreadable = false;
    workspaceIDs.forEach((id, index) => {
      const reply = replies[index];
      // Before the backend has the function there is no express offer; that is not an outage.
      if (missingFunction(reply)) return;
      const offer = failed(reply) ? null : firstRow(reply.value?.data);
      if (expressValid(offer)) offers.set(id, offer); else unreadable = true;
    });
    express = { supabase, lane, offers, card: null, cardJob: null, busy: false, problems: new Map(), attempts: new Map(), sandbox: false, refs: { controls: new Map() } };
    if (unreadable && expressStatusEl) {
      expressStatusEl.textContent = 'Super fast renders couldn’t be checked. Your captures keep their place in the queue; refresh spaces to try again.';
      expressStatusEl.hidden = false;
    }
    expressDraw();
  }
  function expressFind(workspaceID, jobID) {
    const offer = express?.offers.get(workspaceID);
    return offer ? { offer, capture: offer.captures.find(item => item.job_id === jobID) } : {};
  }
  // "Express for A$29": load Square's SDK once, open its card field in this space, and move focus into it.
  async function expressOpenCard(workspaceID, jobID, control) {
    const state = express;
    if (!state || state.busy || state.card) return;
    const { offer, capture } = expressFind(workspaceID, jobID);
    if (!offer || !capture || capture.express || expressUnavailable(offer) || !offer.can_order) return;
    closeCardForms('express');
    state.busy = true; state.problems.delete(jobID);
    control.disabled = true; control.textContent = 'Loading card form…';
    setStatus('Loading Square’s card form…');
    let form = annualCardForm(state.lane);
    if (!form) {
      const lane = await squareLane(true);
      if (express !== state) return;
      if (lane) state.lane = lane;
      form = annualCardForm(lane);
    }
    const made = form ? await settled(annualSdk(form.sdk_url).then(Square => Square.payments(form.application_id, form.location_id).card({ style: SQUARE_CARD_STYLE })))
      : { error: new Error('No card form') };
    if (made.timedOut) annualSdkLoad = null;
    const card = made.timedOut || made.error ? null : made.value;
    if (express !== state) { Promise.resolve().then(() => card?.destroy?.()).catch(() => {}); return; }
    if (!card || typeof card.attach !== 'function' || typeof card.tokenize !== 'function') {
      state.busy = false; state.problems.set(jobID, ANNUAL_SDK_FAILED); expressDraw(jobID); setStatus(ANNUAL_SDK_FAILED); return;
    }
    state.card = card; state.cardJob = jobID;
    expressDraw();
    const attached = await settled(Promise.resolve().then(() => card.attach('#' + EXPRESS_CARD_FIELD)));
    if (express !== state) return;
    state.busy = false;
    if (attached.timedOut || attached.error) {
      expressDropCard(); state.problems.set(jobID, ANNUAL_SDK_FAILED); expressDraw(jobID); setStatus(ANNUAL_SDK_FAILED); return;
    }
    setStatus('Enter your card in Square’s card form, then pay ' + planMoney(offer.price_cents) + ' for a super fast render.');
    if (typeof card.focus === 'function') { try { await card.focus('cardNumber'); return; } catch { /* the field itself, below */ } }
    state.refs?.field?.focus();
  }
  function expressCloseCard() {
    const state = express;
    if (!state || state.busy) return;
    const job = state.cardJob;
    expressDropCard(); state.problems.delete(job);
    expressDraw(job);
    setStatus('Card form closed. Nothing was charged.');
  }
  // An order the server confirmed: the capture's express state, today's count and the
  // credits it answered with. The space says the due time the answer carries.
  function expressOrdered(workspaceID, jobID, done) {
    const { offer, capture } = expressFind(workspaceID, jobID);
    if (!offer || !capture) return;
    capture.express = done.express;
    if (Number.isInteger(done.taken_today) && done.taken_today >= 0) offer.taken_today = done.taken_today;
    offer.full_today = expressCapped(offer) && offer.taken_today >= offer.daily_cap;
    if (Number.isInteger(done.credits_available) && done.credits_available >= 0) offer.credits_available = done.credits_available;
    express.problems.delete(jobID); express.attempts.delete(jobID);
    if (done.sandbox === true) express.sandbox = true;
    expressDraw(jobID);
    const order = done.express;
    setStatus(expressTest() + 'Super fast ordered. Ready by ' + expressMoment(order.due_at) + (order.paid_with === 'credit'
      ? '; one super fast render used.' : '; ' + planMoney(order.amount_cents) + ' charged today, refunded automatically if it is late.'));
  }
  function expressAnswer(reply, jobID) {
    const answer = reply.timedOut || reply.error ? null : reply.value;
    const done = answer?.ok ? answer.body : null;
    return done && typeof done === 'object' && expressOrderValid(done.express) && done.express.state === 'open' && done.job_id === jobID
      ? { done } : { code: answer?.body?.error || (answer?.status === 401 ? 'unauthorized' : null), answered: Boolean(answer?.ok) };
  }
  // "Pay A$29": Square tokenizes the card in its iframe; only that single-use token is sent.
  async function expressConfirmCard(workspaceID, jobID, control) {
    const state = express;
    if (!state || state.busy || !state.card || state.cardJob !== jobID) return;
    const { offer, capture } = expressFind(workspaceID, jobID);
    if (!offer || !capture) return;
    state.busy = true; state.problems.delete(jobID);
    control.disabled = true; control.textContent = 'Paying…';
    setStatus('Paying ' + planMoney(offer.price_cents) + ' for a super fast render…');
    const tokenized = await settled(Promise.resolve().then(() => state.card.tokenize()));
    if (express !== state) return;
    const result = tokenized.timedOut || tokenized.error ? null : tokenized.value;
    const sourceID = result?.status === 'OK' ? result.token : null;
    if (typeof sourceID !== 'string' || !/^[A-Za-z0-9:_-]{8,512}$/.test(sourceID)) {
      state.busy = false;
      state.problems.set(jobID, 'Square couldn’t use those card details. Check them and try again. Nothing was charged.');
      expressDraw(jobID); setStatus(state.problems.get(jobID));
      return;
    }
    const token = await annualToken(state.supabase);
    if (express !== state) return;
    if (!token) { showSignedOut('Your sign-in has expired. Sign in again to order a super fast render. Nothing was charged.'); return; }
    // One order intent keeps one attempt id across every Try again, even with a fresh card token.
    const attemptID = state.attempts.get(jobID) || paymentAttemptID();
    state.attempts.set(jobID, attemptID);
    const reply = await settled(annualHooks('/square/express/checkout', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ workspace_id: workspaceID, job_id: jobID, source_id: sourceID, attempt_id: attemptID }) }), 30000);
    if (express !== state) return;
    state.busy = false;
    const { done, code } = expressAnswer(reply, jobID);
    if (done) { expressDropCard(); expressOrdered(workspaceID, jobID, done); return; }
    if (code === 'unauthorized') { showSignedOut('Your sign-in has expired. Sign in again to order a super fast render. Nothing was charged.'); return; }
    if ((code === 'express_full_today' || code === 'full_today')) { if (expressCapped(offer)) offer.taken_today = Math.max(offer.taken_today, offer.daily_cap); offer.full_today = true; expressDropCard(); }
    if (code === 'capacity' || code === 'express_capacity') { offer.available = false; expressDropCard(); }
    if (EXPRESS_REFUSALS[code]) state.attempts.delete(jobID);
    state.problems.set(jobID, EXPRESS_REFUSALS[code] || EXPRESS_UNCONFIRMED);
    expressDraw(jobID); setStatus(state.problems.get(jobID));
  }
  // "Use an express render": one of the early-annual bonus's express renders, no card.
  async function expressUseCredit(workspaceID, jobID, control) {
    const state = express;
    if (!state || state.busy) return;
    const { offer, capture } = expressFind(workspaceID, jobID);
    if (!offer || !capture || capture.express || expressUnavailable(offer) || offer.credits_available < 1) return;
    closeCardForms('express');
    state.busy = true; state.problems.delete(jobID);
    control.disabled = true; control.textContent = 'Using a super fast render…';
    setStatus('Using a super fast render…');
    const reply = await settled(Promise.resolve().then(() => state.supabase.rpc('use_express_credit', { p_job_id: jobID })));
    if (express !== state) return;
    state.busy = false;
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to order a super fast render. Nothing was used.'); return; }
    const answer = failed(reply) ? null : firstRow(reply.value?.data);
    if (answer && typeof answer === 'object' && expressOrderValid(answer.express) && answer.express.paid_with === 'credit' && answer.express.state === 'open') {
      expressOrdered(workspaceID, jobID, answer);
      return;
    }
    // The database's refusal, by the words it raises; a lost answer is unknown.
    const said = String(reply.value?.error?.message || '');
    const code = /full today/i.test(said) ? 'full_today' : /capacity|isn.t available right now/i.test(said) ? 'capacity' : /no express render left|no express credit/i.test(said) ? 'no_credit'
      : /already express/i.test(said) ? 'already_express' : said ? 'not_eligible' : null;
    if ((code === 'express_full_today' || code === 'full_today')) { if (expressCapped(offer)) offer.taken_today = Math.max(offer.taken_today, offer.daily_cap); offer.full_today = true; }
    if (code === 'capacity') offer.available = false;
    if (code === 'no_credit') offer.credits_available = 0;
    state.problems.set(jobID, code ? EXPRESS_REFUSALS[code].replace('nothing was charged', 'nothing was used') : 'We couldn’t confirm the super fast render. Check this space again in a minute before you try again.');
    expressDraw(jobID); setStatus(state.problems.get(jobID));
  }

  // One card form on the desk at a time: opening one closes the others, quietly.
  function closeCardForms(except) {
    if (except !== 'express') expressCloseOther();
  }

  /* ---- Refer an office -----------------------------------------------------
   * When an office the account refers first pays, both offices get ten bonus
   * walkthrough (offer 2026-09-25.1). The workspace's own code is the server's
   * answer (get_referral_code), and the share link is built from it only when it is
   * the 12-character code the server issues. Before that function exists, when it
   * refuses (a test workspace) or fails, the block says so in words and shows no
   * link. An office that arrived through someone else's link (?ref=, kept for this
   * browser session) records it here before it first pays (claim_workspace_referral).
   * Nothing on this page grants a bonus.
   */
  const referralEl = document.getElementById('account-referral');
  // offer.json referral.referrerRooms and referredRooms.
  const { REFERRAL_ROOMS } = window.VeyletPlanTerms;
  const REFERRAL_RULE = 'When an office you refer becomes a paying account, you each get ' + REFERRAL_ROOMS + ' bonus rooms.';
  const REFERRAL_WAITING = 'Your share link appears here once referral links open.';
  const REFERRAL_EACH = 'you and the office that referred you each get ' + REFERRAL_ROOMS + ' bonus rooms';
  // The server's refusals, by the words it raises. Each is final for this code, so the kept code is let go.
  const REFERRAL_REFUSALS = [
    ['unknown referral link', 'That referral link isn’t recognised, so nothing was recorded. Ask the office that referred you to send its link again.'],
    ['cannot refer itself', 'An office can’t refer itself, so nothing was recorded.'],
    ['cannot refer each other', 'Two offices can’t refer each other, so nothing was recorded.'],
    ['already records who referred it', 'Your office already records the office that referred it, so nothing changed.'],
    ['before the office first pays', 'A referral is recorded before your office first pays, so nothing was recorded here. Ask Veylet support about it.'],
    ['only the owner of the new office', 'Only your office’s owner can record who referred it, so nothing was recorded.'],
    ['test workspaces cannot take part', 'Test workspaces can’t take part in referrals, so nothing was recorded.'],
  ];
  let referralVersion = 0;

  function referralLink(answer) {
    const code = answer && typeof answer === 'object' && typeof answer.code === 'string' ? answer.code : '';
    return REFERRAL_CODE.test(code) ? 'https://veylet.com/account?ref=' + code : null;
  }
  // How many offices this one referred, and the bonus rooms it received: a quiet line, only when there are some.
  function referralTally(answer) {
    const count = (value, one, many) => (Number.isInteger(value) && value > 0 ? value + (value === 1 ? one : many) : '');
    return [count(answer?.referred_offices, ' office referred so far', ' offices referred so far'),
      count(answer?.bonus_walkthroughs, ' bonus room received', ' bonus rooms received')].filter(Boolean).join(' · ');
  }
  function referralHead() {
    const title = annualNode(deskBar ? 'h2' : 'h3', 'annual-title', 'Refer an office');
    title.id = 'account-referral-title';
    const head = annualNode('div', 'annual-head'); head.append(title);
    return head;
  }
  function referralHide() {
    referralVersion += 1;
    if (!referralEl) return;
    referralEl.hidden = true; referralEl.setAttribute('aria-busy', 'false'); referralEl.replaceChildren();
  }
  // Waiting keeps the block's own shape: the rule, then the link field and its button.
  function referralSkeleton() {
    if (!referralEl) return;
    referralVersion += 1;
    referralEl.hidden = false; referralEl.setAttribute('aria-busy', 'true');
    const field = annualNode('div', 'tour-field');
    field.append(skeletonLine('span', 'referral-skeleton-label', 16), skeletonLine('span', 'referral-skeleton-field', 36));
    const action = annualNode('span', 'plan-skeleton annual-skeleton-action'); action.setAttribute('aria-hidden', 'true');
    const row = annualNode('div', 'tour-link-row'); row.append(field, annualRow(action));
    referralEl.replaceChildren(referralHead(), annualNode('p', 'annual-lead', REFERRAL_RULE), row);
  }
  // Arrived through another office's link: its owner records it while the plan is not yet paid for.
  function referralClaim(supabase, ticket, workspaceID) {
    const box = annualNode('div', 'referral-claim');
    const line = annualNode('p', 'annual-note', 'An office referred you to Veylet. Record it before your office first pays, and ' + REFERRAL_EACH + ' when it does.');
    const said = annualNode('p', 'referral-said'); said.setAttribute('role', 'status'); said.tabIndex = -1;
    const done = text => {
      referredForget();
      said.textContent = text; line.hidden = true; record.hidden = true;
      said.focus?.();
    };
    const record = button('Record the office that referred us', async () => {
      const code = referredBy;
      if (record.disabled || !code) return;
      record.disabled = true; said.textContent = 'Recording the office that referred you…';
      const reply = await settled(Promise.resolve().then(() => supabase.rpc('claim_workspace_referral', { p_workspace_id: workspaceID, p_code: code })));
      if (ticket !== deskVersion) return;
      if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to record the office that referred you.'); return; }
      const answer = failed(reply) ? null : firstRow(reply.value?.data);
      if (answer && typeof answer === 'object' && typeof answer.recorded === 'boolean') {
        done((answer.recorded ? 'Recorded.' : 'Already recorded.') + ' When your office first pays, ' + REFERRAL_EACH + '.');
        return;
      }
      const error = reply.value?.error || reply.error || null;
      const words = String(error?.message || '').toLowerCase();
      const refusal = REFERRAL_REFUSALS.find(([phrase]) => words.includes(phrase));
      if (refusal) { done(refusal[1]); return; }
      record.disabled = false;
      said.textContent = missingFunction(error) ? 'Recording a referral isn’t available yet, so nothing was recorded. Try again later.'
        : 'The referral wasn’t confirmed, so nothing changed. Try again.';
    });
    box.append(line, annualRow(record), said);
    return box;
  }
  // `claim` is true when this signed-in person owns a workspace whose plan is not yet paid for.
  async function renderReferral(supabase, ticket, workspaceID, claim = false) {
    if (!referralEl) return;
    if (!workspaceID) { referralHide(); return; }
    referralSkeleton();
    const version = referralVersion;
    const reply = await settled(Promise.resolve().then(() => supabase.rpc('get_referral_code', { p_workspace_id: workspaceID })));
    if (ticket !== deskVersion || version !== referralVersion) return;
    referralEl.setAttribute('aria-busy', 'false');
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to see your share link.'); return; }
    // A missing function (PGRST202), a refusal or failure, or an answer without a proper code: words, no link.
    const answer = failed(reply) ? null : firstRow(reply.value?.data);
    const url = referralLink(answer);
    const parts = [referralHead(), annualNode('p', 'annual-lead', REFERRAL_RULE)];
    if (!url) parts.push(annualNode('p', 'annual-note', REFERRAL_WAITING));
    else {
      // The desk's copy field; the page status announces the result and the line under it repeats it.
      const link = copyField('Your share link', 'input', url);
      const said = annualNode('p', 'referral-said'); said.hidden = true;
      const copy = button('Copy link', async () => {
        const share = window.VeyletSharing;
        if (share?.copy) { const feedback = { textContent: '' }; await share.copy(url, link.field, feedback, 'Share link copied. Send it to the office you are referring.'); setStatus(feedback.textContent); }
        else { link.field.focus(); link.field.select(); setStatus('Select and copy the link above.'); }
        said.textContent = statusEl?.textContent || ''; said.hidden = !said.textContent;
      });
      const row = annualNode('div', 'tour-link-row'); row.append(link.label, annualRow(copy));
      parts.push(row, said);
      const tally = referralTally(answer);
      if (tally) parts.push(annualNode('p', 'annual-note referral-tally', tally + '.'));
    }
    if (claim && referredBy) parts.push(referralClaim(supabase, ticket, workspaceID));
    referralEl.replaceChildren(...parts);
  }

  /* ---- What your clients see ---------------------------------------------
   * The agent's own business contact, shown on every walkthrough they share (design
   * decision D8, property-3d-studio docs/ux/capture-to-client-journey-20260925.md):
   * opt-in, typed here, never taken from sign-in. Migration
   * 20260925130000_agent_public_contact.sql (not yet released) reads it with
   * get_workspace_public_contact (any member: one row, show_on_shared and four fields)
   * and writes it with set_workspace_public_contact (an owner or reviewer; showing
   * needs a name and a phone or email). Before the backend has the function
   * (PGRST202) the section stays away. What was typed survives every error.
   */
  const clientsEl = document.getElementById('account-contact');
  const clientsBody = document.getElementById('account-contact-body');
  const CLIENTS_FIELDS = [
    { key: 'display_name', label: 'Name', type: 'text', autocomplete: 'name', max: 80 },
    { key: 'agency', label: 'Agency', type: 'text', autocomplete: 'organization', max: 80 },
    { key: 'phone', label: 'Phone', type: 'tel', autocomplete: 'tel', max: 32, inputMode: 'tel' },
    { key: 'email', label: 'Email', type: 'email', autocomplete: 'email', max: 254, inputMode: 'email' },
  ];
  const CLIENTS_EMPTY = Object.freeze({ show: false, display_name: '', agency: '', phone: '', email: '' });
  const CLIENTS_SAVED_SHOWN = 'Saved. Clients see this on every live walkthrough.';
  const CLIENTS_SAVED_HIDDEN = 'Saved. Clients won’t see your details.';
  const CLIENTS_ASK = 'Ask the account owner to change this.';
  // The same rules as the table's checks, said beside the field.
  const CLIENTS_WORDS = {
    long: 'Use 80 characters or fewer.',
    name: 'Add the name clients should see.',
    reach: 'Add a phone number or an email address, so clients can reach you.',
    phone: 'Use digits, spaces and + ( ) - only, up to 32 characters.',
    email: 'Check the email address. It should look like name@example.com.',
  };
  // The server's refusals, by the words it raises, to the field they belong to.
  const CLIENTS_REFUSALS = [
    ['display name must be', { display_name: 'long' }], ['agency must be', { agency: 'long' }],
    ['phone must be', { phone: 'phone' }], ['email must look like', { email: 'email' }],
    ['showing the contact needs', null],
  ];
  let clients = null, clientsVersion = 0, clientsKept = null, brandAvailable = true;

  function clientsBrandMore(state) {
    if (!brandAvailable) return null;
    const details = annualNode('details', 'account-details clients-brand-more');
    const summary = annualNode('summary', '', 'Booking link, viewing requests & brand colour');
    const body = annualNode('div', 'clients-brand-body');
    body.hidden = true;
    details.append(summary, body);

    const bState = { loaded: false, loading: false, saving: false, row: null };

    const drawLoading = () => {
      body.replaceChildren(annualNode('p', 'annual-note', 'Loading brand and booking settings…'));
    };

    const drawError = () => {
      const retry = button('Try again', () => { bState.loaded = false; void loadBrand(); });
      body.replaceChildren(annualNode('p', 'annual-note', 'Brand and booking settings couldn’t be loaded. Try again.'), annualRow(retry));
    };

    const drawBrandForm = row => {
      bState.row = row || {};
      const form = annualNode('form', 'veylet-form clients-brand-form');
      form.noValidate = true; form.setAttribute('novalidate', '');

      const allowLabel = annualNode('label', 'clients-brand-show');
      const allowInput = annualNode('input');
      allowInput.type = 'checkbox'; allowInput.name = 'allow_viewing_request';
      allowInput.id = 'account-brand-viewing';
      allowInput.checked = Boolean(bState.row.allow_viewing_request);
      allowInput.disabled = state.readOnly;
      allowLabel.append(allowInput, annualNode('span', '', 'Allow buyers to request a viewing from the walkthrough'));
      form.append(allowLabel);

      const bookingLabel = annualNode('label', 'clients-brand-field');
      const bookingInput = annualNode('input');
      bookingInput.type = 'url'; bookingInput.name = 'booking_url';
      bookingInput.id = 'account-brand-booking';
      bookingInput.maxLength = 240;
      bookingInput.placeholder = 'https://calendly.com/your-name';
      bookingInput.autocomplete = 'off';
      bookingInput.readOnly = state.readOnly;
      bookingInput.value = typeof bState.row.booking_url === 'string' ? bState.row.booking_url : '';
      const bookingErr = annualNode('small', 'field-problem'); bookingErr.hidden = true;
      bookingLabel.append(annualNode('span', 'clients-brand-label', 'Booking link (optional)'), bookingInput, bookingErr);
      form.append(bookingLabel);

      const hexLabel = annualNode('label', 'clients-brand-field');
      const hexInput = annualNode('input');
      hexInput.type = 'text'; hexInput.name = 'agency_brand_hex';
      hexInput.id = 'account-brand-hex';
      hexInput.maxLength = 7;
      hexInput.placeholder = '#10231d';
      hexInput.autocomplete = 'off';
      hexInput.readOnly = state.readOnly;
      hexInput.value = typeof bState.row.agency_brand_hex === 'string' ? bState.row.agency_brand_hex : '';
      const hexErr = annualNode('small', 'field-problem'); hexErr.hidden = true;
      hexLabel.append(annualNode('span', 'clients-brand-label', 'Brand colour hex (optional)'), hexInput, hexErr);
      form.append(hexLabel);

      const avatarLabel = annualNode('label', 'clients-brand-field');
      const avatarInput = annualNode('input');
      avatarInput.type = 'url'; avatarInput.name = 'avatar_url';
      avatarInput.id = 'account-brand-avatar';
      avatarInput.maxLength = 500;
      avatarInput.placeholder = 'https://...';
      avatarInput.autocomplete = 'off';
      avatarInput.readOnly = state.readOnly;
      avatarInput.value = typeof bState.row.avatar_url === 'string' ? bState.row.avatar_url : '';
      const avatarErr = annualNode('small', 'field-problem'); avatarErr.hidden = true;
      avatarLabel.append(annualNode('span', 'clients-brand-label', 'Headshot image URL (optional)'), avatarInput, avatarErr);
      form.append(avatarLabel);

      const logoLabel = annualNode('label', 'clients-brand-field');
      const logoInput = annualNode('input');
      logoInput.type = 'url'; logoInput.name = 'agency_logo_url';
      logoInput.id = 'account-brand-logo';
      logoInput.maxLength = 500;
      logoInput.placeholder = 'https://...';
      logoInput.autocomplete = 'off';
      logoInput.readOnly = state.readOnly;
      logoInput.value = typeof bState.row.agency_logo_url === 'string' ? bState.row.agency_logo_url : '';
      const logoErr = annualNode('small', 'field-problem'); logoErr.hidden = true;
      logoLabel.append(annualNode('span', 'clients-brand-label', 'Agency logo URL (optional)'), logoInput, logoErr);
      form.append(logoLabel);

      const validBrandHttpsUrl = raw => {
        if (!raw) return true;
        if (raw.length > 500 || /\s/.test(raw) || !raw.startsWith('https://')) return false;
        try {
          const parsed = new URL(raw);
          return parsed.protocol === 'https:' && Boolean(parsed.hostname);
        } catch {
          return false;
        }
      };

      const said = annualNode('p', 'clients-brand-said'); said.hidden = true;
      const sayBrand = text => { said.textContent = text; said.hidden = !text; if (text) setStatus(text); };

      if (!state.readOnly) {
        const saveBtn = annualNode('button', 'tour-action', 'Save brand settings');
        saveBtn.type = 'submit';
        saveBtn.dataset.control = 'brand-save';
        form.append(annualRow(saveBtn), said);

        form.addEventListener('submit', async event => {
          event?.preventDefault?.();
          if (state !== clients || bState.saving || state.readOnly) return;
          bookingErr.textContent = ''; bookingErr.hidden = true;
          hexErr.textContent = ''; hexErr.hidden = true;
          avatarErr.textContent = ''; avatarErr.hidden = true;
          logoErr.textContent = ''; logoErr.hidden = true;

          const rawBooking = String(bookingInput.value || '').trim();
          const rawHex = String(hexInput.value || '').trim();
          const rawAvatar = String(avatarInput.value || '').trim();
          const rawLogo = String(logoInput.value || '').trim();
          if (rawBooking && (!/^https:\/\/\S+$/.test(rawBooking) || rawBooking.length < 10 || rawBooking.length > 240)) {
            bookingErr.textContent = 'Use an https:// address between 10 and 240 characters.';
            bookingErr.hidden = false;
            bookingInput.focus?.();
            return;
          }
          if (rawHex && !/^#[0-9a-fA-F]{6}$/.test(rawHex)) {
            hexErr.textContent = 'Use a 6-digit hex colour such as #10231d.';
            hexErr.hidden = false;
            hexInput.focus?.();
            return;
          }
          if (!validBrandHttpsUrl(rawAvatar)) {
            avatarErr.textContent = 'Use an https:// URL up to 500 characters.';
            avatarErr.hidden = false;
            avatarInput.focus?.();
            return;
          }
          if (!validBrandHttpsUrl(rawLogo)) {
            logoErr.textContent = 'Use an https:// URL up to 500 characters.';
            logoErr.hidden = false;
            logoInput.focus?.();
            return;
          }
          const cleanHex = rawHex ? rawHex.toLowerCase() : null;
          bState.saving = true; saveBtn.disabled = true;
          sayBrand('Saving brand settings…');
          const reply = await settled(Promise.resolve().then(() => state.supabase.rpc('set_workspace_handoff_brand', {
            p_workspace_id: state.workspaceID,
            p_booking_url: rawBooking || null,
            p_allow_viewing_request: Boolean(allowInput.checked),
            p_agency_brand_hex: cleanHex,
            p_avatar_url: rawAvatar || null,
            p_agency_logo_url: rawLogo || null,
          })));
          if (state !== clients) return;
          bState.saving = false; saveBtn.disabled = false;
          if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to save brand settings.'); return; }
          if (missingFunction(reply)) { brandAvailable = false; details.hidden = true; return; }
          const error = reply.value?.error || reply.error || null;
          const words = String(error?.message || '').toLowerCase();
          if (words.includes('contact permission required')) {
            state.readOnly = true;
            allowInput.disabled = true; bookingInput.readOnly = true; hexInput.readOnly = true;
            avatarInput.readOnly = true; logoInput.readOnly = true;
            saveBtn.hidden = true;
            sayBrand('Brand settings weren’t saved. ' + CLIENTS_ASK);
            return;
          }
          const saved = !failed(reply) ? firstRow(reply.value?.data) : null;
          if (!saved) {
            sayBrand(networkFailed(reply) || offlineNow() ? 'You’re offline, so brand settings weren’t saved. Try again when you’re back online.'
              : 'Brand settings couldn’t be saved. Try again.');
            return;
          }
          bState.row = saved;
          allowInput.checked = Boolean(saved.allow_viewing_request);
          bookingInput.value = typeof saved.booking_url === 'string' ? saved.booking_url : '';
          hexInput.value = typeof saved.agency_brand_hex === 'string' ? saved.agency_brand_hex : '';
          avatarInput.value = typeof saved.avatar_url === 'string' ? saved.avatar_url : '';
          logoInput.value = typeof saved.agency_logo_url === 'string' ? saved.agency_logo_url : '';
          sayBrand(allowInput.checked && state.saved && !state.saved.show
            ? (state.draft?.show
              ? 'Brand and booking settings saved. Click Save above so buyers see your shared contact card and viewing request button.'
              : 'Brand and booking settings saved. Turn on “Show on shared walkthroughs” above so buyers see it.')
            : 'Brand and booking settings saved.');
        });
      } else {
        form.append(said);
      }
      body.replaceChildren(form);
    };

    const loadBrand = async () => {
      if (bState.loading) return;
      bState.loading = true;
      drawLoading();
      const reply = await settled(Promise.resolve().then(() => state.supabase.rpc('get_workspace_handoff_brand', { p_workspace_id: state.workspaceID })));
      bState.loading = false;
      if (state !== clients || !currentUserId) return;
      if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to see brand settings.'); return; }
      if (missingFunction(reply)) { brandAvailable = false; details.hidden = true; return; }
      if (failed(reply)) { drawError(); return; }
      bState.loaded = true;
      drawBrandForm(firstRow(reply.value?.data) || {});
    };

    details.addEventListener('toggle', () => {
      body.hidden = !details.open;
      if (details.open && !bState.loaded && !bState.loading) void loadBrand();
    });
    return details;
  }

  function clientsRow(row) {
    if (row === null || row === undefined) return { ...CLIENTS_EMPTY };
    if (typeof row !== 'object' || typeof row.show_on_shared !== 'boolean') return null;
    const text = key => (typeof row[key] === 'string' ? row[key] : row[key] === null || row[key] === undefined ? '' : null);
    const values = Object.fromEntries(CLIENTS_FIELDS.map(({ key }) => [key, text(key)]));
    if (Object.values(values).some(value => value === null)) return null;
    return { show: row.show_on_shared, ...values };
  }
  function clientsProblems(draft) {
    const problems = {};
    const value = key => String(draft[key] || '').trim();
    if (value('display_name').length > 80) problems.display_name = CLIENTS_WORDS.long;
    if (value('agency').length > 80) problems.agency = CLIENTS_WORDS.long;
    const phone = value('phone'), email = value('email');
    if (phone && (phone.length > 32 || !/^[0-9 +()-]+$/.test(phone) || !/[0-9]/.test(phone))) problems.phone = CLIENTS_WORDS.phone;
    if (email && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) problems.email = CLIENTS_WORDS.email;
    if (draft.show) {
      if (!value('display_name')) problems.display_name = CLIENTS_WORDS.name;
      if (!phone && !email) problems.phone = CLIENTS_WORDS.reach;
    }
    return problems;
  }
  function clientsHide() {
    clientsVersion += 1; clients = null; clearPrintSheet();
    if (!clientsEl) return;
    clientsEl.hidden = true; clientsEl.setAttribute('aria-busy', 'false');
    clientsBody?.replaceChildren();
  }
  // Waiting keeps the section's own shape: the switch, four fields, the card, Save.
  function clientsSkeleton() {
    if (!clientsEl || !clientsBody) return;
    clientsEl.hidden = false; clientsEl.setAttribute('aria-busy', 'true');
    const parts = [skeletonLine('p', 'annual-lead clients-lead', 70), skeletonLine('p', 'clients-skeleton-switch', 26)];
    for (const field of CLIENTS_FIELDS) {
      const row = annualNode('div', 'tour-field');
      row.append(skeletonLine('span', 'referral-skeleton-label', field.label.length + 2), skeletonLine('span', 'referral-skeleton-field', 30));
      parts.push(row);
    }
    const card = annualNode('div', 'clients-preview clients-preview-loading'); card.append(skeletonLine('p', 'clients-preview-name', 18), skeletonLine('p', 'clients-preview-agency', 24));
    const action = annualNode('span', 'plan-skeleton annual-skeleton-action'); action.setAttribute('aria-hidden', 'true');
    parts.push(card, annualRow(action), annualNode('span', 'render-sr', 'Checking what clients see…'));
    clientsBody.replaceChildren(...parts);
  }
  // A read that failed: words and one way to try again, never an empty form.
  function clientsProblem(supabase, workspaceID, role, offline) {
    clients = null;
    clientsEl.hidden = false; clientsEl.setAttribute('aria-busy', 'false');
    const again = button('Try again', () => { void clientsRender(supabase, deskVersion, workspaceID, role, true); });
    clientsBody.replaceChildren(annualNode('p', 'annual-note', offline ? 'You’re offline. Your contact details load when you’re back online.'
      : 'Your contact details couldn’t be checked. Try again.'), annualRow(again));
  }
  // The buyer's agent card as it will look, drawn from what is typed; nothing in it can be pressed.
  function clientsPreview(state) {
    const card = state.refs.preview;
    if (!card) return;
    const draft = state.draft, value = key => String(draft[key] || '').trim();
    const parts = [annualNode('figcaption', 'clients-preview-label', 'Preview')];
    if (!draft.show) parts.push(annualNode('p', 'clients-preview-off', 'Clients won’t see your details.'));
    else {
      const name = annualNode('p', 'clients-preview-name' + (value('display_name') ? '' : ' clients-preview-empty'), value('display_name') || 'Your name');
      parts.push(name);
      if (value('agency')) parts.push(annualNode('p', 'clients-preview-agency', value('agency')));
      const buttons = annualNode('p', 'clients-preview-actions');
      if (value('phone')) buttons.append(annualNode('span', 'clients-preview-button clients-preview-primary', 'Call'));
      if (value('email')) buttons.append(annualNode('span', 'clients-preview-button', 'Email'));
      if (buttons.children.length) parts.push(buttons);
    }
    card.dataset.shown = draft.show ? 'true' : 'false';
    card.replaceChildren(...parts);
    if (state.refs.pitchLink && window.VeyletSharing?.appraisalPreviewUrl) {
      state.refs.pitchLink.href = window.VeyletSharing.appraisalPreviewUrl(draft);
    }
  }
  // Each field's problem beside it, in words, with aria-invalid and aria-describedby.
  function clientsPaint(state, problems) {
    state.problems = problems;
    for (const { key } of CLIENTS_FIELDS) {
      const input = state.refs.inputs[key], error = state.refs.errors[key];
      if (!input || !error) continue;
      // "Add a phone number or an email address" belongs to both, said once under Phone.
      const shared = key === 'email' && !problems.email && problems.phone === CLIENTS_WORDS.reach;
      const text = problems[key] || '';
      error.textContent = text; error.hidden = !text;
      if (text || shared) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      const described = [state.refs.hints[key]?.id, text ? error.id : shared ? state.refs.errors.phone.id : ''].filter(Boolean).join(' ');
      if (described) input.setAttribute('aria-describedby', described); else input.removeAttribute('aria-describedby');
    }
  }
  function clientsSaid(state, text, announce = false) {
    if (state.refs.said) { state.refs.said.textContent = text; state.refs.said.hidden = !text; }
    if (announce && text) setStatus(text);
  }
  function clientsFirstProblem(state) {
    const key = CLIENTS_FIELDS.map(field => field.key).find(name => state.problems?.[name]);
    if (key) state.refs.inputs[key]?.focus?.();
  }
  function clientsDraw(state, notice = '') {
    clientsEl.hidden = false; clientsEl.setAttribute('aria-busy', 'false');
    const refs = { inputs: {}, errors: {}, hints: {} };
    state.refs = refs;
    const lead = annualNode('p', 'annual-lead clients-lead', 'Your name and how to reach you, on every walkthrough you share. Only what you enter here is shown.');
    const form = annualNode('form', 'veylet-form clients-form'); form.noValidate = true; form.setAttribute('novalidate', '');
    const toggle = annualNode('label', 'clients-show');
    const show = annualNode('input'); show.type = 'checkbox'; show.name = 'show_on_shared'; show.id = 'account-contact-show'; show.checked = state.draft.show;
    show.disabled = state.readOnly;
    toggle.append(show, annualNode('span', 'clients-show-text', 'Show on shared walkthroughs'));
    form.append(toggle);
    for (const field of CLIENTS_FIELDS) {
      const label = annualNode('label', 'clients-field');
      const input = annualNode('input');
      input.id = 'account-contact-' + field.key.replace('_', '-'); input.name = field.key; input.type = field.type;
      input.autocomplete = field.autocomplete; input.setAttribute('autocomplete', field.autocomplete); input.maxLength = field.max;
      if (field.inputMode) input.inputMode = field.inputMode;
      if (field.type === 'email') { input.autocapitalize = 'off'; input.spellcheck = false; }
      input.value = state.draft[field.key] || ''; input.readOnly = state.readOnly;
      const error = annualNode('small', 'field-problem'); error.id = input.id + '-error'; error.hidden = true;
      label.append(annualNode('span', 'clients-field-label', field.label), input, error);
      refs.inputs[field.key] = input; refs.errors[field.key] = error;
      form.append(label);
    }
    const preview = annualNode('figure', 'clients-preview'); preview.setAttribute('aria-label', 'Preview of the card clients see');
    refs.preview = preview;
    form.append(preview);
    if (!APP_MODE && window.VeyletSharing?.appraisalPreviewUrl) {
      const pitchRow = annualNode('p', 'annual-note clients-pitch-row');
      const pitchLink = annualNode('a', 'text-link', 'Open sample walkthrough with your card');
      pitchLink.href = window.VeyletSharing.appraisalPreviewUrl(state.draft);
      pitchLink.target = '_blank';
      pitchLink.rel = 'noopener noreferrer';
      pitchLink.dataset.control = 'appraisal-preview';
      refs.pitchLink = pitchLink;
      pitchRow.append(pitchLink);
      form.append(pitchRow);
    }
    const said = annualNode('p', 'clients-said'); said.hidden = true; refs.said = said;
    const parts = [lead, form];
    if (state.readOnly) {
      form.append(said);
      parts.push(annualNode('p', 'annual-note clients-ask', CLIENTS_ASK));
    } else {
      const save = annualNode('button', 'tour-action tour-action-primary', 'Save'); save.type = 'submit'; save.dataset.control = 'contact-save';
      refs.save = save;
      form.append(annualRow(save), said);
    }
    const brandMore = clientsBrandMore(state);
    if (brandMore) parts.push(brandMore);
    // Typing redraws the card at once; after a first problem, every change is checked again.
    const sync = () => {
      state.draft.show = show.checked;
      for (const { key } of CLIENTS_FIELDS) state.draft[key] = refs.inputs[key].value;
      state.dirty = true;
      if (refs.said && !state.busy) clientsSaid(state, '');
      clientsPreview(state);
      if (state.attempted) clientsPaint(state, clientsProblems(state.draft));
    };
    form.addEventListener('input', sync);
    form.addEventListener('change', sync);
    form.addEventListener('submit', event => { event?.preventDefault?.(); void clientsSave(state); });
    clientsBody.replaceChildren(...parts);
    clientsPreview(state);
    if (state.attempted || state.problems) clientsPaint(state, state.problems || clientsProblems(state.draft));
    clientsSaid(state, notice);
  }
  async function clientsSave(state) {
    if (state !== clients || state.busy || state.readOnly) return;
    state.attempted = true;
    const problems = clientsProblems(state.draft);
    clientsPaint(state, problems);
    if (Object.keys(problems).length) { clientsSaid(state, ''); clientsFirstProblem(state); return; }
    state.busy = true;
    if (state.refs.save) state.refs.save.disabled = true;
    clientsSaid(state, 'Saving…');
    const value = key => String(state.draft[key] || '').trim() || null;
    const sent = { show: state.draft.show === true, display_name: value('display_name'), agency: value('agency'), phone: value('phone'), email: value('email') };
    const reply = await settled(Promise.resolve().then(() => state.supabase.rpc('set_workspace_public_contact', { p_workspace_id: state.workspaceID,
      p_show: sent.show, p_display_name: sent.display_name, p_agency: sent.agency, p_phone: sent.phone, p_email: sent.email })));
    if (state !== clients) return;
    state.busy = false;
    if (state.refs.save) state.refs.save.disabled = false;
    if (sessionGone(reply)) {
      // Signing in again on this page brings back what was typed.
      clientsKept = { userId: currentUserId, workspaceID: state.workspaceID, draft: { ...state.draft } };
      showSignedOut('Your sign-in has expired, so your contact details weren’t saved. Sign in again to save them.');
      return;
    }
    const error = reply.value?.error || reply.error || null;
    const words = String(error?.message || '').toLowerCase();
    if (words.includes('contact permission required')) {
      state.readOnly = true;
      clientsDraw(state, 'Your details weren’t saved.');
      setStatus('Your details weren’t saved. ' + CLIENTS_ASK);
      return;
    }
    const refusal = CLIENTS_REFUSALS.find(([phrase]) => words.includes(phrase));
    if (refusal) {
      const named = refusal[1] ? Object.fromEntries(Object.entries(refusal[1]).map(([key, word]) => [key, CLIENTS_WORDS[word]])) : clientsProblems({ ...state.draft, show: true });
      clientsPaint(state, named); clientsSaid(state, 'Your details weren’t saved.', true); clientsFirstProblem(state);
      return;
    }
    const row = failed(reply) ? undefined : firstRow(reply.value?.data);
    const saved = row === undefined ? null : clientsRow(row);
    if (failed(reply) || !saved) {
      clientsSaid(state, networkFailed(reply) || offlineNow() ? 'You’re offline, so your details weren’t saved. Save again when you’re back online.'
        : 'Your details weren’t saved. Try again.', true);
      return;
    }
    state.saved = saved; state.draft = { ...saved }; state.dirty = false; state.attempted = false;
    // The server's trimmed values go back into the fields; focus stays on Save.
    for (const { key } of CLIENTS_FIELDS) if (state.refs.inputs[key]) state.refs.inputs[key].value = saved[key];
    clientsPaint(state, {}); clientsPreview(state);
    clientsSaid(state, saved.show ? CLIENTS_SAVED_SHOWN : CLIENTS_SAVED_HIDDEN, true);
  }
  // `force` re-reads even while the section is in use (Try again).
  async function clientsRender(supabase, ticket, workspaceID, role, force = false) {
    if (!clientsEl || !clientsBody) return;
    const same = clients && clients.workspaceID === workspaceID;
    // Unsaved typing, or a person inside the form, is never read over.
    if (!force && same && (clients.dirty || clients.busy || clientsEl.contains?.(document.activeElement))) { clients.supabase = supabase; clients.role = role; return; }
    const version = ++clientsVersion;
    if (!same) clientsSkeleton();
    const reply = await settled(Promise.resolve().then(() => supabase.rpc('get_workspace_public_contact', { p_workspace_id: workspaceID })));
    if (version !== clientsVersion || ticket !== deskVersion || !currentUserId) return;
    clientsEl.setAttribute('aria-busy', 'false');
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to see what your clients see.'); return; }
    const error = reply.value?.error || reply.error || null;
    // Before the backend has the function there is nothing to set; that is not an outage.
    if (missingFunction(error)) { clientsHide(); return; }
    const row = failed(reply) ? null : firstRow(reply.value?.data);
    const saved = failed(reply) ? null : clientsRow(row);
    if (!saved) { clientsProblem(supabase, workspaceID, role, networkFailed(reply) || offlineNow()); return; }
    // Owners and reviewers change it (set_workspace_public_contact); anyone else reads it.
    const kept = clientsKept && clientsKept.userId === currentUserId && clientsKept.workspaceID === workspaceID ? clientsKept.draft : null;
    clientsKept = null;
    const state = { supabase, workspaceID, role, saved, draft: { ...(kept || saved) }, dirty: Boolean(kept), attempted: false, busy: false,
      readOnly: !['owner', 'reviewer'].includes(role), problems: null, refs: null };
    clients = state;
    clientsDraw(state, kept ? 'Your details weren’t saved. Check them and press Save.' : '');
  }

  /* ---- Team: invite a teammate ---------------------------------------------
   * The sibling repository's docs/launch-readiness-plan-20260925.md §3, onboarding
   * item 3 (one trial per office, every agent invited). The release-2 drafts (not
   * released) add invite_to_workspace(p_workspace_id, p_email, p_role) → { invite_id,
   * invite_url, expires_at } for the owner only (reviewer or operator),
   * list_workspace_invites, revoke_workspace_invite and accept_workspace_invite (the
   * /join page). No email is sent: the owner copies or shares the link. Anyone else
   * reads the team and may leave it. list_workspace_members (the same draft) lists the
   * office's members, owners first, by the name each chose ("Teammate" without one; nobody's
   * email): the owner removes (remove_workspace_member) or hands over to
   * (transfer_workspace_ownership) another active member who is not an owner, and a teammate
   * leaves (leave_workspace) from their own row. Invites stay a list of their own, for the owner.
   * The section shows while either list function exists; a backend without one (PGRST202)
   * leaves its part out, and a press answered PGRST202 takes its control away. Only the desk
   * has the section; the app has its own.
   */
  const teamEl = document.getElementById('account-team');
  const teamBody = document.getElementById('account-team-body');
  const TEAM_ROLES = Object.freeze([['reviewer', 'Reviewer', 'Can review and share.'], ['operator', 'Operator', 'Can capture and send.']]);
  const TEAM_ROLE_NAMES = Object.freeze({ reviewer: 'Reviewer', operator: 'Operator' });
  const TEAM_STATUS = Object.freeze({ pending: 'Pending', accepted: 'Accepted', revoked: 'Revoked', expired: 'Expired' });
  const TEAM_WORDS = Object.freeze({
    invite: 'Invite a teammate',
    email: 'Email',
    role: 'What they can do',
    noEmail: 'No email is sent. Copy the link and send it to them yourself.',
    create: 'Create invite link',
    creating: 'Creating the invite link…',
    badEmail: 'Enter an email address like name@agency.com.au.',
    noRole: 'Choose what they can do.',
    ownerOnly: 'Only the workspace owner can invite teammates.',
    notCreated: 'The invite wasn’t created. Try again.',
    unconfirmed: 'The invite wasn’t confirmed. Check the invites below before trying again.',
    offline: 'You’re offline. Nothing was created.',
    invites: 'Invites',
    none: 'No invites yet.',
    teammates: 'Teammates',
    teammate: 'Teammate',
    invitedStatus: 'Invited',
    peopleFailed: 'Teammates couldn’t be loaded. Try again.',
    peopleOffline: 'You’re offline. Your teammates load when you’re back online.',
    revoke: 'Revoke',
    confirmRevoke: 'Confirm: revoke invite',
    keep: 'Keep it',
    revokeWarn: 'The link stops working. You can invite them again later. Confirm to continue.',
    revoked: 'Invite revoked. The link no longer works.',
    notRevoked: 'The invite wasn’t revoked. Try again.',
    revokeOffline: 'You’re offline. The invite wasn’t revoked.',
    kept: 'Invite left unchanged.',
    readFailed: 'Invites couldn’t be loaded. Try again.',
    readOffline: 'You’re offline. Your invites load when you’re back online.',
    copied: 'Invite link copied. Send it to them yourself.',
    tooManyPending: 'You have 20 invites waiting. Revoke one first.',
    tooManyToday: 'You’ve made 50 invites today. Try again tomorrow.',
    remove: 'Remove',
    confirmRemove: 'Confirm: remove',
    removeWarn: 'They lose access to this office. Confirm to continue.',
    keepThem: 'Keep them',
    keptThem: 'They stay in this office.',
    notRemoved: 'They weren’t removed. Try again.',
    removeOffline: 'You’re offline. They weren’t removed.',
    more: 'More',
    makeOwner: 'Make owner',
    confirmOwner: 'Confirm: make owner',
    ownerWarn: 'You become a reviewer. Only the owner can invite or remove teammates. Confirm to continue.',
    keepOwnership: 'Keep ownership',
    keptOwnership: 'You’re still the owner.',
    notTransferred: 'Ownership didn’t change. Try again.',
    ownerOffline: 'You’re offline. Ownership didn’t change.',
    leave: 'Leave this office',
    confirmLeave: 'Confirm: leave this office',
    leaveWarn: 'Leave this office? You lose access to its walkthroughs. Confirm to continue.',
    departedFallback: 'this teammate',
    contactCard: 'contact card',
    ownerCantLeave: 'Owners can’t leave. Make someone else the owner first.',
    planFirst: 'Cancel or move the plan first, then transfer ownership.',
    stay: 'Stay',
    stayed: 'You’re still in this office.',
    left: 'You left this office.',
    notLeft: 'You’re still in this office. Try again.',
    leaveOffline: 'You’re offline. You’re still in this office.',
  });
  let team = null, teamVersion = 0;
  const TEAM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // remove_workspace_member, transfer_workspace_ownership and leave_workspace, until a press says the backend lacks one.
  let teamRemoveAvailable = true, teamTransferAvailable = true, teamLeaveAvailable = true;

  function teamHide() {
    teamVersion += 1; team = null;
    if (!teamEl) return;
    teamEl.hidden = true; teamEl.setAttribute('aria-busy', 'false');
    teamBody?.replaceChildren();
  }
  // The invites, keeping only rows the draft describes; anything but a list is no answer.
  function teamRows(data) {
    if (!Array.isArray(data)) return null;
    return data.filter(row => row && typeof row === 'object' && typeof row.invite_id === 'string' && typeof row.email === 'string'
      && TEAM_ROLE_NAMES[row.role] && TEAM_STATUS[row.status]);
  }
  function teamRoleWords(role) {
    return role === 'operator' ? 'an operator, who can capture and send' : 'a reviewer, who can review and share';
  }
  // `force` reads again even while the section is in use (after a press here).
  // The members, keeping only rows the draft describes (list_workspace_members: active and
  // invited memberships, owners first); anything but a list is no answer.
  const TEAM_MEMBER_ROLES = Object.freeze({ owner: 'Owner', reviewer: 'Reviewer', operator: 'Operator' });
  function teamMembers(data) {
    if (!Array.isArray(data)) return null;
    return data.filter(row => row && typeof row === 'object' && typeof row.user_id === 'string' && TEAM_UUID.test(row.user_id)
      && TEAM_MEMBER_ROLES[row.role] && ['active', 'invited'].includes(row.status));
  }
  // The name a member chose (profiles.display_name), or "Teammate": nobody's email is shown.
  function teamName(member) {
    const name = typeof member?.display_name === 'string' ? member.display_name.trim() : '';
    return name || TEAM_WORDS.teammate;
  }
  // `force` reads again even while the section is in use (after a press here).
  async function teamRender(supabase, ticket, workspaceID, role, force = false) {
    if (!teamEl || !teamBody) return;
    const same = team && team.workspaceID === workspaceID;
    // Typing, a press on its way, or a person inside the section, is never read over.
    if (!force && same && (team.busy || team.dirty || teamEl.contains?.(document.activeElement))) { team.supabase = supabase; team.role = role; return; }
    const version = ++teamVersion;
    const ask = name => settled(Promise.resolve().then(() => supabase.rpc(name, { p_workspace_id: workspaceID })));
    const [invites, members] = await Promise.all([ask('list_workspace_invites'), ask('list_workspace_members')]);
    if (version !== teamVersion || ticket !== deskVersion || !currentUserId) return;
    if (sessionGone(invites) || sessionGone(members)) { showSignedOut('Your sign-in has expired. Sign in again to see your team.'); return; }
    const rows = failed(invites) ? null : teamRows(invites.value?.data);
    const people = failed(members) ? null : teamMembers(members.value?.data);
    // A missing function, or an answer the draft does not describe, is not a list to show.
    const invitesOn = !missingFunction(invites) && (failed(invites) || Boolean(rows));
    const membersOn = !missingFunction(members) && (failed(members) || Boolean(people));
    if (!invitesOn && !membersOn) { teamHide(); return; }
    const state = same ? team : { workspaceID, result: null, dirty: false, busy: false, draft: { email: '', role: '' }, notice: '' };
    Object.assign(state, { supabase, role, owner: role === 'owner', invitesOn, membersOn, rows, people,
      offline: networkFailed(invites) || networkFailed(members) || offlineNow() });
    team = state;
    teamDraw(state);
  }
  function teamRetry(state) {
    const again = button('Try again', () => { void teamRender(state.supabase, deskVersion, state.workspaceID, state.role, true); });
    again.dataset.control = 'team-retry';
    return annualRow(again);
  }
  function teamDraw(state) {
    teamEl.hidden = false; teamEl.setAttribute('aria-busy', 'false');
    const parts = [];
    const refs = {};
    if (!state.owner) {
      // A teammate reads their own role, who is in the office, and may leave it from their own row.
      const word = state.role === 'operator' ? 'an operator' : state.role === 'reviewer' ? 'a reviewer' : 'a member';
      parts.push(annualNode('p', 'annual-lead team-lead', 'You’re ' + word + ' in this workspace. Only the owner can invite teammates.'));
    } else if (state.invitesOn) {
      parts.push(teamForm(state, refs));
      if (state.result) parts.push(teamResult(state, refs));
    }
    if (state.notice) parts.push(teamNotice(state));
    if (state.membersOn) {
      parts.push(annualNode('h3', 'team-subhead', TEAM_WORDS.teammates));
      if (!state.people) parts.push(annualNode('p', 'annual-note', state.offline ? TEAM_WORDS.peopleOffline : TEAM_WORDS.peopleFailed), teamRetry(state));
      else parts.push(teamMemberList(state, state.people));
    }
    if (!state.owner) {
      // Without the members list: who joined by invite, and leaving on its own.
      if (!state.membersOn) {
        const joined = (state.rows || []).filter(row => row.status === 'accepted');
        if (joined.length) parts.push(annualNode('h3', 'team-subhead', TEAM_WORDS.teammates), teamList(state, joined, false));
      }
      if (!state.people?.some(member => member.is_self === true)) {
        const leaving = annualNode('div', 'team-leave');
        teamLeave(state, leaving);
        if (leaving.children.length) parts.push(leaving);
      }
      teamBody.replaceChildren(...parts);
      return;
    }
    if (state.invitesOn) {
      parts.push(annualNode('h3', 'team-subhead', TEAM_WORDS.invites));
      if (!state.rows) parts.push(annualNode('p', 'annual-note', state.offline ? TEAM_WORDS.readOffline : TEAM_WORDS.readFailed), teamRetry(state));
      else if (!state.rows.length) parts.push(annualNode('p', 'annual-note team-none', TEAM_WORDS.none));
      else parts.push(teamList(state, state.rows, true));
    }
    teamBody.replaceChildren(...parts);
    if (state.focusResult && refs.result) { state.focusResult = false; refs.result.focus?.({ preventScroll: true }); refs.result.scrollIntoView?.({ block: 'nearest', behavior: 'auto' }); }
  }
  // Everyone in the office: the owner may remove or hand over to another active member who is
  // not an owner; a teammate may leave from their own row.
  function teamMemberList(state, people) {
    const list = annualNode('ul', 'team-invites team-people');
    for (const member of people) {
      const item = annualNode('li', 'team-invite team-person'); item.dataset.member = member.user_id;
      const name = teamName(member);
      const title = annualNode('p', 'team-invite-email', name);
      if (member.is_self === true) title.append(annualNode('span', 'team-you', ' (you)'));
      const meta = annualNode('p', 'team-invite-meta');
      meta.append(annualNode('span', 'team-invite-role', TEAM_MEMBER_ROLES[member.role]));
      if (member.status === 'invited') meta.append(pill(TEAM_WORDS.invitedStatus, 'busy'));
      const joined = member.status === 'active' ? window.VeyletSharing?.hostingDate?.(member.joined_at) || '' : '';
      if (joined) meta.append(annualNode('span', 'team-invite-when', 'Joined ' + joined));
      item.append(title, meta);
      const other = member.is_self !== true;
      if (state.owner && other && member.role !== 'owner' && member.status === 'active') teamManageMember(state, member, name, item);
      if (!state.owner && !other) teamLeave(state, item);
      list.append(item);
    }
    return list;
  }
  function teamForm(state, refs) {
    const form = annualNode('form', 'veylet-form team-form'); form.noValidate = true; form.setAttribute('novalidate', '');
    const emailLabel = annualNode('label', 'clients-field team-field');
    const email = annualNode('input'); email.type = 'email'; email.id = 'account-team-email'; email.name = 'email';
    // Somebody else's address: never the browser's saved one.
    email.autocomplete = 'off'; email.setAttribute('autocomplete', 'off'); email.inputMode = 'email';
    email.autocapitalize = 'off'; email.spellcheck = false; email.maxLength = 254; email.value = state.draft.email;
    email.dataset.control = 'team-email';
    const emailError = annualNode('small', 'field-problem'); emailError.id = 'account-team-email-error'; emailError.hidden = true;
    emailLabel.append(annualNode('span', 'clients-field-label', TEAM_WORDS.email), email, emailError);
    const group = annualNode('fieldset', 'choice-group team-roles');
    group.append(annualNode('legend', 'team-legend', TEAM_WORDS.role));
    const roles = [];
    for (const [value, name, explanation] of TEAM_ROLES) {
      const choice = annualNode('label', 'choice team-role');
      const input = annualNode('input'); input.type = 'radio'; input.name = 'team-role'; input.value = value;
      input.checked = state.draft.role === value; input.dataset.control = 'team-role-' + value;
      const text = annualNode('span');
      text.append(annualNode('strong', '', name), annualNode('small', '', explanation));
      choice.append(input, text); group.append(choice); roles.push(input);
    }
    const roleError = annualNode('small', 'field-problem'); roleError.id = 'account-team-role-error'; roleError.hidden = true;
    group.append(roleError);
    const create = annualNode('button', 'tour-action tour-action-primary', TEAM_WORDS.create); create.type = 'submit'; create.dataset.control = 'team-create';
    const said = annualNode('p', 'team-said'); said.hidden = true;
    form.append(annualNode('h3', 'team-subhead team-invite-title', TEAM_WORDS.invite), emailLabel, group,
      annualNode('p', 'annual-note team-note', TEAM_WORDS.noEmail), annualRow(create), said);
    Object.assign(refs, { email, emailError, roles, roleError, create, said });
    const sync = () => {
      state.draft = { email: email.value, role: roles.find(input => input.checked)?.value || '' };
      state.dirty = Boolean(state.draft.email.trim() || state.draft.role);
      if (state.attempted) teamPaint(refs, teamProblems(state.draft));
    };
    form.addEventListener('input', sync);
    form.addEventListener('change', sync);
    form.addEventListener('submit', event => { event?.preventDefault?.(); sync(); void teamInvite(state, refs); });
    return form;
  }
  function teamProblems(draft) {
    const problems = {};
    const email = String(draft.email || '').trim();
    if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problems.email = TEAM_WORDS.badEmail;
    if (!TEAM_ROLE_NAMES[draft.role]) problems.role = TEAM_WORDS.noRole;
    return problems;
  }
  function teamPaint(refs, problems) {
    refs.emailError.textContent = problems.email || ''; refs.emailError.hidden = !problems.email;
    if (problems.email) { refs.email.setAttribute('aria-invalid', 'true'); refs.email.setAttribute('aria-describedby', refs.emailError.id); }
    else { refs.email.removeAttribute('aria-invalid'); refs.email.removeAttribute('aria-describedby'); }
    refs.roleError.textContent = problems.role || ''; refs.roleError.hidden = !problems.role;
  }
  function teamSay(refs, text, announce = true) {
    refs.said.textContent = text; refs.said.hidden = !text;
    if (announce && text) setStatus(text);
  }
  async function teamInvite(state, refs) {
    if (state.busy || state !== team) return;
    state.attempted = true;
    const problems = teamProblems(state.draft);
    teamPaint(refs, problems);
    if (problems.email) { refs.email.focus?.(); return; }
    if (problems.role) { refs.roles[0]?.focus?.(); return; }
    const email = state.draft.email.trim(), role = state.draft.role;
    state.busy = true; refs.create.disabled = true;
    teamSay(refs, TEAM_WORDS.creating, false);
    const reply = await settled(Promise.resolve().then(() => state.supabase.rpc('invite_to_workspace', { p_workspace_id: state.workspaceID, p_email: email, p_role: role })));
    state.busy = false; refs.create.disabled = false;
    if (state !== team) return;
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired, so no invite was created. Sign in again to invite them.'); return; }
    if (missingFunction(reply)) { teamHide(); return; }
    if (failed(reply)) {
      // The draft's refusals: a field's own problem goes beside the field.
      const words = String((reply.value?.error || reply.error || {}).message || '').toLowerCase();
      if (words.includes('valid email address')) { teamPaint(refs, { email: TEAM_WORDS.badEmail }); teamSay(refs, ''); refs.email.focus?.(); return; }
      if (words.includes('role is reviewer or operator')) { teamPaint(refs, { role: TEAM_WORDS.noRole }); teamSay(refs, ''); refs.roles[0]?.focus?.(); return; }
      teamSay(refs, /owner|permission/.test(words) ? TEAM_WORDS.ownerOnly : words.includes('too many pending invites') ? TEAM_WORDS.tooManyPending
        : words.includes('too many invites today') ? TEAM_WORDS.tooManyToday : networkFailed(reply) || offlineNow() ? TEAM_WORDS.offline : TEAM_WORDS.notCreated);
      return;
    }
    const row = firstRow(reply.value?.data);
    const url = typeof row?.invite_url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(row.invite_url) ? row.invite_url : '';
    if (!url) { state.notice = TEAM_WORDS.unconfirmed; setStatus(TEAM_WORDS.unconfirmed); await teamRender(state.supabase, deskVersion, state.workspaceID, state.role, true); return; }
    state.result = { email, role, url, expires: typeof row.expires_at === 'string' ? row.expires_at : null, inviteId: row.invite_id || null };
    state.draft = { email: '', role: '' }; state.dirty = false; state.attempted = false; state.focusResult = true;
    setStatus('Invite link created for ' + email + '. Copy it and send it to them.');
    await teamRender(state.supabase, deskVersion, state.workspaceID, state.role, true);
  }
  // The link just made: the one thing to copy or share, with when it stops working.
  function teamResult(state, refs) {
    const { email, role, url, expires } = state.result;
    const box = annualNode('div', 'team-result'); box.tabIndex = -1; box.setAttribute('aria-label', 'Invite link for ' + email);
    refs.result = box;
    const link = copyField('Invite link', 'input', url);
    link.field.dataset.control = 'team-link';
    const said = annualNode('p', 'team-said'); said.hidden = true;
    const say = text => { const toasted = text && setStatus(text); said.textContent = toasted ? '' : text; said.hidden = toasted || !text; };
    const copy = async () => {
      const share = window.VeyletSharing;
      if (share?.copy) { const feedback = { textContent: '' }; await share.copy(url, link.field, feedback, TEAM_WORDS.copied); say(feedback.textContent || TEAM_WORDS.copied); }
      else { link.field.focus?.(); link.field.select?.(); say('Select and copy the link above.'); }
    };
    const copyLink = button('Copy link', copy); copyLink.dataset.control = 'team-copy';
    const row = annualRow();
    const device = typeof navigator !== 'undefined' ? navigator : null;
    let sheet = false;
    try { sheet = typeof device?.share === 'function' && (typeof device.canShare !== 'function' || device.canShare({ url }) !== false); } catch { sheet = false; }
    if (sheet) {
      const send = button('Share', async () => {
        try { await device.share({ title: 'Your Veylet invite', url }); }
        catch (error) { if (error?.name !== 'AbortError') await copy(); }
      });
      send.className = 'tour-action tour-action-primary'; send.dataset.control = 'team-share';
      row.append(send, copyLink);
    } else { copyLink.className = 'tour-action tour-action-primary'; row.append(copyLink); }
    const date = window.VeyletSharing?.hostingDate?.(expires) || '';
    box.append(link.label, row, said,
      annualNode('p', 'annual-note team-expiry', (date ? 'It expires on ' + date + '. ' : '') + 'Send it only to ' + email + '.'),
      annualNode('p', 'annual-note', 'They join as ' + teamRoleWords(role) + '.'));
    return box;
  }
  function teamList(state, rows, manage) {
    const list = annualNode('ul', 'team-invites');
    for (const row of rows) {
      const item = annualNode('li', 'team-invite'); item.dataset.invite = row.invite_id;
      const meta = annualNode('p', 'team-invite-meta');
      meta.append(pill(TEAM_STATUS[row.status], row.status === 'accepted' ? 'good' : row.status === 'pending' ? 'busy' : ''),
        annualNode('span', 'team-invite-role', TEAM_ROLE_NAMES[row.role]));
      const until = row.status === 'pending' ? window.VeyletSharing?.hostingDate?.(row.expires_at) || '' : '';
      if (until) meta.append(annualNode('span', 'team-invite-when', 'Expires ' + until));
      item.append(annualNode('p', 'team-invite-email', row.email), meta);
      if (manage && row.status === 'pending') teamRevoke(state, row, item);
      list.append(item);
    }
    return list;
  }
  /*
   * One press confirmed in place, as turning off sharing is: the first press arms it and
   * says what happens, a second press does it, the other button undoes the first press.
   * `run(say, reset)` sends the one call; a missing function (PGRST202) takes the
   * control away without a word.
   */
  function teamConfirmed(parent, { label, confirm, warn, keep: keepLabel, kept, control, onMissing, run }) {
    let armed = false;
    const said = annualNode('p', 'team-said'); said.hidden = true;
    const say = text => { const toasted = text && setStatus(text); said.textContent = toasted ? '' : text; said.hidden = toasted || !text; };
    const reset = () => { armed = false; press.textContent = label; press.dataset.armed = 'false'; keep.hidden = true; press.disabled = false; };
    const press = button(label, async () => {
      if (press.disabled) return;
      if (!armed) { armed = true; press.textContent = confirm; press.dataset.armed = 'true'; keep.hidden = false; say(warn); return; }
      press.disabled = true; keep.hidden = true;
      const outcome = await run(say, reset);
      if (outcome === 'missing') { row.hidden = true; said.hidden = true; onMissing?.(); }
    });
    press.classList.add('tour-action-danger'); press.dataset.control = control;
    const keep = button(keepLabel, () => { reset(); say(kept); });
    keep.hidden = true; keep.dataset.control = control + '-keep';
    const row = annualRow(press, keep);
    parent.append(row, said);
    return { press, row, said };
  }
  // Sends one team call for a confirmed press; answers 'done', 'missing' or 'failed' (already
  // said). `words.refusals` maps the draft's own refusal words to what to say instead; `words.answer`
  // receives a successful call's answer.
  async function teamCall(state, name, args, say, reset, words) {
    state.busy = true;
    const reply = await settled(Promise.resolve().then(() => state.supabase.rpc(name, args)));
    state.busy = false;
    if (state !== team) return 'failed';
    if (sessionGone(reply)) { showSignedOut(words.expired); return 'failed'; }
    if (missingFunction(reply)) return 'missing';
    if (failed(reply)) {
      const text = String((reply.value?.error || reply.error || {}).message || '').toLowerCase();
      const refusal = (words.refusals || []).find(([phrase]) => text.includes(phrase));
      reset(); say(refusal ? refusal[1] : networkFailed(reply) || offlineNow() ? words.offline : words.failed);
      return 'failed';
    }
    words.answer?.(firstRow(reply.value?.data));
    return 'done';
  }
  // Walkthroughs belong to the office (draft 20260926126000): remove_workspace_member answers
  // live_links_kept and departed_display_name, and the owner is told those links stay live and
  // asked to check the contact card clients see. Nothing when none are live.
  function teamLinksKept(answer) {
    const count = Number.isInteger(answer?.live_links_kept) && answer.live_links_kept > 0 ? answer.live_links_kept : 0;
    if (!count) return null;
    const name = typeof answer.departed_display_name === 'string' && answer.departed_display_name.trim()
      ? answer.departed_display_name.trim() : TEAM_WORDS.departedFallback;
    return { lead: count + ' live walkthrough' + (count === 1 ? '' : 's') + ' captured by ' + name + ' stay' + (count === 1 ? 's' : '') + ' live. Check your ',
      tail: ' still shows the right person.' };
  }
  // The notice after a press, with "contact card" leading to What your clients see when it is on the page.
  function teamNotice(state) {
    const line = annualNode('p', 'team-said', state.notice);
    const kept = state.kept;
    if (kept) {
      line.append(' ' + kept.lead);
      if (clientsEl && !clientsEl.hidden) {
        const link = annualNode('a', 'team-contact-link', TEAM_WORDS.contactCard); link.href = '#account-contact';
        link.dataset.control = 'team-contact-card';
        link.addEventListener('click', () => { clientsEl.tabIndex = -1; clientsEl.focus?.({ preventScroll: true }); });
        line.append(link);
      } else line.append(TEAM_WORDS.contactCard);
      line.append(kept.tail);
    }
    state.notice = ''; state.kept = null;
    return line;
  }
  // Revoking an invite: read back from the list.
  function teamRevoke(state, row, item) {
    teamConfirmed(item, { label: TEAM_WORDS.revoke, confirm: TEAM_WORDS.confirmRevoke, warn: 'Revoke the invite for ' + row.email + '? ' + TEAM_WORDS.revokeWarn,
      keep: TEAM_WORDS.keep, kept: TEAM_WORDS.kept, control: 'team-revoke',
      run: async (say, reset) => {
        const outcome = await teamCall(state, 'revoke_workspace_invite', { p_invite_id: row.invite_id }, say, reset,
          { expired: 'Your sign-in has expired. Sign in and check whether the invite was revoked.', offline: TEAM_WORDS.revokeOffline, failed: TEAM_WORDS.notRevoked });
        if (outcome !== 'done') return outcome;
        if (state.result?.inviteId === row.invite_id) state.result = null;
        state.notice = TEAM_WORDS.revoked; setStatus(TEAM_WORDS.revoked);
        await teamRender(state.supabase, deskVersion, state.workspaceID, state.role, true);
        return outcome;
      } });
  }
  // Another member: Remove, and Make owner behind More (remove_workspace_member and
  // transfer_workspace_ownership, the owner only; the old owner becomes a reviewer).
  function teamManageMember(state, person, name, item) {
    const member = person.user_id;
    if (teamRemoveAvailable) {
      teamConfirmed(item, { label: TEAM_WORDS.remove, confirm: TEAM_WORDS.confirmRemove, warn: 'Remove ' + name + '? ' + TEAM_WORDS.removeWarn,
        keep: TEAM_WORDS.keepThem, kept: TEAM_WORDS.keptThem, control: 'team-remove', onMissing: () => { teamRemoveAvailable = false; },
        run: async (say, reset) => {
          let answer = null;
          const outcome = await teamCall(state, 'remove_workspace_member', { p_workspace_id: state.workspaceID, p_user_id: member }, say, reset,
            { expired: 'Your sign-in has expired. Sign in and check whether they were removed.', offline: TEAM_WORDS.removeOffline, failed: TEAM_WORDS.notRemoved,
              answer: value => { answer = value; } });
          if (outcome !== 'done') return outcome;
          state.notice = 'Removed ' + name + '.'; state.kept = teamLinksKept(answer);
          setStatus(state.notice + (state.kept ? ' ' + state.kept.lead + TEAM_WORDS.contactCard + state.kept.tail : ''));
          await teamRender(state.supabase, deskVersion, state.workspaceID, state.role, true);
          return outcome;
        } });
    }
    if (!teamTransferAvailable) return;
    const more = annualNode('details', 'account-details team-more');
    const summary = annualNode('summary', '', TEAM_WORDS.more); summary.setAttribute('aria-label', 'More for ' + name);
    more.append(summary); item.append(more);
    teamConfirmed(more, { label: TEAM_WORDS.makeOwner, confirm: TEAM_WORDS.confirmOwner, warn: 'Make ' + name + ' the owner? ' + TEAM_WORDS.ownerWarn,
      keep: TEAM_WORDS.keepOwnership, kept: TEAM_WORDS.keptOwnership, control: 'team-owner',
      onMissing: () => { teamTransferAvailable = false; more.hidden = true; },
      run: async (say, reset) => {
        const outcome = await teamCall(state, 'transfer_workspace_ownership', { p_workspace_id: state.workspaceID, p_new_owner: member }, say, reset,
          { expired: 'Your sign-in has expired. Sign in and check who owns this office.', offline: TEAM_WORDS.ownerOffline, failed: TEAM_WORDS.notTransferred,
            refusals: [['card or app store subscription', TEAM_WORDS.planFirst]] });
        if (outcome !== 'done') return outcome;
        // This account is a reviewer now: the whole desk reads its new role.
        state.notice = name + ' is now the owner.'; setStatus(state.notice);
        await loadDesk(state.supabase);
        return outcome;
      } });
  }
  // A teammate leaving the office (leave_workspace, anyone but the owner).
  function teamLeave(state, parent) {
    if (!teamLeaveAvailable) return;
    teamConfirmed(parent, { label: TEAM_WORDS.leave, confirm: TEAM_WORDS.confirmLeave, warn: TEAM_WORDS.leaveWarn,
      keep: TEAM_WORDS.stay, kept: TEAM_WORDS.stayed, control: 'team-leave', onMissing: () => { teamLeaveAvailable = false; },
      run: async (say, reset) => {
        const outcome = await teamCall(state, 'leave_workspace', { p_workspace_id: state.workspaceID }, say, reset,
          { expired: 'Your sign-in has expired. Sign in and check whether you left this office.', offline: TEAM_WORDS.leaveOffline, failed: TEAM_WORDS.notLeft,
            refusals: [['an owner stays', TEAM_WORDS.ownerCantLeave]] });
        if (outcome !== 'done') return outcome;
        setStatus(TEAM_WORDS.left);
        await loadDesk(state.supabase);
        return outcome;
      } });
  }

  /* ---- Email preferences: tips and offers --------------------------------
   * The Spam Act consent of the sibling repository's docs/lifecycle-email.md and its
   * draft 20260926114000_lifecycle_email.sql (not yet released). get_email_preferences()
   * answers the recorded choice (tips_opt_in, false until the person ticks it) and the
   * exact current wording with its version; set_email_tips_preference(opt_in, source,
   * wording_version) records each change. This page never ticks the box: it shows the
   * recorded choice, and the label is the wording whose version is recorded. A backend
   * without the functions (PGRST202) shows no box and says nothing. Service emails are
   * not affected by the choice, and the note under the box says so.
   *
   * At sign-up the box sits on the sign-in form, unticked. Signed out, the current
   * wording can't be read, so it shows the first wording (tips-v1, which is never
   * edited) and that version is recorded. The tick is kept for the email it was given
   * with (memory, and this browser's storage as the address's SHA-256 so the email
   * link may open in another tab) for an hour, and recorded once sign-in completes:
   * source signup when the sign-in created or first confirmed the account, account
   * otherwise (the same page). One sign-in uses it up, whoever signs in.
   */
  const TIPS_FIRST = Object.freeze({ version: 'tips-v1', wording: 'Email me tips and offers from Veylet Studio. I can unsubscribe at any time.' });
  const TIPS_VERSION = /^tips-v[0-9]{1,3}$/;
  const TIPS_INTENT_KEY = 'veylet-tips-intent';
  const TIPS_INTENT_MS = 60 * 60 * 1000;
  const emailPanel = document.getElementById('account-email');
  const emailBox = document.getElementById('account-email-tips');
  const emailLabel = document.getElementById('account-email-tips-label');
  const emailStatus = document.getElementById('account-email-status');
  const signupTipsRow = document.getElementById('account-signup-tips-row');
  const signupTipsBox = document.getElementById('account-signup-tips');
  const signupTipsLabel = document.getElementById('account-signup-tips-label');
  let emailPrefs = null;
  let emailVersion = 0;
  let signupTipsProbe = null;
  let tipsIntent = null;

  /** The wording shown and its version, together; without both, the first wording. */
  function tipsWording(answer) {
    const version = String(answer?.current_wording_version || '');
    const wording = answer?.current_wording;
    return TIPS_VERSION.test(version) && typeof wording === 'string' && wording.trim() ? { version, wording } : TIPS_FIRST;
  }
  function emailSay(text) { if (emailStatus) emailStatus.textContent = text; }
  function emailHide() {
    emailVersion += 1; emailPrefs = null;
    if (emailPanel) emailPanel.hidden = true;
    if (emailBox) { emailBox.checked = false; emailBox.disabled = false; }
    emailSay('');
  }
  function emailPaint(state) {
    if (emailLabel) emailLabel.textContent = state.wording;
    if (emailBox) { emailBox.checked = state.optIn; emailBox.disabled = state.busy; }
    if (emailPanel) emailPanel.hidden = false;
  }
  async function emailDigest(address) {
    try {
      if (typeof crypto === 'undefined' || !crypto.subtle || typeof TextEncoder === 'undefined') return null;
      const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address)));
      return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    } catch { return null; }
  }
  function tipsIntentForget() {
    tipsIntent = null;
    try { window.localStorage?.removeItem(TIPS_INTENT_KEY); } catch { /* nothing kept to clear */ }
  }
  /** After a sign-in email was sent: keep a tick for that email, or forget an earlier one. */
  async function tipsIntentKeep(email, at) {
    tipsIntentForget();
    if (!signupTipsBox?.checked || signupTipsRow?.hidden) return;
    const address = String(email || '').trim().toLowerCase();
    const intent = { email: address, version: TIPS_FIRST.version, at };
    tipsIntent = intent;
    const hash = await emailDigest(address);
    if (!hash || tipsIntent !== intent) return;
    try { window.localStorage?.setItem(TIPS_INTENT_KEY, JSON.stringify({ v: intent.version, at, h: hash })); } catch { /* this tab still has it */ }
  }
  /** The tick given for this email within the hour, if any. Taking it forgets it. */
  async function tipsIntentTake(email) {
    const address = String(email || '').trim().toLowerCase();
    const now = Date.now();
    let found = null;
    if (tipsIntent && tipsIntent.email === address && now - tipsIntent.at < TIPS_INTENT_MS) found = { version: tipsIntent.version, at: tipsIntent.at };
    if (!found) {
      let kept = null;
      try { kept = JSON.parse(window.localStorage?.getItem(TIPS_INTENT_KEY) || 'null'); } catch { kept = null; }
      if (kept && TIPS_VERSION.test(String(kept.v)) && Number.isFinite(kept.at) && now - kept.at < TIPS_INTENT_MS && kept.at <= now
        && typeof kept.h === 'string' && kept.h === await emailDigest(address)) found = { version: kept.v, at: kept.at };
    }
    tipsIntentForget();
    return found;
  }
  /*
   * Signed out, the box is offered only when the backend can record it. The function
   * refuses a signed-out caller ("sign in required", or no grant), which proves it
   * exists; PGRST202, a lost connection or no answer means no box.
   */
  function signupTipsOffer(client) {
    if (!signupTipsRow || APP_MODE) return;
    if (signupTipsLabel) signupTipsLabel.textContent = TIPS_FIRST.wording;
    signupTipsProbe = signupTipsProbe || settled(Promise.resolve().then(() => client.rpc('get_email_preferences')), 8000)
      .then(reply => !(reply.timedOut || missingFunction(reply) || networkFailed(reply)));
    void signupTipsProbe.then(present => { if (!currentUserId) signupTipsRow.hidden = !present; });
  }
  async function emailSave(state, optIn, source, version = state.version) {
    state.busy = true; emailPaint({ ...state, optIn });
    emailSay('Saving your choice…');
    const reply = await settled(Promise.resolve().then(() => state.client.rpc('set_email_tips_preference',
      { p_opt_in: optIn, p_source: source, p_wording_version: version })));
    state.busy = false;
    if (emailPrefs !== state || state.userId !== currentUserId) return;
    if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in again to check your email preferences.'); return; }
    if (missingFunction(reply)) { emailHide(); return; }
    const answer = failed(reply) ? null : firstRow(reply.value?.data);
    if (!answer || typeof answer.tips_opt_in !== 'boolean') {
      emailPaint(state);
      emailSay(reply.timedOut ? 'Your choice wasn’t confirmed. Reload the page to see what’s saved before trying again.'
        : networkFailed(reply) || offlineNow() ? 'You’re offline, so nothing changed. Try again when you’re back online.'
          : 'Your choice wasn’t saved, so nothing changed. Try again.');
      return;
    }
    state.optIn = answer.tips_opt_in;
    emailPaint(state);
    emailSay(state.optIn ? 'Saved. We’ll email you tips and offers.' : 'Saved. We won’t email you tips or offers.');
  }
  /** Read once per signed-in account; a failed or odd answer shows nothing and the next desk load asks again. */
  let emailWatched = false;
  async function emailRender(client) {
    if (!emailPanel || !emailBox || APP_MODE || !currentUserId) return;
    if (emailPrefs && emailPrefs.userId === currentUserId) return;
    const userId = currentUserId, email = currentUserEmail, confirmed = currentUserConfirmedAt, version = ++emailVersion;
    const reply = await settled(Promise.resolve().then(() => client.rpc('get_email_preferences')));
    if (version !== emailVersion || userId !== currentUserId) return;
    if (missingFunction(reply)) { emailHide(); tipsIntentForget(); return; }
    const answer = failed(reply) ? null : firstRow(reply.value?.data);
    if (!answer || typeof answer.tips_opt_in !== 'boolean') { emailHide(); return; }
    const state = { userId, client, optIn: answer.tips_opt_in, busy: false, ...tipsWording(answer) };
    emailPrefs = state;
    emailPaint(state);
    const intent = await tipsIntentTake(email);
    if (!intent || state.optIn || emailPrefs !== state || state.busy) return;
    // Recorded with the version of the wording the sign-in form showed. A new account is one
    // this sign-in created or first confirmed (an invited account is created before it).
    const since = Date.parse(confirmed || '');
    await emailSave(state, true, Number.isFinite(since) && since >= intent.at - 5 * 60 * 1000 ? 'signup' : 'account', intent.version);
  }
  emailBox?.addEventListener('change', () => {
    const state = emailPrefs;
    if (!state || state.userId !== currentUserId || state.busy) { if (state) emailPaint(state); return; }
    const optIn = Boolean(emailBox.checked);
    if (optIn === state.optIn) return;
    void emailSave(state, optIn, 'account');
  });

  /* ---- Deleting your account -------------------------------------------
   * Asked for here or in the app, completed by the studio within 30 days. This
   * panel reports only what get_account_deletion returns: an unanswered check
   * is unavailable, never "nothing requested" and never "already going", so
   * nothing here can imply an account is safe or a deletion is under way. The
   * two writes are read back before their result is stated.
   */
  const DELETION_STATUSES = ['requested', 'processing', 'cancelled', 'completed'];
  // begin_account_deletion's refusal while an active or invited teammate remains (the backend
  // lane's draft 20260926131000_account_deletion_followups), word for word.
  const DELETION_TEAM_FIRST = 'Transfer ownership or remove your teammates first.';
  const DELETION_KEEP = 'Keep my account';
  const DELETION_CONFIRM = 'Your account, its spaces and its walkthroughs will be deleted within 30 days, and we confirm when it is done. You can cancel until removal starts; after that nothing can be restored. When deletion completes, every handoff link and embed stops working. A subscription billed by Apple is cancelled with Apple, not here.';
  let deletionBusy = false;

  function deletionShow(...parts) {
    if (!deletionPanel) return;
    deletionPanel.replaceChildren(...parts);
  }
  function deletionNote(text, className = 'contact-note') {
    const p = document.createElement('p'); p.className = className; p.textContent = text; return p;
  }
  function deletionRow(...controls) {
    const row = document.createElement('p'); row.className = 'tour-actions-row';
    row.append(...controls); return row;
  }
  /* A state this page could not read is not a state the account is in. */
  function deletionUnavailable(supabase, text) {
    deletionShow(deletionNote(text),
      deletionRow(button('Check again', () => { void renderDeletion(supabase, deskVersion); })));
  }
  // Deletion refused because this owner's office still has teammates: the way forward is Your team.
  function deletionTeamFirst(supabase) {
    setStatus(DELETION_TEAM_FIRST);
    const parts = [deletionNote(DELETION_TEAM_FIRST)];
    const controls = [];
    if (teamEl && !teamEl.hidden) {
      const open = document.createElement('a'); open.className = 'tour-action'; open.href = '#account-team'; open.textContent = 'Open Your team';
      open.dataset.control = 'deletion-team';
      open.addEventListener('click', () => { viewShow('team'); teamEl.tabIndex = -1; teamEl.focus?.({ preventScroll: true }); });
      controls.push(open);
    }
    controls.push(button(DELETION_KEEP, () => { setStatus('Your account is unchanged.'); deletionIdle(supabase); }));
    deletionShow(...parts, deletionRow(...controls));
  }
  function deletionIdle(supabase) {
    const start = button('Delete my account', () => deletionConfirm(supabase));
    start.classList.add('tour-action-danger');
    deletionShow(deletionRow(start));
  }
  function deletionConfirm(supabase) {
    const ticket = deskVersion;
    const field = document.createElement('div'); field.className = 'veylet-form deletion-reason';
    // The reason is a field under a consequence, not a continuation of it.
    // Spacing is set here because style.css is not this pass's to change.
    field.setAttribute('style', 'margin: 16px 0 18px');
    const label = document.createElement('label');
    const text = document.createElement('span'); text.textContent = 'Reason (optional)';
    const reason = document.createElement('textarea');
    reason.rows = 2; reason.maxLength = 400; reason.name = 'reason';
    label.append(text, reason); field.append(label);
    const remove = button('Delete my account', async () => {
      if (remove.disabled || deletionBusy) return;
      deletionBusy = true; remove.disabled = true; keep.disabled = true;
      setStatus('Requesting account deletion…');
      const given = String(reason.value || '').trim();
      const reply = await settled(supabase.rpc('request_account_deletion', given ? { p_reason: given } : {}));
      deletionBusy = false;
      if (ticket !== deskVersion) return;
      if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in and check whether the deletion was requested.'); return; }
      if (failed(reply)) {
        // An owner whose office still has teammates hands it over or removes them first. Only the
        // refusal that names that case says so ('shared ownership requires reviewed transfer' is one
        // message for many conditions and keeps the words below); files left under this account
        // after handing an office over are the server's own sentence, said as it is.
        const said = String((reply.value?.error || reply.error || {}).message || '').trim();
        const words = said.toLowerCase();
        if (words.includes(DELETION_TEAM_FIRST.toLowerCase().replace(/\.$/, ''))) { deletionTeamFirst(supabase); return; }
        if (words.includes('workspace you handed over')) {
          const sentence = said.charAt(0).toUpperCase() + said.slice(1) + (/[.!?]$/.test(said) ? '' : '.');
          setStatus(sentence); deletionUnavailable(supabase, sentence); return;
        }
        setStatus('The deletion request was not confirmed. Check again before asking a second time.');
        deletionUnavailable(supabase, 'The deletion request was not confirmed. Check again before asking a second time.');
        return;
      }
      setStatus('Deletion requested. We complete it within 30 days.');
      await renderDeletion(supabase, deskVersion);
    });
    remove.classList.add('tour-action-danger');
    remove.dataset.armed = 'true';
    const keep = button(DELETION_KEEP, () => { setStatus('Your account is unchanged.'); deletionIdle(supabase); });
    // The confirmation names what is being deleted before it says what follows.
    const parts = [deletionNote(DELETION_CONFIRM), field, deletionRow(remove, keep)];
    if (currentUserEmail) parts.unshift(deletionNote('Delete the account for ' + currentUserEmail + '?', 'contact-note deletion-which'));
    deletionShow(...parts);
  }
  function deletionRequested(supabase, when) {
    const ticket = deskVersion;
    const stop = button('Cancel deletion', async () => {
      if (stop.disabled || deletionBusy) return;
      deletionBusy = true; stop.disabled = true;
      setStatus('Cancelling the deletion request…');
      const reply = await settled(supabase.rpc('cancel_account_deletion'));
      deletionBusy = false;
      if (ticket !== deskVersion) return;
      if (sessionGone(reply)) { showSignedOut('Your sign-in has expired. Sign in and check whether the deletion was cancelled.'); return; }
      if (failed(reply)) {
        setStatus('The cancellation was not confirmed. Check again before retrying.');
        deletionUnavailable(supabase, 'The cancellation was not confirmed. Check again before retrying.');
        return;
      }
      setStatus('Deletion request cancelled.');
      await renderDeletion(supabase, deskVersion);
    });
    deletionShow(deletionNote('Deletion requested ' + when + '. Cancel before removal starts.'),
      deletionRow(stop));
  }
  async function renderDeletion(supabase, ticket) {
    if (!deletionPanel) return;
    deletionPanel.setAttribute('aria-busy', 'true');
    deletionShow(deletionNote('Checking whether a deletion has been requested…'));
    const result = await settled(supabase.rpc('get_account_deletion'));
    if (ticket !== deskVersion) return;
    deletionPanel.setAttribute('aria-busy', 'false');
    if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in again to check your deletion request.'); return; }
    if (failed(result)) {
      deletionUnavailable(supabase, 'Deletion status is unavailable, so this page cannot say whether one has been asked for. Nothing was requested or cancelled by checking.');
      return;
    }
    const row = firstRow(result.value?.data);
    // No row is an account with nothing requested. A row this page cannot read
    // is not one, so it may not become the offer to delete.
    if (row === null || row === undefined) { deletionIdle(supabase); return; }
    if (typeof row !== 'object' || !DELETION_STATUSES.includes(row.status)) {
      deletionUnavailable(supabase, 'Deletion status could not be read. Check again before asking for a deletion.');
      return;
    }
    if (row.status === 'processing') {
      deletionShow(deletionNote('Deletion is in progress. Account access is paused while Veylet completes removal. Contact Veylet support if you need an update.'));
      return;
    }
    if (row.status !== 'requested') { deletionIdle(supabase); return; }
    const when = planDate(row.requested_at);
    if (!when) {
      deletionUnavailable(supabase, 'A deletion has been requested, but its date could not be read. Check again, or ask Veylet support before anything else.');
      return;
    }
    deletionRequested(supabase, when);
  }

  /* ---- Render status on a space ------------------------------------------
   * Where a space's capture is between the phone and a walkthrough, in the words
   * of the render-status contract (property-3d-studio
   * docs/render-status-contract-20260925.md), which the app shows too. One answer per
   * workspace with a space on this desk: list_workspace_render_status (migration
   * 20260925110000_render_status.sql, not yet released): { active, spaces: [{
   * property_id, job }] }, each job with the customer's state as the server decides it
   * (uploading, waiting, rendering, ready_for_review, live, needs_recapture, retrying,
   * failed; an older backend's studio_check is the automatic quality gate, drawn as
   * Rendering, step 5 of 5, with no percentage or time it did not send), its queue
   * position and typical start, its
   * step of five, percentage and time left, whether its render has gone quiet for 3
   * minutes (stale), its attempt, the room and reason to recapture, its walkthrough
   * and its super fast due time. Every one of those is the server's: nothing here counts
   * down, fills in or guesses, and a value that did not arrive is left out. The
   * filled action belongs to whoever acts next, so it appears only when that is the
   * reader.
   * Live updates: capture_jobs is closed to members (no select grant, no policy and no
   * Realtime publication), so a Realtime subscription would hear nothing. While the
   * answer says a capture is active (uploading, queued or rendering) the desk reads it
   * again every 10 s, and stops when none is, the tab is hidden, or the read keeps
   * failing. A change of state or step is said once, in its own polite live region.
   * Before the backend has the function (PGRST202) the desk reads exactly as it did.
   */
  const renderStatusEl = document.getElementById('account-render-status');
  const renderLiveEl = document.getElementById('account-render-live');
  const RENDER_POLL_MS = 10000;
  const RENDER_POLL_TRIES = 3;
  const RENDER_ATTEMPTS = 2;
  const RENDER_STEPS = ['Preparing photos', 'Lining up camera positions', 'Building your 3D walkthrough', 'Packing it for phones', 'Checking quality'];
  // The server's state (capture_render_state) to what this page draws.
  // No person checks a walkthrough: an older answer's studio_check is step 5, Checking quality.
  const RENDER_SERVER_STATES = { uploading: 'uploading', waiting: 'waiting', rendering: 'rendering', studio_check: 'checking',
    ready_for_review: 'ready', live: 'live', paused: 'paused', needs_recapture: 'recapture', retrying: 'retrying', failed: 'failed' };
  // `paused` (draft 20260926142000): the approved walkthrough's link exists and its sharing is
  // paused (tours.share_paused_at). Not the queue's hold {reason: 'paused'}, the global render
  // pause, which keeps its own waiting line.
  const RENDER_TITLES = { uploading: 'Uploading', waiting: 'Waiting to render', rendering: 'Rendering',
    ready: 'Ready for your review', live: 'Live', paused: 'Paused', recapture: 'Needs recapture', retrying: 'Retrying', failed: 'Failed',
    stale: 'Still working — checking in' };
  // Whose turn it is, beside the state: rendering is automatic; a failure is Veylet support's.
  const RENDER_TURNS = { uploading: 'Sending from your phone', waiting: 'Automatic', rendering: 'Automatic',
    ready: 'Your turn', recapture: 'Your turn', retrying: 'Automatic', failed: 'Veylet support', stale: 'Automatic' };
  // Active, when an answer does not say: the desk keeps reading while one of these is on it.
  const RENDER_ACTIVE = ['uploading', 'waiting', 'rendering', 'retrying', 'stale'];
  const RENDER_EXPRESS = ['waiting', 'rendering', 'retrying', 'stale'];
  const RENDER_SUPPORT_CONTACT = 'mailto:support@veylet.com';
  const RECAPTURE_ALLOWANCE_WORDS = 'This failed attempt uses no rooms. A later accepted new capture uses its counted rooms. Only a correction or reprocessing of the same walkthrough, or a permitted whole recapture containing every original room, keeps the same link and uses no rooms. A partial named-room recapture is not a waiver.';
  // Per property: the element in its space the status is drawn into, and the older
  // "no package yet" sentence the status replaces once it can be read.
  const renderSlots = new Map(), renderEmpty = new Map(), renderHandoff = new Map();
  let activeCaptureDialog = null;
  function closeCaptureHandoffDialog() {
    if (!activeCaptureDialog) return;
    const { dialog, opener, onKeyDown } = activeCaptureDialog;
    activeCaptureDialog = null;
    try { document.removeEventListener?.('keydown', onKeyDown); } catch { /* ignore */ }
    try { if (dialog.open && typeof dialog.close === 'function') dialog.close(); } catch { /* ignore */ }
    dialog.open = false; dialog.hidden = true;
    dialog.remove?.();
    opener?.focus?.({ preventScroll: true });
  }
  function openCaptureHandoffDialog(space, opener) {
    if (!space?.id || APP_MODE) return;
    closeCaptureHandoffDialog();
    const handoffUrl = 'https://veylet.com/open/capture?space=' + encodeURIComponent(space.id);
    const titleText = space.title || 'Untitled space';
    const dialog = document.createElement('dialog');
    dialog.className = 'capture-handoff-dialog';
    dialog.setAttribute('aria-modal', 'true');
    const titleId = 'capture-handoff-title-' + String(space.id).replace(/[^a-zA-Z0-9_-]/g, '');
    dialog.setAttribute('aria-labelledby', titleId);

    const card = document.createElement('div');
    card.className = 'capture-handoff-card';

    const head = document.createElement('div');
    head.className = 'capture-handoff-head';
    const eyebrow = document.createElement('p');
    eyebrow.className = 'capture-handoff-eyebrow';
    eyebrow.textContent = 'iPhone handoff';
    const closeBtn = button('Close', () => closeCaptureHandoffDialog());
    closeBtn.className = 'tour-action capture-handoff-close';
    closeBtn.dataset.control = 'capture-dialog-close';
    closeBtn.setAttribute('aria-label', 'Close');
    head.append(eyebrow, closeBtn);

    const heading = document.createElement('h2');
    heading.id = titleId;
    heading.className = 'capture-handoff-title';
    heading.textContent = 'Capture ' + titleText + ' on iPhone';

    const note = document.createElement('p');
    note.className = 'capture-handoff-note';
    note.textContent = 'Point your iPhone camera at this code to open this space in the Veylet app.';

    const qrWrap = document.createElement('div');
    qrWrap.className = 'capture-handoff-qr-wrap';
    let svg = '';
    try {
      svg = window.VeyletQR?.svg ? window.VeyletQR.svg(handoffUrl, { label: 'QR code that opens ' + titleText + ' in the Veylet iPhone app' }) : '';
    } catch { svg = ''; }
    if (/^<svg[\s>]/.test(svg)) {
      const code = document.createElement('div');
      code.className = 'tour-qr-code capture-handoff-qr';
      code.innerHTML = svg;
      qrWrap.append(code);
    } else {
      const fallbackLink = document.createElement('a');
      fallbackLink.className = 'tour-action capture-handoff-fallback';
      fallbackLink.href = handoffUrl;
      fallbackLink.dataset.control = 'capture-dialog-link';
      fallbackLink.textContent = 'Open capture link';
      qrWrap.append(fallbackLink);
    }

    const statusLine = document.createElement('p');
    statusLine.className = 'capture-handoff-status';
    statusLine.setAttribute('role', 'status');
    statusLine.hidden = true;

    const actions = document.createElement('div');
    actions.className = 'capture-handoff-actions';
    const copyBtn = button('Copy capture link', async () => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(handoffUrl);
          statusLine.textContent = 'Capture link copied. Open it on your iPhone to capture ' + titleText + '.';
        } else {
          statusLine.textContent = handoffUrl;
        }
      } catch {
        statusLine.textContent = handoffUrl;
      }
      statusLine.hidden = false;
    });
    copyBtn.className = 'tour-action';
    copyBtn.dataset.control = 'capture-dialog-copy';

    const storeLink = document.createElement('a');
    storeLink.className = 'text-link capture-handoff-store';
    storeLink.href = APP_STORE_URL;
    storeLink.dataset.control = 'capture-dialog-store';
    storeLink.textContent = 'Get Veylet on the App Store';
    actions.append(copyBtn, storeLink);

    card.append(head, heading, note, qrWrap, actions, statusLine);
    dialog.append(card);

    const onKeyDown = event => {
      if (event?.key === 'Escape') { event.preventDefault?.(); closeCaptureHandoffDialog(); }
    };
    dialog.addEventListener('cancel', event => { event?.preventDefault?.(); closeCaptureHandoffDialog(); });
    dialog.addEventListener('click', event => { if (event?.target === dialog) closeCaptureHandoffDialog(); });
    document.addEventListener?.('keydown', onKeyDown);

    const host = document.body || home || document.documentElement;
    host?.append?.(dialog);
    activeCaptureDialog = { dialog, opener: opener || null, onKeyDown };
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else { dialog.hidden = false; dialog.open = true; }
    closeBtn.focus?.({ preventScroll: true });
  }
  // Per job: the state and step last shown, so a change is said once. Kept across
  // desk reloads; cleared on sign-out.
  const renderSaid = new Map();
  // Recapture steps a person opened, kept open across redraws.
  const renderOpen = new Set();
  // Tours a capture finished into that this desk reloaded once to look for.
  const renderAsked = new Set();
  // Reviews answered approved (get_tour_review): the tour card then owns sharing.
  const renderApproved = new Set();
  let render = null, renderVersion = 0, renderTimer = null, renderPrimed = false, renderGuideSaid = '', renderPendingReview = null;

  function renderInt(value, min, max) { return Number.isInteger(value) && value >= min && value <= max ? value : null; }
  function renderTime(value) { const at = Date.parse(value || ''); return Number.isNaN(at) ? null : at; }
  function renderOrdinal(value) {
    const tens = value % 100, ones = value % 10;
    return value + (tens >= 11 && tens <= 13 ? 'th' : ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th');
  }
  function renderMinutes(count) { return count + (count === 1 ? ' minute' : ' minutes'); }
  // "About 12 minutes left": the server's eta_seconds, rounded up to the minute.
  function renderDuration(seconds) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    if (minutes < 60) return renderMinutes(minutes);
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    return hours + (hours === 1 ? ' hour' : ' hours') + (rest ? ' ' + renderMinutes(rest) : '');
  }
  // The rooms to capture again, each with its plain reason and the gate rule that named it:
  // capture_recapture_reasons (20260926110000) answers an ARRAY of {room, reason, rule?}
  // (room may be null; rule is present when the gate report names one). An older row
  // answers one {room, reason} object, which reads as a list of one. Up to 20 rooms (the server's cap), each once.
  const RENDER_FIX_RULES = ['ai_visual', 'coverage', 'few_views', 'floaters', 'no_depth', 'no_floor', 'no_frames', 'not_connected',
    'not_property', 'phone_budget', 'photo_match', 'upload_limits'];
  function renderRooms(value) {
    const entries = Array.isArray(value) ? value.slice(0, 20) : value ? [value] : [];
    const rooms = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object' || typeof entry.reason !== 'string' || !entry.reason.trim() || entry.reason.length > 240) continue;
      const room = typeof entry.room === 'string' && entry.room.trim() && entry.room.length <= 80 ? entry.room.trim() : null;
      const rule = RENDER_FIX_RULES.includes(entry.rule) ? entry.rule : null;
      const reason = entry.reason.trim().replace(/[.\s]+$/, '');
      if (rooms.some(other => other.room === room && other.reason === reason)) continue;
      rooms.push({ room, reason, rule });
    }
    return rooms;
  }
  /*
   * Why a queued capture waits (migration 20260926110000, hold): admission (the account
   * waits for a rendering place), paused (new renders are paused for everyone),
   * weekly_limit (this week's renders are used; the next starts at until), or
   * trial_limit (Release 16 free-trial GPU guardrail). The job stays Waiting to render
   * with no failure; legacy start_plan_now/message fields are ignored (Apple 3.1.1 safe).
   */
  const RENDER_HOLDS = ['admission', 'paused', 'weekly_limit', 'trial_limit'];
  function renderTrialStartDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
    return value;
  }
  function renderTrialLimitWords(hold) {
    const iso = hold && hold.planStartsOn ? hold.planStartsOn + 'T02:00:00Z' : '';
    const day = iso ? window.VeyletSharing?.hostingDate?.(iso) || '' : '';
    return 'This render is waiting for your plan to start.' + (day ? ' Paid rendering continues on ' + day + '.' : '');
  }
  function renderHold(value) {
    if (!value || typeof value !== 'object' || !RENDER_HOLDS.includes(value.reason)) return null;
    if (value.reason === 'trial_limit') return { reason: 'trial_limit', until: null, planStartsOn: renderTrialStartDay(value.plan_starts_on) };
    return { reason: value.reason, until: value.reason === 'weekly_limit' && renderTime(value.until) !== null ? value.until : null };
  }
  function renderHoldWords(hold) {
    if (hold.reason === 'admission') return 'We’ll start your render as soon as a rendering place opens for your account.';
    if (hold.reason === 'paused') return 'Rendering is paused for a moment. Yours keeps its place in line.';
    if (hold.reason === 'trial_limit') return renderTrialLimitWords(hold);
    const day = hold.until ? window.VeyletSharing?.hostingDate?.(hold.until) || '' : '';
    return 'You’ve used this week’s renders. ' + (day ? 'This one starts on ' + day + '.' : 'This one starts as soon as the week allows another.');
  }
  /*
   * The quality check's advice (review_flags: [{room, reason}], 20260926110000): areas
   * worth a look before sharing, shown in the review above Approve and share. Advice
   * only: approving is never blocked by it. The member read names the gate's reason
   * sentence (written for a recapture), so each is mapped to a short plain line by its
   * rule when one is sent, else by the gate's own words; anything else reads "worth a
   * closer look".
   */
  const REVIEW_FLAG_WORDS = {
    photo_match: 'some areas may look blurry',
    coverage: 'some corners may be missing',
    few_views: 'few photos were taken here, so detail may be thin',
    floaters: 'there may be stray smudges in the air',
    no_floor: 'the floor may be hard to walk on',
    not_connected: 'walking on to the next room may not work',
    ai_visual: 'an automatic check noticed something to look at',
  };
  const REVIEW_FLAG_REASONS = [['few_views', /too few photos/i], ['coverage', /not photographed/i], ['photo_match', /does not match the photos/i],
    ['floaters', /stray smudges/i], ['no_floor', /clear floor to walk on/i], ['not_connected', /clear path on the floor/i], ['ai_visual', /automatic visual check/i]];
  function reviewFlagLines(flags) {
    if (!Array.isArray(flags)) return [];
    const lines = [];
    for (const flag of flags.slice(0, 20)) {
      if (!flag || typeof flag !== 'object') continue;
      const rule = Object.prototype.hasOwnProperty.call(REVIEW_FLAG_WORDS, flag.rule) ? flag.rule
        : (REVIEW_FLAG_REASONS.find(([, words]) => words.test(String(flag.reason || ''))) || [])[0];
      const words = REVIEW_FLAG_WORDS[rule] || 'worth a closer look';
      const room = typeof flag.room === 'string' ? flag.room.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
      const line = room ? room + ': ' + words : words.charAt(0).toUpperCase() + words.slice(1);
      if (!lines.includes(line)) lines.push(line);
    }
    return lines;
  }
  // Per walkthrough: the latest advice from the render answer, and the review form's slot for it.
  const reviewFlags = new Map(), reviewFlagSlots = new Map();
  function paintReviewFlags(slot, flags) {
    const lines = reviewFlagLines(flags);
    // Each render read repaints nothing that has not changed, so a reader keeps their place.
    const signature = lines.join('\n');
    if (slot.dataset.flags === signature) return;
    slot.dataset.flags = signature;
    if (!lines.length) { slot.hidden = true; slot.replaceChildren(); return; }
    slot.className = 'tour-flags';
    const title = document.createElement('p'); title.className = 'tour-flags-title'; title.textContent = 'Worth a look before you share';
    const list = document.createElement('ul'); list.className = 'tour-flags-list';
    for (const text of lines) { const item = document.createElement('li'); item.textContent = text; list.append(item); }
    const note = document.createElement('p'); note.className = 'tour-flags-note'; note.textContent = 'Open the preview to check these areas. They never stop you approving.';
    slot.replaceChildren(title, list, note); slot.hidden = false;
  }
  /*
   * Offer 2026-11-11.1: what approving this tour uses, before the member approves it: "This uses 8
   * of your 30 rooms." The count is the server's (capture_render_status_json walkthroughs_used, which
   * carries the counted rooms under its old name; docs/offer-rooms-contract-20261111.md, section 6),
   * and "your 30" is the included limit of the last capacity answer; without one the line says only
   * the count. Rooms not counted yet (null) say nothing.
   */
  function renderRoomsUse(job, workspaceID = null) {
    const used = renderInt(job?.walkthroughs_used, 1, 1000);
    // A missing room list can still carry the server's fixed charge; a malformed list/count is not trusted.
    if (used === null || (job?.rooms != null && renderInt(job.rooms, 0, 1000) === null)) return '';
    const matchingPlan = workspaceID && workspaceID === planRoomsWorkspaceID && planRoomsLimit !== null;
    // A capture still on its way is not charged: the rooms count against the allowance
    // only at first approval (offer-rooms-contract §3).
    const prefix = RENDER_ACTIVE.includes(job?.state) || job?.state === 'studio_check' ? 'If approved as a new walkthrough, this uses ' : 'This uses ';
    if (job?.allowance_unit !== 'room' && (job?.allowance_unit || !matchingPlan)) return prefix + used + ' of your allowance.';
    return matchingPlan ? prefix + used + ' of your ' + planRoomsLimit + ' rooms.'
      : prefix + used + (used === 1 ? ' room.' : ' rooms.');
  }
  // Per walkthrough: the rooms line from its capture, and the review form's slot for it.
  const reviewUnits = new Map(), reviewUnitSlots = new Map();
  // A capacity answer that arrives after the lines were drawn restates them with "of your N":
  // redrawing the render status repaints each capture's line and its review's.
  function planRoomsLimitSet(limit, workspaceID = null) {
    const next = Number.isInteger(limit) && limit > 0 ? limit : null;
    const nextWorkspace = next !== null && typeof workspaceID === 'string' ? workspaceID : null;
    if (next === planRoomsLimit && nextWorkspace === planRoomsWorkspaceID) return;
    planRoomsLimit = next; planRoomsWorkspaceID = nextWorkspace;
    renderDraw();
  }
  function paintReviewUnits(slot, words) {
    if (slot.textContent === (words || '') && slot.hidden === !words) return;
    slot.textContent = words || ''; slot.hidden = !words;
  }
  function reviewUnitsFor(tourID, words) {
    reviewUnits.set(tourID, words);
    const slot = reviewUnitSlots.get(tourID);
    if (slot) paintReviewUnits(slot, words);
  }
  function reviewFlagsFor(tourID, flags) {
    reviewFlags.set(tourID, flags);
    const slot = reviewFlagSlots.get(tourID);
    if (slot) paintReviewFlags(slot, flags);
  }
  function renderJobValid(job) {
    return Boolean(job) && typeof job === 'object' && typeof job.job_id === 'string' && Boolean(job.job_id) && typeof job.state === 'string';
  }
  // One answer: which spaces the server spoke for, each with its latest capture or none.
  function renderAnswer(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.spaces)) return null;
    if (!data.spaces.every(entry => entry && typeof entry === 'object' && typeof entry.property_id === 'string'
      && (entry.job === null || (entry.job && typeof entry.job === 'object')))) return null;
    return { active: typeof data.active === 'boolean' ? data.active : null, spaces: new Map(data.spaces.map(entry => [entry.property_id, entry.job])) };
  }
  // The customer's state for one capture, as the server decided it. A state this page
  // does not know says nothing rather than something it guessed.
  function renderView(job, desk) {
    const key = RENDER_SERVER_STATES[job.state];
    if (!key) return null;
    const step = renderInt(job.step, 1, RENDER_STEPS.length);
    const allowed = renderInt(job.attempts_allowed, 1, 10) || RENDER_ATTEMPTS;
    const due = renderTime(job.express_due_at);
    const express = job.express === true && due !== null && due > Date.now() ? job.express_due_at : null;
    const tourID = typeof job.tour_id === 'string' && job.tour_id ? job.tour_id : null;
    let view;
    if (key === 'uploading') view = { key, pct: renderInt(job.progress_pct, 0, 100) };
    // A held job stays Waiting to render; the hold replaces its place in line and minutes.
    else if (key === 'waiting') {
      const hold = renderHold(job.hold, desk?.properties?.get?.(job.property_id)?.workspace_id || null);
      view = hold ? { key, position: null, wait: null, hold } : { key, position: renderInt(job.queue_position, 1, 100000), wait: renderInt(job.typical_start_minutes, 1, 100000) };
    }
    // A render that has not checked in for 3 minutes (the server's stale) shows no live progress.
    else if (key === 'rendering') view = job.stale === true ? { key: 'stale', step }
      : { key, step, pct: renderInt(job.progress_pct, 0, 100), eta: renderInt(job.eta_seconds, 0, 7 * 86400) };
    // The automatic quality gate: step 5, and nothing the server did not send.
    else if (key === 'checking') view = { key: 'rendering', step: RENDER_STEPS.length, pct: null, eta: null };
    else if (key === 'retrying') view = { key, attempt: renderInt(job.attempt, 1, allowed), allowed };
    // Approved and not yet shared: the walkthrough's card below owns the next step.
    else if (key === 'ready') view = tourID && renderApproved.has(tourID) ? null : { key, tour: tourID };
    // A paused link is not live: the walkthrough's card says Paused and owns Resume.
    // A live row that says share_paused (or a server before the draft, when the tour itself says so) is paused.
    else if (key === 'live' && (job.share_paused === true || (tourID && sharePaused(desk?.tours?.get(tourID))))) view = { key: 'paused', tour: tourID };
    else if (key === 'live' || key === 'paused') view = { key, tour: tourID };
    else if (key === 'recapture') view = { key, rooms: renderRooms(job.recapture) };
    else view = { key };
    if (view && express && !APP_MODE && RENDER_EXPRESS.includes(view.key)) view.express = express;
    // What approving uses; never on a card that says nothing was used (Failed, Needs recapture).
    if (view && !['failed', 'recapture'].includes(view.key)) { const units = renderRoomsUse(job, desk?.properties?.get?.(job.property_id)?.workspace_id); if (units) view.units = units; }
    return view;
  }
  function renderStepWords(step) { return 'Step ' + step + ' of ' + RENDER_STEPS.length + ': ' + RENDER_STEPS[step - 1] + '.'; }
  // What the live region says when a capture changes state or step.
  function renderSpoken(view) {
    switch (view.key) {
      case 'waiting': return 'Waiting to render.' + (view.hold ? ' ' + renderHoldWords(view.hold) : view.position ? ' You’re ' + renderOrdinal(view.position) + ' in line.' : '');
      case 'rendering': return view.step ? 'Rendering, step ' + view.step + ' of ' + RENDER_STEPS.length + ': ' + RENDER_STEPS[view.step - 1] + '.' : 'Rendering.';
      case 'retrying': return 'Retrying' + (view.attempt ? ' (attempt ' + view.attempt + ' of ' + view.allowed + ').' : '.');
      case 'failed': return 'Failed. Contact Veylet support; no rooms were used.';
      default: return RENDER_TITLES[view.key] + '.';
    }
  }
  function renderSignature(view) { return view ? [view.key, view.step || '', view.attempt || '', view.hold?.reason || ''].join('|') : ''; }
  function renderMeter(pct, label) {
    const meter = annualNode('div', 'render-meter');
    const bar = document.createElement('progress'); bar.className = 'render-progress';
    bar.max = 100; bar.value = pct; bar.setAttribute('aria-label', label);
    // The control speaks the value; the same figure beside it is for the eye only.
    const shown = annualNode('span', 'render-pct', pct + '%'); shown.setAttribute('aria-hidden', 'true');
    meter.append(bar, shown);
    return meter;
  }
  function renderStepList(current) {
    const list = annualNode('ol', 'render-steps'); list.setAttribute('aria-label', 'Render steps');
    RENDER_STEPS.forEach((label, index) => {
      const number = index + 1, state = number < current ? 'done' : number === current ? 'current' : 'next';
      const item = annualNode('li'); item.dataset.step = state;
      const mark = annualNode('span', 'render-mark'); mark.setAttribute('aria-hidden', 'true');
      const words = annualNode('span', 'render-step-label', label);
      if (state === 'current') item.setAttribute('aria-current', 'step');
      if (state === 'done') words.append(annualNode('span', 'render-sr', ' (done)'));
      item.append(mark, words); list.append(item);
    });
    return list;
  }
  function renderContact(row, filled) {
    const link = annualNode('a', 'tour-action' + (filled ? ' tour-action-primary' : ''), 'Contact Veylet support');
    const reference = String(row.job_id).slice(0, 8);
    link.href = RENDER_SUPPORT_CONTACT + '?subject=' + encodeURIComponent('Veylet render · capture ' + reference)
      + '&body=' + encodeURIComponent('Capture reference: ' + reference + '\n\nLeave out street addresses and access details.');
    link.dataset.control = 'contact';
    return link;
  }
  // One room to capture again: why, then the action. The capture happens in the app,
  // so the button opens the steps there; the first room's is the filled one.
  function renderRoom(row, room, index, spaceTitle) {
    const item = annualNode('li', 'render-room');
    // Without a room named, the reason stands alone and the space is what is captured again.
    item.append(annualNode('p', 'render-line', (room.room ? room.room + ': ' : '') + room.reason + '.'));
    const key = row.job_id + '|' + index;
    const how = annualNode('p', 'render-how', 'On your iPhone, open the Veylet app and choose ' + spaceTitle + '. It shows Needs recapture there too: ' +
      (room.room ? 'choose Recapture ' + room.room + ', capture the room again' : 'capture it again') + ' and send it.');
    how.id = 'render-how-' + String(row.job_id).slice(0, 8) + '-' + index; how.hidden = !renderOpen.has(key);
    const open = button('Recapture ' + (room.room || spaceTitle), () => {
      const shown = how.hidden;
      how.hidden = !shown; open.setAttribute('aria-expanded', String(shown));
      if (shown) renderOpen.add(key); else renderOpen.delete(key);
    });
    if (index === 0) open.className = 'tour-action tour-action-primary';
    open.setAttribute('aria-expanded', String(!how.hidden)); open.setAttribute('aria-controls', how.id);
    open.dataset.control = 'recapture-' + index;
    const actions = annualNode('p', 'render-actions'); actions.append(open);
    // The gate rule's own help: what went wrong and how to capture it better.
    if (room.rule) {
      const help = document.createElement('a'); help.className = 'text-link render-fix';
      help.href = (APP_MODE ? '/app/help/fix/' : '/help/fix/') + room.rule; help.textContent = 'How to fix this';
      help.dataset.control = 'recapture-help-' + index; actions.append(help);
    }
    item.append(actions, how);
    return item;
  }
  function renderBlock(view, row, spaceTitle, canReview) {
    const block = annualNode('div', 'render-block'); block.dataset.state = view.key; block.dataset.job = row.job_id;
    const head = annualNode('div', 'render-head');
    // "Ready for your review" is said to whoever reviews; anyone else reads whose it is.
    const others = view.key === 'ready' && !canReview;
    head.append(annualNode('p', 'render-title', others ? 'Ready for review' : RENDER_TITLES[view.key]));
    const turn = others ? 'With the workspace owner' : RENDER_TURNS[view.key];
    if (turn) head.append(pill(turn, turn === 'Your turn' ? 'good' : 'busy'));
    block.append(head);
    const line = text => { const node = annualNode('p', 'render-line', text); block.append(node); return node; };
    const note = text => { const node = annualNode('p', 'render-note', text); block.append(node); return node; };
    const hasEta = view.eta !== null && view.eta !== undefined;
    // "Step 3 of 5: Building your 3D walkthrough. About 12 minutes left.", then the
    // server's percentage and the five steps; each part only when it was sent.
    const progress = label => {
      const words = [view.step ? renderStepWords(view.step) : '', hasEta ? 'About ' + renderDuration(view.eta) + ' left.' : ''].filter(Boolean);
      if (words.length) line(words.join(' '));
      if (view.pct !== null && view.pct !== undefined) block.append(renderMeter(view.pct, label));
      if (view.step) block.append(renderStepList(view.step));
    };
    switch (view.key) {
      case 'uploading':
        line('You can leave this page. If sending pauses, reopen Veylet on your phone to resume.');
        if (view.pct !== null) block.append(renderMeter(view.pct, 'Upload progress'));
        break;
      case 'waiting': {
        if (view.hold) {
          line(renderHoldWords(view.hold)).classList.add('render-hold');
          if (view.hold.reason === 'trial_limit') {
            const check = button('Check again', () => { if (render?.supabase) void loadDesk(render.supabase); });
            check.className = 'tour-action tour-action-primary'; check.dataset.control = 'render-check-again';
            const actions = annualNode('p', 'render-actions'); actions.append(check, renderContact(row, false)); block.append(actions);
          }
          break;
        }
        const words = [view.position ? 'You’re ' + renderOrdinal(view.position) + ' in line.' : '',
          view.wait ? 'Usually starts within ' + renderMinutes(view.wait) + '.' : ''].filter(Boolean);
        line(words.length ? words.join(' ') : 'Your capture is in line.');
        break;
      }
      case 'rendering':
        if (!view.step && !hasEta) line('Your walkthrough is being built.');
        progress('Render progress');
        break;
      case 'retrying':
        line('Rendering hit a snag; we’re retrying automatically' + (view.attempt ? ' (attempt ' + view.attempt + ' of ' + view.allowed + ').' : '.'));
        break;
      case 'stale':
        line('We haven’t heard from the renderer for a few minutes. Check again later, or contact Veylet support.');
        if (view.step) note('Last reported: step ' + view.step + ' of ' + RENDER_STEPS.length + ', ' + RENDER_STEPS[view.step - 1] + '.');
        break;
      case 'ready':
        if (canReview) {
          line('Open it, check each stop, then approve to share.');
          if (view.tour) {
            const review = button('Review walkthrough', () => renderReview(view.tour));
            review.className = 'tour-action tour-action-primary'; review.dataset.control = 'review';
            const actions = annualNode('p', 'render-actions'); actions.append(review); block.append(actions);
          }
        } else line('The workspace owner opens it, checks it stop by stop, then approves it to share.');
        break;
      case 'live':
        line(LIVE_LINE);
        break;
      case 'paused':
        line(PAUSED_LINE);
        // Whoever may share resumes it here; the link stays the same.
        if (canReview && view.tour && render?.supabase) {
          const resume = button('Resume sharing', async () => {
            if (resume.disabled) return;
            resume.disabled = true;
            const result = await settled(Promise.resolve().then(() => render.supabase.rpc('resume_tour_share', { p_tour_id: view.tour })));
            if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in and check whether sharing resumed.'); return; }
            if (failed(result)) { resume.disabled = false; setStatus('Resuming was not confirmed. Refresh the desk to check before retrying.'); return; }
            setStatus(RESUMED_SAID); await loadDesk(render.supabase);
          });
          resume.className = 'tour-action tour-action-primary'; resume.dataset.control = 'render-resume-share';
          const actions = annualNode('p', 'render-actions'); actions.append(resume); block.append(actions);
        }
        break;
      case 'recapture':
        if (view.rooms.length) {
          const rooms = annualNode('ul', 'render-rooms');
          view.rooms.forEach((room, index) => rooms.append(renderRoom(row, room, index, spaceTitle)));
          block.append(rooms);
        } else {
          line('Some of it needs capturing again. Ask Veylet support what to capture.');
          const actions = annualNode('p', 'render-actions'); actions.append(renderContact(row, true)); block.append(actions);
        }
        note(RECAPTURE_ALLOWANCE_WORDS);
        break;
      case 'failed': {
        line('Rendering could not finish. Contact Veylet support; no rooms were used.');
        const actions = annualNode('p', 'render-actions'); actions.append(renderContact(row, false)); block.append(actions);
        break;
      }
      default: break;
    }
    // Same due time, in the same words, as the space's super fast block.
    if (view.express) block.append(annualNode('p', 'render-express', 'Super fast: ready by ' + expressMoment(view.express) + ', or refunded'));
    if (view.units) block.append(annualNode('p', 'render-note render-units', view.units));
    return block;
  }
  // Only a read slower than 400 ms shows the shape of what is coming; a quick answer
  // (or a backend without the function) never flashes one.
  const RENDER_SKELETON_MS = 400;
  function renderSkeleton() {
    for (const legacy of renderEmpty.values()) legacy.hidden = true;
    for (const handoffRow of renderHandoff.values()) handoffRow.hidden = true;
    for (const slot of renderSlots.values()) {
      const block = annualNode('div', 'render-block render-loading');
      const head = annualNode('div', 'render-head'); head.append(skeletonBar(18, 'plan-skeleton render-skeleton'));
      const words = annualNode('p', 'render-line'); words.append(skeletonBar(58, 'plan-skeleton render-skeleton'));
      block.append(head, words, annualNode('span', 'render-sr', 'Checking render progress…'));
      slot.replaceChildren(block); slot.hidden = false; slot.setAttribute('aria-busy', 'true');
      delete slot.dataset.signature;
    }
  }
  function renderSay(text) {
    if (!renderStatusEl) return;
    renderStatusEl.textContent = text; renderStatusEl.hidden = !text;
  }
  function renderStop() { if (renderTimer) clearTimeout(renderTimer); renderTimer = null; }
  // Signed out: nothing about this account's captures stays on the page or in memory.
  function renderForget() {
    renderHide();
    renderSaid.clear(); renderOpen.clear(); renderAsked.clear(); renderApproved.clear(); reviewFlags.clear(); reviewUnits.clear();
    renderPrimed = false; renderGuideSaid = ''; renderPendingReview = null;
    if (renderLiveEl) renderLiveEl.textContent = '';
  }
  function renderHide() {
    renderStop(); renderVersion += 1; render = null;
    renderCovered = new Map(); chipsSync();
    for (const slot of renderSlots.values()) { slot.hidden = true; slot.replaceChildren(); slot.setAttribute('aria-busy', 'false'); delete slot.dataset.signature; }
    for (const legacy of renderEmpty.values()) legacy.hidden = false;
    for (const handoffRow of renderHandoff.values()) handoffRow.hidden = false;
    renderSlots.clear(); renderEmpty.clear(); renderHandoff.clear();
    renderSay('');
  }
  // The next step says whose turn it is when no walkthrough on the desk speaks for it yet.
  function renderGuide(views) {
    if (!render?.desk.guideFree) return;
    const found = key => views.find(entry => entry.view.key === key);
    const ready = found('ready'), recapture = found('recapture'), broken = found('failed');
    const moving = views.find(entry => RENDER_ACTIVE.includes(entry.view.key));
    const said = ready ? 'ready-' + ready.view.tour : recapture ? 'recapture' : broken ? 'failed' : moving ? (moving.view.key === 'uploading' ? 'uploading' : moving.view.hold ? 'held-' + moving.view.hold.reason : 'moving') : '';
    if (!said) {
      if (renderGuideSaid) { renderGuideSaid = ''; render.desk.restoreGuide?.(); }
      return;
    }
    if (said === renderGuideSaid) return;
    renderGuideSaid = said;
    if (ready) {
      const space = render.desk.properties.get(ready.propertyID);
      const canReview = ['owner', 'reviewer'].includes(render.desk.roles.get(space?.workspace_id));
      if (canReview) guide(ready.title + ' is ready for your review.', 'Open it, check each stop, then approve and share. Nobody else can see it until you do.', 'Review walkthrough', () => renderReview(ready.view.tour));
      else guide(ready.title + ' is ready for review.', 'The workspace owner opens it, checks each stop, then approves and shares it.');
      return;
    }
    if (said === 'held-trial_limit') {
      guide('Your capture is waiting to start.', renderTrialLimitWords(moving.view.hold) + ' Use Check again or Contact Veylet support on ' + moving.title + ' below.');
      return;
    }
    if (said.startsWith('held-')) { guide('Your capture is waiting to start.', renderHoldWords(moving.view.hold) + ' It shows on ' + moving.title + ' below.'); return; }
    if (said === 'recapture') {
      guide('Recapture what the quality check found.', 'What and why is on ' + recapture.title + ' below. This failed attempt uses no rooms; the complete allowance rule is shown there.', 'Show what to recapture', () => {
        spaceGo(recapture.propertyID);
        const slot = renderSlots.get(recapture.propertyID);
        (slot?.querySelector?.('[data-control="recapture-0"]') || slot)?.focus?.();
        slot?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
      });
    } else if (said === 'failed') guide('Rendering could not finish.', 'No rooms were used. Contact Veylet support from ' + broken.title + ' below.');
    else if (said === 'uploading') guide('Your capture is on its way.', 'Check ' + moving.title + ' below for upload progress.');
    else guide('Your walkthrough is being made automatically.', 'Its progress shows on ' + moving.title + ' below and updates by itself. You can leave this page; the render carries on.');
  }
  function renderDraw() {
    if (!render) return;
    const { desk } = render;
    const views = [], spoken = [];
    // A walkthrough whose space already says "Ready for your review" or "Live" shows no second chip.
    const covered = new Map();
    for (const [propertyID, slot] of renderSlots) {
      const space = desk.properties.get(propertyID);
      const answer = render.answers.get(space?.workspace_id);
      slot.setAttribute('aria-busy', 'false');
      // Unreadable, not yet in the backend, or a space the answer did not speak for: the
      // space reads as it did, never as empty.
      if (!answer?.spaces?.has(propertyID)) {
        slot.hidden = true; slot.replaceChildren(); delete slot.dataset.signature;
        if (renderEmpty.get(propertyID)) renderEmpty.get(propertyID).hidden = false;
        if (renderHandoff.get(propertyID)) renderHandoff.get(propertyID).hidden = false;
        continue;
      }
      const row = answer.spaces.get(propertyID);
      // The quality check's advice travels with the capture; its walkthrough's review shows it.
      if (row && typeof row === 'object' && typeof row.tour_id === 'string' && row.tour_id) {
        reviewFlagsFor(row.tour_id, row.review_flags); reviewUnitsFor(row.tour_id, renderRoomsUse(row, space?.workspace_id));
      }
      const view = row && renderJobValid(row) ? renderView(row, desk) : null;
      const title = space?.title || 'Untitled space';
      let signature, draw;
      if (view) {
        views.push({ view, propertyID, title });
        const canReview = ['owner', 'reviewer'].includes(desk.roles.get(space.workspace_id));
        if (view.tour && ['ready', 'live', 'paused'].includes(view.key)) covered.set(view.tour, view.key === 'ready' && !canReview ? 'Ready for review' : RENDER_TITLES[view.key]);
        signature = JSON.stringify([view, row.job_id, canReview, view.express ? expressMoment(view.express) : '']);
        draw = () => renderBlock(view, row, title, canReview);
        const said = renderSignature(view);
        if (renderPrimed && renderSaid.get(row.job_id) !== said) spoken.push(title + ': ' + renderSpoken(view));
        renderSaid.set(row.job_id, said);
      } else if (!row && desk.toursKnown && !desk.spacesWithTours.has(propertyID)) {
        signature = 'empty';
        draw = () => {
          if (APP_MODE) { const block = annualNode('div', 'render-block render-empty'); block.dataset.state = 'empty';
            block.append(annualNode('p', 'render-line', 'No capture sent yet. When you send one from the Veylet app, its progress shows here.')); return block; }
          const block = appCapture('render-block render-empty capture-app', 'No capture sent yet.', 'render-line', 'render-note'); block.dataset.state = 'empty'; return block;
        };
      }
      const legacy = renderEmpty.get(propertyID);
      if (legacy) legacy.hidden = Boolean(signature);
      const handoffRow = renderHandoff.get(propertyID);
      if (handoffRow) handoffRow.hidden = Boolean(view);
      if (!signature) { slot.hidden = true; slot.replaceChildren(); delete slot.dataset.signature; continue; }
      slot.hidden = false;
      if (slot.dataset.signature === signature) continue;
      // Redraw only what changed, and keep focus on the control a person was using.
      const active = document.activeElement;
      const control = active && slot.contains?.(active) ? active.dataset?.control : null;
      slot.replaceChildren(draw()); slot.dataset.signature = signature;
      if (control) slot.querySelector?.('[data-control="' + control + '"]')?.focus?.();
    }
    renderPrimed = true;
    renderCovered = covered; chipsSync();
    if (spoken.length && renderLiveEl) renderLiveEl.textContent = spoken.join(' ');
    renderGuide(views);
    if (spaceList && lastDesk?.properties && lastDesk?.rows && lastHostingRows !== undefined) {
      spaceIndexDraw(lastDesk.properties, lastDesk.rows, lastHostingRows, render.answers);
    }
    return views;
  }
  function renderSchedule(views) {
    renderStop();
    if (!render || render.failures >= RENDER_POLL_TRIES) return;
    if (typeof document.hidden === 'boolean' && document.hidden) return;
    // The server says whether anything is active; an answer that does not, the states drawn.
    const said = [...render.answers.values()].filter(answer => typeof answer?.active === 'boolean');
    const active = said.length ? said.some(answer => answer.active) : views.some(entry => RENDER_ACTIVE.includes(entry.view.key));
    if (!active) return;
    const state = render;
    renderTimer = setTimeout(() => { renderTimer = null; if (render === state) void renderRead(); }, RENDER_POLL_MS);
  }
  async function renderRead() {
    const state = render;
    if (!state) return;
    const version = ++renderVersion;
    const replies = await Promise.all(state.workspaceIDs.map(id =>
      settled(Promise.resolve().then(() => state.supabase.rpc('list_workspace_render_status', { p_workspace_id: id })))));
    if (render !== state || version !== renderVersion || state.ticket !== deskVersion) return;
    if (replies.some(sessionGone)) { showSignedOut('Your sign-in has expired. Sign in again to check your captures.'); return; }
    const answers = new Map();
    let missing = 0, unreadable = false;
    state.workspaceIDs.forEach((id, index) => {
      const reply = replies[index];
      // Before the backend has the function there is no render status; that is not an outage.
      if (missingFunction(reply)) { answers.set(id, null); missing += 1; return; }
      const answer = failed(reply) ? null : renderAnswer(reply.value?.data);
      if (answer) answers.set(id, answer);
      else { answers.set(id, state.answers?.get(id) ?? null); unreadable = true; }
    });
    if (missing === state.workspaceIDs.length) { renderHide(); return; }
    const first = !state.answers;
    state.answers = answers;
    // Offline is not an outage: the last status stays, says how old it is, and the
    // reads start again when the connection returns (the window's online event).
    if (unreadable && (offlineNow() || replies.some(networkFailed))) {
      renderSay(offlineWords(state.readAt || deskShownAt));
      if (offlineNow()) { renderDraw(); renderStop(); return; }
    }
    if (unreadable) {
      state.failures += 1;
      const when = state.readAt ? new Date(state.readAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
      if (!replies.some(networkFailed)) renderSay(first || !when ? 'Render progress couldn’t be checked. Your spaces are below; refresh spaces to try again.'
        : 'Render progress couldn’t be refreshed. Showing the update from ' + when + (state.failures >= RENDER_POLL_TRIES ? '. Refresh spaces to try again.' : '; trying again.'));
    } else { state.failures = 0; state.readAt = Date.now(); renderSay(''); }
    // A capture that finished into a tour this desk has not listed: read the desk
    // again, once, so the walkthrough to review is on it. Never over work in progress.
    const unseen = [...answers.values()].flatMap(answer => (answer?.spaces ? [...answer.spaces.values()] : []))
      .filter(job => renderJobValid(job) && ['ready_for_review', 'live'].includes(job.state)
        && typeof job.tour_id === 'string' && job.tour_id && !state.desk.tours.has(job.tour_id) && !renderAsked.has(job.tour_id));
    if (unseen.length && !deskDirty) {
      unseen.forEach(row => renderAsked.add(row.tour_id));
      void loadDesk(state.supabase); return;
    }
    renderSchedule(renderDraw());
  }
  // Read after the list is drawn; it never holds the list up.
  function renderStart(supabase, ticket, workspaceIDs, desk) {
    renderStop();
    render = null;
    if (!workspaceIDs.length) return;
    const state = { supabase, ticket, workspaceIDs, desk, answers: null, failures: 0, readAt: 0 };
    render = state;
    renderGuideSaid = '';
    setTimeout(() => { if (render === state && !state.answers) renderSkeleton(); }, RENDER_SKELETON_MS);
    void renderRead();
  }
  // Back to the tab, or a review answered: read again now rather than wait.
  function renderResume() {
    if (!render || renderTimer || (typeof document.hidden === 'boolean' && document.hidden)) return;
    render.failures = 0;
    void renderRead();
  }
  // "Review walkthrough": open its check on the tour below, or put the tour on the desk first.
  function renderReview(tourID, reload = true) {
    const open = reviewOpeners.get(tourID);
    if (open) { open(); return; }
    const item = render?.desk.items.get(tourID);
    if (item) { spaceGo(spaceOfTour.get(tourID)); item.tabIndex = -1; item.focus?.({ preventScroll: true }); item.scrollIntoView?.({ block: 'start', behavior: 'auto' }); return; }
    if (render && reload) { renderPendingReview = tourID; void loadDesk(render.supabase); }
  }

  // The tour list, with each tour's place in its walkthrough. A database without
  // the lineage columns yet answers "column does not exist" (42703); the desk then
  // reads the columns it always had, and every tour is version 1 of its own walkthrough.
  const TOUR_COLUMNS = 'id,status,property_id,created_by,created_at,share_token,storage_path';
  const LINEAGE_COLUMNS = 'walkthrough_id,revision,revision_of,superseded_at';
  // Paused sharing (the integrator lane's 2026092610xxxx migration): tours.share_paused_at
  // is set while a kept link is paused. A database without the column has no
  // pause_tour_share either, so the desk then offers no Pause and reads as before.
  const PAUSE_COLUMNS = 'share_paused_at';
  let pauseAvailable = false;
  // get_tour_view_stats, until an answer says the backend does not have it.
  let viewsAvailable = true;
  // get_tour_view_heatmap, until an answer says the backend does not have it (PGRST202).
  let heatAvailable = true;
  // get_listing_exports, until an answer says the backend does not have it (PGRST202).
  let exportsAvailable = true;
  // A read that named a column this database does not have: which group it was.
  function columnMissing(result) {
    const error = result?.value?.error;
    const words = String(error?.message || '');
    if (!error || !(String(error.code || '') === '42703' || /does not exist|could not find/i.test(words))) return null;
    return { pause: /share_paused_at/.test(words), lineage: /walkthrough_id|revision|superseded_at/.test(words) };
  }
  async function readTours(supabase) {
    const query = columns => settled(Promise.resolve().then(() => supabase.from('tours').select(columns).order('created_at', { ascending: false })));
    let lineage = true, pause = true, read;
    // At most one retry per optional group; an unnamed missing column drops the newest group first.
    for (let tries = 0; tries < 3; tries += 1) {
      read = await query([TOUR_COLUMNS, lineage && LINEAGE_COLUMNS, pause && PAUSE_COLUMNS].filter(Boolean).join(','));
      const missing = columnMissing(read);
      if (!missing || (!lineage && !pause)) break;
      if (pause && (missing.pause || !missing.lineage)) pause = false;
      else lineage = false;
    }
    pauseAvailable = pause && !failed(read);
    return read;
  }

  // Clear the desk for a fresh draw: the plan's rows that are coming, the next step
  // while it is worked out, and an empty list. Returns the new desk's ticket.
  /*
   * The main office (draft 20260926127000_primary_workspace.sql, not released). Every sign-up
   * has a personal workspace, so someone invited into an office belongs to two. The desk shows
   * first the workspace get_primary_workspace() names, and hides a membership whose computed
   * is_empty_personal is true (the caller's own empty workspace while they belong to another).
   * set_primary_workspace changes it. A backend without them (PGRST202, or the column
   * unknown: 42703) reads as before: all active memberships, in the order they came.
   */
  let primaryFields = null;
  let primarySupported = false;
  function missingColumn(result, name) {
    const error = result?.value?.error || result?.error || null;
    return Boolean(error) && (String(error.code || '') === '42703' || String(error.code || '') === 'PGRST204' || new RegExp(name).test(String(error.message || '')));
  }
  async function readMemberships(supabase) {
    const read = columns => settled(supabase.from('memberships').select(columns).eq('user_id', currentUserId).eq('status', 'active'));
    if (primaryFields === false) return read('workspace_id,role,status');
    const answer = await read('workspace_id,role,status,is_empty_personal');
    if (failed(answer) && !sessionGone(answer) && missingColumn(answer, 'is_empty_personal')) { primaryFields = false; return read('workspace_id,role,status'); }
    if (!failed(answer)) primaryFields = true;
    return answer;
  }
  // The memberships the desk uses, main office first; the empty personal one left out.
  // Office labels (launch review #3): with more than one workspace, each space and each hosting
  // line says whose office it is, from workspaces.name (no name, no label).
  const officeNames = new Map();
  const officeOfProperty = new Map();
  // Every property's workspace, named or not: whose plan a card's hosting follows.
  const officeIdOfProperty = new Map();
  let deskMultiOffice = false;
  function deskOffices(members, offices, props) {
    officeNames.clear(); officeOfProperty.clear(); officeIdOfProperty.clear();
    for (const row of !failed(offices) && Array.isArray(offices.value?.data) ? offices.value.data : []) {
      const name = row && typeof row.name === 'string' ? row.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      if (row?.id && name) officeNames.set(row.id, name);
    }
    const rows = failed(members) ? [] : (members.value?.data || []).filter(row => row && row.workspace_id);
    deskMultiOffice = rows.length > 1;
    for (const row of !failed(props) && Array.isArray(props.value?.data) ? props.value.data : []) {
      // Only a real office name labels a space; a space's own title would name the wrong thing.
      if (row?.id && row.workspace_id) officeIdOfProperty.set(row.id, row.workspace_id);
      if (row?.id && row.workspace_id && officeNames.has(row.workspace_id)) officeOfProperty.set(row.id, officeNames.get(row.workspace_id));
    }
  }
  // The office a property belongs to, only when there is more than one to tell apart.
  function officeLabel(propertyID) { return deskMultiOffice ? officeOfProperty.get(propertyID) || '' : ''; }
  function deskMemberships(members, primary) {
    if (failed(members) || !Array.isArray(members.value?.data)) return members;
    let rows = members.value.data.filter(row => row && row.workspace_id);
    const kept = rows.filter(row => row.is_empty_personal !== true);
    if (kept.length) rows = kept;
    if (typeof primary === 'string' && rows.some(row => row.workspace_id === primary)) {
      rows = [...rows.filter(row => row.workspace_id === primary), ...rows.filter(row => row.workspace_id !== primary)];
    }
    return { ...members, value: { ...members.value, data: rows } };
  }
  // Where the desk says which workspace it shows: the others, each with "Make this my main office".
  function primaryChoice(supabase, memberships, workspaceID, props) {
    if (!primarySupported || memberships.length < 2) return null;
    const wrap = document.createElement('div'); wrap.className = 'plan-scope plan-primary';
    const lead = document.createElement('p'); lead.className = 'plan-scope';
    lead.textContent = 'Showing ' + planWorkspaceName(workspaceID, props) + ', your main office. You are an active member of ' + memberships.length + ' workspaces.';
    const others = document.createElement('ul'); others.className = 'plan-primary-list';
    const said = document.createElement('p'); said.className = 'plan-scope'; said.setAttribute('role', 'status');
    planPrimarySaid = said;
    for (const other of memberships.filter(row => row.workspace_id !== workspaceID)) {
      const item = document.createElement('li');
      const name = document.createElement('span'); name.textContent = planWorkspaceName(other.workspace_id, props);
      const make = button('Make this my main office', async () => {
        if (make.disabled) return;
        make.disabled = true; said.textContent = 'Changing your main office…';
        const result = await settled(Promise.resolve().then(() => supabase.rpc('set_primary_workspace', { p_workspace_id: other.workspace_id })));
        if (sessionGone(result)) { showSignedOut('Your sign-in has expired. Sign in again to change your main office.'); return; }
        if (failed(result)) { make.disabled = false; said.textContent = 'Your main office wasn’t changed. Try again.'; return; }
        said.textContent = 'Your main office is now ' + planWorkspaceName(other.workspace_id, props) + '.';
        await loadDesk(supabase);
      });
      make.className = 'tour-action'; make.dataset.control = 'make-primary';
      planPrimaryButtons.set(other.workspace_id, make);
      item.append(name, make); others.append(item);
    }
    wrap.append(lead, others, said);
    return wrap;
  }
  function deskReset() {
    const ticket = ++deskVersion;
    closeCaptureHandoffDialog();
    deskDirty = false; reviewOpeners.clear(); tourChips.clear(); tourApproval.clear(); reviewFlagSlots.clear(); reviewUnitSlots.clear(); listingGates.clear(); hostingCards.clear();
    planAnswered = false; planRestartOffice = null;
    needsCtx = null; needsDraw();
    planSkeleton();
    guide('Checking your next step…', 'Loading your spaces, walkthrough progress and workspace access.');
    targetMessage(requestedTour ? 'Finding the requested walkthrough in this account…' : invalidTourTarget
      ? 'This review link is incomplete. Use Review again from the app, or choose an available walkthrough below.' : '');
    list.replaceChildren(); list.setAttribute('aria-busy', 'true');
    spaceEls.clear(); spaceHeads.clear(); spaceOfTour.clear();
    spaceList?.replaceChildren(); if (spaceIndex) spaceIndex.hidden = true;
    if (spaceTotals) { spaceTotals.hidden = true; spaceTotals.replaceChildren(); }
    expressHide();
    renderHide();
    sampleDraw(false);
    return ticket;
  }
  const PREP_CHECKLIST = Object.freeze([
    'Open curtains and blinds, and turn on all room and bedside lights.',
    'Clear kitchen benches, dining tables, vanity tops and entrance floors.',
    'Tuck away personal photos, mail, keys, visible cables and pet bowls.',
    'Open internal doors between rooms so doorway paths stay clear.',
    'Allow 15 to 25 minutes of clear floor access with pets secured.',
  ]);
  function spacePrepNote(title) {
    const name = typeof title === 'string' && title.trim() ? title.trim() : 'your space';
    return [
      'Hi — we are preparing to capture the 3D walkthrough for ' + name + '.',
      'Before we arrive, please take 5 minutes to:',
      ...PREP_CHECKLIST.map((line, idx) => (idx + 1) + '. ' + line),
      'Thank you — this helps every room look its best in 3D.',
    ].join('\n');
  }
  function icsStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }
  function spaceCaptureIcs(space) {
    const name = (typeof space?.title === 'string' && space.title.trim() ? space.title.trim() : 'Space').replace(/[\r\n,;\\]+/g, ' ');
    const where = (typeof space?.location_general === 'string' && space.location_general.trim() ? space.location_general.trim() : '').replace(/[\r\n,;\\]+/g, ' ');
    const now = new Date();
    const start = new Date(now.getTime() + 86400000);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 30 * 60000);
    const desc = PREP_CHECKLIST.map((line, idx) => (idx + 1) + '. ' + line).join('\\n');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Veylet//Capture Slot//EN',
      'BEGIN:VEVENT',
      'UID:capture-' + String(space?.id || 'space') + '@veylet.com',
      'DTSTAMP:' + icsStamp(now),
      'DTSTART:' + icsStamp(start),
      'DTEND:' + icsStamp(end),
      'SUMMARY:3D walkthrough capture — ' + name,
      ...(where ? ['LOCATION:' + where] : []),
      'DESCRIPTION:' + desc,
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    return lines.join('\r\n') + '\r\n';
  }
  function spacePrepKit(space) {
    const details = document.createElement('details');
    details.className = 'account-details space-prep';
    const summary = document.createElement('summary');
    // Nothing is booked with Veylet here: a checklist to send and a calendar file for your own diary.
    summary.textContent = deskBar ? 'Prepare a capture' : 'Prepare or schedule capture';
    const body = document.createElement('div');
    body.className = 'space-prep-body';
    body.hidden = !details.open;
    details.addEventListener('toggle', () => { body.hidden = !details.open; });
    const lead = document.createElement('p');
    lead.className = 'tour-state-help space-prep-lead';
    lead.textContent = 'Send this checklist to the owner or tenant before you arrive so every room is ready to capture in one visit.';
    const list = document.createElement('ul');
    list.className = 'space-prep-list';
    for (const itemText of PREP_CHECKLIST) {
      const li = document.createElement('li');
      li.textContent = itemText;
      list.append(li);
    }
    const note = spacePrepNote(space?.title);
    const icsFile = (slugOf(space?.title) || 'veylet-space') + '-capture.ics';
    const copyBtn = button('Copy owner & tenant prep note', async () => {
      await window.VeyletSharing?.copy(note, null, statusEl, 'Prep checklist copied. Send it to the owner or tenant before capture.');
      sayPrep('Prep checklist copied. Send it to the owner or tenant before capture.');
    });
    copyBtn.dataset.control = 'copy-prep-note';
    const icsBtn = button('Download capture calendar slot (.ics)', () => {
      try {
        const blob = new Blob([spaceCaptureIcs(space)], { type: 'text/calendar;charset=utf-8' });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = href; anchor.download = icsFile;
        anchor.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
        sayPrep('Calendar slot saved as ' + icsFile + '.');
      } catch {
        sayPrep('The calendar slot couldn’t be saved here. Copy the prep checklist instead.');
      }
    });
    icsBtn.dataset.control = 'download-capture-ics';
    const actions = document.createElement('p');
    actions.className = 'tour-actions-row';
    actions.append(copyBtn, icsBtn);
    const said = document.createElement('p');
    said.className = 'tour-row-status';
    said.setAttribute('role', 'status');
    said.hidden = true;
    const sayPrep = text => {
      said.textContent = text;
      said.hidden = !text;
      if (text) setStatus(text);
    };
    body.append(lead, list, actions, said);
    details.append(summary, body);
    return details;
  }
  // Offline with a desk on the page: it stays as it was, says how old it is, and
  // reads again when the window hears it is back online.
  function deskOffline() {
    stopPolling(); renderStop(); stopRealtime();
    renderSay(offlineWords(Math.max(render?.readAt || 0, deskShownAt)));
  }
  async function loadDesk(supabase) {
    if (!list || !currentUserId) return;
    void activity?.load();
    // A drawn desk is read before it is cleared, so a lost connection never empties it.
    const shown = deskShownAt > 0;
    if (shown && offlineNow()) { deskOffline(); return; }
    const read = ++deskReadVersion;
    const loadingUser = currentUserId;
    stopPolling();
    let ticket = shown ? deskVersion : deskReset();
    if (shown) list.setAttribute('aria-busy', 'true');
    let [props, tours, members, production, hosting, hostingStates, primary, offices] = await Promise.all([
      settled(supabase.from('properties').select('id,title,category,location_general,workspace_id,created_at').order('created_at', { ascending: false })),
      readTours(supabase),
      readMemberships(supabase),
      settled(supabase.rpc('can_produce_tours')),
      // A throwing client still settles, so hosting can never stop the desk.
      settled(Promise.resolve().then(() => supabase.rpc('get_tour_hosting', {}))),
      // The member hosting read (draft 20260926132000). A backend without it (PGRST202)
      // or any failure leaves the words to plan_active and the plan's end day.
      settled(Promise.resolve().then(() => supabase.rpc('get_tour_hosting_states', {}))),
      // The main office (draft 20260926127000); absent, the order is as before.
      settled(Promise.resolve().then(() => supabase.rpc('get_primary_workspace', {}))),
      // Office names (workspaces.name; members may read their own workspaces). Only labels.
      settled(Promise.resolve().then(() => supabase.from('workspaces').select('id,name'))),
    ]);
    // Supported when it answers null (no membership yet) or one of this person's own workspaces.
    const primaryID = failed(primary) || missingFunction(primary) ? undefined : primary.value?.data ?? null;
    primarySupported = primaryID === null || (typeof primaryID === 'string' && !failed(members)
      && (members.value?.data || []).some(row => row?.workspace_id === primaryID));
    members = deskMemberships(members, primarySupported ? primaryID : null);
    deskOffices(members, offices, props);
    if (deskOfficeEl) {
      // The bar names the office only when there is one; with several, each space names its own.
      const mine = failed(members) ? [] : (members.value?.data || []).filter(row => row && row.workspace_id);
      const said = mine.length > 1 ? mine.length + ' offices' : mine.length === 1 ? officeNames.get(mine[0].workspace_id) || '' : '';
      deskOfficeEl.textContent = said; deskOfficeEl.hidden = !said;
    }
    if (read !== deskReadVersion || currentUserId !== loadingUser || ticket !== deskVersion) return;
    list.setAttribute('aria-busy', 'false');
    const reads = [props, tours, members];
    if (reads.some(failed) && !reads.some(sessionGone) && (offlineNow() || reads.some(networkFailed))) {
      if (shown) { deskOffline(); return; }
      // Nothing was on the page yet: say when it will come, and claim no state.
      if (statusEl?.textContent === 'Signed in. Loading your spaces…') setStatus('');
      nextStep?.replaceChildren(); targetMessage('');
      planBody?.replaceChildren(); planPanel?.setAttribute('aria-busy', 'false');
      trialHide(); packsHide(); referralHide(); clientsHide(); teamHide();
      renderSay(offlineWords(0));
      return;
    }
    if (shown) {
      // Keep the reader's place through the redraw: the page's scroll, the height the
      // list had (so the page cannot collapse under them) and the control in focus.
      const active = document.activeElement;
      const inList = Boolean(active && active !== list && list.contains?.(active));
      const panel = inList && !active.id ? active.closest?.('.tour-panel') : null;
      deskFocusWanted = inList ? active.id || (panel?.id ? panel.id + '-toggle' : '') : '';
      const top = window.scrollY, wanted = deskFocusWanted;
      if (list.style && list.offsetHeight) list.style.minHeight = list.offsetHeight + 'px';
      setTimeout(() => {
        if (typeof top === 'number' && window.scrollY !== top) window.scrollTo?.(0, top);
        if (inList && !wanted) document.getElementById('account-work-title')?.focus?.({ preventScroll: true });
        else if (wanted) deskFocusBack(document.getElementById(wanted));
      }, 0);
      setTimeout(() => { if (list.style) list.style.minHeight = ''; if (deskFocusWanted === wanted) deskFocusWanted = ''; }, 1500);
      ticket = deskReset();
    }
    list.setAttribute('aria-busy', 'false');
    if (statusEl?.textContent === 'Signed in. Loading your spaces…') setStatus('');
    if ([props, tours, members].some(sessionGone)) { showSignedOut('Your sign-in has expired. Sign in again to refresh your spaces.'); return; }
    // The plan reads its own row. A slow or failed plan lookup must not hold up
    // the spaces list, and it never changes what the list is allowed to show.
    const liveNow = failed(tours) ? 0 : (tours.value?.data || []).filter(row => row && !row.superseded_at && row.status === 'ready' && row.share_token && !sharePaused(row)).length;
    void renderPlan(supabase, ticket, props, members, liveNow);
    // Leaving is the account's own decision and reads its own record. A slow
    // deletion check must not hold up the spaces list, and it never changes
    // what the list is allowed to show.
    void renderDeletion(supabase, ticket);
    // The email preferences read their own record, once per account.
    // (Asked when the Account view is first near the screen, not on every desk load.)
    if (!emailWatched) { emailWatched = true; whenNear(viewEls.get('account'), () => { emailWatched = false; void emailRender(supabase); }); }
    if (gateTitle) gateTitle.textContent = production.value?.data === true ? 'Production access approved.' : failed(production) ? 'Production approval could not be checked.' : 'Your account is ready. Capture approval is separate.';
    if (gateBody) gateBody.textContent = production.value?.data === true ? 'Use your approved capture workflow. Every walkthrough still passes its automatic quality check and needs publication permission before sharing.' : 'Try the practice room first, or go straight to your first space. Client work needs production approval and agreed terms.';
    deskShownAt = failed(props) ? 0 : Date.now();
    if (failed(props)) { guide('Reload your spaces.', 'Your saved work could not be checked. Refresh before creating another space or repeating an upload.', 'Refresh spaces', () => loadDesk(supabase)); targetMessage(requestedTour ? 'The requested walkthrough could not be checked. Refresh spaces to try again.' : ''); message(list, 'Spaces could not load. Refresh the desk to try again.'); return; }
    if (failed(tours)) { message(list, 'Walkthrough status could not load. Your spaces are shown below, but the walkthrough list is unavailable. Refresh to retry.'); }
    const properties = props.value?.data || [];
    const addSpace = document.getElementById('account-add-space');
    // An empty desk keeps the form closed: Add your first space is its one filled button, and opens it.
    if (addSpace && properties.length) addSpace.open = false;
    addSpaceSync();
    const allRows = failed(tours) ? [] : tours.value?.data || [];
    // A version that a later approved version replaced is not a walkthrough of its
    // own any more: its link, embed and approval moved on. The records file keeps it.
    const rows = allRows.filter(row => !row.superseded_at);
    lastDesk = failed(tours) ? null : { properties, rows: allRows };
    // A link to a replaced version opens its walkthrough's current version instead.
    const asked = requestedTour ? allRows.find(row => row.id === requestedTour) : null;
    const current = asked?.superseded_at ? rows.filter(row => walkthroughOf(row) === walkthroughOf(asked))
      .sort((left, right) => revisionOf(right) - revisionOf(left))[0] : null;
    deskTarget = current ? current.id : requestedTour;
    if (exportButton) exportButton.disabled = !lastDesk;
    if (updatedEl) updatedEl.textContent = 'Updated ' + new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    // Waiting should not mean pressing Refresh. While a tour is processing the
    // desk checks again quietly, but never while someone is part-way through a
    // review, a confirmation or a form, because a reload would clear their work.
    if (rows.some(row => row.status === 'processing')) {
      pollTimer = setTimeout(() => {
        pollTimer = null;
        if (ticket !== deskVersion || currentUserId !== loadingUser || deskDirty) return;
        if (typeof document.hidden === 'boolean' && document.hidden) return;
        void loadDesk(supabase);
      }, 45000);
    }
    if (requestedTour) targetMessage(failed(tours)
      ? 'The requested walkthrough could not be checked. Refresh spaces to try again.'
      : 'This walkthrough is not available in this account. Refresh spaces, sign in with the capture account, or ask the workspace owner. Available walkthroughs are shown below.');
    const roles = new Map((failed(members) ? [] : members.value?.data || []).map(row => [row.workspace_id, row.role]));
    // The team: the same workspace the plan panel shows, with or without a space yet.
    const teamWorkspace = failed(members) ? null : (members.value?.data || []).find(row => row && row.workspace_id)?.workspace_id || null;
    if (teamWorkspace) void teamRender(supabase, ticket, teamWorkspace, roles.get(teamWorkspace)); else teamHide();
    // Hosting dates only choose the words on a live card. A failed or malformed
    // answer makes each live card say so; it never holds up or blocks sharing.
    const hostingRows = failed(hosting) || !Array.isArray(hosting.value?.data) ? null
      : new Map(hosting.value.data.filter(row => row && typeof row === 'object' && row.tour_id).map(row => [row.tour_id, row]));
    if (hostingRows && !failed(hostingStates) && Array.isArray(hostingStates.value?.data)) {
      for (const state of hostingStates.value.data) {
        const row = state && typeof state === 'object' ? hostingRows.get(state.tour_id) : null;
        if (!row || typeof state.state !== 'string') continue;
        hostingRows.set(state.tour_id, { ...row, hosting_state: state.state, offline_on: state.offline_at ?? null,
          extended_until: state.extended_until ?? null,
          plan_active: typeof state.plan_active === 'boolean' ? state.plan_active : row.plan_active });
      }
    }
    if (failed(members)) message(list, 'Workspace permissions could not load. Review and sharing actions are unavailable until you refresh.');
    lastHostingRows = hostingRows;
    const items = new Map();
    const updateGuide = (reviewsPending = false) => {
      needsCtx = failed(tours) || failed(members) ? null : { properties, rows, items, roles, hosting: hostingRows, pending: reviewsPending };
      needsDraw();
      if (!failed(tours)) spaceIndexDraw(properties, rows, hostingRows);
      if (failed(tours) || failed(members)) guide('Refresh your walkthrough status.', 'Some progress or workspace permissions could not load. Refresh before repeating work or sharing.', 'Refresh status', () => loadDesk(supabase));
      else {
        guideDesk(properties, rows, production, items, supabase, { roles, hosting: hostingRows, reviewsPending });
        // A late review read must not overwrite a newer capture's next action.
        if (render?.ticket === ticket && render.answers) { renderGuideSaid = ''; renderDraw(); }
      }
    };
    if (!properties.length) {
      sampleDraw(true);
      clientsHide(); if (spaceTotals) { spaceTotals.hidden = true; spaceTotals.replaceChildren(); }
      updateGuide(); message(list, APP_MODE ? 'No spaces yet. Create one in the Veylet app; its walkthrough appears here.' : 'Start by saving a space above. Then capture it with the Veylet app. Keep the same email on the website and app.'); return; }
    let requestedItem = null;
    const reviewLoads = [];
    for (const row of properties) {
      const li = document.createElement('li'); li.className = 'dash-space';
      li.dataset.space = row.id; spaceEls.set(row.id, li);
      if (spaceMode()) {
        const back = button('All spaces', () => viewGo('walkthroughs', { focus: true }));
        back.className = 'tour-disclosure space-back'; back.dataset.control = 'space-back'; li.append(back);
      }
      if (row.id === requestedSpace) { li.id = 'requested-space'; li.tabIndex = -1; }
      // A space is a section of this page, so it is a heading: jumping between
      // spaces by heading is how a screen reader reads a list like this one.
      // The name is the heading; what kind of space and where are its details.
      const title = document.createElement(deskBar ? 'h2' : 'h3'); title.className = 'dash-space-title';
      title.textContent = row.title || 'Untitled space'; li.append(title);
      if (spaceMode()) { title.tabIndex = -1; spaceHeads.set(row.id, title); }
      const where = [officeLabel(row.id), row.category, row.location_general].filter(Boolean).join(' · ');
      if (where) { const meta = document.createElement('p'); meta.className = 'dash-space-meta'; meta.textContent = where; li.append(meta); }
      if (deskBar) li.append(spacePrepKit(row));
      // Where this space's capture is now, drawn when the render status answer arrives.
      const renderSlot = document.createElement('div'); renderSlot.className = 'dash-render'; renderSlot.hidden = true;
      li.append(renderSlot); renderSlots.set(row.id, renderSlot);
      // An express render for a capture of this space, drawn when its answer arrives.
      const expressSlot = document.createElement('div'); expressSlot.className = 'dash-express'; expressSlot.hidden = true;
      li.append(expressSlot); expressSlots.set(row.id, expressSlot);
      // One walkthrough's versions sit together, newest first: a correction waiting
      // for its check comes before the version it will replace.
      const spaceTours = rows.filter(tour => tour.property_id === row.id);
      const order = [...new Set(spaceTours.map(walkthroughOf))];
      spaceTours.sort((left, right) => (order.indexOf(walkthroughOf(left)) - order.indexOf(walkthroughOf(right)))
        || (revisionOf(right) - revisionOf(left)));
      if (!spaceTours.length && !failed(tours)) {
        if (APP_MODE) renderEmpty.set(row.id, message(li, 'No walkthrough yet. It is made automatically from your capture and appears in this space.'));
        else {
          const kit = appCapture('capture-app space-capture', 'No walkthrough yet.', 'capture-app-line', 'capture-app-note');
          li.append(kit); renderEmpty.set(row.id, kit);
          if (row.id) {
            const handoff = document.createElement('div');
            handoff.className = 'space-handoff';
            const handoffNote = document.createElement('span');
            handoffNote.className = 'space-handoff-note';
            handoffNote.textContent = 'Already have the app?';
            const handoffBtn = button('Capture on iPhone', () => openCaptureHandoffDialog(row, handoffBtn));
            handoffBtn.className = 'tour-action';
            handoffBtn.dataset.control = 'capture-on-iphone';
            handoff.append(handoffNote, handoffBtn);
            li.append(handoff);
            renderHandoff.set(row.id, handoff);
          }
        }
      }
      // Is anyone living here? Asked once a listing has a walkthrough, before its first share.
      if (spaceTours.length && roles.has(row.workspace_id)) {
        const gateSlot = document.createElement('div'); gateSlot.className = 'dash-occupancy'; gateSlot.hidden = true;
        li.append(gateSlot);
        void listingGate(row, gateSlot, supabase, ticket);
      }
      const ul = document.createElement('ul'); ul.className = 'dash-tours';
      for (const tour of spaceTours) {
        const item = document.createElement('li'); item.className = 'dash-tour'; item.dataset.tour = tour.id;
        item.append(tourMeta(tour, hostingRows ? hostingRows.get(tour.id) || null : undefined));
        items.set(tour.id, item); spaceOfTour.set(tour.id, row.id);
        // Where a walkthrough has more than one version here, each says which it is.
        const versions = spaceTours.filter(other => walkthroughOf(other) === walkthroughOf(tour));
        if (revisionOf(tour) > 1 || versions.length > 1) {
          const newer = versions.filter(other => revisionOf(other) > revisionOf(tour)).map(revisionOf).sort((a, b) => a - b)[0];
          message(item, 'Version ' + revisionOf(tour) + ' of ' + walkthroughRef(tour) + '.' +
            (newer ? ' Version ' + newer + ' replaces it once you approve that version.' : ''), 'tour-lineage');
          if (newer) item.className += ' dash-tour-earlier';
        }
        if (tour.id === deskTarget) {
          requestedItem = item;
          item.id = 'requested-tour'; item.tabIndex = -1;
          item.setAttribute('aria-label', 'Walkthrough opened from your capture');
          message(item, current ? 'A newer version of this walkthrough replaced the one in your link. This is the current version.'
            : 'Opened from your capture. Review this walkthrough, then approve and share it.');
        }
        const reviewRole = ['owner', 'reviewer'].includes(roles.get(row.workspace_id));
        if (tour.storage_path && tour.status === 'ready' && !reviewRole) tourPreview(tour, item);
        if (tour.status === 'ready' && tour.storage_path && roles.has(row.workspace_id)) {
          reviewLoads.push(tourReview(tour, item, supabase, roles.get(row.workspace_id), ticket, hostingRows ? hostingRows.get(tour.id) || null : undefined, row.title).catch(() => { if (ticket === deskVersion) message(item, 'Review could not load. Refresh the desk.'); }));
        } else if (tour.status === 'draft') {
          // The state first, then the one thing to do about it.
          message(item, 'Rendering, step 5 of 5: Checking quality. The check is automatic; sharing opens once it is ready for your review. You can open its preview meanwhile.');
          if (tour.storage_path) tourPreview(tour, item);
        }
        else if (tour.status === 'processing') message(item, 'This walkthrough is being made automatically. You can leave this page and refresh later; leaving does not cancel it.');
        else if (tour.status === 'revoked') {
          message(item, 'This walkthrough is unavailable for new access, so its old links and embeds no longer open it. Email Veylet support for the next step.');
          if (!APP_MODE) { const ask = document.createElement('p'); ask.className = 'tour-actions-row'; const mail = document.createElement('a'); mail.className = 'tour-action'; mail.href = unavailableMail(tour); mail.textContent = 'Email Veylet support'; mail.dataset.control = 'unavailable-support'; ask.append(mail); item.append(ask); }
        }
        ul.append(item);
      }
      // On the web desk the kit's link sits in the space head and its panel opens under it.
      if (deskBar) li.append(ul); else li.append(ul, spacePrepKit(row));
      list.append(li);
    }
    spaceApply(); totalsDraw(rows, supabase, ticket);
    // A ready walkthrough's next step waits for its review answer, then says it once.
    updateGuide(reviewLoads.length > 0);
    if (reviewLoads.length) void Promise.all(reviewLoads).then(() => { if (ticket === deskVersion) updateGuide(); });
    // What clients see on a shared walkthrough: the workspace the plan panel shows.
    const contactWorkspace = failed(members) ? null : (members.value?.data || []).find(row => row && row.workspace_id)?.workspace_id || null;
    if (contactWorkspace) void clientsRender(supabase, ticket, contactWorkspace, roles.get(contactWorkspace)); else clientsHide();
    // Express renders and render status read their own answers, one per workspace
    // with a space here; they never hold up the list.
    const deskWorkspaces = [...new Set(properties.map(row => row.workspace_id).filter(id => id && roles.has(id)))];
    if (!APP_MODE) void renderExpress(supabase, ticket, deskWorkspaces);
    renderStart(supabase, ticket, deskWorkspaces, {
      properties: new Map(properties.map(row => [row.id, row])),
      tours: new Map(rows.map(row => [row.id, row])),
      roles, items,
      // A failed tour read never lets a space read as having sent nothing.
      toursKnown: !failed(tours),
      spacesWithTours: new Set(rows.map(row => row.property_id)),
      // Completed live work yields to a newer capture. Explicit arrivals and actions
      // on a ready tour retain their destination until the person finishes them.
      guideFree: !failed(tours) && !failed(members) && !deskTarget && !rows.some(row => items.has(row.id)
        && row.status === 'ready' && (!row.share_token || sharePaused(row)
          || ['offline', 'offline_on'].includes(hostingPhase(hostingRows?.get(row.id))))),
      restoreGuide: () => guideDesk(properties, rows, production, items, supabase, { roles, hosting: hostingRows }),
    });
    if (renderPendingReview) {
      const pending = renderPendingReview; renderPendingReview = null;
      void Promise.all(reviewLoads).then(() => { if (ticket === deskVersion) renderReview(pending, false); });
    }
    if (requestedItem) {
      targetMessage(current ? 'A newer version of the walkthrough from your capture replaced it. The current version is selected below.'
        : 'The walkthrough from your capture is selected below.');
      // Earlier cards and the selected review can change height asynchronously.
      // Keep auth handling available while they settle, then focus this arrival
      // once. A refresh or account change retires the old positioning intent.
      void Promise.all(reviewLoads).then(() => {
        if (ticket !== deskVersion || currentUserId !== loadingUser || focusedTourForUser === currentUserId) return;
        focusedTourForUser = currentUserId;
        spaceGo(spaceOfTour.get(requestedItem.dataset?.tour));
        requestedItem.focus({ preventScroll: true });
        requestedItem.scrollIntoView({ block: 'start', behavior: 'auto' });
      });
    }
  }

  if (!window.supabase || !window.supabase.createClient) {
    sessionChecked(); deskChrome(false); if (signInForm) signInForm.hidden = false;
    setStatus(
      'The account service did not load on this device. Check the connection and reload this page.'
    );
    return;
  }
  if (!cfg || !cfg.url || !cfg.anonKey) {
    sessionChecked(); deskChrome(false); if (signInForm) signInForm.hidden = false;
    setStatus('Account service is not configured.');
    return;
  }

  const supabase = window.VeyletLib.client({ detectSessionInUrl: true });

  activity = journey?.mountActivity({ document, rpc: (name, args) => supabase.rpc(name, args), open: item => {
    // Stay in this document so the independent read acknowledgement survives navigation.
    // A fresh desk read still rechecks membership, current revision and approval.
    const id = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
    requestedTour = id.test(item.tour_id || '') ? item.tour_id : null;
    requestedSpace = !requestedTour && id.test(item.property_id || '') ? item.property_id : null;
    if (!requestedTour && !requestedSpace) return;
    requestedPanel = requestedTour && item.kind === 'sharing_on' ? 'insights' : null;
    tourQuery = requestedTour ? '?tour=' + encodeURIComponent(requestedTour) + (requestedPanel ? '&panel=insights' : '') : '?space=' + encodeURIComponent(requestedSpace);
    deskTarget = requestedTour; focusedTourForUser = null;
    window.history?.replaceState?.(null, '', (APP_MODE ? '/app/account' : '/account') + tourQuery);
    void loadDesk(supabase).then(() => { if (requestedSpace) { spaceGo(requestedSpace); const space = document.getElementById('requested-space'); space?.focus?.({ preventScroll: true }); space?.scrollIntoView?.({ block: 'start' }); } });
  } });

  async function showSession(session) {
    sessionChecked();
    if (!session || !session.user) {
      sessionHeading(false);
      currentUserId = null;
      activity?.setUser(null);
      currentUserEmail = ''; currentUserConfirmedAt = null;
      emailHide();
      methodsHide();
      signupTipsOffer(supabase);
      focusedTourForUser = null;
      deskVersion += 1; deskShownAt = 0;
      if (signInForm) signInForm.hidden = signInForm.dataset.awaitingCode === 'yes';
      if (verifyForm) verifyForm.hidden = signInForm?.dataset.awaitingCode !== 'yes';
      if (home) home.hidden = true;
      appleWarm();
      const onReturn = location.pathname.startsWith('/auth/');
      const retry = onReturn ? document.getElementById('auth-retry') : null;
      if (retry) retry.href = authRetryPath();
      setStatus(
        onReturn
          ? authReturnProblem() || 'Sign-in did not complete. Sign in again.'
          : requestedTour ? 'Sign in with the capture account to open the requested walkthrough.'
            : 'Not signed in yet. One account works on this website and the iPhone app.'
      );
      return;
    }
    sessionHeading(true);
    // Another account's desk is never kept on the page while this one's is read.
    if (currentUserId !== session.user.id) { stopRealtime(); deskShownAt = 0; clientsHide(); teamHide(); emailHide(); methodsHide(); }
    currentUserId = session.user.id;
    activity?.setUser(currentUserId);
    currentUserEmail = session.user.email || '';
    currentUserConfirmedAt = session.user.email_confirmed_at || session.user.confirmed_at || session.user.created_at || null;
    if (signupTipsRow) signupTipsRow.hidden = true;
    resetSignInAttempt();
    if (signInForm) {
      signInForm.dataset.awaitingCode = 'no';
      signInForm.hidden = true;
    }
    if (verifyForm) verifyForm.hidden = true;
    if (home) home.hidden = false;
    if (who) who.textContent = session.user.email ? 'Signed in as ' + session.user.email : 'Signed in';
    const menuWho = document.getElementById('desk-menu-who');
    if (menuWho) menuWho.textContent = session.user.email || 'Signed in';
    // The view the address names (or an older anchor into the page); Walkthroughs otherwise.
    const asked = viewFromHash();
    const updatedHash = location.hash === '#account-updated';
    viewShow(updatedHash ? 'account' : (asked ? asked.view : 'walkthroughs'), { anchor: asked ? asked.anchor : null, space: asked?.space || null });
    if (gateTitle) gateTitle.textContent = 'Checking capture approval…';
    if (gateBody) {
      gateBody.textContent =
        'Try the practice room first, or go straight to your first space. Client work needs production approval and agreed terms.';
    }
    if (idEl) idEl.textContent = 'Account id: ' + session.user.id;
    void methodsLoad(session);
    setStatus(updatedHash ? 'Account details updated. Loading your spaces…' : 'Signed in. Loading your spaces…');
    if (updatedHash) history.replaceState?.(null, '', '#account');
    // A landed email link returns to the edition it began in (the app's pages, or the desk).
    if (location.pathname.startsWith('/auth/')) { location.replace(authReturnPath()); return; }
    // Back to the invite that sent this person to sign in; /join accepts it.
    if (joinReturn) { location.replace('/join'); return; }
    await loadDesk(supabase);
    if (currentUserId === session.user.id) startRealtime(session.user.id);
  }

  copyId?.addEventListener('click', async () => {
    const current = (idEl?.textContent || '').replace(/^Account id:\s*/, '');
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current);
      setStatus('Account id copied. Use this same email on the iPhone.');
    } catch {
      setStatus(current);
    }
  });

  const handoffSession = authHandoffCode ? await exchangeAuthHandoff(supabase, authHandoffCode) : null;
  const initialSession = handoffSession?.user
    ? { value: { data: { session: handoffSession }, error: null } }
    : await settled(supabase.auth.getSession());
  if (initialSession.timedOut || initialSession.error || initialSession.value?.error) {
    sessionChecked(); deskChrome(false); if (signInForm) signInForm.hidden = false;
    setStatus('Sign-in could not be checked. Check the connection and reload.');
  } else {
    await showSession(initialSession.value?.data?.session || null);
    if (authHandoffCode && authHandoffFailed && !currentUserId) {
      setStatus('Your app handoff link expired or timed out. Open it again from the app or sign in above.');
    }
  }

  supabase.auth.onAuthStateChange((event, session) => {
    activity?.setUser(session?.user?.id || null);
    const version = ++authVersion;
    // Invalidate immediately, before the queued session render can run.
    if (session?.user || event === 'SIGNED_OUT') resetSignInAttempt();
    if (event === 'SIGNED_OUT' && !session) {
      showSignedOut('Signed out. Enter your email for a new sign-in link.');
      return;
    }
    // Do not await Supabase requests inside its auth callback lock.
    setTimeout(() => { if (version === authVersion) void showSession(session); }, 0);
  });

  // Sign in with Apple, as the capture app does it: Apple's own JS opens Apple's popup and
  // hands back an identity token, and Supabase signs in with that token (signInWithIdToken),
  // so no OAuth secret is involved. Services ID com.veylet.web is grouped under the app's
  // App ID, so Apple gives the same person the same account as in the app. Once the session
  // exists, onAuthStateChange runs showSession, exactly as after an email code: ?tour=,
  // ?join= and the app's edition route the same way. Apple's script loads only here, and
  // only while the sign-in form is shown (when the browser is idle, or on the first press).
  function appleIdle() {
    appleBusy = false;
    if (!appleButton) return;
    appleButton.disabled = false;
    appleButton.removeAttribute('aria-busy');
  }
  function appleSdkLoad() {
    if (window.AppleID?.auth) return Promise.resolve(window.AppleID);
    if (appleSdk) return appleSdk;
    appleSdk = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = APPLE_JS;
      script.async = true;
      script.onload = () => (window.AppleID?.auth ? resolve(window.AppleID) : reject(new Error('apple sdk')));
      script.onerror = () => reject(new Error('apple sdk'));
      document.head.append(script);
    });
    // A failed load is tried again on the next press.
    appleSdk.catch(() => { appleSdk = null; });
    return appleSdk;
  }
  function primeAppleNonce() {
    appleNonce().then(prepared => { applePreparedNonce = prepared; }).catch(() => {});
  }
  function appleWarm() {
    if (!appleButton || appleWarmed || location.pathname.startsWith('/auth/')) return;
    appleWarmed = true;
    const load = () => {
      if (currentUserId) return;
      void primeAppleNonce();
      appleSdkLoad().catch(() => { /* the press says so */ });
    };
    try {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(load, { timeout: 3000 });
      else setTimeout(load, 1500);
    } catch { /* the first press loads it */ }
  }
  // A fresh nonce and state for each press. Apple signs the nonce's SHA-256 (lowercase hex)
  // into the token; Supabase is given the raw nonce and checks the two match.
  async function appleNonce() {
    const random = count => { const bytes = new Uint8Array(count); crypto.getRandomValues(bytes); return bytes; };
    const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const raw = base64url(random(32));
    const state = base64url(random(16));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)));
    return { raw, state, hashed: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') };
  }
  function beginApplePopup(AppleID, nonceData) {
    AppleID.auth.init({ clientId: APPLE_CLIENT_ID, scope: 'name email', redirectURI: 'https://veylet.com/auth/callback', state: nonceData.state, nonce: nonceData.hashed, usePopup: true });
    return AppleID.auth.signIn();
  }
  // Apple's popup, for signing in and for linking alike: { token, nonce } (the identity token
  // and the raw nonce whose hash Apple signed into it), or { outcome: 'cancelled' } when the
  // person closed Apple's window, or { outcome: 'unavailable' }.
  async function appleToken(prepared = null) {
    let raw, state, signInPromise;
    if (prepared?.signInPromise) {
      ({ raw, state, signInPromise } = prepared);
    } else {
      const loaded = await settled(appleSdkLoad(), 15000);
      const AppleID = loaded.value;
      if (!AppleID?.auth) return { outcome: 'unavailable' };
      const nonceData = applePreparedNonce || await appleNonce();
      applePreparedNonce = null;
      ({ raw, state } = nonceData);
      signInPromise = beginApplePopup(AppleID, nonceData);
    }
    primeAppleNonce();
    let answer;
    try {
      answer = await signInPromise;
    } catch (error) {
      return { outcome: /popup_closed_by_user|user_cancelled_authorize|user_trigger(?:r)?ed_auth_cancel/.test(String(error?.error || '')) ? 'cancelled' : 'unavailable' };
    }
    const authorization = answer?.authorization;
    // An answer for another request is refused.
    if (!authorization?.id_token || authorization.state !== state) return { outcome: 'unavailable' };
    return { token: authorization.id_token, nonce: raw };
  }
  // 'signed-in', 'cancelled' (the person closed Apple's window) or 'unavailable'.
  async function appleSignIn(prepared = null) {
    const apple = await appleToken(prepared);
    if (!apple.token) return apple.outcome;
    const result = await settled(supabase.auth.signInWithIdToken({ provider: 'apple', token: apple.token, nonce: apple.nonce }));
    return result.timedOut || result.error || result.value?.error ? 'unavailable' : 'signed-in';
  }
  appleButton?.addEventListener('click', async () => {
    if (appleBusy || currentUserId || signInForm?.hidden) return;
    // Start Apple's popup synchronously inside the user gesture when SDK + nonce are pre-warmed
    // so Safari does not block it behind an async microtask boundary.
    let prepared = null;
    if (window.AppleID?.auth && applePreparedNonce) {
      const nonceData = applePreparedNonce;
      applePreparedNonce = null;
      try {
        prepared = { raw: nonceData.raw, state: nonceData.state, signInPromise: beginApplePopup(window.AppleID, nonceData) };
      } catch {
        prepared = null;
      }
    }
    appleBusy = true;
    appleButton.disabled = true;
    appleButton.setAttribute('aria-busy', 'true');
    const before = statusEl?.textContent || '';
    setStatus('Opening Apple sign-in…');
    let outcome;
    try { outcome = await appleSignIn(prepared); } catch { outcome = 'unavailable'; }
    appleIdle();
    if (currentUserId) return;
    // Closing Apple's window changes nothing, so the page says what it said before.
    if (outcome === 'cancelled') setStatus(before);
    // The session's own event (onAuthStateChange → showSession) routes from here.
    else if (outcome === 'signed-in') setStatus('Signed in.');
    else setStatus(APPLE_UNAVAILABLE);
  });

  // Sign-in methods on the signed-in desk: the email address and whether an Apple ID is
  // linked (the user's identities). Linking an Apple ID to this account (Supabase manual
  // linking, with Apple's identity token) makes a later Sign in with Apple open this same
  // account. The block stays away when the identities cannot be read.
  function methodsSay(text) { if (methodsStatus) methodsStatus.textContent = text; }
  function methodsHide() {
    methodsVersion += 1;
    linkingApple = false;
    if (methodsPanel) methodsPanel.hidden = true;
    methodsList?.replaceChildren();
    methodsSay('');
  }
  function methodsDraw(identities, user) {
    if (!methodsPanel || !methodsList || !Array.isArray(identities)) { if (methodsPanel) methodsPanel.hidden = true; return; }
    const rows = [];
    const row = (name, value) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'sign-in-method-name';
      label.textContent = name;
      item.append(label, value);
      rows.push(item);
    };
    const email = identities.find(identity => identity?.provider === 'email');
    if (email) {
      const address = document.createElement('span');
      address.className = 'sign-in-method-value';
      address.textContent = email.identity_data?.email || email.email || user?.email || '';
      row('Email', address);
    }
    if (identities.some(identity => identity?.provider === 'apple')) {
      row('Apple', pill('Linked', 'good'));
    } else {
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'tour-action';
      link.id = 'account-link-apple';
      link.textContent = 'Link Apple ID';
      link.addEventListener('click', () => { void linkApple(link); });
      row('Apple', link);
    }
    methodsList.replaceChildren(...rows);
    methodsPanel.hidden = false;
  }
  async function methodsLoad(session) {
    const ticket = ++methodsVersion;
    const userId = session?.user?.id;
    let identities = null;
    if (typeof supabase.auth.getUserIdentities === 'function') {
      const result = await settled(supabase.auth.getUserIdentities());
      if (ticket !== methodsVersion || currentUserId !== userId) return;
      identities = result.value?.data?.identities || null;
    }
    if (!Array.isArray(identities) && Array.isArray(session?.user?.identities)) identities = session.user.identities;
    if (ticket !== methodsVersion || currentUserId !== userId) return;
    methodsDraw(identities, session?.user);
  }
  // Supabase's answer to a link, in fixed words: its own text is never shown.
  function linkProblem(error) {
    const said = [error?.code, error?.error_code, error?.message, error?.msg].map(value => String(value || '')).join(' ').toLowerCase();
    if (/identity_already_exists|already linked|already exists/.test(said)) return 'This Apple ID already has its own Veylet account. Sign out, then use Sign in with Apple to open it.';
    if (/manual_linking_disabled|manual linking is disabled/.test(said)) return 'Linking isn’t available right now.';
    return 'Your Apple ID wasn’t linked. Try again later.';
  }
  async function linkApple(button) {
    if (linkingApple || !currentUserId) return;
    linkingApple = true;
    const userId = currentUserId;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    methodsSay('Opening Apple…');
    let outcome = 'unavailable', result = null;
    try {
      const apple = await appleToken();
      // Another account signed in (or this one out) while Apple's window was open: link nothing.
      if (currentUserId !== userId) outcome = 'stale';
      else if (apple.token) {
        result = await settled(supabase.auth.linkIdentity({ provider: 'apple', token: apple.token, nonce: apple.nonce }));
        outcome = result.timedOut || result.error || result.value?.error ? 'refused' : 'linked';
      } else outcome = apple.outcome;
    } catch { outcome = 'unavailable'; }
    // A session refresh can redraw the block meanwhile; only another account drops the answer.
    linkingApple = false;
    if (currentUserId !== userId) return;
    button.disabled = false;
    button.removeAttribute('aria-busy');
    // Closing Apple's window changes nothing.
    if (outcome === 'cancelled') { methodsSay(''); return; }
    if (outcome !== 'linked') {
      methodsSay(outcome === 'refused' ? linkProblem(result.error || result.value?.error) : 'Your Apple ID wasn’t linked. Try again later.');
      return;
    }
    methodsSay('Apple ID linked. Next time you can sign in with Apple.');
    const user = result.value?.data?.user;
    if (Array.isArray(user?.identities)) methodsDraw(user.identities, user);
    else await methodsLoad({ user: { id: userId } });
  }

  signInForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (currentUserId || signInForm.hidden) return;
    const form = new FormData(signInForm);
    const email = String(form.get('email') || '').trim();
    const role_intent = String(form.get('role_intent') || 'owner');
    const shapeOk = /^[^\s@]+@[^\s@.]+\.[^\s@]{2,}$/.test(email);
    if (!shapeOk || email.length > 200) {
      setStatus('That does not look like an email address. Check it for a typo and try again.');
      return;
    }
    if (signInSubmit?.disabled) return;
    const requestVersion = ++signInVersion;
    setStatus('Sending sign-in email…');
    if (signInSubmit) signInSubmit.disabled = true;
    const askedAt = Date.now();
    const error = await requestLink(email, role_intent);
    if (requestVersion !== signInVersion || currentUserId) return;
    if (signInSubmit) signInSubmit.disabled = false;
    if (error) {
      setStatus(
        error.message === 'timeout'
          ? 'No answer from the sign-in service. Check the connection and try again.'
          : signInProblem(error, 'send')
      );
      return;
    }
    lastEmail = email;
    lastRoleIntent = role_intent;
    void tipsIntentKeep(email, askedAt);
    if (signInForm) signInForm.dataset.awaitingCode = 'yes';
    signInForm.hidden = true;
    if (verifyEmail) verifyEmail.textContent = email;
    if (verifyForm) {
      verifyForm.hidden = false;
      verifyForm.querySelector('input[name="token"]')?.focus();
    }
    startResendCooldown(45);
    setStatus(
      'Check your email. Open the link on this device, or type the six-digit code below — some mail scanners open links before you do.'
    );
  });

  signInForm?.addEventListener('input', () => {
    if (signInForm.hidden || !signInSubmit?.disabled) return;
    resetSignInAttempt();
    setStatus('Your sign-in details changed. Send a new link for these details.');
  });

  verifyResend?.addEventListener('click', async () => {
    if (currentUserId || verifyForm?.hidden || verifyResend.disabled || verifyingCode) return;
    if (!lastEmail) {
      setStatus('Enter the email address you want the link sent to.');
      return;
    }
    setStatus('Sending another sign-in email…');
    const requestVersion = ++signInVersion;
    verifyResend.disabled = true;
    if (verifySubmit) verifySubmit.disabled = true;
    const error = await requestLink(lastEmail);
    if (requestVersion !== signInVersion || currentUserId) return;
    if (verifySubmit) verifySubmit.disabled = false;
    if (error) {
      setStatus(
        error.message === 'timeout'
          ? 'No answer from the sign-in service. Check the connection and try again.'
          : signInProblem(error, 'send')
      );
      stopResendCooldown();
      return;
    }
    startResendCooldown(45);
    setStatus('Another link is on its way. Only the newest email works.');
  });

  verifyRestart?.addEventListener('click', () => {
    if (verifyRestart.disabled || currentUserId) return;
    resetSignInAttempt();
    if (signInForm) {
      signInForm.dataset.awaitingCode = 'no';
      signInForm.hidden = false;
    }
    if (verifyForm) { verifyForm.hidden = true; verifyForm.reset(); }
    setStatus('Enter the email address you want the link sent to.');
  });

  verifyForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (currentUserId || verifyForm.hidden || verifySubmit?.disabled) return;
    const form = new FormData(verifyForm);
    const token = String(form.get('token') || '').replace(/\D/g, '');
    if (token.length !== 6 || !lastEmail) {
      setStatus('Enter the six-digit code from the email.');
      return;
    }
    const requestVersion = ++signInVersion;
    verifyingCode = true;
    if (verifySubmit) verifySubmit.disabled = true;
    if (verifyRestart) verifyRestart.disabled = true;
    if (verifyResend) verifyResend.disabled = true;
    setStatus('Checking the code…');
    const result = await settled(
      supabase.auth.verifyOtp({ email: lastEmail, token, type: 'email' })
    );
    if (requestVersion !== signInVersion || currentUserId) return;
    if (result.timedOut) {
      // The SDK may still establish this session later. Do not start a
      // conflicting identity request while its outcome is unknown.
      setStatus('Sign-in has not been confirmed. Reload this page before trying a different email or code.');
      return;
    }
    const error = result.error || (result.value && result.value.error);
    verifyingCode = false;
    if (verifySubmit) verifySubmit.disabled = false;
    if (verifyRestart) verifyRestart.disabled = false;
    if (verifyResend) verifyResend.disabled = Boolean(resendTimer);
    if (error) {
      setStatus(signInProblem(error, 'code'));
      return;
    }
    if (signInForm) signInForm.dataset.awaitingCode = 'no';
    verifyForm.reset();
    setStatus('Signed in.');
  });

  spaceForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(spaceForm);
    const title = String(form.get('title') || '').trim();
    const locationGeneral = String(form.get('location_general') || '').trim();
    if (!title) {
      setStatus('Give the space a name so you can recognise it later.');
      return;
    }
    const locationProblem = generalLocationProblem(locationGeneral);
    if (locationProblem) {
      setStatus(locationProblem);
      spaceForm.querySelector('input[name="location_general"]')?.focus();
      return;
    }
    if (savingSpace) return;
    savingSpace = true;
    const savingUser = currentUserId;
    const submit = spaceForm.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    setStatus('Saving space…');
    const result = await settled(
      supabase.rpc('create_space', {
        p_title: title,
        p_category: String(form.get('category') || '').trim() || null,
        p_location_general: locationGeneral || null,
      })
    );
    savingSpace = false;
    if (submit) submit.disabled = false;
    if (currentUserId !== savingUser) return;
    const error = result.error || (result.value && result.value.error);
    if (sessionGone(result)) {
      showSignedOut('Your sign-in has expired, so the space was not saved. Sign in again and retry.');
      return;
    }
    if (result.timedOut || error) {
      setStatus(result.timedOut ? 'The save was not confirmed. Refresh your spaces before trying again, so you do not create a duplicate.' : 'Could not save the space. Check the connection and try again.');
      return;
    }
    spaceForm.reset();
    setStatus('Space saved on this account.');
    await loadDesk(supabase);
  });

  // Every form on this desk says what is wrong beside the field it is wrong
  // in, on blur and again at submit, and keeps what was typed.
  for (const form of [signInForm, verifyForm, spaceForm]) {
    if (form) window.VeyletPlace?.inlineValidation?.(form, statusEl);
  }

  document.getElementById('account-refresh')?.addEventListener('click', () => { void loadDesk(supabase); });
  // "Add a space" is a button in the page head; it opens the form under it.
  addSpaceOpen?.addEventListener('click', () => {
    if (!addSpaceEl) return;
    addSpaceEl.open = !addSpaceEl.open; addSpaceSync();
    if (addSpaceEl.open) spaceForm?.querySelector?.('input[name="title"]')?.focus?.();
  });
  addSpaceEl?.addEventListener('keydown', event => {
    if (event?.key !== 'Escape' || !addSpaceEl.open) return;
    addSpaceEl.open = false; addSpaceSync(); addSpaceOpen?.focus?.({ preventScroll: true });
  });
  // The views: a link in the bar changes the hash; the hash chooses the view.
  window.addEventListener?.('hashchange', () => {
    if (!currentUserId) return;
    if (location.hash === '#account-updated') {
      setStatus('Account details updated.');
      history.replaceState?.(null, '', '#account');
      viewShow('account', { focus: true });
      return;
    }
    const asked = viewFromHash();
    if (asked) viewShow(asked.view, { focus: true, anchor: asked.anchor, space: asked.space || null });
    else if (!String(location.hash || '').replace(/^#/, '')) viewShow('walkthroughs', { focus: true });
  });
  // The link for the view already showing changes no hash: it still lands on the heading.
  for (const name of VIEWS) {
    document.getElementById('desk-link-' + name)?.addEventListener('click', () => { if (location.hash === '#' + name) viewShow(name, { focus: true }); });
  }
  // The account menu closes on Escape (focus back on its button) and on a press outside it.
  deskMenu?.addEventListener('keydown', event => {
    if (event?.key !== 'Escape' || !deskMenu.open) return;
    deskMenu.open = false; document.getElementById('desk-menu-button')?.focus?.({ preventScroll: true });
  });
  document.addEventListener?.('click', event => { if (deskMenu?.open && !deskMenu.contains?.(event?.target)) deskMenu.open = false; });
  // Anything typed, ticked or armed in the list marks the desk as in use.
  list?.addEventListener('input', () => { deskDirty = true; });
  list?.addEventListener('change', () => { deskDirty = true; });
  list?.addEventListener('click', event => {
    if (event?.target?.closest?.('[data-armed="true"], input, textarea, select')) deskDirty = true;
  });
  spaceForm?.addEventListener('input', () => { deskDirty = true; });
  // Coming back to the tab is the moment people expect fresh status.
  let lastFocusLoad = 0;
  document.addEventListener?.('visibilitychange', () => {
    // A hidden tab stops reading render status; coming back reads it at once.
    if (document.hidden) { renderStop(); return; }
    if (!currentUserId) return;
    startRealtime(currentUserId);
    const now = Date.now();
    // When the desk does not reload, render status is read again on its own.
    if (deskDirty || !lastDesk || !lastDesk.rows.some(row => row.status === 'processing' || row.status === 'draft')
      || now - lastFocusLoad < 60000) { renderResume(); return; }
    lastFocusLoad = now; void loadDesk(supabase);
  });
  // Offline: stop reading and say how old the page is. Back online: read again, and
  // carry on polling; a person part-way through a form keeps it, and only the
  // capture status is read.
  window.addEventListener?.('offline', () => {
    if (!currentUserId || !deskShownAt) return;
    deskOffline();
  });
  window.addEventListener?.('online', () => {
    if (!currentUserId) return;
    startRealtime(currentUserId);
    if (!deskDirty) { void loadDesk(supabase); return; }
    if (render && render.ticket === deskVersion) { renderStop(); render.failures = 0; void renderRead(); } else renderSay('');
  });
  // Your own records, as a file. Metadata only: no link secrets, storage paths,
  // imagery or scene files. It is a convenience copy, not a backup of a tour.
  exportButton?.addEventListener('click', () => {
    if (!lastDesk || !currentUserId) { setStatus('Refresh your spaces first, then download your records.'); return; }
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) { setStatus('This browser cannot save the file. Try a current desktop browser.'); return; }
    const records = {
      exported_at: new Date().toISOString(), format: 'veylet-desk-records-1',
      note: 'Space and walkthrough records visible to this account. No link secrets, storage paths, imagery or scene files are included.',
      spaces: lastDesk.properties.map(row => ({ id: row.id, title: row.title, category: row.category || null, general_location: row.location_general || null, created_at: row.created_at || null,
        tours: lastDesk.rows.filter(tour => tour.property_id === row.id).map(tour => ({ id: tour.id, status: tour.status, created_at: tour.created_at || null, has_active_link: Boolean(tour.share_token) && !tour.share_paused_at,
          walkthrough_id: walkthroughOf(tour), version: revisionOf(tour), replaced_at: tour.superseded_at || null })) })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'veylet-records-' + records.exported_at.slice(0, 10) + '.json';
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    const saved = 'Records saved as a file. It lists your spaces and walkthroughs; it does not contain the walkthroughs themselves.';
    setStatus(saved);
    // Said next to the button too: the page's own status line is a screen away from it.
    const beside = document.getElementById('account-export-status');
    if (beside) beside.textContent = saved;
  });
  // Sign out: at the end of the Account view and in the account menu on every view.
  const menuSignOut = document.getElementById('desk-menu-sign-out');
  const signOutNow = async control => {
    if (control.disabled) return;
    control.disabled = true;
    // This browser only: the global default would also sign the iPhone app out.
    const result = await settled(supabase.auth.signOut({ scope: 'local' }));
    control.disabled = false;
    if (failed(result)) { if (deskMenu) deskMenu.open = false; setStatus('Sign-out was not confirmed. Check the connection and try again before leaving this shared device.'); return; }
    showSignedOut('Signed out on this browser.');
    // The page is the sign-in screen now: its heading is where the keyboard continues.
    const title = document.getElementById('account-title');
    if (title && deskBar) { title.tabIndex = -1; title.focus?.({ preventScroll: true }); }
  };
  signOut?.addEventListener('click', () => signOutNow(signOut));
  menuSignOut?.addEventListener('click', () => signOutNow(menuSignOut));
})().catch(() => {
  try { document.body?.classList?.remove('session-checking'); const opening = document.getElementById('account-opening'); if (opening) opening.hidden = true; } catch { /* nothing to reveal */ }
  const el = document.getElementById('account-status');
  if (el) {
    el.textContent =
      'The account page could not start on this device. Check the connection and reload.';
  }
});
