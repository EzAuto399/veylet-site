/*
 * /first-touch.js: keeps the first campaign link's utm labels, the click source
 * ('meta' or 'google', never raw fbclid/gclid), and the landing path in sessionStorage,
 * plus a random 32-hex session key (veylet.funnelSession) for cookieless first-party
 * funnel telemetry (landing_view, sample_tour_open, cta_click). No cookies, no localStorage.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dist = path.join(__dirname, '../dist');
const script = fs.readFileSync(path.join(dist, 'first-touch.js'), 'utf8');
const seeJs = fs.readFileSync(path.join(dist, 'see/see.js'), 'utf8');
const KEY = 'veylet.firstTouch';
const SESSION_KEY = 'veylet.funnelSession';

function storage(values = {}) {
  const map = new Map(Object.entries(values));
  return { map, getItem: key => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)) };
}

/** Loads the script as a page would: it captures on load and may post landing_view. */
function visit(search, pathname = '/', store = storage(), options = {}) {
  const requests = [];
  const clickHandlers = [];
  const document = options.document || {
    addEventListener(type, fn) { if (type === 'click') clickHandlers.push(fn); },
  };
  const fetch = options.fetch || (async (url, init) => {
    requests.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ recorded: true }) };
  });
  const window = {
    location: { search, pathname },
    sessionStorage: store,
    document,
    fetch,
    ...(options.windowOverrides || {}),
  };
  vm.runInNewContext(script, { window, JSON, Object, String, Math, Uint8Array, decodeURIComponent });
  let stored = null;
  try { stored = JSON.parse(store.map.get(KEY)); } catch { stored = null; }
  const fireClick = (attrs) => {
    const link = { getAttribute: name => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null) };
    const event = { target: { closest: selector => (selector === 'a[data-analytics-cta]' ? link : null) } };
    for (const handler of clickHandlers) handler(event);
  };
  return { window, store, stored: stored === undefined ? null : stored, requests, fireClick };
}

test('a campaign link keeps its labels, the click source and the landing path, never the click id', () => {
  const { window, store, stored } = visit('?utm_source=instagram&utm_medium=paid&utm_campaign=waitlist-sep&utm_content=reel_a&fbclid=IwAR0secret', '/see');
  assert.equal(window.VeyletFirstTouch.KEY, KEY);
  assert.equal(window.VeyletFirstTouch.SESSION_KEY, SESSION_KEY);
  assert.deepEqual(stored, { utm_source: 'instagram', utm_medium: 'paid', utm_campaign: 'waitlist-sep', utm_content: 'reel_a', click: 'meta', landing: '/see' });
  assert.doesNotMatch(store.map.get(KEY), /IwAR0secret|fbclid/);
  assert.deepEqual(JSON.parse(JSON.stringify(window.VeyletFirstTouch.read(window))), stored);
  const google = visit('?gclid=Cj0secret', '/offer').stored;
  assert.deepEqual(google, { utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '', click: 'google', landing: '/offer' });
  assert.equal(visit('?fbclid=a&gclid=b').stored.click, 'meta');
});

test('a link without campaign labels or click ids stores nothing in firstTouch', () => {
  for (const search of ['', '?', '?ref=newsletter', '?utm_source=', '?utm_term=roof']) assert.equal(visit(search).stored, null, search);
});

test('a link whose labels are all refused stores nothing, and a later clean link then stores', () => {
  const store = storage();
  assert.equal(visit('?utm_source=Instagram%20Post', '/see', store).stored, null);
  assert.equal(visit('?utm_medium=%3Cb%3E', '/', store).stored, null);
  assert.deepEqual(visit('?utm_source=instagram', '/offer', store).stored,
    { utm_source: 'instagram', utm_medium: '', utm_campaign: '', utm_content: '', click: '', landing: '/offer' });
});

test('the first campaign link of the visit wins; later links do not overwrite it', () => {
  const store = storage();
  visit('?utm_source=instagram', '/', store);
  const later = visit('?utm_source=google&gclid=x', '/offer', store);
  assert.equal(later.stored.utm_source, 'instagram');
  assert.equal(later.stored.click, '');
  assert.equal(later.window.VeyletFirstTouch.capture(later.window), null);
});

test('labels and landing paths outside the allowed shapes are kept as empty', () => {
  const long = 'a'.repeat(101);
  const { stored } = visit(`?utm_source=%3Cscript%3E&utm_medium=a+b&utm_campaign=${long}&utm_content=ok.1~2:3-4_5%2B6`, '/guides/a b');
  assert.deepEqual(stored, { utm_source: '', utm_medium: '', utm_campaign: '', utm_content: 'ok.1~2:3-4_5+6', click: '', landing: '' });
  assert.equal(visit('?utm_source=x&utm_source=y').stored.utm_source, 'x', 'the first value of a repeated label');
  assert.equal(visit('?utm_source=x', '//other.example/x').stored.landing, '', 'a second leading slash is refused');
  assert.equal(visit('?utm_source=x', '/guides/what-is-a-3d-walkthrough').stored.landing, '/guides/what-is-a-3d-walkthrough');
  assert.equal(visit('?utm_source=%E0%A4%A&utm_medium=paid').stored.utm_medium, 'paid', 'a malformed pair is skipped');
  const tampered = storage({ [KEY]: JSON.stringify({ utm_source: 'javascript:alert(1)<', click: 'tiktok', landing: 'https://evil.example/' }) });
  const { window } = visit('', '/', tampered);
  assert.deepEqual(JSON.parse(JSON.stringify(window.VeyletFirstTouch.read(window))),
    { utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '', click: '', landing: '' });
});

test('storage that is blocked or full is silently skipped', () => {
  const blocked = { location: { search: '?utm_source=instagram', pathname: '/' }, get sessionStorage() { throw new Error('SecurityError'); } };
  assert.doesNotThrow(() => vm.runInNewContext(script, { window: blocked, JSON, Object, String, Math, Uint8Array, decodeURIComponent }));
  assert.equal(blocked.VeyletFirstTouch.read(blocked), null);
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(visit('?utm_source=instagram', '/', full).window.VeyletFirstTouch.capture({ location: { search: '?utm_source=x', pathname: '/' }, sessionStorage: full }), null);
  const unreadable = storage({ [KEY]: '{not json' });
  const { window } = visit('', '/', unreadable);
  assert.equal(window.VeyletFirstTouch.read(window), null);
});

test('generates and reuses a cookieless 32-hex funnelSession and sends landing_view on public landing pages only', () => {
  const store = storage();
  const first = visit('?utm_source=facebook&utm_medium=paid_social&utm_campaign=launch_au&utm_content=pm_v1&fbclid=IwAR0secret', '/see', store);
  const sessionKey = store.map.get(SESSION_KEY);
  assert.match(sessionKey, /^[0-9a-f]{32}$/);
  assert.equal(first.requests.length, 1);
  const req = first.requests[0];
  assert.equal(req.url, 'https://ntupgokxauegrnnvacqt.supabase.co/rest/v1/rpc/record_funnel_event');
  assert.equal(req.init.method, 'POST');
  assert.equal(req.init.keepalive, true);
  assert.equal(req.init.credentials, 'omit');
  assert.equal(req.init.referrerPolicy, 'no-referrer');
  assert.ok(req.init.headers.apikey && req.init.headers.Authorization === 'Bearer ' + req.init.headers.apikey);
  const body = JSON.parse(req.init.body);
  assert.deepEqual(body, {
    p_session_key: sessionKey,
    p_stage: 'landing_view',
    p_page: '/see',
    p_destination: null,
    p_placement: null,
    p_utm_source: 'facebook',
    p_utm_medium: 'paid_social',
    p_utm_campaign: 'launch_au',
    p_utm_content: 'pm_v1',
    p_click_kind: 'meta',
  });
  assert.doesNotMatch(req.init.body, /IwAR0secret|fbclid/);

  // Reuses the same session key on subsequent pages in the tab and respects VEYLET_SUPABASE override.
  const second = visit('', '/offer', store, { windowOverrides: { VEYLET_SUPABASE: { url: 'https://custom.invalid/', anonKey: 'custom-anon' } } });
  assert.equal(store.map.get(SESSION_KEY), sessionKey);
  assert.equal(second.requests.length, 1);
  assert.equal(second.requests[0].url, 'https://custom.invalid/rest/v1/rpc/record_funnel_event');
  assert.equal(JSON.parse(second.requests[0].init.body).p_stage, 'landing_view');
  assert.equal(JSON.parse(second.requests[0].init.body).p_page, '/offer');

  // Non-landing pages (like /privacy or /terms) and framed / app webviews do not auto-fire landing_view.
  assert.equal(visit('', '/privacy', storage()).requests.length, 0);
  assert.equal(visit('', '/terms', storage()).requests.length, 0);
  assert.equal(visit('', '/see', storage(), { windowOverrides: { top: { id: 'parent' }, self: { id: 'child' } } }).requests.length, 0);
  assert.equal(visit('', '/see', storage(), { windowOverrides: { navigator: { userAgent: 'VeyletCapture/1.1.5' } } }).requests.length, 0);
});

test('CTA click listener and record() fire cta_click and sample_tour_open with stored attribution, and fetch errors are silently caught', async () => {
  const store = storage();
  const v = visit('?utm_source=facebook&utm_campaign=launch&fbclid=IwAR0x', '/see', store);
  assert.equal(v.requests.length, 1);

  v.fireClick({ 'data-analytics-cta': 'app_store', 'data-analytics-placement': 'hero' });
  assert.equal(v.requests.length, 2);
  const ctaBody = JSON.parse(v.requests[1].init.body);
  assert.equal(ctaBody.p_stage, 'cta_click');
  assert.equal(ctaBody.p_page, '/see');
  assert.equal(ctaBody.p_destination, 'app_store');
  assert.equal(ctaBody.p_placement, 'hero');
  assert.equal(ctaBody.p_utm_source, 'facebook');
  assert.equal(ctaBody.p_utm_campaign, 'launch');
  assert.equal(ctaBody.p_click_kind, 'meta');

  assert.equal(v.window.VeyletFirstTouch.record(v.window, 'sample_tour_open'), true);
  assert.equal(v.requests.length, 3);
  assert.equal(JSON.parse(v.requests[2].init.body).p_stage, 'sample_tour_open');
  assert.equal(v.window.VeyletFirstTouch.record(v.window, 'unknown_stage'), false);

  // Both synchronous fetch throws and rejected promises are swallowed cleanly.
  assert.doesNotThrow(() => visit('', '/', storage(), { fetch: () => { throw new Error('offline'); } }));
  assert.doesNotThrow(() => visit('', '/', storage(), { fetch: () => Promise.reject(new Error('network')) }));
  await new Promise(resolve => setImmediate(resolve));
});

test('dist/see/see.js wires sample_tour_open through VeyletFirstTouch.record once on player start', async () => {
  const { createDocument } = require('./fake-dom.cjs');
  const scripts = [];
  const document = createDocument({ onHeadAppend: node => { if (node.tagName === 'SCRIPT') scripts.push(node); } });
  const make = (tag, attrs = {}, parent) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.append(node);
    return node;
  };
  const stage = make('div', { 'data-see-stage': '', 'data-sample-base': '/samples/eyeful-apartment/' }, document.body);
  const box = make('div', { 'data-see-player': '' }, stage);
  const start = make('div', { 'data-player-start': '' }, box);
  const press = make('button', { 'data-explore': '' }, start);
  make('span', { 'data-explore-label': '' }, press);
  make('p', { 'data-player-status': '' }, start);
  const recorded = [];
  const window = {
    document,
    location: { reload() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    VeyletFirstTouch: { record: (win, stageName) => recorded.push({ sameLoc: win.location === window.location, stageName }) },
  };
  const ctx = vm.createContext(window);
  window.window = ctx;
  vm.runInContext(seeJs, ctx);
  press.click();
  assert.deepEqual(recorded, [{ sameLoc: true, stageName: 'sample_tour_open' }]);
  // Retrying after a failed load does not emit a duplicate sample_tour_open on the same page.
  scripts[0].onerror();
  await new Promise(resolve => setImmediate(resolve));
  press.click();
  assert.equal(recorded.length, 1);
});

test('first-touch.js runs before analytics.js so UTMs and fbclid click source survive prepareLanding()', () => {
  const store = storage();
  const local = storage();
  const document = { referrer: '', readyState: 'loading', cookie: '', head: { appendChild() {} }, addEventListener() {} };
  const query = '?utm_source=facebook&utm_medium=paid_social&utm_campaign=veylet_waitlist_20260927&utm_content=walkthrough_demo&fbclid=IwAR0secret';
  const window = {
    location: { href: 'https://veylet.com/' + query, search: query, pathname: '/', hash: '' },
    navigator: { userAgent: 'Mozilla/5.0' },
    sessionStorage: store,
    localStorage: local,
    history: { state: null, replaceState(_s, _t, next) { window.location.href = 'https://veylet.com' + next; window.location.search = ''; } },
    addEventListener() {},
    setTimeout() { return 1; },
    clearTimeout() {},
    fetch: async () => ({ ok: true, status: 200 }),
  };
  window.self = window;
  window.top = window;
  const ctx = { window, document, URL, Date, Set, JSON, Object, Number, String, Math, Uint8Array, decodeURIComponent };
  vm.runInNewContext(script, ctx);
  vm.runInNewContext(fs.readFileSync(path.join(dist, 'analytics-config.js'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(path.join(dist, 'analytics.js'), 'utf8'), ctx);
  assert.equal(window.location.search, '', 'analytics.js stripped the query string');
  assert.deepEqual(JSON.parse(store.map.get(KEY)), {
    utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'veylet_waitlist_20260927', utm_content: 'walkthrough_demo', click: 'meta', landing: '/',
  });
});

test('no cookie, no localStorage, and script order before analytics-config.js and analytics.js on measurement pages', () => {
  const code = script.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /XMLHttpRequest|sendBeacon|cookie|localStorage|Image\(/);
  const pages = [];
  const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full); else if (entry.name === 'index.html') pages.push(full);
  } };
  walk(dist);
  // App pages (account, sign-in callback, studio, unsubscribe) are never campaign landings and load nothing extra.
  const APP = ['account', 'auth/callback', 'studio', 'unsubscribe'].map(dir => path.join(dist, dir, 'index.html'));
  for (const file of APP) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /first-touch\.js/, path.relative(dist, file));
  const LANDINGS = ['', 'offer', 'see', 'start', 'waitlist', 'privacy'].map(dir => path.join(dist, dir, 'index.html'));
  for (const file of LANDINGS) {
    assert.ok(pages.includes(file), path.relative(dist, file));
    assert.match(fs.readFileSync(file, 'utf8'), /<script src="\/first-touch\.js(?:\?v=[a-f\d]{16})?" defer><\/script>/, path.relative(dist, file));
  }
  for (const rel of ['index.html', 'start/index.html', 'offer/index.html', 'privacy/index.html']) {
    const html = fs.readFileSync(path.join(dist, rel), 'utf8');
    assert.equal(html.split('/first-touch.js').length - 1, 1, `${rel} loads first-touch.js once`);
    assert.ok(html.indexOf('/first-touch.js') < html.indexOf('/analytics-config.js'), `${rel} loads first-touch before analytics-config`);
    assert.ok(html.indexOf('/first-touch.js') < html.indexOf('/analytics.js'), `${rel} loads first-touch before analytics`);
  }
  // On /waitlist it loads before the form script.
  const waitlist = fs.readFileSync(path.join(dist, 'waitlist/index.html'), 'utf8');
  assert.ok(waitlist.indexOf('/first-touch.js') < waitlist.indexOf('/waitlist/waitlist.js'));
});

test('decorateAppStoreHref and DOM link decoration propagate utm_content/utm_campaign to App Store ct/pt without fbclid leaks', () => {
  const baseHref = 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913';
  const attrs = {
    href: baseHref,
    'data-analytics-cta': 'app_store',
    'data-analytics-placement': 'hero',
  };
  const anchor = {
    getAttribute: name => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
    setAttribute: (name, value) => { attrs[name] = value; },
  };
  const doc = {
    readyState: 'complete',
    querySelectorAll: selector => (selector.includes('id6814273913') ? [anchor] : []),
    addEventListener() {},
  };
  const v = visit(
    '?utm_source=facebook&utm_campaign=t5_wk1_100&utm_content=vid_v1_pm_fish&fbclid=IwAR0secret',
    '/see',
    storage(),
    { document: doc }
  );
  assert.equal(attrs.href, `${baseHref}?ct=vid_v1_pm_fish&mt=8`);
  assert.doesNotMatch(attrs.href, /IwAR0secret|fbclid/);

  const decorate = v.window.VeyletFirstTouch.decorateAppStoreHref;
  assert.equal(
    decorate(baseHref, { utm_content: 'vid_v1_pm_fish' }, '12345678'),
    `${baseHref}?pt=12345678&ct=vid_v1_pm_fish&mt=8`
  );
  assert.equal(
    decorate(`${baseHref}?ct=existing&mt=8`, { utm_content: 'new_tag' }, '12345678'),
    `${baseHref}?ct=existing&mt=8`,
    'does not overwrite an existing ct param'
  );
  assert.equal(
    decorate(baseHref, { utm_campaign: '!!' + 'a'.repeat(55) + '!!' }),
    `${baseHref}?ct=${'a'.repeat(40)}&mt=8`,
    'strips invalid chars and truncates to 40 chars'
  );
  assert.equal(decorate(baseHref, { utm_source: 'facebook' }), baseHref, 'no-op without utm_content or utm_campaign');
  assert.equal(decorate('https://veylet.com/offer', { utm_content: 'vid_v1' }), 'https://veylet.com/offer');
});
