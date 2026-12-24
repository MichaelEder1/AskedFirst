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
    showMessage(t('AskedFirst is off. It needs your agreement before it reads anything on the websites you visit.'), 'agreeBtn');
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  if (!currentTab || currentTab.id !== tab.id) lastData = null;
  currentTab = { id: tab.id, url: tab.url };
  showSite(tab.url);

  if (!/^https?:/i.test(tab.url || '')) {
    showMessage(t('AskedFirst can only inspect websites. Open a page that starts with http or https.'));
    return;
  }

  const data = await chrome.runtime.sendMessage({ action: 'getTabData', tabId: tab.id }).catch(() => null);
  if (!currentTab || currentTab.id !== tab.id) return; // the user moved on while we waited
  if (!data) {
    showMessage(t('AskedFirst could not read this page.'), 'reloadBtn');
  } else if (data.needsReload && data.isLoading) {
    showMessage(t('Loading…'));
  } else if (data.needsReload) {
    showMessage(t('This page was open before AskedFirst started, so it could not be inspected. If this message stays after a reload, Chrome does not allow extensions on this page.'), 'reloadBtn');
  } else {
    lastData = data;
    render();
  }
}

function showSite(rawUrl) {
  let site = '';
  try {
    const url = new URL(rawUrl);
    if (/^https?:$/.test(url.protocol)) site = url.host.replace(/^www\./, '') + (url.pathname === '/' ? '' : url.pathname);
  } catch (e) { /* a browser page whose address we can't see */ }
  byId('site').textContent = site || t('No website');
  byId('site').title = site ? rawUrl : '';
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
function joinWords(words) {
  return words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + WORDING.and + words[words.length - 1];
}

// The one sentence at the top: the most serious thing that is true.
function describeFinding({ detectedTrackers: trackers, consentSource, consentConflicts }) {
  const total = trackers.length;
  const count = (status) => trackers.filter((tracker) => tracker.status === status).length;
  const say = WORDING.finding;
  if (!total) return say.empty();
  if (count('denied')) return say.denied(count('denied'), total);
  if (count('early')) return say.early(count('early'), total);
  if (count('cookieless')) return consentConflicts.length ? say.cookielessConflict() : say.cookieless();
  if (count('unknown')) return consentSource ? say.unknown(count('unknown'), total) : say.noSignal(total, total);
  return count('allowed') ? say.allowed() : say.neutral(total);
}

function formatSeconds(seconds) {
  if (seconds < 60) return WORDING.decimal(seconds) + ' s';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min';
  return Math.floor(seconds / 3600) + ' h';
}

function formatAgo(ts) {
  const seconds = Math.max(0, (Date.now() - ts) / 1000);
  if (seconds < 10) return t('just now');
  if (seconds < 60) return t('{n} s ago', { n: Math.floor(seconds) });
  if (seconds < 3600) return t('{n} min ago', { n: Math.floor(seconds / 60) });
  if (seconds < 86400) return t('{n} h ago', { n: Math.floor(seconds / 3600) });
  return new Date(ts).toLocaleDateString();
}

function formatExpiry(expires) {
  if (!expires) return t('Expires when the browser closes');
  const days = (new Date(expires) - Date.now()) / 86400000;
  if (days <= 0) return t('Expires now');
  if (days < 1) return t('Expires in {n} h', { n: Math.ceil(days * 24) });
  if (days < 90) return t('Expires in {n} days', { n: Math.ceil(days) });
  return t('Expires in {n} months', { n: Math.round(days / 30.4) });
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
  <li class="row state" title="${escapeHtml(title || '')}"><span>${escapeHtml(label)}</span><span class="${state === 'not set' ? 'soft' : escapeHtml(state)}">${escapeHtml(capitalize(t(state)))}</span></li>`;

const TCF_PURPOSES = {
  1: 'Store or access information on the device', 2: 'Select basic ads', 3: 'Create ad profiles',
  4: 'Select personalised ads', 5: 'Create content profiles', 6: 'Select personalised content',
  7: 'Measure ad performance', 8: 'Measure content performance', 9: 'Audience research',
  10: 'Develop and improve services', 11: 'Select content with limited data'
};

function trackerRow(tracker) {
  const start = tracker.startedAfter === null ? t('Started before consent was granted')
    : t('Started at {time}, before consent was granted', { time: formatSeconds(tracker.startedAfter) });
  const remark = {
    early: `<span class="detail denied">${start}</span>`,
    cookieless: `<span class="detail">${t('May be sending pings without cookies, as Google allows')}</span>`
  }[tracker.status] || '';
  const title = tracker.sources.includes('script') ? '' : t('Seen as a network request, not as a script on the page');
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
      const labels = data.consentStates.filter((c) => /^ad_(user|pers)/.test(c.key) && stateOf(c.key) === other).map((c) => WORDING.labelInSentence(t(c.label)));
      return labels.length ? WORDING.signals(joinWords(labels), t(other), labels.length) : '';
    }).filter(Boolean);
    const conflict = data.consentConflicts.find((c) => c.key === key);
    if (conflict) {
      extras.unshift(t('{platform} says {platformState}, Google Consent Mode says {googleState}.', {
        platform: t(conflict.platform), platformState: t(conflict.platformState), googleState: t(conflict.googleState)
      }));
    }
    return `
      <section class="group">
        <div class="group-head ${state === 'granted' || state === 'denied' ? state : 'soft'}"><h2>${title}</h2><span>${key ? capitalize(t(state)) : ''}</span></div>
        ${listOf(shown.map(trackerRow)) || detail(t('No trackers of this kind found.'))}
        ${extras.length && !query ? detail(extras.join(' ')) : ''}
      </section>`;
  };
  return group(t('Advertising'), 'ad_storage') + group(t('Analytics'), 'analytics_storage') + group(t('Not tied to consent'), null);
}

// Consent moments are described by the two categories that trackers depend on.
const MAIN_CATEGORIES = [['ad_storage', t('advertising')], ['analytics_storage', t('analytics')]];

function describeConsentMoment(states, previous) {
  const inState = (state, categories) => categories.filter(([key]) => states[key] === state).map(([, label]) => label);
  const phrase = (categories, wording) => ['granted', 'denied'].map((state) => {
    const labels = inState(state, categories);
    return labels.length ? `${joinWords(labels)} ${t(wording, { state: t(state) })}` : '';
  }).filter(Boolean);

  if (!previous) return { title: t('First consent signal'), text: capitalize(phrase(MAIN_CATEGORIES, '{state}').join(', ') || t('Other categories only')) };
  const changed = MAIN_CATEGORIES.filter(([key]) => states[key] !== previous[key]);
  const unchanged = MAIN_CATEGORIES.filter(([key]) => states[key] === previous[key]);
  const title = phrase(changed, '{state}').join(', ');
  if (title) return { title: capitalize(title), text: unchanged.length ? capitalize(phrase(unchanged, 'still {state}').join(', ') || t('No signal for {category}', { category: unchanged[0][1] })) : '' };
  const others = CONSENT_CATEGORIES.filter((c) => states[c.key] !== previous[c.key]);
  return { title: t('Consent changed'), text: joinWords(others.map((c) => `${t(c.label)} ${t(states[c.key] || 'not set')}`)) };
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
      title = t('New page in the app');
      text = entry.path;
    } else {
      const isProblem = entry.status === 'denied' || entry.status === 'early';
      const remark = { denied: t('without consent'), early: t('before consent'), cookieless: t('possibly without cookies') }[entry.status];
      title = escapeHtml(entry.name);
      text = entry.ids.length ? [entry.ids.join(', '), remark].filter(Boolean).join(', ') : capitalize(remark || t('no ID seen'));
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
    title: t('Timeline'),
    startOpen: true,
    summarize: () => t('since the page opened'),
    render: renderTimeline
  },
  {
    id: 'consent',
    title: t('Consent details'),
    summarize: (data) => joinWords(data.detectedCMPs.map((c) => c.name)) || t('no consent platform found'),
    render: (data) => {
      const platforms = data.detectedCMPs.filter((c) => c.id && matches(c.name, c.id));
      const states = data.consentStates.filter((c) => matches(t(c.label), t(c.state)));
      const source = !data.consentSource ? t('The page has not sent any consent signal.')
        : /^Google/.test(data.consentSource) ? t('Read from {source}.', { source: data.consentSource })
          : t('Based on the current state of {source}. The page has not sent a Consent Mode signal.', { source: t(data.consentSource) });
      const hasGaps = data.consentSource && states.some((c) => c.state === 'not set');
      return (query ? '' : detail(source)) +
        listOf(states.map((c) => stateRow(t(c.label), c.state, t(c.description)))) +
        (hasGaps && !query ? detail(t('Not set means the page sent no value for that category.')) : '') +
        listOf(platforms.map((c) => `<li class="row"><span>${escapeHtml(c.name)} ID</span><span class="soft">${escapeHtml(c.id)}</span></li>`));
    }
  },
  {
    id: 'tcf',
    title: t('Vendor consent (TCF)'),
    summarize: ({ tcf }) => (tcf ? t('{granted} of {total} vendors', { granted: tcf.vendorGranted, total: tcf.vendorTotal }) : ''),
    render: ({ tcf }) => {
      if (!tcf) return '';
      const purposes = Object.keys(tcf.purposeConsents)
        .map((id) => [TCF_PURPOSES[id] ? t(TCF_PURPOSES[id]) : t('Purpose {id}', { id }), tcf.purposeConsents[id] ? 'granted' : 'denied'])
        .filter(([label, state]) => matches(label, t(state)));
      const summary = (tcf.gdprApplies ? t('GDPR applies.') : t('GDPR does not apply.')) +
        (tcf.cmpId ? ' ' + t('Consent platform ID {id}.', { id: tcf.cmpId }) : '');
      return (query ? '' : detail(summary)) + listOf(purposes.map(([label, state]) => stateRow(label, state)));
    }
  },
  {
    id: 'cookies',
    title: 'Cookies',
    summarize: ({ cookies }) => {
      const first = cookies.filter((c) => c.firstParty).length;
      const parts = [first && t('{count} first party', { count: first }), cookies.length - first && t('{count} third party', { count: cookies.length - first })];
      return parts.filter(Boolean).join(', ') || t('none');
    },
    render: (data) => {
      const group = (title, isFirstParty) => {
        const items = data.cookies.filter((c) => c.firstParty === isFirstParty && matches(c.name, c.service && t(c.service), c.domain));
        return items.length ? `<h3>${title}</h3>` + listOf(items.map((c) => `
          <li class="row">
            <span title="${escapeHtml(c.value)}">${escapeHtml(c.name)}</span>
            <span class="soft">${escapeHtml(t(c.service || 'Unknown'))}</span>
            <span class="detail facts">
              <span>${escapeHtml(c.domain)}</span>
              <span>${escapeHtml(formatExpiry(c.expires))}</span>
              <span>SameSite ${escapeHtml(t(c.sameSite))}</span>
              ${c.httpOnly ? `<span title="${t('Page scripts cannot read this cookie')}">HttpOnly</span>` : ''}
              ${c.secure ? '<span>Secure</span>' : ''}
            </span>
          </li>`)) : '';
      };
      return group(t('First party'), true) + group(t('Third party'), false) || (query ? '' : detail(t('This page has no cookies.')));
    }
  },
  {
    id: 'dataLayer',
    title: t('dataLayer events'),
    summarize: (data) => data.dataLayerEvents.length || t('none'),
    render: (data) => listOf(data.dataLayerEvents.filter((e) => matches(e.name, JSON.stringify(e.params))).map((e) => {
      const params = Object.entries(e.params || {}).map(([key, value]) =>
        `<div><dt>${escapeHtml(key)}:</dt> <dd>${escapeHtml(formatParam(value))}</dd></div>`).join('');
      return `
        <li class="push">
          <div class="row"><span>${escapeHtml(e.name === '(variables)' ? t(e.name) : e.name)}</span><time class="soft" data-ts="${Number(e.ts)}"></time></div>
          ${params ? `<dl>${params}</dl>` : ''}${e.isTooLarge ? detail(t('Too large to show')) : ''}
        </li>`;
    })) || (query ? '' : detail(t('The page has not pushed anything to dataLayer.')))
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
  if (isEmpty) byId('messageText').textContent = t('Nothing matches “{query}”.', { query: byId('filterInput').value.trim() });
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
  if (!lastData) { showToast(t('There is nothing to export yet.')); return; }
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
  showToast(t('Report exported, without cookie values.'));
}

async function clearSiteData() {
  if (!currentTab || !/^https?:/i.test(currentTab.url || '')) { showToast(t('There is no website to clear.')); return; }
  const { id, url } = currentTab;
  const isConfirmed = window.confirm(
    t('Clear cookies, cache and storage for {site}?', { site: new URL(url).hostname }) + '\n\n' +
    t('Cookies are cleared for the whole domain, including its subdomains, so you may be signed out. The page will reload.')
  );
  if (!isConfirmed) return;
  // The worker can be stopped before it answers, so don't wait forever.
  const response = await Promise.race([
    chrome.runtime.sendMessage({ action: 'clearSiteData', tabId: id }).catch(() => null),
    new Promise((resolve) => setTimeout(resolve, CLEAR_TIMEOUT_MS, null))
  ]);
  showToast(response && response.ok ? t('Site data cleared.') : t('Could not clear the site data. Try again.'));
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
