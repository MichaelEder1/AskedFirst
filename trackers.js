// AskedFirst - Shared definitions
//
// The single list of trackers, consent platforms and consent categories. It is
// a classic script so all three contexts can load it without a build step:
// content.js (registered by background.js), background.js (via importScripts)
// and the extension's pages (via <script>).
//
// The `name` values are stored in people's settings (disabledDetectors), so
// renaming one silently re-enables it for everyone who had switched it off.

// AskedFirst inspects nothing until the user agrees on the welcome page. The version
// they agreed to is stored as `agreedVersion`. Raise this number if AskedFirst starts
// to read or use more than welcome.html says, so that everyone is asked again.
const AGREEMENT_VERSION = 1;

const CONSENT_CATEGORIES = [
  { key: 'ad_storage', label: 'Ad storage', description: 'Lets tags store data for advertising' },
  { key: 'analytics_storage', label: 'Analytics storage', description: 'Lets tags store data for analytics' },
  { key: 'ad_user_data', label: 'Ad user data', description: 'Lets user data be sent to Google for advertising' },
  { key: 'ad_personalization', label: 'Ad personalization', description: 'Allows personalized advertising' },
  { key: 'functionality_storage', label: 'Functionality storage', description: 'Lets the site store settings such as language' },
  { key: 'personalization_storage', label: 'Personalization storage', description: 'Lets the site store data for recommendations' }
];

// Returns the query parameter only if the whole value looks like a real ID.
function queryId(url, param, pattern) {
  const value = url.searchParams.get(param);
  return value && pattern.test(value) ? value : null;
}

function pathId(url, pattern) {
  const match = (url.hostname + url.pathname).match(pattern);
  return match ? match[1] : null;
}

// Tracker fields:
//   urls          'host' or 'host/path' patterns, or RegExps tested on host+path.
//                 A host also matches its subdomains. The query string is never
//                 matched: it often contains other sites' addresses (referrers).
//   urlsWithId    like `urls`, but only counts if `idFromUrl` finds an ID. For
//                 loaders that several products share, such as gtag/js.
//   exclude       patterns that look like a match but belong to someone else
//   idFromUrl     extracts the tag ID from a matching URL
//   inline        extracts IDs from inline script text (needs the g flag). They
//                 are only shown once the tag's own code is seen loading: the
//                 snippet alone may still be waiting for consent.
//   inlineHint    text that must also be in the script for `inline` to apply
//   category      the consent category that the tag should respect
//   cookieless    the tag may legitimately send pings without cookies while its
//                 category is denied (Google's advanced Consent Mode)
const TRACKERS = [
  {
    name: 'Google Tag Manager',
    urls: ['googletagmanager.com/gtm.js'],
    idFromUrl: (url) => queryId(url, 'id', /^GTM-[A-Z0-9]+$/),
    inline: /\b(GTM-[A-Z0-9]{4,})\b/g
  },
  {
    name: 'Google Analytics 4',
    category: 'analytics_storage',
    cookieless: true,
    urls: ['google-analytics.com/g/collect', 'analytics.google.com/g/collect', 'stats.g.doubleclick.net/g/collect'],
    urlsWithId: ['googletagmanager.com/gtag/js'],
    idFromUrl: (url) => queryId(url, 'tid', /^G-[A-Z0-9]+$/) || queryId(url, 'id', /^G-[A-Z0-9]+$/),
    inline: /['"]config['"]\s*,\s*['"](G-[A-Z0-9]+)['"]/g
  },
  {
    name: 'Google Ads',
    category: 'ad_storage',
    cookieless: true,
    urls: ['googleadservices.com', 'googlesyndication.com', 'doubleclick.net'],
    urlsWithId: ['googletagmanager.com/gtag/js'],
    exclude: ['stats.g.doubleclick.net'],
    idFromUrl: (url) => {
      const conversionId = pathId(url, /\/pagead\/(?:viewthrough)?conversion\/(\d+)/);
      return queryId(url, 'id', /^AW-\d+$/) || queryId(url, 'tid', /^AW-\d+$/) ||
        queryId(url, 'client', /^ca-pub-\d+$/) || (conversionId && 'AW-' + conversionId);
    },
    inline: /['"]config['"]\s*,\s*['"](AW-\d+)['"]/g
  },
  {
    name: 'Universal Analytics',
    category: 'analytics_storage',
    urls: ['google-analytics.com/analytics.js', 'google-analytics.com/ga.js', 'google-analytics.com/collect',
      'google-analytics.com/j/collect', 'google-analytics.com/r/collect', 'stats.g.doubleclick.net/j/collect', 'stats.g.doubleclick.net/r/collect'],
    idFromUrl: (url) => queryId(url, 'tid', /^UA-\d+-\d+$/),
    inline: /\b(UA-\d{4,}-\d+)\b/g
  },
  {
    name: 'Meta Pixel',
    category: 'ad_storage',
    // Not all of connect.facebook.net: it also serves the login/share SDK.
    urls: [/^connect\.facebook\.net\/(?:.+\/fbevents\.js|signals\/)/, 'facebook.com/tr'],
    idFromUrl: (url) => queryId(url, 'id', /^\d{10,}$/) || pathId(url, /\/signals\/config\/(\d{10,})/),
    inline: /fbq\s*\(\s*['"]init['"]\s*,\s*['"](\d{10,})['"]/g
  },
  {
    name: 'TikTok Pixel',
    category: 'ad_storage',
    urls: ['analytics.tiktok.com'],
    idFromUrl: (url) => queryId(url, 'sdkid', /^[A-Z0-9]+$/i) || queryId(url, 'pixel_code', /^[A-Z0-9]+$/i),
    inline: /ttq\.load\s*\(\s*['"]([A-Z0-9]+)['"]/g
  },
  {
    name: 'Microsoft Ads (UET)',
    category: 'ad_storage',
    urls: ['bat.bing.com', 'bat.bing.net'],
    idFromUrl: (url) => queryId(url, 'ti', /^\d+$/),
    inline: /\bti['"]?\s*:\s*['"](\d{5,})['"]/g,
    inlineHint: 'uetq'
  },
  {
    name: 'LinkedIn Insight',
    category: 'ad_storage',
    urls: ['snap.licdn.com', 'px.ads.linkedin.com'],
    idFromUrl: (url) => queryId(url, 'pid', /^\d+$/),
    inline: /_linkedin_partner_id\s*=\s*['"](\d+)['"]/g
  },
  {
    name: 'Pinterest Tag',
    category: 'ad_storage',
    urls: ['pinimg.com/ct', 'ct.pinterest.com'],
    idFromUrl: (url) => queryId(url, 'tid', /^\d+$/),
    inline: /pintrk\s*\(\s*['"]load['"]\s*,\s*['"](\d+)['"]/g
  },
  {
    name: 'Twitter/X Pixel',
    category: 'ad_storage',
    urls: ['static.ads-twitter.com', 't.co/i/adsct', 'analytics.twitter.com'],
    idFromUrl: (url) => queryId(url, 'txn_id', /^[a-z0-9]+$/),
    inline: /twq\s*\(\s*['"](?:init|config)['"]\s*,\s*['"]([a-z0-9]+)['"]/g
  },
  {
    name: 'Snapchat Pixel',
    category: 'ad_storage',
    urls: ['sc-static.net/scevent', 'tr.snapchat.com'],
    idFromUrl: (url) => queryId(url, 'pid', /^[a-f0-9-]{6,}$/),
    inline: /snaptr\s*\(\s*['"]init['"]\s*,\s*['"]([a-f0-9-]+)['"]/g
  },
  {
    name: 'Hotjar',
    category: 'analytics_storage',
    urls: ['static.hotjar.com', 'script.hotjar.com', 'in.hotjar.com'],
    idFromUrl: (url) => pathId(url, /hotjar-(\d+)/),
    inline: /hjid\s*[:=]\s*(\d+)/g
  },
  {
    name: 'Microsoft Clarity',
    category: 'analytics_storage',
    urls: ['clarity.ms'],
    idFromUrl: (url) => pathId(url, /clarity\.ms\/tag\/([a-z0-9]+)/i),
    inline: /clarity[^)]*["']([a-z0-9]{8,12})["']\s*\)/g
  },
  {
    name: 'Matomo/Piwik',
    category: 'analytics_storage',
    // Usually self-hosted, so it is recognised by file name on any host.
    urls: [/\/(?:matomo|piwik)\.(?:js|php)$/, 'cdn.matomo.cloud'],
    idFromUrl: (url) => {
      const id = queryId(url, 'idsite', /^\d+$/);
      return id && 'Site ' + id;
    },
    inline: /setSiteId['"]\s*,\s*['"]?(\d+)/g,
    formatInlineId: (id) => 'Site ' + id
  },
  {
    name: 'Plausible Analytics',
    urls: ['plausible.io'],
    idFromScript: (script) => script.getAttribute('data-domain')
  },
  {
    // Only its hits count: the library often sits in the tag manager's bundle
    // without sending anything. Hits usually go to the site's own subdomain.
    name: 'Adobe Analytics',
    category: 'analytics_storage',
    urls: [/\/b\/ss\/[^/]+\//],
    idFromUrl: (url) => pathId(url, /\/b\/ss\/([\w.,-]+)\//)
  },
  {
    name: 'Adobe Tags',
    urls: ['adobedtm.com']
  },
  {
    name: 'HubSpot',
    category: 'analytics_storage',
    urls: ['hs-scripts.com', 'hsforms.net', 'api.hubspot.com', 'track.hubspot.com', 'track-eu1.hubspot.com'],
    idFromUrl: (url) => pathId(url, /hs-scripts\.com\/(\d+)/)
  },
  {
    name: 'Segment',
    category: 'analytics_storage',
    urls: ['cdn.segment.com', 'api.segment.io'],
    idFromUrl: (url) => pathId(url, /\/analytics\.js\/v1\/([A-Za-z0-9]+)\//)
  },
  { name: 'Criteo', category: 'ad_storage', urls: ['static.criteo.net', 'dynamic.criteo.com', 'dis.criteo.com'] },
  { name: 'Taboola', category: 'ad_storage', urls: ['cdn.taboola.com', 'trc.taboola.com'] },
  { name: 'Outbrain', category: 'ad_storage', urls: ['outbrain.com'] }
];

// Consent platform fields:
//   scripts   text to look for in the host+path of the page's script URLs
//   selector  an element that the platform adds to the page
//   globals   page globals, checked by mainworld.js (keep its list in sync)
//   idFrom    [selector, attribute] that holds the account ID
const CMP_PLATFORMS = [
  { name: 'Cookiebot', scripts: ['consent.cookiebot.com', 'consentcdn.cookiebot.com', 'consent.cookiebot.eu'], globals: ['Cookiebot'], idFrom: ['script[data-cbid]', 'data-cbid'] },
  { name: 'Usercentrics', scripts: ['usercentrics.eu'], globals: ['UC_UI', '__ucCmp'], idFrom: ['script[data-settings-id]', 'data-settings-id'] },
  { name: 'OneTrust', scripts: ['cdn.cookielaw.org', 'optanon'], globals: ['OneTrust', 'OptanonActiveGroups'] },
  { name: 'Didomi', scripts: ['sdk.privacy-center.org'], globals: ['Didomi', 'didomiConfig'] },
  { name: 'Quantcast Choice', scripts: ['quantcast.mgr.consensu.org', 'cmp.quantcast.com'] },
  { name: 'TrustArc', scripts: ['consent.trustarc.com'], globals: ['truste'] },
  { name: 'CookieYes', scripts: ['cookieyes.com'], globals: ['ckyStore'] },
  { name: 'Iubenda', scripts: ['iubenda.com'], globals: ['_iub'] },
  { name: 'Complianz', scripts: ['complianz'], selector: '.cmplz-cookiebanner', globals: ['complianz'] },
  { name: 'Borlabs Cookie', scripts: ['borlabs-cookie'], selector: '.BorlabsCookie', globals: ['BorlabsCookie'] },
  { name: 'Klaro', scripts: ['klaro'], selector: '.klaro', globals: ['klaro', 'klaroConfig'] },
  { name: 'Osano', scripts: ['osano.com'], globals: ['Osano'] },
  { name: 'Cookie Information', scripts: ['cookieinformation.com'], globals: ['CookieInformation'] },
  { name: 'Termly', scripts: ['termly.io'], globals: ['Termly'] },
  { name: 'CookieFirst', scripts: ['cookiefirst.com'], globals: ['CookieFirst'] },
  { name: 'Consentmanager', scripts: ['consentmanager.net'] },
  { name: 'Sourcepoint', scripts: ['sourcepoint.com', 'sp-prod.net'], selector: 'iframe[src*="sourcepoint"]', globals: ['_sp_'] }
];

function urlMatches(url, pattern) {
  if (pattern instanceof RegExp) return pattern.test(url.hostname + url.pathname);
  const slash = pattern.indexOf('/');
  const host = slash < 0 ? pattern : pattern.slice(0, slash);
  if (url.hostname !== host && !url.hostname.endsWith('.' + host)) return false;
  if (slash < 0) return true;
  const path = pattern.slice(slash);
  // '/tr' matches '/tr' and '/tr/' but not '/travel'.
  return url.pathname.startsWith(path) && !/[a-z0-9_-]/i.test(url.pathname.charAt(path.length));
}

// Finds every tracker that a request or script URL belongs to.
// Returns [{ name, id }], where id is null if the URL doesn't contain one.
function matchTrackerUrl(rawUrl, customTrackers) {
  let url;
  try { url = new URL(rawUrl); } catch (e) { return []; }
  if (!/^https?:$/.test(url.protocol)) return [];

  const matches = [];
  for (const tracker of TRACKERS) {
    if (tracker.exclude && tracker.exclude.some((p) => urlMatches(url, p))) continue;
    const isMatch = tracker.urls.some((p) => urlMatches(url, p));
    const isSharedLoader = !isMatch && !!tracker.urlsWithId && tracker.urlsWithId.some((p) => urlMatches(url, p));
    if (!isMatch && !isSharedLoader) continue;
    const id = (tracker.idFromUrl && tracker.idFromUrl(url)) || null;
    if (isMatch || id) matches.push({ name: tracker.name, id });
  }

  const address = (url.host + url.pathname).toLowerCase();
  for (const custom of customTrackers || []) {
    const pattern = normalizeCustomPattern(custom && custom.pattern);
    if (pattern && address.includes(pattern)) matches.push({ name: custom.name, id: null });
  }
  return matches;
}

// People paste whole addresses into the settings page, so drop the protocol.
function normalizeCustomPattern(pattern) {
  return String(pattern || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/\/$/, '');
}
