'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createDocument } = require('./fake-dom.cjs');
const { Element, elementsById, FakeFormData, recordingFetch } = require('./form-page-fake.cjs');
const siteLib = require('./site-lib.cjs');

const DIST = path.join(__dirname, '../dist');
const read = rel => fs.readFileSync(path.join(DIST, rel), 'utf8');

test('client-page.css scopes <=560px .agent-bar-name wrapping strictly to .agent-bar-multi', () => {
  const css = read('client-page.css');
  const start = css.indexOf('@media (max-width: 560px) {\n  .agent-bar:not([hidden])');
  assert.ok(start > 0, 'mobile agent-bar media block exists');
  const end = css.indexOf('@media (max-width: 380px)', start);
  const block = css.slice(start, end);
  assert.match(block, /\.agent-bar\.agent-bar-multi\s+\.agent-bar-name\s*\{\s*flex:\s*1 1 100%;\s*\}/);
  assert.doesNotMatch(block, /(?:^|\n)\.agent-bar-name\s*\{/, 'unscoped .agent-bar-name must not wrap 2-action bars');
  assert.doesNotMatch(block, /\.agent-bar\.agent-bar-multi\s+\.agent-bar-avatar/, 'duplicate avatar rule removed');
});

test('tour-page.js aligns /handoff?sample=1 Made with Veylet attribution with live watermark UTM', () => {
  const src = read('tour-page.js');
  const start = src.indexOf('if (isSamplePitch)');
  assert.ok(start > 0);
  const end = src.indexOf('} else if (!link.complete)', start);
  assert.ok(end > start);
  const sampleBlock = src.slice(start, end);
  assert.match(
    sampleBlock,
    /madeWith:\s*\{\s*label:\s*'Made with Veylet',\s*href:\s*'https:\/\/veylet\.com\/see\?utm_source=tour_watermark&utm_medium=referral'\s*\}/
  );
});

test('account-guide.css bounds capture-handoff-dialog height to the viewport with scroll', () => {
  const css = read('account-guide.css');
  const rule = css.match(/dialog\.capture-handoff-dialog\s*\{[^}]+\}/);
  assert.ok(rule, 'dialog.capture-handoff-dialog rule exists');
  assert.match(rule[0], /max-height:\s*calc\(100dvh - 24px\)/);
  assert.match(rule[0], /overflow-y:\s*auto/);
});

test('stage.js desktop QR modal adds colleague email, copy link, SEQ capture link, and dynamic Tab focus trap', async () => {
  const doc = createDocument();
  doc.documentElement = doc.createElement('html');
  const decorated = 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913?pt=99&ct=cold_outreach&mt=8';
  const cta = doc.createElement('a');
  cta.setAttribute('href', decorated);
  doc.body.append(cta);

  const copied = [];
  const win = {
    VEYLET_STAGE_MANUAL: true,
    document: doc,
    matchMedia: () => ({ matches: true }),
    navigator: {
      platform: 'MacIntel',
      maxTouchPoints: 0,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      clipboard: { writeText: async text => { copied.push(text); } },
    },
    encodeURIComponent,
  };
  win.window = win;
  vm.runInNewContext(read('stage.js'), { window: win, document: doc, navigator: win.navigator, encodeURIComponent, Object });
  win.VeyletStage.mountAppQrModal(doc);

  let prevented = false;
  for (const fn of doc.listeners.get('click') || []) {
    fn({ button: 0, target: cta, defaultPrevented: false, preventDefault() { prevented = true; } });
  }
  assert.equal(prevented, true);

  const modal = doc.querySelector('[data-app-qr-modal]');
  assert.ok(modal && !modal.hidden);
  const copyBtn = modal.querySelector('[data-app-qr-copy]');
  const forwardLink = modal.querySelector('[data-app-qr-forward]');
  const assistLink = modal.querySelector('[data-app-qr-assist]');
  const directLink = modal.querySelector('[data-app-qr-direct]');
  const statusEl = modal.querySelector('[data-app-qr-status]');
  assert.ok(copyBtn, 'copy link button rendered');
  assert.ok(forwardLink, 'email to colleague link rendered');
  assert.ok(assistLink, 'SEQ capture link rendered');
  assert.ok(directLink, 'direct App Store link rendered');
  assert.equal(assistLink.getAttribute('href'), '/request?capture=unsure');
  assert.match(forwardLink.getAttribute('href'), /^mailto:\?subject=/);
  assert.ok(decodeURIComponent(forwardLink.getAttribute('href')).includes(decorated), 'mailto carries decorated App Store URL');
  assert.ok(decodeURIComponent(forwardLink.getAttribute('href')).includes('https://veylet.com/start'));

  copyBtn.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(copied, [decorated]);
  assert.equal(statusEl.hidden, false);
  assert.match(statusEl.textContent, /App Store link copied/);

  // Tab trap wraps from last focusable (Close) to first focusable (Copy), and Shift+Tab reverses
  const closeBtn = modal.querySelector('.app-qr-close');
  assert.equal(doc.activeElement, closeBtn);
  let tabPrevented = false;
  for (const fn of doc.listeners.get('keydown') || []) {
    fn({ key: 'Tab', shiftKey: false, preventDefault() { tabPrevented = true; } });
  }
  assert.equal(tabPrevented, true);
  assert.equal(doc.activeElement, copyBtn, 'Tab from last control wraps to first control');

  let shiftTabPrevented = false;
  for (const fn of doc.listeners.get('keydown') || []) {
    fn({ key: 'Tab', shiftKey: true, preventDefault() { shiftTabPrevented = true; } });
  }
  assert.equal(shiftTabPrevented, true);
  assert.equal(doc.activeElement, closeBtn, 'Shift+Tab from first control wraps to last control');
});

test('/, /see, and /start include progressive colleague-forward handoff links with native share enhancement', async () => {
  for (const page of ['index.html', 'see/index.html', 'start/index.html']) {
    const html = read(page);
    assert.match(html, /data-forward-colleague/, `${page} includes data-forward-colleague`);
    assert.match(html, /href="mailto:\?subject=[^"]*"[^>]*data-forward-colleague/, `${page} keeps no-JS mailto fallback`);
  }

  const doc = createDocument();
  doc.documentElement = doc.createElement('html');
  const link = doc.createElement('a');
  link.setAttribute('href', 'mailto:?subject=Veylet&body=https%3A%2F%2Fveylet.com%2Fstart');
  link.setAttribute('data-forward-colleague', '');
  doc.body.append(link);

  const shared = [];
  const win = {
    VEYLET_STAGE_MANUAL: true,
    document: doc,
    location: { origin: 'https://veylet.com', pathname: '/start', href: 'https://veylet.com/start' },
    navigator: { share: async payload => { shared.push(payload); } },
  };
  win.window = win;
  vm.runInNewContext(read('stage.js'), { window: win, document: doc, navigator: win.navigator, location: win.location, encodeURIComponent, Object });
  assert.equal(typeof win.VeyletStage.mountColleagueForward, 'function');
  win.VeyletStage.mountColleagueForward(doc);

  let prevented = false;
  for (const fn of doc.listeners.get('click') || []) {
    fn({ button: 0, target: link, defaultPrevented: false, preventDefault() { prevented = true; } });
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prevented, true, 'mobile navigator.share intercepts mailto link');
  assert.equal(shared.length, 1);
  assert.equal(shared[0].url, 'https://veylet.com/start');
});

test('/request clarifies post-submit next steps, removes stale review line, and auto-opens recovery copy on failure', async () => {
  const html = read('request/index.html');
  assert.doesNotMatch(html, /Capture quality is still under review\./);
  const doneBlock = html.match(/<section class="request-done"[\s\S]*?<\/section>/)[0];
  assert.match(doneBlock, /href="\/see"/);
  assert.match(doneBlock, /href="\/start"/);

  const ids = elementsById(html);
  ids['enquiry-copy'].open = false;
  const { fetch } = recordingFetch([{ status: 500, body: { message: 'boom' } }]);
  const form = new Element('form');
  form.dataset = { enquiryRoute: 'managed' };
  form.data = new FakeFormData({
    capture_route: 'unsure', name_and_business: 'Sam', email: 'sam@example.invalid', space_category: 'Home',
    location: 'Brisbane', audience: 'Buyers inspecting remotely.', timing: '', device_model: '',
    size_and_rooms: '', enquiry_as: '', agency_fit: '', _honey: '',
  });
  const button = new Element('button');
  button.innerHTML = 'Ask about my space';
  form.selectors = { 'button[type="submit"]': button };
  form.lists = { '[name="capture_route"]': [Object.assign(new Element('input'), { value: 'unsure', checked: true })] };
  const doc = { getElementById: id => ids[id] || null, querySelector: sel => (sel === 'form[data-enquiry-route]' ? form : null), createElement: tag => new Element(tag) };
  const win = {
    document: doc, fetch, VEYLET_SUPABASE: { url: 'https://project.supabase.invalid', anonKey: 'k' },
    location: { search: '' }, sessionStorage: { getItem: () => null },
    FormData: class { constructor(target) { return target.data; } },
    localStorage: { removeItem() {} }, setTimeout: cb => cb(),
    navigator: { clipboard: { writeText: async () => {} } },
  };
  const ctx = { window: win, document: doc, location: win.location, URLSearchParams };
  siteLib.load(ctx);
  vm.runInNewContext(read('enquiry.js'), ctx);

  await form.fire('submit');
  assert.equal(ids['enquiry-copy'].open, true, 'failed submission automatically opens recovery copy details');
});

test('/support retires pre-automatic wording and offers 1-click structured diagnostics template', async () => {
  const html = read('support/index.html');
  assert.doesNotMatch(html, /while processing is attended/);
  assert.match(html, /href="mailto:support@veylet\.com\?subject=Veylet%20support&amp;body=/);
  assert.match(html, /id="support-copy-template"/);
  assert.match(html, /id="support-copy-status"[^>]*role="status"/);
  assert.match(html, /id="support-template-text"/);

  const scriptMatch = html.match(/<script>\s*\(\(\) => \{[\s\S]*?<\/script>/);
  assert.ok(scriptMatch, 'inline support template script exists');
  const inlineJs = scriptMatch[0].replace(/^<script>|<\/script>$/g, '');

  const runSupport = async clipboardFails => {
    const copied = [];
    const doc = createDocument();
    const btn = doc.createElement('button'); btn.id = 'support-copy-template';
    const status = doc.createElement('p'); status.id = 'support-copy-status';
    const output = doc.createElement('textarea'); output.id = 'support-template-text'; output.hidden = true;
    output.select = () => { output.selected = true; };
    doc.body.append(btn, status, output);
    const nav = {
      userAgent: 'TestBrowser/1.0',
      clipboard: {
        writeText: async text => {
          if (clipboardFails) throw new Error('denied');
          copied.push(text);
        },
      },
    };
    const win = { innerWidth: 390, innerHeight: 844 };
    vm.runInNewContext(inlineJs, { document: doc, window: win, navigator: nav });
    btn.click();
    await new Promise(resolve => setImmediate(resolve));
    return { copied, status, output };
  };

  const ok = await runSupport(false);
  assert.equal(ok.copied.length, 1);
  assert.match(ok.copied[0], /Space name:/);
  assert.match(ok.copied[0], /TestBrowser\/1\.0 \(390x844\)/);
  assert.match(ok.copied[0], /Do not include passwords/);
  assert.match(ok.status.textContent, /Support template copied/);

  const fallback = await runSupport(true);
  assert.equal(fallback.output.hidden, false);
  assert.equal(fallback.output.selected, true);
  assert.match(fallback.status.textContent, /Select and copy/);
});

test('/privacy and /app/privacy replace retired "by the studio" phrase with brand name "Veylet Studio"', () => {
  for (const file of ['privacy/index.html', 'app/privacy/index.html']) {
    const html = read(file);
    assert.doesNotMatch(html, /held separately by the studio\./, file);
    assert.match(html, /held separately by Veylet Studio\./, file);
  }
});

test('/offer uses singular "It starts" for the 1-month free trial hint', () => {
  const html = read('offer/index.html');
  assert.doesNotMatch(html, /id="accepted-on-hint">They start the day you activate/);
  assert.match(html, /id="accepted-on-hint">It starts the day you activate an eligible App Store subscription\./);
});

