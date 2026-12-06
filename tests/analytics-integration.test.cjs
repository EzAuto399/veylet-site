'use strict';
// Public acquisition wiring and the intake boundary. No vendor SDK or hosted request runs here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const siteLib = require('./site-lib.cjs');
const { Element, elementsById, FakeFormData, recordingFetch } = require('./form-page-fake.cjs');

const dist = path.join(__dirname, '../dist');
const read = file => fs.readFileSync(path.join(dist, file), 'utf8');
// Accepted GA-only scope: seven measurement pages. /apply was removed (it redirects to /offer).
const measurementPages = [
  'index.html',
  'start/index.html',
  'offer/index.html',
  'privacy/index.html',
  'see/index.html',
  'short-stay/index.html',
  'guides/3d-tour-cost-australia/index.html',
];
const hookPages = ['index.html', 'start/index.html', 'offer/index.html', 'see/index.html',
  'short-stay/index.html', 'waitlist/index.html', 'request/index.html', 'privacy/index.html'];
const destinations = ['waitlist', 'request', 'see', 'offer', 'start', 'app_store'];
const APP_STORE = 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913';
const placements = ['header', 'hero', 'body', 'footer', 'sticky', 'form'];
const answers = { name: 'Synthetic Name Canary', email: 'canary@example.invalid',
  business_type: 'sales_agent', device: 'iphone_pro_lidar', region: 'Synthetic Region', channels: ['own_website'] };
const config = { url: 'https://fixture.invalid', anonKey: 'synthetic-public-key' };

function attrs(tag) {
  return Object.fromEntries([...tag.matchAll(/\b([\w-]+)(?:="([^"]*)")?/g)].map(match => [match[1], match[2] ?? '']));
}

function publicHtml(dir = dist, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name.startsWith('.') || entry.name === 'samples' || entry.name === 'vendor') return [];
    const file = path.posix.join(prefix, entry.name);
    return entry.isDirectory() ? publicHtml(path.join(dir, entry.name), file) : file.endsWith('.html') ? [file] : [];
  });
}

function fixture(replies = [{ status: 200, body: { state: 'joined' } }], overrides = {}) {
  const ids = elementsById(read('waitlist/index.html'));
  ids['waitlist-form'].data = new FakeFormData({ ...answers, ...overrides });
  const events = [];
  const request = recordingFetch(replies);
  const document = { getElementById: id => ids[id] || null, createElement: tag => new Element(tag) };
  const window = { document, VEYLET_WAITLIST_MANUAL: true, VEYLET_SUPABASE: config, fetch: request.fetch,
    FormData: class { constructor(form) { return form.data; } },
    VeyletAnalytics: { track(name, props) { events.push(JSON.parse(JSON.stringify({ name, props }))); } } };
  const ctx = { window, document, JSON, Promise, Object, String, encodeURIComponent }; siteLib.load(ctx); vm.runInNewContext(read('waitlist/waitlist.js'), ctx);
  return { window, ids, events, requests: request.requests, api: window.VeyletWaitlist,
    send: () => window.VeyletWaitlist.send(window, ids['waitlist-form']) };
}

function validatorFixture(formID = 'waitlist', analytics) {
  const f = fixture();
  if (arguments.length > 1) f.window.VeyletAnalytics = analytics;
  const form = f.ids['waitlist-form'];
  if (formID === null) delete form.attributes['data-analytics-form'];
  else form.setAttribute('data-analytics-form', formID);
  const label = new Element('label');
  const control = new Element('input');
  Object.assign(control, { name: 'email', type: 'email', value: 'private-field-canary',
    willValidate: true, validity: { valid: false, typeMismatch: true }, dataset: {},
    closest: selector => selector === 'label' ? label : null,
    removeAttribute: name => { delete control.attributes[name]; }, scrollIntoView() {} });
  form.elements = [control];
  const handlers = [], calledPhases = [];
  form.addEventListener = (name, handler, capture) => { handlers.push({ name, handler, capture: capture === true }); };
  form.fire = async name => {
    const event = { target: form, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; } };
    // Model the browser's at-target capture-before-bubble ordering, including the stop.
    for (const capture of [true, false]) {
      for (const entry of handlers.filter(entry => entry.name === name && entry.capture === capture)) {
        if (event.stopped) return event;
        calledPhases.push(capture ? 'capture' : 'bubble');
        await entry.handler(event);
      }
    }
    return event;
  };
  f.window.addEventListener = () => {};
  vm.runInNewContext(read('place-fields.js'), { window: f.window, document: f.window.document });
  f.api.run(f.window);
  return { ...f, form, control, calledPhases };
}

test('only the seven accepted public measurement pages load local analytics, in config-before-runtime order', () => {
  const loaded = [];
  for (const file of publicHtml()) {
    const html = read(file);
    const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map(match => attrs(match[0]));
    const source = script => (script.src || '').split('?')[0];
    const configs = scripts.filter(script => source(script) === '/analytics-config.js');
    const runtimes = scripts.filter(script => source(script) === '/analytics.js');
    if (configs.length || runtimes.length) loaded.push(file);
    if (!measurementPages.includes(file)) {
      assert.equal(configs.length + runtimes.length, 0, `${file} must not load acquisition trackers`);
      assert.doesNotMatch(html, /<link[^>]*href="\/analytics\.css(?:\?[^"]*)?"/, `${file} must not load measurement CSS`);
      continue;
    }
    assert.equal(configs.length, 1, `${file} has one local config loader`);
    assert.equal(runtimes.length, 1, `${file} has one local runtime loader`);
    assert.ok('defer' in configs[0] && 'defer' in runtimes[0], `${file} defers both loaders`);
    assert.ok(scripts.indexOf(configs[0]) < scripts.indexOf(runtimes[0]), `${file} config loads first`);
    assert.match(html, /<link\b[^>]*href="\/analytics\.css(?:\?[^"]*)?"[^>]*>/, `${file} has consent styles`);
    assert.doesNotMatch(html, /<script\b[^>]*src="(?:https?:)?\/\/(?:[^/]*\.)?(?:googletagmanager\.com|facebook\.net)/i,
      `${file} does not bypass consent with a vendor script tag`);
  }
  assert.deepEqual(loaded.sort(), [...measurementPages].sort());
});

test('public CTA hooks use fixed destinations and placements and intake forms keep separate IDs', () => {
  for (const file of hookPages) {
    const html = read(file);
    const hooks = [...html.matchAll(/<a\b[^>]*\bdata-analytics-cta="[^"]*"[^>]*>/g)].map(match => attrs(match[0]));
    assert.ok(hooks.length > 0, `${file} has explicit public CTA hooks`);
    for (const hook of hooks) {
      assert.ok(destinations.includes(hook['data-analytics-cta']), `${file} fixed destination`);
      assert.ok(placements.includes(hook['data-analytics-placement']), `${file} fixed placement`);
      // A session link may carry the request form's one allowlisted preselection (19 Nov 2026); nothing else varies.
      const href = hook['data-analytics-cta'] === 'request' && hook.href === '/request?capture=unsure' ? '/request' : hook.href;
      assert.equal(href, hook['data-analytics-cta'] === 'app_store' ? APP_STORE : '/' + hook['data-analytics-cta'],
        `${file} the destination matches the actual link`);
      assert.notEqual(hook['aria-hidden'], 'true', `${file} decorative links are not CTAs`);
    }
  }
  assert.equal(fs.existsSync(path.join(dist, 'apply/index.html')), false, '/apply stays removed');
  for (const [file, id] of [['waitlist/index.html', 'waitlist'], ['request/index.html', 'request']]) {
    const forms = [...read(file).matchAll(/<form\b[^>]*>/g)].map(match => attrs(match[0]));
    assert.equal(forms.filter(form => form['data-analytics-form'] === id).length, 1, `${file} fixed form ID`);
  }
  assert.doesNotMatch(read('offer/index.html'), /<form\b[^>]*data-analytics-form/, 'the price illustration is not intake');
});

test('a real accepted waitlist response emits only the safe accepted-submission event', async () => {
  const f = fixture();
  assert.equal(await f.send(), 'joined');
  // The join is the only request (30 September 2026: no inbox copy; the database emails the studio).
  assert.equal(f.requests.length, 1);
  assert.match(f.requests[0].url, /\/rest\/v1\/rpc\/join_waitlist$/);
  assert.deepEqual(f.events, [{ name: 'waitlist_submission_accepted', props: { form_id: 'waitlist' } }]);
  assert.equal(f.ids['waitlist-form'].hidden, true);
  assert.equal(f.ids['waitlist-done'].hidden, false);
  assert.doesNotMatch(JSON.stringify(f.events), /Canary|canary@|Synthetic Region|sales_agent|iphone_pro|own_website|synthetic-public-key/);
});

test('the conversion waits for the RPC; duplicate in-flight submits do not create duplicate requests', async () => {
  const f = fixture();
  let finish;
  let calls = 0;
  f.window.fetch = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  f.api.run(f.window);
  const first = f.ids['waitlist-form'].fire('submit');
  const duplicate = f.ids['waitlist-form'].fire('submit');
  await duplicate;
  assert.equal(calls, 1);
  assert.deepEqual(f.events, []);
  finish({ ok: true, status: 200, json: async () => ({ state: 'joined' }) });
  await first;
  assert.deepEqual(f.events, [{ name: 'waitlist_submission_accepted', props: { form_id: 'waitlist' } }]);
});

test('validation and RPC failures emit fixed error codes without false conversions or personal fields', async () => {
  const cases = [
    [fixture([], { email: 'invalid' }), 'validation'],
    [fixture([{ status: 404, body: { code: 'PGRST202' } }, { status: 404, body: { code: 'PGRST202' } }]), 'unavailable'],
    [fixture([{ status: 200, body: { state: 'busy' } }]), 'busy'],
    [fixture([{ status: 200, body: { state: 'invalid', field: 'email' } }]), 'validation'],
    [fixture([{ status: 500, body: { message: 'raw-error-canary@example.invalid' } }]), 'network'],
    [fixture([{ status: 200, body: { state: 'unknown' } }]), 'network'],
    [fixture([new TypeError('network-canary@example.invalid')]), 'network'],
  ];
  for (const [f, error_code] of cases) {
    await f.send();
    assert.deepEqual(f.events, [{ name: 'form_error', props: { form_id: 'waitlist', error_code } }]);
    assert.doesNotMatch(JSON.stringify(f.events), /Canary|canary@|Synthetic Region|sales_agent|iphone_pro|own_website|raw-error|synthetic-public-key/);
  }
  assert.equal(cases[0][0].requests.length, 0, 'invalid local answers never reach the API');
});

for (const deploymentEnabled of [false, true]) test(`real analytics runtime preserves waitlist completion with source-OFF or release-GA-ON (${deploymentEnabled})`, async () => {
  const f = fixture();
  const scripts = [], local = new Map(), session = new Map();
  const storage = values => ({ getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) });
  const document = f.window.document;
  Object.assign(document, { referrer: '', readyState: 'loading', cookie: '',
    head: { appendChild(node) { scripts.push(node); return node; } }, addEventListener() {} });
  Object.assign(f.window, { location: new URL('https://veylet.com/waitlist'),
    navigator: { userAgent: 'Mozilla/5.0 Safari/605.1.15' },
    localStorage: storage(local), sessionStorage: storage(session),
    addEventListener() {}, setTimeout() { return 1; }, clearTimeout() {} });
  f.window.self = f.window; f.window.top = f.window;
  delete f.window.VeyletAnalytics;
  const context = vm.createContext({ window: f.window, document, URL, Date, Set, JSON, Object, Number });
  vm.runInContext(read('analytics-config.js'), context);
  // The shipped config is the GA-on release variant; the source-OFF variant is simulated.
  f.window.VEYLET_ANALYTICS_CONFIG = { ...f.window.VEYLET_ANALYTICS_CONFIG,
    deploymentEnabled, gaEnabled: true, metaEnabled: false, pageViewsOnly: true, consentVersion: 2, metaPixelId: '',
  };
  const granted = JSON.stringify({
    version: f.window.VEYLET_ANALYTICS_CONFIG.consentVersion, savedAt: Date.now(), analytics: true, ads: false,
  });
  local.set('veylet:measurement-choice:v1', granted);
  vm.runInContext(read('analytics.js'), context);
  assert.equal(typeof f.window.VeyletAnalytics.track, 'function', 'exercise the actual runtime, not a stub');
  assert.equal(await f.send(), 'joined');
  assert.equal(f.requests.filter(request => /\/rest\/v1\/rpc\/join_waitlist$/.test(request.url)).length, 1, 'the existing first-party join still runs once');
  assert.match(f.requests[0].url, /\/rest\/v1\/rpc\/join_waitlist$/);
  assert.equal(f.ids['waitlist-form'].hidden, true);
  assert.equal(f.ids['waitlist-done'].hidden, false);
  assert.equal(scripts.length, 0, 'stored consent cannot enable SDK loading in this release');
  assert.equal(f.window.gtag, undefined); assert.equal(f.window.fbq, undefined);
  assert.equal(f.window.dataLayer, undefined);
  assert.equal(session.has('veylet:waitlist-accepted:v1'), false, 'no measurement dedupe identifier is written');
  assert.deepEqual(f.events, [], 'the former analytics stub is not involved');
  assert.equal(local.get('veylet:measurement-choice:v1'), granted, 'valid GA consent stays intact; exclusion is not accidental consent invalidation');
  assert.equal(f.window.VeyletAnalytics.track('waitlist_submission_accepted', { form_id: 'waitlist' }), false);
});

test('a missing join_waitlist is measured as unavailable, with no other destination and no success', async () => {
  // 30 Sep 2026: the database is the only destination; the former FormSubmit inbox route is gone.
  const missing = fixture([{ status: 404, body: { code: 'PGRST202' } }, { status: 404, body: { code: 'PGRST202' } }, { status: 200, body: { success: 'true' } }]);
  assert.equal(await missing.send(), 'missing');
  assert.equal(missing.requests.length, 2, 'every answer, then the eight released ones; nothing else');
  assert.equal(missing.ids['waitlist-done'].hidden, true, 'no joined state is shown');
  assert.deepEqual(missing.events, [{ name: 'form_error', props: { form_id: 'waitlist', error_code: 'unavailable' } }]);
  const unconfigured = fixture([{ status: 200, body: { success: 'true' } }]);
  unconfigured.window.VEYLET_SUPABASE = null;
  assert.equal(await unconfigured.send(), 'missing');
  assert.equal(unconfigured.requests.length, 0);
  assert.deepEqual(unconfigured.events, [], 'no request, no outcome');
});

test('honeypot, DOM success and page loads never fabricate a submission outcome', async () => {
  const bot = fixture([], { _honey: 'bot' });
  await bot.send();
  assert.deepEqual(bot.events, []);
  assert.equal(bot.requests.length, 0);
  assert.equal(bot.ids['waitlist-done'].hidden, false, 'honeypot may show synthetic success without a conversion');
  const missingConfig = fixture(); missingConfig.window.VEYLET_SUPABASE = null;
  await missingConfig.send(); assert.deepEqual(missingConfig.events, [], 'no configured request produced an outcome');
  const shown = fixture(); shown.api.show(shown.window.document, 'joined');
  assert.deepEqual(shown.events, [], 'DOM success alone never emits');
  const fresh = fixture(); fresh.api.run(fresh.window);
  assert.deepEqual(fresh.events, [], 'a page load never implies a prior accepted submission');
});

test('the address guard emits only validation and never the private rejection text', async () => {
  const f = fixture();
  const region = new Element('input'); region.value = '12 Private Canary Street';
  f.ids['waitlist-form'].selectors = { '[name="region"]': region };
  f.window.VeyletPlace = { briefLocationProblem: () => 'private-address-canary: reject this location' };
  f.api.run(f.window);
  await f.ids['waitlist-form'].fire('submit');
  assert.equal(f.requests.length, 0);
  assert.deepEqual(f.events, [{ name: 'form_error', props: { form_id: 'waitlist', error_code: 'validation' } }]);
  assert.equal(region.focused, 1);
});

test('capture-phase validation emits one safe error before stopping the actual waitlist submit handler', async () => {
  const f = validatorFixture();
  const submitted = await f.form.fire('submit');
  assert.equal(f.form.noValidate, true, 'the real custom validator handles browser validation');
  assert.equal(submitted.defaultPrevented, true);
  assert.equal(submitted.stopped, true);
  assert.deepEqual(f.calledPhases, ['capture'], 'the waitlist bubble handler never receives this rejected submission');
  assert.equal(f.requests.length, 0);
  assert.deepEqual(f.events, [{ name: 'form_error', props: { form_id: 'waitlist', error_code: 'validation' } }]);
  assert.equal(f.control.value, 'private-field-canary', 'the typed answer remains intact');
  assert.equal(f.control.getAttribute('aria-invalid'), 'true');
  assert.equal(f.control.focused, 1);
  assert.match(f.ids['waitlist-status'].textContent, /One answer needs checking/);
});

test('capture-phase validation on private or uninstrumented forms produces no analytics event', async () => {
  for (const formID of [null, 'account', 'private-form-canary']) {
    const f = validatorFixture(formID);
    const submitted = await f.form.fire('submit');
    assert.equal(submitted.stopped, true);
    assert.equal(f.requests.length, 0);
    assert.deepEqual(f.events, []);
  }
  const bot = validatorFixture();
  const honey = new Element('input'); honey.value = 'bot-canary';
  bot.form.selectors = { '[name="_honey"]': honey };
  await bot.form.fire('submit');
  assert.deepEqual(bot.events, [], 'an invalid honeypot submission is still silent');
  assert.equal(bot.requests.length, 0);
});

test('capture-phase rejection preserves validation behavior when optional analytics is absent or throws', async () => {
  for (const analytics of [undefined, { track() { throw new Error('unavailable'); } }]) {
    const f = validatorFixture('waitlist', analytics);
    const submitted = await f.form.fire('submit');
    assert.equal(submitted.stopped, true);
    assert.equal(f.requests.length, 0);
    assert.equal(f.control.value, 'private-field-canary');
    assert.equal(f.control.focused, 1);
    assert.match(f.ids['waitlist-status'].textContent, /One answer needs checking/);
  }
});

test('missing, rejecting or throwing analytics cannot prevent real waitlist completion or recovery', async () => {
  for (const analytics of [undefined, {}, { track: () => false }, { track() { throw new Error('blocked'); } }]) {
    const f = fixture(); f.window.VeyletAnalytics = analytics;
    assert.equal(await f.send(), 'joined');
    assert.equal(f.requests.filter(request => /\/rest\/v1\/rpc\/join_waitlist$/.test(request.url)).length, 1);
    assert.equal(f.ids['waitlist-form'].hidden, true);
    assert.equal(f.ids['waitlist-done'].hidden, false);
    const busy = fixture([{ status: 200, body: { state: 'busy' } }]); busy.window.VeyletAnalytics = analytics;
    assert.equal(await busy.send(), 'busy');
    assert.equal(busy.ids['waitlist-form'].hidden, false);
    assert.equal(busy.ids['waitlist-fallback'].hidden, false);
  }
});

test('the public privacy notice describes the accepted seven-page AU default-on GA, Meta Pixel, and CAPI measurement', () => {
  const privacy = read('privacy/index.html').replace(/\s+/g, ' ');
  for (const statement of [
    'Google Analytics 4 runs by default on our home, getting-started, sample walkthrough, short-stay, cost guide, offer and privacy pages, including page views and basic device and session information.',
    'Advertising measurement (Meta Pixel and our first-party Meta Conversions API relay at hooks.veylet.com/meta/events) runs by default on those same seven public pages and can be turned off separately in Privacy choices: turning off one does not turn off the other. On those seven public pages only, it sends fixed page-view and App Store button-click labels plus approved campaign labels—never form contents, names, email addresses or captures—and never runs on enquiry, waitlist, account or private walkthrough pages.',
    'We also record button clicks to our public pages and the App Store using fixed destination and placement labels. Our site does not send form, waitlist or purchase events.',
    'We may include approved campaign labels from public links.',
    'Opting out cannot recall information already sent to Google or Meta.',
  ]) assert.ok(privacy.includes(statement), statement);
  assert.match(privacy, /href="https:\/\/policies\.google\.com\/privacy"/);
  assert.match(privacy, /href="https:\/\/www\.facebook\.com\/privacy\/policy\/"/);
  assert.doesNotMatch(privacy, /Advertising tracking, including Meta Pixel, is off\./);
});
