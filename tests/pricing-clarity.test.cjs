const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const flat = (text) => text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const record = JSON.parse(read('dist/offer/offer.json'));
const plan = record.plans.find((entry) => entry.code === 'solo');
const bonus = record.earlyAnnualBonus.walkthroughs;
const bonusExpress = record.earlyAnnualBonus.expressRenders;
const current = Object.fromEntries([
  'dist/offer/index.html', 'dist/start/index.html', 'dist/index.html', 'dist/terms/index.html',
  'dist/account/index.html', 'dist/llms.txt',
].map((file) => [file, flat(read(file))]));
// Packs replace the single extra: their rooms are added only once the pack's payment has settled.
const fmt = (n) => 'A$' + n.toLocaleString('en-AU', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const escape = (s) => s.replace(/[$.*+?()[\]{}|\\^]/g, '\\$&');

test('the canonical offer is 2026-11-11.1 and separates payment channels and unavailable conversion paths', () => {
  // Offer 2026-09-26.1 changed hosting only (live while a plan is active, offline 14 days after it ends);
  // 2026-09-26.2 keeps the A$49 hosting extension in a new role (owner, 26 September 2026): after the
  // plan's 14 days it keeps one walkthrough online until the extension ends, on request, by studio invoice,
  // never in the app. 2026-09-26.3 (owner, offer v9.1) counts walkthroughs by rooms, sells Super fast only
  // while fast GPUs start quickly, opens sign-up to anyone and adds a fair-use cap of 12 render attempts
  // to the free months. 2026-09-28.1 (owner decision record): 1-month free trial with 3 accepted
  // walkthroughs, A$139.99 monthly, A$1,399.99 yearly for a 20-walkthrough pool, the early-annual
  // bonus retired for new agreements, no turnaround time promise, and Super fast sold only while
  // its Sydney GPU-start availability gate is green. 2026-09-29.1 (owner, 29 September 2026): the
  // yearly pool is 24, the same 2 a month as monthly, at the same A$1,399.99. 2026-09-29.2 (owner,
  // 29 September 2026): the free month and the paid month carry the same 3, up to 6 banked, and the
  // yearly pool is 36 at the same A$1,399.99. 2026-11-11.1 (owner, 11 November 2026; accepted, not
  // released): the billing unit is the room, at the same prices: 30 a month, up to 40 banked on top
  // of the month's 30, a yearly pool of 360, packs of 30 and 100, 10 bonus rooms for a referral.
  // Every earlier version is history.
  assert.equal(record.version, '2026-12-08.1');
  assert.equal(record.allowanceUnit, 'room');
  assert.deepEqual(record.history.map((entry) => [entry.version, entry.replacedBy]),
    [['2026-09-25.2', '2026-09-26.1'], ['2026-09-26.1', '2026-09-26.2'], ['2026-09-26.2', '2026-09-26.3'], ['2026-09-26.3', '2026-09-27.1'], ['2026-09-27.1', '2026-09-28.1'], ['2026-09-28.1', '2026-09-29.1'], ['2026-09-29.1', '2026-09-29.2'], ['2026-09-29.2', '2026-11-11.1'], ['2026-11-11.1', '2026-12-08.1'], ['2026-12-08.1', undefined]]);
  // The last entry is the current version: accepted by the owner, not released.
  const current = record.history.at(-1);
  assert.deepEqual({ version: current.version, on: current.on, status: current.status }, { version: '2026-12-08.1', on: '2026-12-08', status: 'accepted by the owner on 8 December 2026; local candidate pending App Store Connect price update' });
  const roomsEntry = record.history.at(-2);
  // UX plan 18 November 2026, item 7: the record was made to say what the pages say, with the version unchanged.
  assert.match(roomsEntry.restated, /^18 November 2026, version unchanged: .*No price, allowance or product changed\.$/);
  assert.match(record.history.at(-3).change, /the billing unit is the room, was the accepted walkthrough/);
  assert.match(record.history.at(-3).change, /Prices, hosting, the hosting extension, the first-tour redo, corrections and Super fast are unchanged\./);
  // 2026-09-29.2 was restated on 29 September 2026: no price moved.
  assert.match(record.history.at(-3).restated, /members' annual \(A\$990\) is removed; it is not sold, quoted or started/);
  assert.deepEqual(record.audience, { who: 'anyone: agents, property managers and freelancers', separateTiers: false,
    rule: 'Get started in the app within available self-service capacity. Everyone has the same plan and prices. One trial per ABN and workspace.' });
  assert.doesNotMatch(JSON.stringify(record), /open sign-up/);
  assert.equal(record.freeMonths.renderAttemptCap, undefined);
  assert.equal(record.freeMonths.fairUse, undefined);
  assert.equal(record.expressRender.availability, 'only while its availability gate is green: a 7-day GPU-start probe on the fastest GPU available shows starts within 5 minutes at the 90th percentile; until the probe has data Super fast is not sold');
  assert.equal(record.expressRender.unavailableText, "Super fast isn't available right now");
  assert.match(record.expressRender.availabilityRule, /its availability gate is green: the 7-day GPU-start probe on the fastest GPU available.*nothing is charged/);
  assert.match(record.expressRender.refundPromise, /^unchanged for orders taken: an order already paid keeps the 30-minute promise or is refunded automatically$/);
  assert.equal(record.freeMonths.hostingDaysAfterPlanEnds, 14);
  assert.equal(record.services.hostingPerWalkthroughPerFurtherYearAud, 49, 'the hosting extension is on sale again');
  assert.equal('hostingPerWalkthroughPerFurtherYearAud' in record.retiredServices.items, false);
  const extension = plan.hosting.extension;
  assert.equal(plan.hosting.extensionSold, true);
  assert.deepEqual([extension.priceAud, extension.per, extension.term, extension.channels, extension.surfaces],
    [record.services.hostingPerWalkthroughPerFurtherYearAud, 'walkthrough', 'a year', ['studioInvoice'], ['website']]);
  assert.match(extension.rule, /keeps one walkthrough online after the plan's 14 days, until the extension ends/);
  assert.match(extension.howBought, /on request.*after payment.*card on the website is not built/);
  assert.equal(extension.appStore, 'never sold or mentioned in the app');
  assert.equal(plan.listingExports.included, true);
  assert.deepEqual(record.plans.map((entry) => [entry.code, entry.name]), [['solo', 'Veylet plan']]);
  assert.deepEqual(record.retiredPlans.codes, ['studio', 'office', 'one', 'founding']);
  assert.deepEqual(record.appStore.sold, ['soloMonthly', 'soloAnnual']);
  assert.equal(record.appStore.annualSoldInApp, true);
  assert.deepEqual(record.appStore.introductoryOffer, { type: 'free_trial', months: 1, oncePerAppleId: true });
  assert.equal(record.freeMonths.months, 1);
  assert.equal(record.freeMonths.includedRooms, 30);
  assert.equal(record.freeMonths.includedWalkthroughs, record.freeMonths.includedRooms, 'the old key carries the room count for existing readers');
  // Offer 2026-09-25.2: every channel starts with a payment method on file; renewal stays per channel.
  assert.equal(record.freeMonths.cardRequired, true);
  assert.deepEqual(record.freeMonths.cardOnFile, { required: true,
    appStore: "Apple's 1-month free introductory offer (a payment method on the Apple Account is required)",
    web: "not offered for new subscriptions",
    invoice: 'existing agreed terms only' });
  // UX plan 18 November 2026, item 7: new subscriptions are Apple's, which renew automatically when the free month ends.
  assert.equal(record.freeMonths.autoRenews, true);
  assert.deepEqual(record.freeMonths.autoRenewalByChannel, { appStore: true, websiteCard: true, studioInvoice: false });
  assert.deepEqual(record.freeMonths.earlyPaidSwitchAvailable, { websiteCard: false, studioInvoice: true, appStore: false });
  assert.match(record.freeMonths.earlyPaidSwitchNote, /renew automatically on the day the free month ends unless cancelled through Apple/);
  assert.match(record.freeMonths.earlyPaidSwitchNote, /The website takes no card payment\./);
  assert.match(record.freeMonths.earlyPaidSwitchNote, /with separate consent/);
  assert.match(record.freeMonths.earlyPaidSwitchNote, /never shortens the free month or starts billing early/);
  assert.deepEqual(record.subscriptionCheckout.newBuyerChannels, ['appStore']);
  assert.equal(record.subscriptionCheckout.websiteCardEnabled, false);
  // The reminder has a day count but is not running: every surface says planned.
  assert.equal(record.freeMonths.reminderDaysBeforeFirstCharge, 7);
  assert.match(record.freeMonths.reminderStatus, /^planned: reminder email 7 days before the first charge \(not yet operational\)$/);
  assert.match(record.freeMonths.renewalNotice, /Veylet email reminders are not yet operational/);
  // The practice-room gate is the app's today, not the server's: the record says so in these words.
  assert.equal(record.freeMonths.verification, 'One trial per agency (ABN) and workspace, subject to Apple introductory offer eligibility. The practice room is optional.');
  assert.match(record.freeMonths.paymentSetup, /App Store.*written studio invoice terms/);
  assert.match(record.freeMonths.morePacks, /^top-up packs are not sold yet, in the app or on the website/);
  assert.match(plan.webAudScope, /existing signed website card or studio invoice agreements only/);
  assert.deepEqual({ webAud: plan.webAud, appAud: plan.appAud, includedPerMonth: plan.includedPerMonth, annualAud: plan.annualAud,
    annualAppAud: plan.annualAppAud, annualIncluded: plan.annualIncluded, maxBanked: plan.rollover.maxBanked, seats: plan.seats },
  { webAud: 119.99, appAud: 99.99, includedPerMonth: 30, annualAud: 999.99, annualAppAud: 999.99, annualIncluded: 360, maxBanked: 40,
    seats: 'one account for now; shared seats are not available yet' });
  assert.match(plan.hosting.status, /enforced: released walkthroughs go offline 14 days after the plan ends/);
  assert.doesNotMatch(plan.hosting.status, /server enforcement .* not yet released/);
  assert.deepEqual([bonus, bonusExpress], [4, 4], 'a bonus already granted keeps its terms');
  assert.match(record.earlyAnnualBonus.status, /^removed from offer 2026-09-28\.1/, 'the early-annual bonus is retired for new agreements');
  assert.deepEqual({ name: record.expressRender.name, webAud: record.expressRender.webAud, appStore: record.expressRender.appStore, dailyCap: record.expressRender.dailyCap },
    { name: 'Super fast render', webAud: 29, appStore: false, dailyCap: null });
  assert.deepEqual(record.processing, { automatic: true,
    turnaround: "Standard rendering: we'll email you when it's ready; no time promise until pilot turnaround is measured. No person checks it.",
    qualityGate: 'an automatic quality check stops a render that cannot work (no usable photos or depth, too large for a phone, over the upload limits): it retries once when a retry can help, then asks for a recapture of the named rooms; other findings (held-out photo match, coverage, floaters, walkable paths, plus an AI visual check once the privacy notice covers it) do not block: they are shown as flagged areas for the account to look at before approving',
    approval: 'the account reviews and approves before sharing' });
  assert.match(record.anchor.sourceDoc, /^property-3d-studio\/docs\/pricing-and-unit-economics\.md$/);
  assert.equal(record.anchor.checked, '2026-09-29');
  assert.match(record.guarantee.scope, /the account's first accepted walkthrough; the redo is a correction revision \(no unit, same link\); a recapture visit is not included/);
  assert.deepEqual(record.earlyAnnualBonus.channels.sort(), ['appStore', 'invoice', 'web']);
  assert.deepEqual([record.referral.referrerRooms, record.referral.referredRooms, record.referral.referrerWalkthroughs, record.referral.referredWalkthroughs], [10, 10, 10, 10]);
  assert.equal(record.packRules.sold, false);
  assert.match(record.packRules.channels.web, /^not available: packs are not sold yet, and the website takes no card payment$/);
  assert.match(record.packRules.channels.app, /later app version/);
  assert.match(record.packRules.expires, /12 months after purchase/);
  for (const pack of record.packs) assert.equal(pack.validMonths, 12, pack.code);
  // The single extra is gone from the record; packs replace it for new purchases.
  for (const key of ['extraWalkthroughWebAud', 'extraWalkthroughAppAud', 'extraWalkthroughInApp', 'extraAuthorizationRequired']) {
    assert.equal(record.freeMonths[key], undefined, key);
  }
});

test('current sales and onboarding copy cannot restore universal trial, a members-only annual or unsupported delivery promises', () => {
  for (const [file, text] of Object.entries(current)) {
    for (const forbidden of [
      // No studio check, no person checking and no business-hours turnaround (owner decision, 25 September 2026).
      /studio check|a person checks|checked by a person|next business day|2 business hours|5 a day/i,
      /every new account (?:gets|receives|with)|(?:six|3|three) free months for every new account/i,
      // Whole-home counting is by bedrooms, a second dwelling or floor area, never by levels.
      /multi-level[^.]{0,100}count(?:s)? as (?:two|2)/i,
      /app[^.]{0,100}(?:tells you|judges)[^.]{0,100}good enough/i,
      /practice capture the app judges/i,
      /(?:we|Veylet|the website) (?:will )?(?:send|remind)[^.]{0,100}(?:seven|7) days/i,
      /reminder (?:email )?(?:is|was|will be) sent|reminder seven days before the first charge/i,
      /members[ -]only|Members get an annual price|after (?:their|your) first accepted walkthrough/i,
    ]) assert.doesNotMatch(text, forbidden, `${file} must not restore ${forbidden}`);
  }
  for (const file of ['dist/offer/index.html', 'dist/start/index.html', 'dist/index.html', 'dist/account/index.html']) {
    assert.match(current[file], /route checks/i, `${file} identifies the actual app feedback`);
    // Owner decision, 25 September 2026: an automatic quality check assesses capture quality; no person does.
    assert.match(current[file], /automatic(?:ally| quality check) assess(?:es)? capture quality/i,
      `${file} leaves capture-quality assessment with the automatic check`);
    assert.doesNotMatch(current[file], /studio assess(?:es)? capture quality|(?<!no )person checks|checked by a person/i, `${file} puts a person back in the loop`);
  }
  assert.match(current['dist/start/index.html'], /Eligible App Store subscribers receive 1 free month with 30 rooms in total/);
  // Only the website annual is stated as months free, and only with the annual named beside it.
  for (const file of ['dist/offer/index.html', 'dist/index.html', 'dist/llms.txt']) {
    for (const match of current[file].matchAll(/[^.]*\b2 months free\b[^.]*/g)) {
      assert.match(match[0], /annual|a year/i, `${file}: months free without the annual: ${match[0]}`);
      assert.doesNotMatch(match[0], new RegExp(`${escape(fmt(plan.annualAppAud))}[^;,]{0,20}2 months free`), `${file}: months free against the App Store price`);
    }
  }
});

// Offer 2026-11-11.1: a tour uses the rooms counted in it; 2026-09-27.1's one-capture-one-walkthrough rule is retired.
const CAPTURE_RULE = /A tour uses the rooms counted in it\b/;
const RETIRED_CAPTURE_RULE = /uses one walkthrough, regardless of room count/;
const RETIRED_HOME_RULE = /5 or more bedrooms, a second dwelling or more than 350 m² of floor area counts as 2/;

test('service units: the unit is the room; correction and recapture use none', () => {
  assert.equal(record.counting.unit, 'room');
  assert.equal(record.counting.usedWhen, 'a tour passes the automatic check and the workspace approves it; rooms are used once, at the first approval');
  assert.deepEqual(record.counting.roomSize, { maxStandingSpots: 4, largerCountsAs: 2, rule: 'a room has up to four standing spots; a larger one counts as two rooms' });
  assert.deepEqual(record.counting.connectingSpace, { free: true, maxStandingSpots: 2, rule: 'a hall, stairs, landing, entry or other connecting space is free with up to two standing spots, and counts as a room when larger' });
  assert.equal(record.counting.notGoodEnoughCounts, false);
  const scope = record.walkthroughScope;
  assert.equal(scope.roomsPerWalkthrough, undefined);
  assert.equal(scope.unitsPerAcceptedCapture, undefined);
  assert.match(scope.rule, CAPTURE_RULE);
  assert.equal(scope.unit, 'room');
  assert.match(scope.countedBy, /authoritative acceptance ledger.*quality check and workspace approval/);
  assert.equal(scope.usesNone, 'a correction of the same walkthrough, and a permitted whole recapture including every original room');
  assert.match(scope.link, /one link and one QR code per capture/);
  assert.match(scope.link, /permitted whole recapture including every original room keeps the same link/);
  for (const key of ['countsAsTwo', 'declaredAt']) assert.equal(key in scope, false, `walkthroughScope.${key} is retired`);
  for (const key of ['largeOrMultiLevelMayCountAsTwo', 'largeHomeUnits', 'largeHomeRule']) assert.equal(key in record.counting, false, key);
  assert.equal(record.retiredTerms.items['walkthroughScope.countsAsTwo'], '5 or more bedrooms, a second dwelling, or more than 350 m² of floor area');
  assert.match(scope.status, /historical usage is unchanged/);
  assert.match(record.retiredTerms.rule, /room-count rules are superseded for new captures/);
  assert.match(record.retiredTerms.rule, /one accepted capture uses one walkthrough/);
  assert.match(record.retiredTerms.rule, /The walkthrough unit itself is superseded by offer 2026-11-11\.1 \(retiredTerms\.walkthroughUnit\): the unit is the room\./);
  assert.equal(record.retiredTerms.items['counting.unit'], 'accepted_walkthrough');
  assert.match(record.retiredTerms.items['walkthroughScope.rule'], RETIRED_CAPTURE_RULE);
  assert.deepEqual([record.retiredTerms.walkthroughUnit.includedPerMonth, record.retiredTerms.walkthroughUnit.annualIncluded, record.retiredTerms.walkthroughUnit.maxBanked,
    record.retiredTerms.walkthroughUnit.freeMonthIncluded, record.retiredTerms.walkthroughUnit.packs, record.retiredTerms.walkthroughUnit.referralBonus], [3, 36, 6, 3, [3, 10], 1]);
  assert.match(record.retiredTerms.rule, /Historical usage and existing signed agreements remain unchanged/);
  assert.match(record.packRules.unit, /one counted room per pack room; a capture that is not good enough uses none/);
  assert.match(current['dist/offer/index.html'], CAPTURE_RULE, 'the offer page states the room rule');
  assert.doesNotMatch(current['dist/offer/index.html'], RETIRED_CAPTURE_RULE, 'the offer page drops the one-walkthrough rule');
  assert.doesNotMatch(current['dist/offer/index.html'], RETIRED_HOME_RULE, 'the offer page drops the bedroom rule');
  assert.doesNotMatch(current['dist/offer/index.html'], /up to 8 rooms|each further 8 rooms/i);
  assert.doesNotMatch(current['dist/offer/index.html'], /12 render attempts|fair.use cap/i);
  // UX plan 18 November 2026, item 8: the offer page no longer advertises Super fast; the record keeps its gate.
  assert.doesNotMatch(current['dist/offer/index.html'], /data-offer-express|A\$29/);
  assert.equal(record.expressRender.advertised, false);
  assert.match(current['dist/llms.txt'], /Corrections are free: redoing rooms in the same tour uses no rooms and keeps the same link/);
});

test('the room rule reaches /start, /terms and llms.txt without the retired capture, bedroom or 8-room rules', () => {
  for (const file of ['dist/start/index.html', 'dist/terms/index.html', 'dist/llms.txt']) {
    assert.match(current[file], CAPTURE_RULE, `${file} states the room rule`);
    assert.doesNotMatch(current[file], RETIRED_CAPTURE_RULE, `${file} still states the retired one-walkthrough rule`);
    assert.doesNotMatch(current[file], RETIRED_HOME_RULE, `${file} still states the retired bedroom rule`);
    assert.doesNotMatch(current[file], /up to 8 rooms|each further 8 rooms/i, `${file} keeps the superseded room rule`);
  }
});

test('human and machine summaries keep renewal and exhausted-trial recovery truthful', () => {
  for (const file of ['dist/start/index.html', 'dist/llms.txt']) {
    assert.match(current[file], /(?:studio|invoiced|invoice)[^.]{0,140}do(?:es)? not auto-renew/i,
      `${file} must distinguish explicit invoices from Apple renewal`);
  }
  assert.match(current['dist/terms/index.html'].replace(/\s+/g, ' '), /a refund removes the pack’s unused rooms/);
  assert.match(current['dist/offer/index.html'], /Packs aren’t on sale yet, in the app or on this website\./);
  assert.match(current['dist/llms.txt'], /there is no automatic debt/i);
  assert.match(current['dist/llms.txt'], /New subscriptions use Apple and have no early paid trial switch/);
  assert.match(current['dist/llms.txt'], /Existing card or invoice trials may start paid service early only with separate consent/);
  assert.match(current['dist/llms.txt'], /Existing website card subscriptions retain their agreed automatic renewal/);
  assert.match(current['dist/offer/index.html'], /A reminder email 7 days before the first charge is planned but not running yet/);
  assert.match(current['dist/llms.txt'], /Not on sale yet: not in the app and not on the website, which takes no card payment\./);
  assert.doesNotMatch(current['dist/llms.txt'], /plan renews afterwards unless cancelled/);
  // No page or summary offers the retired single extra.
  for (const [file, text] of Object.entries(current)) {
    assert.doesNotMatch(text, /A\$89(?![\d.,])|extra walkthrough(?:s)? (?:at|for) A\$/, `${file} offers no single extra`);
  }
});

test('the members’ annual is removed from the record; subscription switches stay disabled', () => {
  assert.equal(record.membersAnnual, undefined);
  assert.equal(record.subscriptionCheckout.websiteCardEnabled, false);
  assert.deepEqual(record.subscriptionCheckout.newBuyerChannels, ['appStore']);
});

test('every public page states the free-month room count from the record', () => {
  // 29 September 2026: /start still said "the 6 included in your free months" (offer 2026-09-27.1)
  // while every other page said 3, and neither the price checker nor these tests read that phrasing.
  const n = record.freeMonths.includedRooms;
  const files = [];
  const walkDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!['vendor', 'samples', 'media'].includes(entry.name)) walkDir(full); }
      else if (/\.(html|txt)$/.test(entry.name)) files.push(full);
    }
  };
  walkDir(path.join(__dirname, '../dist'));
  const patterns = [
    /\b(\d+) included in your free months?\b/g,
    /\bfree months? with (\d+) (?:accepted )?(?:walkthroughs|rooms)\b/gi,
    /\b(\d+) (?:accepted walkthroughs|rooms) (?:in )?total\b/g,
    /\b(\d+) in your free months?\b/g,
  ];
  let seen = 0;
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        seen += 1;
        assert.equal(Number(match[1]), n, `${path.relative(path.join(__dirname, '../dist'), file)}: "${match[0]}"`);
      }
    }
  }
  assert.ok(seen >= 5, `the count is stated on several pages (${seen})`);
});

test('no page says a partial recapture is free: only a correction or a whole recapture of every original room keeps the link', () => {
  // 29 September 2026: /app/support said "Recapturing a room never uses a walkthrough", the inverse of
  // offer.json counting.roomsRule (a new accepted capture of only some rooms is its own walkthrough).
  assert.match(record.counting.roomsRule, /a permitted whole recapture including every original room use no rooms/);
  const files = [];
  const walkDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!['vendor', 'samples', 'media'].includes(entry.name)) walkDir(full); }
      else if (/\.(html|txt|js)$/.test(entry.name)) files.push(full);
    }
  };
  walkDir(path.join(__dirname, '../dist'));
  for (const file of files) {
    const text = flat(fs.readFileSync(file, 'utf8'));
    assert.doesNotMatch(text, /recaptur\w* (?:a|the|these|those|named) rooms? (?:never|does not|doesn’t|doesn't) use|recaptur\w* (?:a|the|these|those|named) rooms? (?:keeps|is free)/i,
      path.relative(path.join(__dirname, '../dist'), file));
  }
  assert.match(read('dist/app/support/index.html'), /a capture of only some of the rooms is new, and it uses its counted rooms when accepted\./);
});
