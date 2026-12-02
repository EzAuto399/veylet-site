/*
 * The launch stage switch (dist/stage.js; launch readiness plan §5 in the product repository):
 * one line, window.VEYLET_STAGE, decides what /, /start and /account say about getting an account.
 * The markup carries the default stage's words, so the pages read correctly before the script runs
 * and without it; sign-in by email link stays for existing and invited accounts at every stage.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Element } = require('./form-page-fake.cjs');

const dist = path.join(__dirname, '../dist');
const read = file => fs.readFileSync(path.join(dist, file), 'utf8');
const source = read('stage.js');
const PAGES = ['index.html', 'start/index.html', 'account/index.html'];

function load(extra = {}) {
  const window = { VEYLET_STAGE_MANUAL: true, ...extra };
  vm.runInNewContext(source, { window, document: undefined, Object });
  return window;
}

/** The launch-stage elements of one page's markup, as a person reads them before any script. */
function marked(html) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '');
  const text = inner => inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const pick = attr => [...clean.matchAll(new RegExp(`<(\\w+)\\b([^>]*\\b${attr}\\b[^>]*)>([\\s\\S]*?)</\\1\\s*>`, 'g'))]
    .map(m => ({ attrs: m[2], text: text(m[3]), href: (/\bhref="([^"]*)"/.exec(m[2]) || [])[1] || null,
      links: [...m[3].matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(l => ({ href: l[1], text: text(l[2]) })) }));
  return { labels: pick('data-launch-label'), ctas: pick('data-launch-cta'), accounts: pick('data-launch-account') };
}

/** A page with one label, one CTA (with its arrow icon) and one account line. */
function fakePage() {
  const label = new Element('strong');
  const icon = new Element('span', false, { class: 'icon-arrow' });
  const cta = new Element('a', false, { href: '/request?capture=self' });
  cta.textContent = 'Ask for an invitation ';
  cta.append(icon);
  cta.selectors = { '.icon-arrow': icon };
  const account = new Element('p');
  const root = new Element('html');
  const lists = { '[data-launch-label]': [label], '[data-launch-cta]': [cta], '[data-launch-account]': [account] };
  const doc = { documentElement: root, querySelectorAll: selector => lists[selector] || [], createElement: tag => new Element(tag) };
  return { doc, label, cta, icon, account, root };
}

test('the stage is one line, window.VEYLET_STAGE, and it is app (16 November 2026: on the App Store, rendering admitted weekly)', () => {
  const lines = source.split('\n').filter(line => /VEYLET_STAGE\s*=/.test(line));
  assert.deepEqual(lines, ["window.VEYLET_STAGE = 'app';"]);
  const window = load();
  assert.equal(window.VEYLET_STAGE, 'app');
  assert.equal(window.VeyletStage.DEFAULT, 'app');
  assert.deepEqual(Object.keys(window.VeyletStage.STAGES), ['app'], 'the retired test, invitation, waitlist and open stages are gone');
  assert.doesNotMatch(source, /Ask for an invitation|By invitation|Limited test|INVITATION|INVITED|Open to anyone/);
  assert.equal(window.VeyletStage.resolve(window.VEYLET_STAGE), 'app');
});

test('each page loads stage.js and its markup already reads as the default stage', () => {
  const { STAGES } = load().VeyletStage;
  const words = STAGES.app;
  for (const page of PAGES) {
    const html = read(page);
    assert.match(html, /<script src="\/stage\.js(\?v=[a-f\d]{16})?" defer><\/script>/, page);
    const { labels, ctas, accounts } = marked(html);
    for (const label of labels) assert.equal(label.text, words.label, page);
    for (const cta of ctas) assert.deepEqual([cta.text, cta.href], [words.cta.text, words.cta.href], page);
    for (const account of accounts) {
      assert.equal(account.text, `${words.account} ${words.accountLink.text}.`, page);
      assert.deepEqual(account.links, [{ href: words.accountLink.href, text: words.accountLink.text }], page);
    }
  }
  const home = marked(read('index.html')), start = marked(read('start/index.html')), account = marked(read('account/index.html'));
  assert.deepEqual([home.labels.length, home.ctas.length], [1, 1]);
  assert.deepEqual([start.labels.length, start.ctas.length], [1, 1]);
  assert.equal(account.accounts.length, 1);
  assert.match(account.accounts[0].attrs, /\bid="account-access-note"/, 'account.js still hides this line once signed in');
});

test('the old self-serve wording is gone from the sign-up calls to action', () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.doesNotMatch(html, /Start free/i, page);
    assert.doesNotMatch(html, />\s*Start with one space\s*(<span|<\/a)/, page);
    assert.doesNotMatch(html, /limited studio test|Account access is in a limited test\. Contact Veylet support/, page);
  }
});

test('app says Now on the App Store with the App Store button; an unknown value is app', () => {
  const { apply } = load().VeyletStage;
  const store = fakePage();
  apply(store.doc, 'app');
  assert.deepEqual([store.label.textContent, store.cta.textContent.trim(), store.cta.getAttribute('href'), store.cta.hidden],
    ['Now on the App Store', 'Get the app', 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913', false]);
  assert.ok(store.cta.children.includes(store.icon), 'the arrow icon is kept');
  assert.match(store.account.textContent, /Download the app to start your free month with 30 rooms included\..*Get the app\.$/);
  assert.equal(store.account.links()[0].getAttribute('href'), 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913', 'self-serve download on App Store');

  const typo = fakePage();
  assert.equal(apply(typo.doc, 'opne'), 'app');
  assert.equal(typo.cta.textContent.trim(), 'Get the app');
});

test('sign-in stays at every stage: the email-link form is markup the stage script never touches', () => {
  const account = read('account/index.html');
  assert.match(account, /<form id="account-sign-in" class="veylet-form">/);
  assert.match(account, /Email me a sign-in link/);
  assert.doesNotMatch(source, /account-sign-in|signIn|hidden = true;[^\n]*form/i);
  const signIn = fs.readFileSync(path.join(dist, 'account.js'), 'utf8');
  assert.match(signIn, /signInWithOtp\(/, 'sign-in by email link is unchanged');
});

// Owner decisions, 26 September 2026: captures are sent from the app; the public pages have one main
// path, the waitlist, with the weekly-groups line beside it; /request stays only for existing agreements.
const SEND = 'Send from the app: it uploads in the background. Check your account for rendering status.';
const flatText = html => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('home and /start describe sending from the app, and no export or private-transfer route survives', () => {
  for (const page of ['index.html', 'start/index.html']) {
    const words = flatText(read(page));
    assert.ok(words.includes(SEND), `${page} says: ${SEND}`);
    assert.doesNotMatch(words, /\bZIP\b|AirDrop|to Files|private transfer|capture-upload form|sending directly from the app|in-app sending is not|Export capture/i, page);
    assert.match(words, /automatic quality check/, `${page} keeps the automatic quality check`);
  }
  assert.match(flatText(read('start/index.html')), /Review before sharing\./);
  for (const page of [
    'help/uploading/index.html',
    'app/help/uploading/index.html',
    'account/index.html',
    'guides/iphone-lidar-vs-matterport/index.html',
  ]) {
    const words = flatText(read(page));
    assert.ok(words.includes(SEND), `${page} says the complete current sending status`);
    assert.doesNotMatch(words, /\busually (?:ready(?: in| within)?|within) 1(?:–|-|&ndash;|&#8211;)2 hours\b/i,
      `${page} does not promise the retired usual turnaround`);
  }
});

test('home and /start have one main path, the App Store, and link the enquiry form only for free capture sessions', () => {
  for (const page of ['index.html', 'start/index.html']) {
    const html = read(page);
    // Owner decision, 17 November 2026: free capture sessions in south-east Queensland, booked through /request.
    const main = html.match(/<main\b[\s\S]*?<\/main>/)[0];
    const requests = [...main.matchAll(/<a [^>]*href="\/request\?capture=unsure"[^>]*>([\s\S]*?)<\/a>/g)].map(m => flatText(m[1]));
    assert.equal(requests.length, 1, `${page} links /request once in the page body`);
    assert.match(requests[0], /Book a (?:capture )?session/, `${page}: the /request link books a session`);
    assert.match(flatText(main), /In south-east Queensland\? We’ll come to one of your spaces and capture it with you, free\./, page);
    assert.doesNotMatch(html, /Request a walkthrough|Tell us about your space|Ask about capture|Managed clients|in weekly groups|admitted weekly/i, page);
    const mainButtons = [...html.matchAll(/<a class="button"[^>]*href="([^"]*)"/g)].map(m => m[1]);
    assert.ok(mainButtons.length > 0 && mainButtons.every(href => href === 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913'), `${page} main buttons: ${mainButtons}`);
    assert.doesNotMatch(html, /href="\/waitlist"/, `${page} has removed waitlist links`);
  }
  assert.doesNotMatch(read('index.html'), /without the capture app/, 'the managed-option answer is gone');
});

test('the privacy notices describe open self-serve access with a legal-review marker, and no studio test', () => {
  const sentence = 'Anyone with a supported iPhone Pro or iPad Pro can download the app and create an account; for help, contact Veylet support at support@veylet.com.';
  for (const page of ['privacy/index.html', 'app/privacy/index.html']) {
    const html = read(page);
    assert.ok(html.includes(`<!-- LEGAL REVIEW 2026-09-26: access wording (stage open) -->${sentence}`), page);
    assert.doesNotMatch(html, /limited studio test|contact the studio before/i, page);
  }
  assert.doesNotMatch(read('app/privacy/index.html'), /href="\/waitlist"|A\$/, '/app/privacy names no purchase path or price');
});

// 29 Sep 2026 (owner): support@veylet.com (Cloudflare Email Routing) is the public address. Since 30 Sep 2026
// waitlist sign-ups and /request enquiries both go to the database, so FormSubmit and its former inbox
// (yoda@yodalai.xyz) appear nowhere.
test('the marketing, guide, help and privacy pages show support@veylet.com, and the old inbox and FormSubmit nowhere', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const roots = ['guides', 'help', 'app/help', 'privacy', 'app/privacy', 'start', 'request', 'waitlist'].map(dir => path.join(dist, dir));
  const files = [...roots.flatMap(walk), ...['index.html', 'llms.txt', 'enquiry.js'].map(file => path.join(dist, file))];
  for (const file of files.filter(f => /\.(?:html|js|txt)$/.test(f))) {
    const where = path.relative(dist, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /yoda@yodalai|yodalai\.xyz/i, where);
    assert.doesNotMatch(text, /formsubmit/i, where);
  }
  assert.doesNotMatch(read('waitlist/waitlist.js'), /formsubmit/i, 'waitlist sign-ups never go to FormSubmit');
});

test('the guides state the plan-bound hosting rule and the app send, with no studio route or twelve-month hosting', () => {
  const hosting = 'stays live while your plan is active; when the plan ends, its links keep working for 14 days, then go offline until the plan restarts.';
  for (const page of ['guides/what-is-a-3d-walkthrough/index.html', 'guides/iphone-lidar-vs-matterport/index.html']) {
    const words = flatText(read(page));
    assert.ok(words.includes(hosting), `${page}: ${hosting}`);
    assert.doesNotMatch(words, /twelve months after release|agreed private route|send it to the studio|the studio (?:reconstructs|processes)/i, page);
  }
  const lidarGuide = flatText(read('guides/iphone-lidar-vs-matterport/index.html'));
  assert.ok(lidarGuide.includes(SEND), `iPhone LiDAR guide says: ${SEND}`);
  assert.ok(lidarGuide.includes('We’ll email you when it’s ready.'),
    'iPhone LiDAR guide describes the wait without promising a turnaround');
  assert.match(lidarGuide, /automatic quality check stops a render that cannot work/i,
    'iPhone LiDAR guide identifies a hard quality failure');
  assert.match(lidarGuide, /Other findings .* do not block the render: they are flagged for you to check before approval\./,
    'iPhone LiDAR guide distinguishes advisory review flags');
  for (const page of ['guides/index.html', 'guides/what-is-a-3d-walkthrough/index.html', 'guides/iphone-lidar-vs-matterport/index.html']) {
    // The header and footer carry Contact (owner decision, 17 November 2026); the guide bodies still send no one to /request.
    assert.doesNotMatch(read(page).match(/<main\b[\s\S]*?<\/main>/)[0], /href="\/request/, `${page} does not link /request in its body`);
  }
});

test('home: the App Store is asked for in the hero and the closing band only, one See a result link per section, one stage line', () => {
  const home = read('index.html');
  const main = home.match(/<main\b[\s\S]*?<\/main>/)[0];
  const store = [...main.matchAll(/<a [^>]*data-analytics-cta="app_store"[^>]*data-analytics-placement="(\w+)"/g)].map(match => match[1]);
  assert.deepEqual(store, ['body', 'hero', 'body'], '20s viewer chip, hero and closing band');
  const closing = main.match(/<section class="closing-invitation"[\s\S]*?<\/section>/)[0];
  assert.match(closing, /data-analytics-cta="app_store"/, 'the body one is the closing band');
  assert.doesNotMatch(closing, /href="\/waitlist"/, 'the closing band has no waitlist link');
  assert.doesNotMatch(main.match(/<div class="walk-after">[\s\S]*?<\/div>/)[0], /app_store|href="\/waitlist"/, 'no mid-page main button');
  assert.match(home, /data-analytics-cta="app_store" data-analytics-placement="sticky">Get the app<\/a>/, 'the mobile sticky bar stays');
  // Design spec v2 (6.1): the stills band is cut and the sample is the hero; the client-example answer links to it.
  const faq = main.match(/<section class="faq-block[\s\S]*?<\/section>/)[0];
  assert.equal((faq.match(/href="\/see"/g) || []).length, 1, 'one See a result link, in the client-example answer');
  // The stage label and the price line.
  assert.doesNotMatch(main, /hero-admit/);
  assert.equal((main.match(/data-launch-label/g) || []).length, 1);
  // Design spec v2 (6.1): the price is one line under the hero's first section, and the stage label sits in the closing band.
  assert.match(main, /<p class="hero-note">1 free month with 30 rooms included, then the Veylet plan at A\$139\.99 a month or A\$1,399\.99 a year through the App Store, which you can cancel any time\. Nothing is charged during the free month; the first charge is on the day it ends\./);
  assert.match(main.match(/<section class="closing-invitation"[\s\S]*?<\/section>/)[0], /<strong data-launch-label>Now on the App Store<\/strong>/);
  // Shorter copy that keeps what is not yet proven, said once.
  const text = main.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const sentences = html => html.replace(/<[^>]+>/g, '').trim().split(/(?<=[.?!])\s+/).length;
  // Design spec v2 (6.1, 7.5): the three "no client-accepted walkthrough" disclaimers become one honest line under the hero.
  assert.equal((text.match(/a research capture processed by Veylet, not captured with an iPhone\./g) || []).length, 1);
  assert.doesNotMatch(text, /Pilot status|onboarding early accounts/, 'the App Store launch drops the pilot framing');
  const steps = [...main.matchAll(/<li data-walk-step[^>]*>.*?<\/button><p>([\s\S]*?)<\/p><\/li>/g)].map(match => match[1]);
  assert.equal(sentences(steps[2]), 1, 'step 3 is one sentence');
  assert.equal(sentences(steps[3]), 1, 'step 4 is one sentence');
  assert.ok(sentences(main.match(/<div class="closing-action">\s*<p>([\s\S]*?)<\/p>/)[1]) <= 2, 'closing paragraph');
  assert.doesNotMatch(text, /no client-accepted walkthrough to show yet/);
});

// 17 November 2026: the app has been on the App Store since 15 November 2026, so every guide's main
// button is the same App Store button as the home page, and no guide says the app is invite-only.
test('each guide’s main button is the App Store button, with no waitlist button or invitation-only wording', () => {
  const STORE = 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913';
  const guides = fs.readdirSync(path.join(dist, 'guides'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => `guides/${e.name}/index.html`);
  assert.ok(guides.length >= 6, `guides found: ${guides}`);
  for (const page of guides) {
    const html = read(page);
    const buttons = [...html.matchAll(/<a class="button"[^>]*>/g)].map(m => m[0]);
    assert.ok(buttons.length > 0, `${page} has a main button`);
    for (const button of buttons) {
      assert.equal(button, `<a class="button" href="${STORE}" data-analytics-cta="app_store" data-analytics-placement="body">`, page);
    }
    assert.doesNotMatch(html, />Join the waitlist </, `${page} has no waitlist button`);
    assert.doesNotMatch(flatText(html), /TestFlight|not (?:yet )?on the App Store|not listed on the App Store|invitation comes|by invitation only|from your invitation/i, page);
  }
  const llmsFull = read('llms-full.txt');
  assert.doesNotMatch(llmsFull, /Pilot status|TestFlight|invitation comes|from your invitation|Join the waitlist See/, 'llms-full.txt');
  assert.doesNotMatch(read('llms.txt'), /TestFlight|invited pilot/, 'llms.txt');
});

test('stage.js preserves campaign-decorated App Store hrefs and skips desktop QR modal on touch iPads', () => {
  const decoratedHref = 'https://apps.apple.com/au/app/veylet-3d-property-tours/id6814273913?pt=123456&ct=fb_launch_01&mt=8';
  const win = load({
    VeyletFirstTouch: {
      read: () => ({ utm_campaign: 'fb_launch_01' }),
      decorateAppStoreHref: href => `${href}?pt=123456&ct=fb_launch_01&mt=8`,
    },
  });
  const page = fakePage();
  page.cta.setAttribute('href', decoratedHref);
  win.VeyletStage.apply(page.doc, 'app');
  assert.equal(page.cta.getAttribute('href'), decoratedHref, 'existing ct/pt/mt query on data-launch-cta survives stage.js apply()');
  assert.equal(page.account.links()[0].getAttribute('href'), decoratedHref, 'newly created account link also gets decorated');

  // Touch iPad with Magic Keyboard (fine pointer + maxTouchPoints > 1) opens App Store directly without QR interception.
  const { createDocument } = require('./fake-dom.cjs');
  const ipadDoc = createDocument();
  const link = ipadDoc.createElement('a');
  link.setAttribute('href', decoratedHref);
  ipadDoc.body.append(link);
  const ipadWin = load({
    matchMedia: () => ({ matches: true }),
    navigator: { platform: 'MacIntel', maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
  });
  ipadWin.VeyletStage.mountAppQrModal(ipadDoc);
  let prevented = false;
  for (const fn of ipadDoc.listeners.get('click') || []) {
    fn({ button: 0, target: link, defaultPrevented: false, preventDefault() { prevented = true; } });
  }
  assert.equal(prevented, false, 'iPad with trackpad does not intercept App Store click with phone QR modal');

  // True desktop fine pointer (maxTouchPoints === 0) DOES intercept with the QR modal and preserves ct/pt/mt.
  const deskDoc = createDocument();
  const deskLink = deskDoc.createElement('a');
  deskLink.setAttribute('href', decoratedHref);
  deskDoc.body.append(deskLink);
  const deskWin = load({
    matchMedia: () => ({ matches: true }),
    navigator: { platform: 'MacIntel', maxTouchPoints: 0, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
  });
  deskWin.VeyletStage.mountAppQrModal(deskDoc);
  let deskPrevented = false;
  for (const fn of deskDoc.listeners.get('click') || []) {
    fn({ button: 0, target: deskLink, defaultPrevented: false, preventDefault() { deskPrevented = true; } });
  }
  assert.equal(deskPrevented, true, 'desktop browser opens QR modal');
  assert.equal(deskDoc.querySelector('[data-app-qr-direct]').getAttribute('href'), decoratedHref);
});

