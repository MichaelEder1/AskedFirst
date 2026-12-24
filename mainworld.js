// AskedFirst - Main-world bridge
//
// Content scripts run in an "isolated world": they share the page's DOM but not
// its JavaScript globals. window.dataLayer, window.Cookiebot, window.UC_UI and
// so on are invisible to content.js, so this script runs in the page's own
// context (world: 'MAIN' in background.js), reads them, and relays the result
// as CustomEvents on `window`.
//
// Everything here runs inside other people's pages: never throw, never change
// what the page sees, and keep the work small.
(function () {
  'use strict';

  // Tags and consent signals mostly arrive while the page loads, and their order
  // matters there, so look more often at first.
  const LOADING_MS = 15000;
  const DATALAYER_POLL_MS = { loading: 50, later: 500 };
  const SNAPSHOT_POLL_MS = { loading: 250, later: 1000 };
  const TCF_POLL_MS = 500;
  const TCF_MAX_TRIES = 60;

  function poll(callback, { loading, later }) {
    const timer = setInterval(callback, loading);
    setTimeout(() => {
      clearInterval(timer);
      setInterval(callback, later);
    }, LOADING_MS);
  }

  function emit(type, detail) {
    try { window.dispatchEvent(new CustomEvent('AskedFirst:' + type, { detail })); } catch (e) { /* ignore */ }
  }

  // Reads a page global. An element with id="klaro" also shows up as
  // window.klaro, so DOM nodes and collections don't count.
  function pageGlobal(name) {
    try {
      const value = window[name];
      if (!value || value instanceof Node || value instanceof HTMLCollection || value instanceof Window) return null;
      return value;
    } catch (e) { return null; }
  }

  // ============================================================
  // dataLayer
  // ============================================================

  // Real pushes contain functions, DOM nodes and circular references, which
  // JSON.stringify would reject outright, so walk the value by hand. The node
  // budget matters: this runs inside the page's own push() call, and a depth
  // limit alone still allows millions of nodes.
  const CLONE_MAX_NODES = 400;
  const CLONE_MAX_DEPTH = 6;
  const CLONE_MAX_KEYS = 50;
  const CLONE_MAX_STRING = 500;

  function safeClone(root) {
    const ancestors = new WeakSet();
    let budget = CLONE_MAX_NODES;

    function clone(value, depth) {
      if (value === null || value === undefined) return null;
      const type = typeof value;
      if (type === 'string') return value.length > CLONE_MAX_STRING ? value.slice(0, CLONE_MAX_STRING) + '…' : value;
      if (type === 'number' || type === 'boolean') return value;
      if (type === 'function') return '[Function]';
      if (type !== 'object') return String(value);
      if (value instanceof Node) return '[DOMNode]';
      if (value instanceof Window) return '[Window]';
      if (value instanceof Date) return isNaN(value) ? '[Invalid date]' : value.toISOString();
      if (ancestors.has(value)) return '[Circular]';
      if (depth >= CLONE_MAX_DEPTH) return Array.isArray(value) ? '[Array]' : '[Object]';

      ancestors.add(value);
      const isArray = Array.isArray(value);
      const out = isArray ? [] : {};
      let count = 0;
      for (const key in value) {
        if (count >= CLONE_MAX_KEYS || budget <= 0) break;
        count++;
        budget--;
        try {
          const copy = clone(value[key], depth + 1);
          if (isArray) out.push(copy); else out[key] = copy;
        } catch (e) { /* unreadable property */ }
      }
      ancestors.delete(value);
      return out;
    }

    try { return clone(root, 0); } catch (e) { return null; }
  }

  // Remember the entries themselves instead of the array length: GTM trims old
  // entries from the front, and a length check then mistakes everything left
  // for new.
  const relayedEntries = new WeakSet();

  // `at` is when the entry was pushed. For entries and states found by polling,
  // it is the time of the previous look: they came after that, and assuming the
  // earliest time keeps a tag from being blamed for starting before consent.
  function relayEntry(entry, at) {
    if (!entry || typeof entry !== 'object') return;
    relayedEntries.add(entry);
    const copy = safeClone(entry);
    if (copy) emit('dataLayerEntry', { entry: copy, at });
    // Google's own state changes as soon as this push is processed.
    if (entry[0] === 'consent') setTimeout(() => sendSnapshot({ at }), 0);
  }

  function relayUnseenEntries(layer, at) {
    for (let i = 0; i < layer.length; i++) {
      const entry = layer[i];
      if (entry && typeof entry === 'object' && !relayedEntries.has(entry)) relayEntry(entry, at);
    }
  }

  let hookedLayer = null;
  let lastLayerCheck = Date.now();

  function watchDataLayer() {
    const previousCheck = lastLayerCheck;
    lastLayerCheck = Date.now();
    try {
      const layer = window.dataLayer;
      if (!Array.isArray(layer)) return;
      relayUnseenEntries(layer, previousCheck); // also catches pushes that bypassed the hook
      if (layer === hookedLayer) return;

      hookedLayer = layer;
      const originalPush = layer.push;
      // Not enumerable, so a page that loops over dataLayer with for...in
      // doesn't come across it.
      Object.defineProperty(layer, 'push', {
        configurable: true,
        writable: true,
        enumerable: false,
        value: function () {
          for (let i = 0; i < arguments.length; i++) relayEntry(arguments[i], Date.now());
          return originalPush.apply(this, arguments);
        }
      });
    } catch (e) { /* ignore */ }
  }

  // ============================================================
  // Consent state
  // ============================================================

  // Google's own resolved Consent Mode state. It already accounts for regions,
  // for update-over-default order, and for consent templates that never touch
  // the dataLayer, so it is the most reliable source there is.
  function readGoogleConsent() {
    const data = pageGlobal('google_tag_data');
    const entries = data && data.ics && data.ics.entries;
    if (!entries) return null;
    const values = {};
    Object.keys(entries).forEach((key) => {
      const entry = entries[key] || {};
      const value = typeof entry.update === 'boolean' ? entry.update : entry.default;
      if (typeof value === 'boolean') values[key] = value;
    });
    return Object.keys(values).length ? values : null;
  }

  // Translates a consent platform's own categories into Google's. A category
  // that the platform doesn't have stays undefined: it is unknown, not denied.
  function toConsentMode({ analytics, marketing, functional, personalization }) {
    return {
      ad_storage: marketing,
      analytics_storage: analytics,
      ad_user_data: marketing,
      ad_personalization: marketing,
      functionality_storage: functional,
      personalization_storage: personalization
    };
  }

  // Folds [category, granted] pairs: granted if any service in it is granted.
  function foldCategories(pairs, matchers) {
    const result = {};
    pairs.forEach(([category, granted]) => {
      Object.keys(matchers).forEach((key) => {
        if (matchers[key].test(category)) result[key] = result[key] === true || granted === true;
      });
    });
    return result;
  }

  const USERCENTRICS_CATEGORIES = {
    analytics: /analytic|statistic|performance/i,
    marketing: /marketing|advertis/i,
    functional: /functional|preference/i,
    personalization: /functional|preference|personali/i
  };

  // Usercentrics v3 only answers asynchronously, so keep its latest answer.
  let usercentricsServices = null;

  function refreshUsercentrics() {
    const cmp = pageGlobal('__ucCmp');
    if (!cmp || typeof cmp.getConsentDetails !== 'function') return;
    Promise.resolve(cmp.getConsentDetails()).then((details) => {
      usercentricsServices = Object.values((details && details.services) || {})
        .map((s) => [String(s.category || ''), !!(s.consent && s.consent.given)]);
    }).catch(() => {});
  }

  const CMP_READERS = {
    Cookiebot() {
      const cookiebot = pageGlobal('Cookiebot');
      const consent = cookiebot && cookiebot.consent;
      if (!consent || typeof consent !== 'object') return null;
      return toConsentMode({
        analytics: !!consent.statistics,
        marketing: !!consent.marketing,
        functional: !!consent.preferences,
        personalization: !!consent.preferences
      });
    },

    Usercentrics() {
      const ui = pageGlobal('UC_UI');
      let pairs = null;
      if (ui && typeof ui.getServicesBaseInfo === 'function') {
        const services = ui.getServicesBaseInfo();
        if (Array.isArray(services) && services.length) {
          pairs = services.map((s) => [String(s.categorySlug || ''), !!(s.consent && s.consent.status)]);
        }
      }
      pairs = pairs || usercentricsServices;
      return pairs && toConsentMode(foldCategories(pairs, USERCENTRICS_CATEGORIES));
    },

    Didomi() {
      const didomi = pageGlobal('Didomi');
      if (!didomi) return null;
      const status = typeof didomi.getCurrentUserStatus === 'function' ? didomi.getCurrentUserStatus() : null;
      const read = (purpose) => {
        if (status && status.purposes) {
          return status.purposes[purpose] ? status.purposes[purpose].enabled === true : undefined;
        }
        return typeof didomi.getUserConsentStatusForPurpose === 'function'
          ? didomi.getUserConsentStatusForPurpose(purpose) : undefined;
      };
      const functional = read('functional');
      return toConsentMode({
        analytics: read('analytics'), marketing: read('marketing'), functional, personalization: functional
      });
    },

    Klaro() {
      const klaro = pageGlobal('klaro');
      if (!klaro || typeof klaro.getManager !== 'function') return null;
      const manager = klaro.getManager();
      // Before the visitor decides, `consents` only holds the site's defaults.
      if (!manager || !manager.confirmed || !manager.consents) return null;
      return toConsentMode(foldCategories(Object.entries(manager.consents), {
        analytics: /analytic|statistic|matomo|hotjar|clarity/i,
        marketing: /marketing|facebook|meta-?pixel|(^|[^a-z])ads?([^a-z]|$)/i,
        functional: /functional|preference/i,
        personalization: /functional|preference|personali/i
      }));
    },

    OneTrust() {
      const raw = pageGlobal('OnetrustActiveGroups') || pageGlobal('OptanonActiveGroups');
      const groups = raw ? String(raw).split(',').filter(Boolean) : [];
      // The standard IDs are C0001 to C0004, or 1 to 4 on older accounts. Sites
      // can define others, but then their meaning is unknown.
      if (!groups.some((g) => /^(?:C000)?[1-4]$/.test(g))) return null;
      const isActive = (number) => groups.includes('C000' + number) || groups.includes(number);
      return toConsentMode({ analytics: isActive('2'), functional: isActive('3'), marketing: isActive('4') });
    }
  };

  function readCmpConsent() {
    for (const source of Object.keys(CMP_READERS)) {
      try {
        const values = CMP_READERS[source]();
        if (values && Object.values(values).some((v) => typeof v === 'boolean')) return { source, values };
      } catch (e) { /* the platform isn't ready yet */ }
    }
    return null;
  }

  // ============================================================
  // Trackers and consent platforms that are visible as page globals
  // ============================================================

  // Only globals that exist once the tag's own code has run. Queue stubs such
  // as window.uetq or window.fbq prove nothing: pages create them before
  // consent, and they stay there when the tag never loads.
  function readLoadedTrackers() {
    const found = [];
    const add = (name, id) => found.push({ name, id: id || null });

    try {
      Object.keys(pageGlobal('google_tag_manager') || {}).forEach((key) => {
        if (/^GTM-[A-Z0-9]+$/.test(key)) add('Google Tag Manager', key);
        else if (/^G-[A-Z0-9]+$/.test(key)) add('Google Analytics 4', key);
        else if (/^AW-\d+$/.test(key)) add('Google Ads', key);
      });
    } catch (e) { /* ignore */ }
    try {
      const fbq = pageGlobal('fbq');
      if (fbq && typeof fbq.getState === 'function') {
        (fbq.getState().pixels || []).forEach((pixel) => add('Meta Pixel', String(pixel.id)));
      }
    } catch (e) { /* ignore */ }
    if (pageGlobal('Matomo') || pageGlobal('Piwik')) add('Matomo/Piwik');
    if (pageGlobal('_satellite')) add('Adobe Tags');
    return found;
  }

  // Keep in sync with the `globals` of CMP_PLATFORMS in trackers.js. That file
  // can't be loaded here: it would add its own globals to the page.
  const CMP_GLOBALS = ['Cookiebot', 'UC_UI', '__ucCmp', 'OneTrust', 'OptanonActiveGroups', 'Didomi', 'didomiConfig',
    'truste', 'ckyStore', '_iub', 'complianz', 'BorlabsCookie', 'klaro', 'klaroConfig', 'Osano', 'CookieInformation',
    'Termly', 'CookieFirst', '_sp_'];

  let lastSnapshot = '';
  let lastSnapshotCheck = Date.now();

  function sendSnapshot({ force, at } = {}) {
    const previousCheck = lastSnapshotCheck;
    lastSnapshotCheck = Date.now();
    try {
      refreshUsercentrics();
      const snapshot = {
        googleConsent: readGoogleConsent(),
        cmpConsent: readCmpConsent(),
        cmpGlobals: CMP_GLOBALS.filter((name) => pageGlobal(name)),
        trackers: readLoadedTrackers()
      };
      const signature = JSON.stringify(snapshot);
      if (!force && signature === lastSnapshot) return;
      lastSnapshot = signature;
      emit('snapshot', { ...snapshot, at: at || previousCheck });
    } catch (e) { /* ignore */ }
  }

  // ============================================================
  // IAB TCF v2
  // ============================================================

  // addEventListener answers at once with the current state and again on every
  // change, so there is no polling after it has been registered.
  function watchTcf(tries) {
    if (typeof window.__tcfapi !== 'function') {
      if (tries < TCF_MAX_TRIES) setTimeout(() => watchTcf(tries + 1), TCF_POLL_MS);
      return;
    }
    try {
      window.__tcfapi('addEventListener', 2, (tcData, success) => {
        try {
          if (!success || !tcData) return;
          const vendors = Object.values((tcData.vendor && tcData.vendor.consents) || {});
          emit('tcfData', {
            gdprApplies: !!tcData.gdprApplies,
            cmpId: tcData.cmpId || null,
            purposeConsents: safeClone((tcData.purpose && tcData.purpose.consents) || {}),
            vendorGranted: vendors.filter(Boolean).length,
            vendorTotal: vendors.length
          });
        } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
  }

  // content.js loads after this script and asks for the current state then.
  window.addEventListener('AskedFirst:requestSnapshot', () => sendSnapshot({ force: true }));

  watchDataLayer();
  watchTcf(0);
  poll(watchDataLayer, DATALAYER_POLL_MS);
  poll(sendSnapshot, SNAPSHOT_POLL_MS);
})();
