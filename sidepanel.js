// AskedFirst - Side panel
//
// The panel stays open while the user switches tabs and navigates, so it keeps
// track of the current tab and refreshes whenever something about it changes.

const REFRESH_MS = 8000; // safety net in case a change message gets lost
const CLEAR_TIMEOUT_MS = 10000;

let currentTab = null; // { id, url }
let lastData = null;   // latest data for currentTab, null if there is none
let query = '';

const byId = (id) => document.getElementById(id);

// Quotes are escaped too, because values also end up inside attributes.
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// ============================================================
// LOADING
// ============================================================
async function loadData() {
  const { agreedVersion } = await chrome.storage.local.get('agreedVersion');
  const hasAgreed = agreedVersion === AGREEMENT_VERSION;
  document.querySelectorAll('.tool').forEach((button) => { button.hidden = !hasAgreed; });
  if (!hasAgreed) {
    currentTab = null;
    if (!byId('filterInput').hidden) toggleFilter(false);
    byId('site').textContent = '';
    showMessage('AskedFirst is off. It needs your agreement before it reads anything on the websites you visit.', 'agreeBtn');
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  if (!currentTab || currentTab.id !== tab.id) lastData = null;
  currentTab = { id: tab.id, url: tab.url };
  showSite(tab.url);

  if (!/^https?:/i.test(tab.url || '')) {
    showMessage('AskedFirst can only inspect websites. Open a page that starts with http or https.');
    return;
  }

  const data = await chrome.runtime.sendMessage({ action: 'getTabData', tabId: tab.id }).catch(() => null);
  if (!currentTab || currentTab.id !== tab.id) return; // the user moved on while we waited
  if (!data) {
    showMessage('AskedFirst could not read this page.', 'reloadBtn');
  } else if (data.needsReload && data.isLoading) {
    showMessage('Loading…');
  } else if (data.needsReload) {
    showMessage('This page was open before AskedFirst started, so it could not be inspected. If this message stays after a reload, Chrome does not allow extensions on this page.', 'reloadBtn');
  } else {
    lastData = data;
    render();
  }
}

function showSite(rawUrl) {
  let site = 'No website';
  try {
    const url = new URL(rawUrl);
    if (/^https?:$/.test(url.protocol)) site = url.host.replace(/^www\./, '') + (url.pathname === '/' ? '' : url.pathname);
  } catch (e) { /* a browser page whose address we can't see */ }
  byId('site').textContent = site;
  byId('site').title = site === 'No website' ? '' : rawUrl;
}

function showMessage(text, buttonId) {
  lastData = null;
  byId('messageText').textContent = text;
  ['reloadBtn', 'agreeBtn'].forEach((id) => { byId(id).hidden = id !== buttonId; });
  byId('message').hidden = false;
  byId('report').hidden = true;
}

let toastTimer = null;
function showToast(text) {
  const toast = byId('toast');
  toast.hidden = false;
  toast.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

// ============================================================
// WORDING
// ============================================================
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const numberWord = (n) => NUMBER_WORDS[n] || String(n);

function joinWords(words) {
  return words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
}

// The one sentence at the top: the most serious thing that is true.
function describeFinding({ detectedTrackers: trackers, consentSource, consentConflicts }) {
  const total = trackers.length;
  const count = (status) => trackers.filter((t) => t.status === status).length;
  const share = (n) => (n === total ? (n === 1 ? 'The only tracker' : `All ${numberWord(n).toLowerCase()} trackers`)
    : `${numberWord(n)} of ${numberWord(total).toLowerCase()} trackers`);
  const verb = (n, one, many) => (n === 1 ? one : many);

  if (!total) return 'No trackers found on this page.';
  if (count('denied')) {
    const n = count('denied');
    return `${share(n)} ${verb(n, 'runs without the consent it needs', 'run without the consent they need')}.`;
  }
  if (count('early')) return `${share(count('early'))} started before consent was granted.`;
  if (count('cookieless')) {
    const signal = consentConflicts.length ? 'Google Consent Mode says denied' : 'consent is denied';
    return `Google tags run while ${signal}, possibly without cookies.`;
  }
  if (count('unknown')) {
    if (!consentSource) return `${share(total)} ${verb(total, 'runs', 'run')}, and the page sends no consent signal.`;
    return `${share(count('unknown'))} ${verb(count('unknown'), 'has', 'have')} no consent signal.`;
  }
  return count('allowed') ? 'No tracker runs without consent.' : `${numberWord(total)} ${verb(total, 'tracker runs', 'trackers run')} on this page.`;
}

function formatSeconds(seconds) {
  if (seconds < 60) return seconds.toFixed(1) + ' s';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min';
  return Math.floor(seconds / 3600) + ' h';
}

function formatAgo(ts) {
  const seconds = Math.max(0, (Date.now() - ts) / 1000);
  if (seconds < 10) return 'just now';
  if (seconds < 60) return Math.floor(seconds) + ' s ago';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' h ago';
  return new Date(ts).toLocaleDateString();
}

function formatParam(value) {
  const text = value && typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > 300 ? text.slice(0, 300) + '…' : text;
}

// ============================================================
// SECTIONS
// Each `render` returns the section's HTML, or '' to leave it out. A section
// with a `title` folds; `summarize` is the text on the right of its heading.
// ============================================================
const matches = (...texts) => !query || texts.some((t) => String(t || '').toLowerCase().includes(query));
const detail = (text, className) => `<p class="detail ${className || ''}">${escapeHtml(text)}</p>`;
const listOf = (items) => (items.length ? `<ul>${items.join('')}</ul>` : '');
const stateRow = (label, state, title) => `
  <li class="row state" title="${escapeHtml(title || '')}"><span>${escapeHtml(label)}</span><span class="${state === 'not set' ? 'soft' : escapeHtml(state)}">${escapeHtml(capitalize(state))}</span></li>`;

const TCF_PURPOSES = {
  1: 'Store or access information on the device', 2: 'Select basic ads', 3: 'Create ad profiles',
  4: 'Select personalised ads', 5: 'Create content profiles', 6: 'Select personalised content',
  7: 'Measure ad performance', 8: 'Measure content performance', 9: 'Audience research',
  10: 'Develop and improve services', 11: 'Select content with limited data'
};

function trackerRow(tracker) {
  const start = tracker.startedAfter === null ? '' : ` at ${formatSeconds(tracker.startedAfter)}`;
  const remark = {
    early: `<span class="detail denied">Started${start}, before consent was granted</span>`,
    cookieless: '<span class="detail">May be sending pings without cookies, as Google allows</span>'
  }[tracker.status] || '';
  const title = tracker.sources.includes('script') ? '' : 'Seen as a network request, not as a script on the page';
  return `
    <li class="row" title="${title}">
      <span>${escapeHtml(tracker.name)}</span>
      <span class="soft">${tracker.ids.map(escapeHtml).join('<br>')}</span>
      ${remark}
    </li>`;
}

function renderGroups(data) {
  const stateOf = (key) => data.effectiveStates[key] || 'not set';
  const group = (title, key) => {
    const all = data.detectedTrackers.filter((t) => t.category === key);
    const shown = all.filter((t) => matches(t.name, ...t.ids));
    const state = key ? stateOf(key) : '';
    if (query ? !shown.length : !all.length && (!key || state === 'not set')) return '';
    // The two extra advertising signals only need a mention if they differ.
    const extras = ['granted', 'denied', 'not set'].map((other) => {
      if (key !== 'ad_storage' || !data.consentSource || other === state) return '';
      const labels = data.consentStates.filter((c) => /^ad_(user|pers)/.test(c.key) && stateOf(c.key) === other).map((c) => c.label.toLowerCase());
      return labels.length ? `${capitalize(joinWords(labels))} ${labels.length > 1 ? 'are' : 'is'} ${other}.` : '';
    }).filter(Boolean);
    const conflict = data.consentConflicts.find((c) => c.key === key);
    if (conflict) extras.unshift(`${conflict.platform} says ${conflict.platformState}, Google Consent Mode says ${conflict.googleState}.`);
    return `
      <section class="group">
        <div class="group-head ${state === 'granted' || state === 'denied' ? state : 'soft'}"><h2>${title}</h2><span>${key ? capitalize(state) : ''}</span></div>
        ${listOf(shown.map(trackerRow)) || detail('No trackers of this kind found.')}
        ${extras.length && !query ? detail(extras.join(' ')) : ''}
      </section>`;
  };
  return group('Advertising', 'ad_storage') + group('Analytics', 'analytics_storage') + group('Not tied to consent', null);
}

// Consent moments are described by the two categories that trackers depend on.
const MAIN_CATEGORIES = [['ad_storage', 'advertising'], ['analytics_storage', 'analytics']];

function describeConsentMoment(states, previous) {
  const inState = (state, categories) => categories.filter(([key]) => states[key] === state).map(([, label]) => label);
  const phrase = (categories, separator) => ['granted', 'denied'].map((state) => {
    const labels = inState(state, categories);
    return labels.length ? `${joinWords(labels)}${separator}${state}` : '';
  }).filter(Boolean);

  if (!previous) return { title: 'First consent signal', text: capitalize(phrase(MAIN_CATEGORIES, ' ').join(', ') || 'Other categories only') };
  const changed = MAIN_CATEGORIES.filter(([key]) => states[key] !== previous[key]);
  const unchanged = MAIN_CATEGORIES.filter(([key]) => states[key] === previous[key]);
  const title = phrase(changed, ' ').join(', ');
  if (title) return { title: capitalize(title), text: unchanged.length ? capitalize(phrase(unchanged, ' still ').join(', ') || 'No signal for ' + unchanged[0][1]) : '' };
  const others = CONSENT_CATEGORIES.filter((c) => states[c.key] !== previous[c.key]);
  return { title: 'Consent changed', text: joinWords(others.map((c) => `${c.label} ${states[c.key] || 'not set'}`)) };
}

function lineState(states) {
  const values = MAIN_CATEGORIES.map(([key]) => states && states[key]).filter(Boolean);
  if (!values.length) return '';
  if (values.every((v) => v === 'granted')) return 'is-granted';
  return values.every((v) => v === 'denied') ? 'is-denied' : 'is-partly';
}

function renderTimeline(data) {
  let states = null;
  const moments = data.timeline.map((entry) => {
    let kind = '';
    let title = '';
    let text = '';
    let textClass = '';
    if (entry.kind === 'consent') {
      ({ title, text } = describeConsentMoment(entry.states, states));
      title = `<strong>${escapeHtml(title)}</strong>`;
      states = entry.states;
      kind = 'is-consent';
    } else if (entry.kind === 'route') {
      title = 'New page in the app';
      text = entry.path;
    } else {
      const isProblem = entry.status === 'denied' || entry.status === 'early';
      const remark = { denied: 'without consent', early: 'before consent', cookieless: 'possibly without cookies' }[entry.status];
      title = escapeHtml(entry.name);
      text = entry.ids.length ? [entry.ids.join(', '), remark].filter(Boolean).join(', ') : capitalize(remark || 'no ID seen');
      kind = isProblem ? 'is-problem' : '';
      textClass = isProblem ? 'denied' : '';
    }
    if (!matches(title.replace(/<[^>]+>/g, ''), text)) return '';
    return `
      <li class="moment ${kind} ${lineState(states)}">
        <span class="moment-time">${formatSeconds(entry.after)}</span>
        <div class="moment-text">${title}${text ? detail(text, textClass) : ''}</div>
      </li>`;
  }).filter(Boolean);
  return moments.length ? `<ol>${moments.join('')}</ol>` : '';
}

const SECTIONS = [
  { id: 'groups', render: renderGroups },
  {
    id: 'timeline',
    title: 'Timeline',
    startOpen: true,
    summarize: () => 'since the page opened',
    render: renderTimeline
  },
  {
    id: 'consent',
    title: 'Consent details',
    summarize: (data) => joinWords(data.detectedCMPs.map((c) => c.name)) || 'no consent platform found',
    render: (data) => {
      const platforms = data.detectedCMPs.filter((c) => c.id && matches(c.name, c.id));
      const states = data.consentStates.filter((c) => matches(c.label, c.state));
      const source = !data.consentSource ? 'The page has not sent any consent signal.'
        : /^Google/.test(data.consentSource) ? `Read from ${data.consentSource}.`
          : `Based on the current state of ${data.consentSource}. The page has not sent a Consent Mode signal.`;
      const hasGaps = data.consentSource && states.some((c) => c.state === 'not set');
      return (query ? '' : detail(source)) +
        listOf(states.map((c) => stateRow(c.label, c.state, c.description))) +
        (hasGaps && !query ? detail('Not set means the page sent no value for that category.') : '') +
        listOf(platforms.map((c) => `<li class="row"><span>${escapeHtml(c.name)} ID</span><span class="soft">${escapeHtml(c.id)}</span></li>`));
    }
  },
  {
    id: 'tcf',
    title: 'Vendor consent (TCF)',
    summarize: ({ tcf }) => (tcf ? `${tcf.vendorGranted} of ${tcf.vendorTotal} vendors` : ''),
    render: ({ tcf }) => {
      if (!tcf) return '';
      const purposes = Object.keys(tcf.purposeConsents)
        .map((id) => [TCF_PURPOSES[id] || 'Purpose ' + id, tcf.purposeConsents[id] ? 'granted' : 'denied'])
        .filter(([label, state]) => matches(label, state));
      const summary = `GDPR ${tcf.gdprApplies ? 'applies' : 'does not apply'}.${tcf.cmpId ? ` Consent platform ID ${tcf.cmpId}.` : ''}`;
      return (query ? '' : detail(summary)) + listOf(purposes.map(([label, state]) => stateRow(label, state)));
    }
  },
  {
    id: 'cookies',
    title: 'Cookies',
    summarize: ({ cookies }) => {
      const first = cookies.filter((c) => c.firstParty).length;
      const parts = [first && `${first} first party`, cookies.length - first && `${cookies.length - first} third party`];
      return parts.filter(Boolean).join(', ') || 'none';
    },
    render: (data) => {
      const group = (title, isFirstParty) => {
        const items = data.cookies.filter((c) => c.firstParty === isFirstParty && matches(c.name, c.service, c.domain));
        return items.length ? `<h3>${title}</h3>` + listOf(items.map((c) => `
          <li class="row">
            <span title="${escapeHtml(c.value)}">${escapeHtml(c.name)}</span>
            <span class="soft">${escapeHtml(c.service || 'Unknown')}</span>
            <span class="detail facts">
              <span>${escapeHtml(c.domain)}</span>
              <span>Expires ${escapeHtml(c.expiry)}</span>
              <span>SameSite ${escapeHtml(c.sameSite)}</span>
              ${c.httpOnly ? '<span title="Page scripts cannot read this cookie">HttpOnly</span>' : ''}
              ${c.secure ? '<span>Secure</span>' : ''}
            </span>
          </li>`)) : '';
      };
      return group('First party', true) + group('Third party', false) || (query ? '' : detail('This page has no cookies.'));
    }
  },
  {
    id: 'dataLayer',
    title: 'dataLayer events',
    summarize: (data) => data.dataLayerEvents.length || 'none',
    render: (data) => listOf(data.dataLayerEvents.filter((e) => matches(e.name, JSON.stringify(e.params))).map((e) => {
      const params = Object.entries(e.params || {}).map(([key, value]) =>
        `<div><dt>${escapeHtml(key)}:</dt> <dd>${escapeHtml(formatParam(value))}</dd></div>`).join('');
      return `
        <li class="push">
          <div class="row"><span>${escapeHtml(e.name)}</span><time class="soft" data-ts="${Number(e.ts)}"></time></div>
          ${params ? `<dl>${params}</dl>` : ''}
        </li>`;
    })) || (query ? '' : detail('The page has not pushed anything to dataLayer.'))
  }
];

// ============================================================
// RENDERING
// The section elements are built once. An update only touches the sections
// whose content changed, so scrolling, keyboard focus and selected text survive
// the live updates.
// ============================================================
const views = SECTIONS.map((section) => {
  const element = document.createElement(section.title ? 'details' : 'div');
  element.id = 'section-' + section.id;
  const view = { section, element, body: element, html: null };
  if (section.title) {
    element.className = 'fold';
    element.innerHTML = `<summary class="fold-head"><h2>${section.title}</h2><span class="fold-summary"></span></summary><div class="fold-body"></div>`;
    view.body = element.querySelector('.fold-body');
    view.summary = element.querySelector('.fold-summary');
    view.isOpen = !!section.startOpen; // the user's choice, which a filter overrides
    // While filtering, sections open by themselves, so that isn't remembered.
    element.querySelector('.fold-head').addEventListener('click', () => { if (!query) view.isOpen = !element.open; });
  }
  return view;
});

function render() {
  if (!lastData) return;
  let isEmpty = true;
  views.forEach((view) => {
    const html = view.section.render(lastData).trim();
    view.element.hidden = !html;
    if (!html) return;
    isEmpty = false;
    if (view.summary) {
      view.element.open = query ? true : view.isOpen;
      view.summary.textContent = query ? '' : view.section.summarize(lastData);
    }
    if (view.html !== html) {
      view.html = html;
      view.body.innerHTML = html;
    }
  });
  document.querySelectorAll('time[data-ts]').forEach((el) => {
    const text = formatAgo(Number(el.dataset.ts));
    if (el.textContent !== text) el.textContent = text;
  });

  const finding = describeFinding(lastData);
  if (byId('finding').textContent !== finding) byId('finding').textContent = finding;
  byId('finding').hidden = !!query;
  byId('report').hidden = isEmpty;
  byId('message').hidden = !isEmpty;
  byId('reloadBtn').hidden = true;
  if (isEmpty) byId('messageText').textContent = `Nothing matches “${byId('filterInput').value.trim()}”.`;
}

function toggleFilter(isShown) {
  const input = byId('filterInput');
  input.hidden = !isShown;
  byId('filterBtn').setAttribute('aria-expanded', String(isShown));
  if (isShown) {
    input.focus();
  } else {
    input.value = '';
    query = '';
    render();
    byId('filterBtn').focus();
  }
}

// ============================================================
// ACTIONS
// ============================================================
function exportReport() {
  if (!lastData) { showToast('There is nothing to export yet.'); return; }
  const report = {
    url: lastData.url,
    exportedAt: new Date().toISOString(),
    trackers: lastData.detectedTrackers,
    cmps: lastData.detectedCMPs,
    consentStates: lastData.consentStates,
    consentSource: lastData.consentSource,
    consentConflicts: lastData.consentConflicts,
    tcf: lastData.tcf,
    // Reports get shared, and a session cookie's value is as good as a password.
    cookies: lastData.cookies.map(({ value, ...cookie }) => cookie),
    timeline: lastData.timeline,
    dataLayerEvents: lastData.dataLayerEvents
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `askedfirst-${new URL(lastData.url).hostname}-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  showToast('Report exported, without cookie values.');
}

async function clearSiteData() {
  if (!currentTab || !/^https?:/i.test(currentTab.url || '')) { showToast('There is no website to clear.'); return; }
  const { id, url } = currentTab;
  const isConfirmed = window.confirm(
    `Clear cookies, cache and storage for ${new URL(url).hostname}?\n\n` +
    'Cookies are cleared for the whole domain, including its subdomains, so you may be signed out. The page will reload.'
  );
  if (!isConfirmed) return;
  // The worker can be stopped before it answers, so don't wait forever.
  const response = await Promise.race([
    chrome.runtime.sendMessage({ action: 'clearSiteData', tabId: id }).catch(() => null),
    new Promise((resolve) => setTimeout(resolve, CLEAR_TIMEOUT_MS, null))
  ]);
  showToast(response && response.ok ? 'Site data cleared.' : 'Could not clear the site data. Try again.');
}

// ============================================================
// START
// ============================================================
views.forEach((view) => byId('sections').append(view.element));

byId('refreshBtn').addEventListener('click', loadData);
byId('exportBtn').addEventListener('click', exportReport);
byId('clearDataBtn').addEventListener('click', clearSiteData);
byId('reloadBtn').addEventListener('click', () => { if (currentTab) chrome.tabs.reload(currentTab.id); });
byId('agreeBtn').addEventListener('click', () => chrome.tabs.create({ url: 'welcome.html' }));
byId('filterBtn').addEventListener('click', () => toggleFilter(byId('filterInput').hidden));
byId('filterInput').addEventListener('keydown', (event) => { if (event.key === 'Escape') toggleFilter(false); });
byId('filterInput').addEventListener('input', (event) => {
  query = event.target.value.trim().toLowerCase();
  render();
});

chrome.runtime.onMessage.addListener((message) => {
  if (!message || message.action !== 'dataChanged') return;
  if (!currentTab || message.tabIds.includes(null) || message.tabIds.includes(currentTab.id)) loadData();
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.agreedVersion) loadData(); });
chrome.tabs.onActivated.addListener(loadData);
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab.active && (change.status === 'complete' || change.url)) loadData();
});
setInterval(loadData, REFRESH_MS);
loadData();
