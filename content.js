// AskedFirst - Content script
//
// Runs in every frame. Scans the page's scripts for trackers and consent
// platforms, merges in what mainworld.js can see of the page's JavaScript, and
// reports the result to background.js. Cookies and network requests are handled
// there, because content scripts can't access either.
//
// background.js registers this script once the user has agreed, together with
// trackers.js, whose definitions it uses.
(function () {
  'use strict';

  const POLL_MS = 2000;
  const REPORT_DELAY_MS = 100;
  const MUTATION_DEBOUNCE_MS = 500;
  const CONSENT_KEYS = CONSENT_CATEGORIES.map((c) => c.key);

  // Tracker name -> Set of IDs. Only grows: once a script has run in this
  // document it stays active, even if its element is removed afterwards.
  const foundTrackers = new Map();
  // IDs from snippets and gtag('config') calls. Both also run when a consent
  // platform is still blocking the tag itself, so they only name a tracker that
  // was found by other means; they don't prove that it is active.
  const pendingIds = new Map();

  let customTrackers = [];
  let snapshot = {};
  let tcf = null;

  // When the consent state last changed. Reports are delayed a little, so they
  // carry the time of the signal that caused the change.
  let consentChangedAt = null;
  let lastConsentStates = '';

  function addTracker(name, id) {
    if (!foundTrackers.has(name)) foundTrackers.set(name, new Set());
    if (id) foundTrackers.get(name).add(id);
  }

  function addPendingId(name, id) {
    if (!pendingIds.has(name)) pendingIds.set(name, new Set());
    pendingIds.get(name).add(id);
  }

  // ============================================================
  // MESSAGES FROM mainworld.js
  // The page can send these events too, so treat every value as untrusted.
  // ============================================================
  const readTime = (value) => (value > performance.timeOrigin && value < Date.now() ? value : Date.now());
  const isPlainId = (value) => typeof value === 'string' && /^[\w-]{1,60}$/.test(value);

  function onBridgeEvent(type, handler) {
    window.addEventListener('AskedFirst:' + type, (event) => {
      try { if (event.detail && typeof event.detail === 'object') handler(event.detail); } catch (e) { /* ignore */ }
    });
  }

  onBridgeEvent('snapshot', (detail) => {
    snapshot = detail;
    noteConsentSignal(readTime(detail.at));
    (Array.isArray(detail.trackers) ? detail.trackers : []).forEach((t) => {
      if (t && TRACKERS.some((known) => known.name === t.name)) addTracker(t.name, isPlainId(t.id) ? t.id : null);
    });
    reportSoon();
  });

  onBridgeEvent('tcfData', (detail) => {
    const purposeConsents = {};
    Object.entries(detail.purposeConsents || {}).slice(0, 50).forEach(([purpose, granted]) => {
      if (/^\d{1,2}$/.test(purpose)) purposeConsents[purpose] = granted === true;
    });
    tcf = {
      gdprApplies: detail.gdprApplies === true,
      cmpId: Number(detail.cmpId) || null,
      purposeConsents,
      vendorGranted: Number(detail.vendorGranted) || 0,
      vendorTotal: Number(detail.vendorTotal) || 0
    };
    reportSoon();
  });

  onBridgeEvent('dataLayerEntry', ({ entry, at }) => {
    const ts = readTime(at);
    sendToBackground({ action: 'dataLayerEvent', payload: { ...describeEntry(entry), ts } });
    readConfigId(entry);
    readConsentEntry(entry);
    noteConsentSignal(ts);
    reportSoon();
  });

  // ============================================================
  // DATALAYER
  // gtag() pushes its `arguments` object, which arrives here with the keys
  // '0', '1', '2': entry[0] is the command.
  // ============================================================
  const isObject = (value) => !!value && typeof value === 'object';

  function describeEntry(entry) {
    if (typeof entry.event === 'string') {
      const { event, ...params } = entry;
      return { name: event, params };
    }
    if (entry[0] === undefined) return { name: '(variables)', params: { ...entry } };
    if (entry[0] === 'event' && typeof entry[1] === 'string') {
      return { name: entry[1], params: isObject(entry[2]) ? entry[2] : {} };
    }
    const params = {};
    if (isObject(entry[1])) Object.assign(params, entry[1]);
    else if (entry[1] !== undefined) params.target = entry[1];
    if (isObject(entry[2])) Object.assign(params, entry[2]);
    return { name: String(entry[0]), params };
  }

  // gtag('config', ID) names the property that a tag reports to.
  function readConfigId(entry) {
    if (entry[0] !== 'config' || !isPlainId(entry[1])) return;
    if (/^G-/.test(entry[1])) addPendingId('Google Analytics 4', entry[1]);
    else if (/^AW-/.test(entry[1])) addPendingId('Google Ads', entry[1]);
    else if (/^UA-/.test(entry[1])) addPendingId('Universal Analytics', entry[1]);
  }

  const dataLayerDefaults = {};
  const dataLayerUpdates = {};

  function pickConsentValues(source) {
    const values = {};
    if (!isObject(source)) return values;
    CONSENT_KEYS.forEach((key) => {
      const value = String(source[key]).toLowerCase();
      if (value === 'granted' || value === 'true') values[key] = 'granted';
      else if (value === 'denied' || value === 'false') values[key] = 'denied';
    });
    return values;
  }

  function readConsentEntry(entry) {
    if (entry[0] === 'consent') {
      if (entry[1] === 'update') Object.assign(dataLayerUpdates, pickConsentValues(entry[2]));
      // A default with a region only applies to visitors from there, and we
      // can't tell whether this visitor is one of them.
      else if (entry[1] === 'default' && isObject(entry[2]) && !entry[2].region) {
        Object.assign(dataLayerDefaults, pickConsentValues(entry[2]));
      }
      return;
    }
    // Some platforms push their own event that carries the same keys, either at
    // the top level or one level down.
    const target = /default/i.test(String(entry.event)) ? dataLayerDefaults : dataLayerUpdates;
    Object.assign(target, pickConsentValues(entry), ...Object.values(entry).map(pickConsentValues));
  }

  // ============================================================
  // CONSENT STATE
  // Uses one source for all categories instead of filling gaps from the next: a
  // category that Consent Mode never received is a finding worth showing.
  // ============================================================
  function detectConsent() {
    const fromBooleans = (values) => {
      const states = {};
      CONSENT_KEYS.forEach((key) => {
        if (isObject(values) && typeof values[key] === 'boolean') states[key] = values[key] ? 'granted' : 'denied';
      });
      return states;
    };
    const cmp = isObject(snapshot.cmpConsent) ? snapshot.cmpConsent : {};
    const sources = [
      ['Google Consent Mode', fromBooleans(snapshot.googleConsent)],
      ['Google Consent Mode (dataLayer)', { ...dataLayerDefaults, ...dataLayerUpdates }],
      [CMP_PLATFORMS.some((p) => p.name === cmp.source) ? cmp.source : 'Consent platform', fromBooleans(cmp.values)]
    ];
    const [source, states] = sources.find(([, values]) => Object.keys(values).length) || [null, {}];
    // Google Consent Mode only governs Google's tags, and sites often leave its
    // default at denied. If the consent platform itself says granted, that is
    // what counts for everyone else.
    const platform = /^Google/.test(source) ? sources[2] : [null, {}];
    const effectiveStates = { ...states };
    const consentConflicts = [];
    Object.keys(states).forEach((key) => {
      const platformState = platform[1][key];
      if (!platformState || platformState === states[key]) return;
      consentConflicts.push({ key, platform: platform[0], platformState, googleState: states[key] });
      if (platformState === 'granted') effectiveStates[key] = 'granted';
    });
    return {
      consentSource: source,
      consentStates: CONSENT_CATEGORIES.map((c) => ({ ...c, state: states[c.key] || 'not set' })),
      effectiveStates,
      consentConflicts
    };
  }

  function noteConsentSignal(ts) {
    const states = JSON.stringify(detectConsent().effectiveStates);
    if (states === lastConsentStates) return;
    lastConsentStates = states;
    consentChangedAt = ts;
  }

  // ============================================================
  // SCRIPT SCAN
  // ============================================================

  // Consent platforms hold a tag back by giving its script a type that the
  // browser won't run (type="text/plain"). Such a tag has not fired.
  function isExecutable(script) {
    const type = (script.getAttribute('type') || '').trim().toLowerCase();
    return !type || type === 'module' || /(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(type);
  }

  function scanInlineScript(text) {
    TRACKERS.forEach((tracker) => {
      if (!tracker.inline || (tracker.inlineHint && !text.includes(tracker.inlineHint))) return;
      for (const match of text.matchAll(tracker.inline)) {
        addPendingId(tracker.name, tracker.formatInlineId ? tracker.formatInlineId(match[1]) : match[1]);
      }
    });
  }

  // Reading and searching script text is the expensive part, so each script is
  // only looked at again if it changed (for example, unblocked after consent).
  let scannedScripts = new WeakMap();

  function scanScripts() {
    for (const script of document.scripts) {
      if (!isExecutable(script)) continue;
      const text = script.src ? '' : script.textContent;
      const version = script.src || text.length;
      if (!version || scannedScripts.get(script) === version) continue;
      scannedScripts.set(script, version);

      if (!script.src) {
        scanInlineScript(text);
        continue;
      }
      matchTrackerUrl(script.src, customTrackers).forEach(({ name, id }) => {
        const tracker = TRACKERS.find((t) => t.name === name);
        addTracker(name, id || (tracker && tracker.idFromScript && tracker.idFromScript(script)));
      });
    }
    pendingIds.forEach((ids, name) => {
      if (foundTrackers.has(name)) ids.forEach((id) => addTracker(name, id));
    });
  }

  function detectCmps() {
    const addresses = [...document.scripts].filter((s) => s.src).map((s) => s.src.split(/[?#]/)[0].toLowerCase());
    const globals = Array.isArray(snapshot.cmpGlobals) ? snapshot.cmpGlobals : [];
    return CMP_PLATFORMS.filter((cmp) =>
      cmp.scripts.some((part) => addresses.some((address) => address.includes(part))) ||
      (cmp.globals || []).some((name) => globals.includes(name)) ||
      (cmp.selector && document.querySelector(cmp.selector))
    ).map((cmp) => {
      const holder = cmp.idFrom && document.querySelector(cmp.idFrom[0]);
      return { name: cmp.name, id: holder ? holder.getAttribute(cmp.idFrom[1]) : null };
    });
  }

  // ============================================================
  // REPORTING
  // ============================================================
  let lastReport = '';

  // For a prerendered page, the visit starts when the page is shown.
  function getPageOpenedAt() {
    const navigation = performance.getEntriesByType('navigation')[0];
    return performance.timeOrigin + ((navigation && navigation.activationStart) || 0);
  }

  function report(force) {
    if (!isExtensionAlive()) return;
    scanScripts();
    const payload = {
      detectedTrackers: [...foundTrackers].map(([name, ids]) => ({ name, ids: [...ids] })),
      detectedCMPs: detectCmps(),
      ...detectConsent(),
      consentChangedAt,
      tcf,
      url: window.location.href,
      pageOpenedAt: getPageOpenedAt()
    };
    const signature = JSON.stringify(payload);
    if (!force && signature === lastReport) return;
    lastReport = signature;
    sendToBackground({ action: 'frameDetection', payload });
  }

  // Bridge events arrive while the page is still inside its own dataLayer.push()
  // call, so do the scan afterwards, and once per burst.
  let reportTimer = null;
  function reportSoon() {
    if (reportTimer) return;
    reportTimer = setTimeout(() => { reportTimer = null; report(); }, REPORT_DELAY_MS);
  }

  function sendToBackground(message) {
    if (!isExtensionAlive()) return;
    try { chrome.runtime.sendMessage(message).catch(() => {}); } catch (e) { /* extension was reloaded */ }
  }

  // After the extension is updated or reloaded, this script keeps running in
  // open tabs but can't reach the new version. Stop instead of polling forever.
  let isStopped = false;
  function isExtensionAlive() {
    if (!isStopped && chrome.runtime && chrome.runtime.id) return true;
    isStopped = true;
    clearInterval(pollTimer);
    observer.disconnect();
    return false;
  }

  const pollTimer = setInterval(() => { if (!document.hidden) report(); }, POLL_MS);

  let mutationTimer = null;
  const observer = new MutationObserver((mutations) => {
    if (mutationTimer) return;
    const hasNewScript = mutations.some((m) => [...m.addedNodes].some((node) =>
      node.nodeName === 'SCRIPT' || (node.firstElementChild && node.querySelector('script'))));
    if (!hasNewScript) return;
    mutationTimer = setTimeout(() => { mutationTimer = null; report(); }, MUTATION_DEBOUNCE_MS);
  });
  observer.observe(document, { childList: true, subtree: true });

  // background.js forwards history.pushState navigations.
  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.action === 'forceRecheck') report(true);
  });

  function loadCustomTrackers() {
    chrome.storage.sync.get('customTrackers', (data) => {
      if (chrome.runtime.lastError || !data) return;
      const updated = Array.isArray(data.customTrackers) ? data.customTrackers : [];
      customTrackers.forEach((old) => {
        const isBuiltIn = TRACKERS.some((t) => t.name === old.name);
        if (!isBuiltIn && !updated.some((t) => t.name === old.name)) foundTrackers.delete(old.name);
      });
      customTrackers = updated;
      scannedScripts = new WeakMap(); // look at every script again
      report();
    });
  }
  loadCustomTrackers();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.customTrackers) loadCustomTrackers();
    // The user turned AskedFirst off.
    if (area === 'local' && changes.agreedVersion && changes.agreedVersion.newValue !== AGREEMENT_VERSION) isStopped = true;
  });

  // Background clears a tab's state whenever a document becomes the active one.
  // In these cases that happens without this script starting over, so report
  // again: once the page has loaded, when it returns from the back/forward
  // cache, and when a prerendered page is shown.
  document.addEventListener('DOMContentLoaded', () => report(true));
  window.addEventListener('load', () => report(true));
  window.addEventListener('pageshow', (event) => { if (event.persisted) setTimeout(() => report(true), 100); });
  document.addEventListener('prerenderingchange', () => setTimeout(() => report(true), 100));

  window.dispatchEvent(new CustomEvent('AskedFirst:requestSnapshot'));
  report(true);
})();
