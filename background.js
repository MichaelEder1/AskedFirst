// AskedFirst - Background service worker
//
// Holds the state of every tab. It combines:
//  - what content.js reports from each frame
//  - tracker requests seen by webRequest, which catches tags that never appear
//    in the DOM (beacons, tags fired from inside a GTM container)
//  - the browser's cookie jar, including httpOnly cookies
//
// Chrome stops this worker whenever it is idle, so state is mirrored to
// chrome.storage.session and every handler has to cope with a cold start.
importScripts('trackers.js');

// A consent change is noticed up to a moment after it happened. A tag that starts
// just before a grant was most likely started by it, so don't accuse it.
const CONSENT_GRACE_MS = 500;
const MAX_LOG = 20;
const MAX_DATALAYER_EVENTS = 50;
const MAX_DATALAYER_CHARS = 60000;
const BADGE_COLOR = '#4a5265';
const BADGE_COLOR_PROBLEM = '#b83a2b';

// Most chrome.* calls fail harmlessly if the tab closed in the meantime.
const ignoreErrors = (promise) => { if (promise && promise.catch) promise.catch(() => {}); };

ignoreErrors(chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }));

// ============================================================
// SETTINGS
// ============================================================
const settings = { disabledDetectors: [], customTrackers: [] };
let hasAgreed = false;

async function loadSettings() {
  try {
    hasAgreed = (await chrome.storage.local.get('agreedVersion')).agreedVersion === AGREEMENT_VERSION;
    const data = await chrome.storage.sync.get(['disabledDetectors', 'customTrackers']);
    settings.disabledDetectors = Array.isArray(data.disabledDetectors) ? data.disabledDetectors : [];
    settings.customTrackers = Array.isArray(data.customTrackers) ? data.customTrackers : [];
  } catch (e) { /* keep the current settings */ }
}

// Handlers wait for this, so that the events that wake the worker up don't get
// processed with the default settings.
let settingsReady = loadSettings();

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync' || !(changes.disabledDetectors || changes.customTrackers)) return;
  settingsReady = loadSettings();
  await settingsReady;
  if (!hasAgreed) return;
  const removed = ((changes.customTrackers && changes.customTrackers.oldValue) || []).map((t) => t.name)
    .filter((name) => !TRACKERS.some((t) => t.name === name) && !settings.customTrackers.some((t) => t.name === name));
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    const state = await getTabState(tab.id);
    removed.forEach((name) => { delete state.networkTrackers[name]; });
    updateTab(tab.id, state);
  }
});

// ============================================================
// AGREEMENT
// Until the user agrees on the welcome page, no script runs in any page and
// every browser event is dropped.
// ============================================================
function ifAgreed(callback) {
  if (hasAgreed) callback();
  else settingsReady.then(() => { if (hasAgreed) callback(); });
}

const CONTENT_SCRIPTS = [
  { id: 'mainworld', js: ['mainworld.js'], world: 'MAIN' },
  { id: 'content', js: ['trackers.js', 'content.js'] }
].map((script) => ({ ...script, matches: ['<all_urls>'], runAt: 'document_start', allFrames: true }));

// Chrome keeps registered scripts across restarts, but drops them when the
// extension is updated, so compare on every start. One call at a time.
let scriptsReady = Promise.resolve();
function updateContentScripts() {
  scriptsReady = scriptsReady.then(async () => {
    await settingsReady;
    const registered = (await chrome.scripting.getRegisteredContentScripts()).map((script) => script.id);
    const missing = CONTENT_SCRIPTS.filter((script) => !registered.includes(script.id));
    if (hasAgreed && missing.length) await chrome.scripting.registerContentScripts(missing);
    if (!hasAgreed && registered.length) await chrome.scripting.unregisterContentScripts();
  }).catch((error) => console.error('AskedFirst could not update its page scripts:', error));
  return scriptsReady;
}
updateContentScripts();

async function forgetEverything() {
  saveTimers.forEach((timer) => clearTimeout(timer));
  saveTimers.clear();
  tabStates.clear();
  leftDocuments.clear();
  await chrome.storage.session.clear();
  (await chrome.tabs.query({})).forEach((tab) => ignoreErrors(chrome.action.setBadgeText({ tabId: tab.id, text: '' })));
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.agreedVersion) return;
  settingsReady = loadSettings();
  await updateContentScripts();
  if (!hasAgreed) await forgetEverything();
  notifyPanel(null);
});

// People who update from a version without the welcome page are asked too.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install' && reason !== 'update') return;
  await settingsReady;
  if (!hasAgreed) chrome.tabs.create({ url: 'welcome.html' });
});

// ============================================================
// PER-TAB STATE
// ============================================================
const tabStates = new Map(); // tabId -> state
const storageKey = (tabId) => 'tab_' + tabId;

function createTabState(url, documentId) {
  return {
    url: url || null,
    documentId: documentId || null, // the top-level document this state describes
    frames: {},                     // frameId -> latest report from content.js
    networkTrackers: {},            // tracker name -> [ids]
    trackerHosts: {},               // hostname -> tracker name
    openedAt: null,                 // when the user opened the page
    startedAt: {},                  // tracker name -> when it was first seen
    consentLog: [],                 // [{ ts, states }], oldest first; states as in effectiveStates
    routes: [],                     // [{ ts, path }] of single-page navigations
    dataLayerEvents: []
  };
}

async function getTabState(tabId) {
  if (tabStates.has(tabId)) return tabStates.get(tabId);
  let stored = null;
  try { stored = (await chrome.storage.session.get(storageKey(tabId)))[storageKey(tabId)]; } catch (e) { /* start fresh */ }
  // Another event may have loaded or reset this tab while we were waiting.
  if (!tabStates.has(tabId)) tabStates.set(tabId, stored || createTabState());
  return tabStates.get(tabId);
}

// Pages in the back/forward cache don't repeat their requests when the user
// returns, so keep what was recorded for recently left documents.
const leftDocuments = new Map(); // documentId -> state
const MAX_LEFT_DOCUMENTS = 20;

function switchDocument(tabId, url, documentId) {
  const previous = tabStates.get(tabId);
  if (previous && previous.documentId) {
    leftDocuments.set(previous.documentId, previous);
    if (leftDocuments.size > MAX_LEFT_DOCUMENTS) leftDocuments.delete(leftDocuments.keys().next().value);
  }
  const state = leftDocuments.get(documentId) || createTabState(url, documentId);
  leftDocuments.delete(documentId);
  tabStates.set(tabId, state);
  saveTabState(tabId);
  return state;
}

// Pages can fire dozens of events per second, so combine the writes.
const saveTimers = new Map();
function saveTabState(tabId) {
  if (saveTimers.has(tabId)) return;
  saveTimers.set(tabId, setTimeout(() => {
    saveTimers.delete(tabId);
    if (tabStates.has(tabId)) ignoreErrors(chrome.storage.session.set({ [storageKey(tabId)]: tabStates.get(tabId) }));
  }, 250));
}

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(saveTimers.get(tabId));
  saveTimers.delete(tabId);
  tabStates.delete(tabId);
  ignoreErrors(chrome.storage.session.remove(storageKey(tabId)));
});

// Tells the side panel to refresh. tabId null means that any tab may be affected.
const changedTabs = new Set();
let notifyTimer = null;
function notifyPanel(tabId) {
  changedTabs.add(tabId);
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const tabIds = [...changedTabs];
    changedTabs.clear();
    ignoreErrors(chrome.runtime.sendMessage({ action: 'dataChanged', tabIds }));
  }, 400);
}

// ============================================================
// NETWORK REQUESTS
// ============================================================
chrome.webRequest.onBeforeRequest.addListener((details) => {
  // Skip the page's own address (visiting outbrain.com is not being tracked by
  // Outbrain) and pages that Chrome only prepares in the background.
  if (details.tabId < 0 || details.type === 'main_frame') return;
  if (details.documentLifecycle && details.documentLifecycle !== 'active') return;
  ifAgreed(() => recordRequest(details.tabId, details.url, details.timeStamp));
}, { urls: ['http://*/*', 'https://*/*'] });

async function recordRequest(tabId, url, ts) {
  await settingsReady;
  const matches = matchTrackerUrl(url, settings.customTrackers);
  if (!matches.length) return;

  const state = await getTabState(tabId);
  let changed = false;
  matches.forEach(({ name, id }) => {
    // A request has an exact time; a script found on the page only a rough one.
    if (!(state.startedAt[name] <= ts)) {
      state.startedAt[name] = ts;
      changed = true;
    }
    if (!state.networkTrackers[name]) {
      state.networkTrackers[name] = [];
      changed = true;
    }
    if (id && !state.networkTrackers[name].includes(id)) {
      state.networkTrackers[name].push(id);
      changed = true;
    }
  });
  const host = new URL(url).hostname;
  if (!state.trackerHosts[host]) {
    state.trackerHosts[host] = matches[0].name;
    changed = true;
  }
  if (changed) updateTab(tabId, state);
}

// ============================================================
// NAVIGATION
// ============================================================
chrome.webNavigation.onCommitted.addListener((details) => ifAgreed(() => {
  if (details.frameId !== 0) return;
  if (details.documentLifecycle && details.documentLifecycle !== 'active') return;
  const state = tabStates.get(details.tabId);
  // The page's first report can arrive before this event. Don't discard it.
  if (state && details.documentId && state.documentId === details.documentId) return;
  updateTab(details.tabId, switchDocument(details.tabId, details.url, details.documentId));
}));

// Route change inside a single-page app. The loaded scripts are still active,
// so keep the state and ask the page to look again.
chrome.webNavigation.onHistoryStateUpdated.addListener((details) => ifAgreed(async () => {
  if (details.frameId !== 0) return;
  ignoreErrors(chrome.tabs.sendMessage(details.tabId, { action: 'forceRecheck' }));
  const state = await getTabState(details.tabId);
  // Sites also use this to rewrite the query string, which isn't a new page.
  const path = new URL(details.url).pathname;
  if (state.url && new URL(state.url).pathname !== path) {
    state.routes = [...state.routes, { ts: details.timeStamp, path }].slice(-MAX_LOG);
  }
  state.url = details.url;
  saveTabState(details.tabId);
  notifyPanel(details.tabId);
}));

// ============================================================
// COOKIES
// ============================================================
const COOKIE_SERVICES = new Map(Object.entries({
  _ga: 'Google Analytics', _gid: 'Google Analytics', _gat: 'Google Analytics',
  _gcl_au: 'Google Ads', _gcl_aw: 'Google Ads',
  _fbp: 'Meta', _fbc: 'Meta', fr: 'Meta',
  _ttp: 'TikTok', _tt_enable_cookie: 'TikTok',
  MUID: 'Microsoft', _uetsid: 'Microsoft Ads', _uetvid: 'Microsoft Ads',
  _clck: 'Microsoft Clarity', _clsk: 'Microsoft Clarity',
  li_sugr: 'LinkedIn', bcookie: 'LinkedIn', lidc: 'LinkedIn',
  _pin_unauth: 'Pinterest',
  IDE: 'Google DoubleClick', test_cookie: 'Google DoubleClick',
  NID: 'Google', '1P_JAR': 'Google', CONSENT: 'Google',
  _hjid: 'Hotjar', _hjAbsoluteSessionInProgress: 'Hotjar',
  hubspotutk: 'HubSpot', __hssc: 'HubSpot', __hssrc: 'HubSpot', __hstc: 'HubSpot',
  CookieConsent: 'Cookiebot', OptanonConsent: 'OneTrust', OptanonAlertBoxClosed: 'OneTrust',
  'eupubconsent-v2': 'IAB TCF v2', didomi_token: 'Didomi', uc_settings: 'Usercentrics',
  ajs_anonymous_id: 'Segment',
  crit: 'Criteo', cto_bundle: 'Criteo',
  _scid: 'Snapchat', sc_at: 'Snapchat',
  personalization_id: 'Twitter/X', guest_id: 'Twitter/X',
  YSC: 'YouTube', VISITOR_INFO1_LIVE: 'YouTube',
  PHPSESSID: 'PHP session', JSESSIONID: 'Java session', 'ASP.NET_SessionId': 'ASP.NET session',
  cf_clearance: 'Cloudflare', __cf_bm: 'Cloudflare'
}));

// Cookies whose name ends in a site, account or session ID.
const COOKIE_PREFIXES = [
  ['_ga_', 'Google Analytics 4'], ['_gat_', 'Google Analytics'], ['_gac_', 'Google Ads'],
  ['_hjSession', 'Hotjar'], ['_pk_id', 'Matomo'], ['_pk_ses', 'Matomo'], ['mp_', 'Mixpanel'],
  ['amplitude_id', 'Amplitude'], ['AMP_', 'Amplitude'], ['__adroll', 'AdRoll'],
  ['wp-settings', 'WordPress'], ['wordpress_logged_in', 'WordPress']
];

function getCookieService(name) {
  const prefix = COOKIE_PREFIXES.find(([start]) => name.startsWith(start));
  return COOKIE_SERVICES.get(name) || (prefix ? prefix[1] : null);
}

const SAME_SITE_LABELS = { no_restriction: 'None', lax: 'Lax', strict: 'Strict', unspecified: 'not set' };

function formatExpiry(cookie) {
  if (cookie.session || !cookie.expirationDate) return 'when the browser closes';
  const days = (cookie.expirationDate * 1000 - Date.now()) / 86400000;
  if (days <= 0) return 'now';
  if (days < 1) return 'in ' + Math.ceil(days * 24) + ' h';
  if (days < 90) return 'in ' + Math.ceil(days) + ' days';
  return 'in ' + Math.round(days / 30.4) + ' months';
}

function describeCookie(cookie, firstParty, trackerName) {
  return {
    name: cookie.name,
    value: cookie.value.length > 60 ? cookie.value.slice(0, 60) + '…' : cookie.value,
    domain: cookie.domain,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: SAME_SITE_LABELS[cookie.sameSite] || cookie.sameSite,
    expiry: formatExpiry(cookie),
    firstParty,
    service: getCookieService(cookie.name) || trackerName || null
  };
}

async function getCookies(tabUrl, state) {
  const seen = new Set();
  const cookies = [];
  const add = (cookie, firstParty, trackerName) => {
    const key = [cookie.domain, cookie.path, cookie.name].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    cookies.push(describeCookie(cookie, firstParty, trackerName));
  };

  (await chrome.cookies.getAll({ url: tabUrl })).forEach((c) => add(c, true, null));

  // Third-party cookies: only for hosts that this page really contacted. Their
  // parent domains matter (IDE is set on .doubleclick.net), but those also hold
  // unrelated cookies such as the user's Google or Facebook login. So from a
  // parent domain, only take cookies that are known to belong to a service.
  for (const [host, trackerName] of Object.entries(state.trackerHosts)) {
    const hostCookies = await chrome.cookies.getAll({ url: 'https://' + host + '/' }).catch(() => []);
    hostCookies
      .filter((c) => c.domain.replace(/^\./, '') === host || getCookieService(c.name))
      .forEach((c) => add(c, false, trackerName));
  }

  return cookies.sort((a, b) =>
    (b.firstParty - a.firstParty) || (!a.service - !b.service) ||
    (a.service || '').localeCompare(b.service || '') || a.name.localeCompare(b.name));
}

chrome.cookies.onChanged.addListener(() => ifAgreed(() => notifyPanel(null)));

// ============================================================
// COMBINED VIEW OF A TAB
// ============================================================
function mergeFrames(state) {
  const trackers = new Map();
  const cmps = new Map();
  let consent = null;
  let tcf = null;

  const addTracker = (name, ids, source) => {
    if (!trackers.has(name)) trackers.set(name, { name, ids: [], sources: [] });
    const tracker = trackers.get(name);
    ids.forEach((id) => { if (!tracker.ids.includes(id)) tracker.ids.push(id); });
    if (!tracker.sources.includes(source)) tracker.sources.push(source);
  };

  // Top frame first: its consent state wins over the ones in iframes.
  Object.keys(state.frames).map(Number).sort((a, b) => a - b).forEach((frameId) => {
    const frame = state.frames[frameId];
    (frame.detectedTrackers || []).forEach((t) => addTracker(t.name, t.ids || [], 'script'));
    (frame.detectedCMPs || []).forEach((c) => { if (!cmps.has(c.name)) cmps.set(c.name, c); });
    if (!consent && frame.consentSource) {
      consent = {
        source: frame.consentSource,
        states: frame.consentStates,
        effective: frame.effectiveStates || {},
        conflicts: frame.consentConflicts || [],
        changedAt: frame.consentChangedAt
      };
    }
    tcf = tcf || frame.tcf;
  });
  Object.entries(state.networkTrackers).forEach(([name, ids]) => addTracker(name, ids, 'network'));
  settings.disabledDetectors.forEach((name) => { trackers.delete(name); cmps.delete(name); });
  return { trackers: [...trackers.values()], cmps: [...cmps.values()], consent, tcf };
}

// The verdict on one tracker:
//   null          it isn't tied to a consent category
//   'unknown'     the page sent no signal for its category
//   'denied'      it runs although its category is denied
//   'cookieless'  the same, but it may be sending pings without cookies, which
//                 Google's advanced Consent Mode does on purpose
//   'early'       allowed now, but it started before that
//   'allowed'
function judgeTracker(definition, startedAt, state, consent) {
  const category = definition && definition.category;
  if (!category) return null;
  const history = state.consentLog.map((entry) => ({ ts: entry.ts, state: entry.states[category] })).filter((entry) => entry.state);
  if (!history.length) return 'unknown';
  if (definition.cookieless) {
    // Google's tags follow Google Consent Mode, whatever the platform says.
    const signal = consent && consent.states.find((c) => c.key === category);
    return signal && signal.state === 'denied' ? 'cookieless' : 'allowed';
  }
  if (history[history.length - 1].state === 'denied') return 'denied';
  if (!startedAt) return 'allowed';
  const wasAllowed = history.some((entry, i) => entry.state === 'granted' && entry.ts <= startedAt + CONSENT_GRACE_MS &&
    (i === history.length - 1 || history[i + 1].ts > startedAt));
  return wasAllowed ? 'allowed' : 'early';
}

function summarize(state) {
  const { trackers, cmps, consent, tcf } = mergeFrames(state);
  const seconds = (ts) => (ts && state.openedAt ? Math.max(0, (ts - state.openedAt) / 1000) : null);

  const detectedTrackers = trackers.map((tracker) => {
    const definition = TRACKERS.find((t) => t.name === tracker.name);
    const startedAt = state.startedAt[tracker.name];
    return {
      ...tracker,
      category: (definition && definition.category) || null,
      status: judgeTracker(definition, startedAt, state, consent),
      startedAfter: seconds(startedAt)
    };
  }).sort((a, b) => a.startedAfter - b.startedAfter);

  const timeline = [
    ...state.consentLog.map((entry) => ({ kind: 'consent', after: seconds(entry.ts), states: entry.states })),
    ...state.routes.map((route) => ({ kind: 'route', after: seconds(route.ts), path: route.path })),
    ...detectedTrackers.map((t) => ({ kind: 'tracker', after: t.startedAfter, name: t.name, ids: t.ids, status: t.status }))
  ].filter((entry) => entry.after !== null).sort((a, b) => a.after - b.after);

  return {
    detectedTrackers,
    detectedCMPs: cmps,
    consentStates: consent ? consent.states : CONSENT_CATEGORIES.map((c) => ({ ...c, state: 'not set' })),
    consentSource: consent ? consent.source : null,
    effectiveStates: consent ? consent.effective : {},
    consentConflicts: consent ? consent.conflicts : [],
    tcf,
    timeline
  };
}

// Call after every change to a tab's state. This also runs while the panel is
// closed, so the timeline is complete when it opens.
function updateTab(tabId, state) {
  const { trackers, consent } = mergeFrames(state);
  trackers.forEach((t) => { state.startedAt[t.name] = state.startedAt[t.name] || Date.now(); });
  if (consent) {
    const states = consent.effective;
    const last = state.consentLog[state.consentLog.length - 1];
    if (!last || JSON.stringify(last.states) !== JSON.stringify(states)) {
      state.consentLog = [...state.consentLog, { ts: consent.changedAt || Date.now(), states }].slice(-MAX_LOG);
    }
  }

  const { detectedTrackers } = summarize(state);
  const count = detectedTrackers.length;
  const hasProblem = detectedTrackers.some((t) => t.status === 'denied');
  ignoreErrors(chrome.action.setBadgeText({ tabId, text: count ? String(count) : '' }));
  ignoreErrors(chrome.action.setBadgeBackgroundColor({ tabId, color: hasProblem ? BADGE_COLOR_PROBLEM : BADGE_COLOR }));
  ignoreErrors(chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }));

  saveTabState(tabId);
  notifyPanel(tabId);
}

async function getTabData(tabId) {
  await settingsReady;
  if (!hasAgreed) return null;
  const state = await getTabState(tabId);
  const tab = await chrome.tabs.get(tabId);
  return {
    ...summarize(state),
    cookies: await getCookies(tab.url, state),
    dataLayerEvents: state.dataLayerEvents,
    url: tab.url,
    // No report from the page: it was opened before AskedFirst was installed or
    // updated, or Chrome doesn't allow extensions on it.
    needsReload: !state.frames[0],
    isLoading: tab.status !== 'complete'
  };
}

// ============================================================
// MESSAGES
// ============================================================
async function handleFrameDetection(message, sender) {
  await settingsReady;
  if (!hasAgreed) return;
  const tabId = sender.tab.id;
  let state = await getTabState(tabId);
  if (sender.frameId === 0 && sender.documentId) {
    if (state.documentId && state.documentId !== sender.documentId) state = switchDocument(tabId, null, sender.documentId);
    state.documentId = sender.documentId;
  }
  state.frames[sender.frameId] = message.payload;
  if (sender.frameId === 0) {
    state.openedAt = message.payload.pageOpenedAt;
    // The address is updated by onHistoryStateUpdated, which logs the route.
    state.url = state.url || message.payload.url;
  }
  updateTab(tabId, state);
}

async function handleDataLayerEvent(message, sender) {
  await settingsReady; // same waiting order as handleFrameDetection
  if (!hasAgreed) return;
  const event = message.payload;
  if (JSON.stringify(event).length > MAX_DATALAYER_CHARS) event.params = { note: 'Too large to show' };
  const state = await getTabState(sender.tab.id);
  state.dataLayerEvents.unshift(event);
  state.dataLayerEvents.length = Math.min(state.dataLayerEvents.length, MAX_DATALAYER_EVENTS);
  saveTabState(sender.tab.id);
  notifyPanel(sender.tab.id);
}

async function clearSiteData(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!/^https?:/i.test(tab.url || '')) throw new Error('Not a website');
  // Chrome clears storage for this origin only, but cookies for the whole
  // registrable domain (example.com and all of its subdomains).
  await chrome.browsingData.remove(
    { origins: [new URL(tab.url).origin] },
    { cookies: true, cache: true, cacheStorage: true, fileSystems: true, indexedDB: true, localStorage: true, serviceWorkers: true }
  );
  // Not awaited: a page with a beforeunload prompt can keep this pending forever.
  ignoreErrors(chrome.tabs.reload(tabId, { bypassCache: true }));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;

  // From content.js
  if (message.action === 'frameDetection' || message.action === 'dataLayerEvent') {
    const isShown = !sender.documentLifecycle || sender.documentLifecycle === 'active';
    if (sender.tab && isShown && message.payload) {
      if (message.action === 'frameDetection') handleFrameDetection(message, sender);
      else handleDataLayerEvent(message, sender);
    }
    return false;
  }

  // From the side panel
  if (message.action === 'getTabData') {
    getTabData(message.tabId).then(sendResponse, () => sendResponse(null));
    return true;
  }
  if (message.action === 'clearSiteData') {
    clearSiteData(message.tabId).then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: String(error) })
    );
    return true;
  }
  return false;
});
