/* Public identifiers only. Adding a campaign requires an exact reviewed tuple. */
window.VEYLET_ANALYTICS_CONFIG = Object.freeze({
  deploymentEnabled: true,
  defaultOn: true,
  gaEnabled: true,
  metaEnabled: true,
  metaCapiEnabled: true,
  metaCapiEndpoint: 'https://hooks.veylet.com/meta/events',
  pageViewsOnly: true,
  ctaClicksEnabled: true,
  gaMeasurementId: 'G-M4SLEMNVP6',
  metaPixelId: '1617470229766948',
  // Keep Meta off data-entry pages until actual vendor payloads are inspected.
  metaFormTrackingEnabled: false,
  consentVersion: 2,
  consentMaxAgeDays: 180,
  // Exact reviewed links only; registry entries do not launch or fund campaigns.
  campaignRegistry: Object.freeze([
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 'veylet_waitlist_20260927', content: 'walkthrough_demo' }),
    Object.freeze({ source: 'instagram', medium: 'paid_social', name: 'veylet_waitlist_20260927', content: 'walkthrough_demo' }),
    Object.freeze({ source: 'facebook', medium: 'organic_social', name: 'pilot_202609', content: 'faq' }),
    Object.freeze({ source: 'facebook', medium: 'organic_social', name: 'pilot_202609', content: 'room_connections' }),
    Object.freeze({ source: 'facebook', medium: 'organic_social', name: 'pilot_202609', content: 'before_capture' }),
    // Canonical Instagram bio link prepared for the social owner; not yet live.
    Object.freeze({ source: 'instagram', medium: 'organic_social', name: 'pilot_202609', content: 'link_in_bio' }),
    // Prepared for the 10 October enquiry card; native scheduling and QA unverified.
    Object.freeze({ source: 'facebook', medium: 'organic_social', name: 'pilot_202609', content: 'enquiry_details' }),
    // T6 Meta paid social pack (2 December 2026): all 9 campaign creatives.
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'st01_kitchen_question' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'vid01_kitchen_question' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'st02_after_work_message' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'st03_while_you_have_keys' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'vid02_while_you_have_keys' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'st04_cost_per_listing' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'vid03_cost_per_listing' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'st05_founder_first_capture' }),
    Object.freeze({ source: 'facebook', medium: 'paid_social', name: 't6_iphone_pro_seq', content: 'st06_what_if_it_fails' }),
  ]),
});
