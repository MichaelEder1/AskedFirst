// AskedFirst - Settings page
// The tracker and consent platform lists come from trackers.js.

let disabledDetectors = [];
let customTrackers = [];

const byId = (id) => document.getElementById(id);

async function save(values) {
  try {
    await chrome.storage.sync.set(values);
    byId('saveError').hidden = true;
    return true;
  } catch (error) {
    // Chrome limits how much an extension may sync.
    byId('saveError').textContent = t('Your change was not saved: {reason}', { reason: error.message });
    byId('saveError').hidden = false;
    return false;
  }
}

function renderChecklist(container, items) {
  container.replaceChildren(...items.map(({ name }) => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = !disabledDetectors.includes(name);
    checkbox.addEventListener('change', async () => {
      const others = disabledDetectors.filter((n) => n !== name);
      const updated = checkbox.checked ? others : [...others, name];
      if (await save({ disabledDetectors: updated })) disabledDetectors = updated;
      else checkbox.checked = !checkbox.checked;
    });
    const label = document.createElement('label');
    label.append(checkbox, name);
    const item = document.createElement('li');
    item.append(label);
    return item;
  }));
}

function renderCustomTrackers() {
  byId('customList').replaceChildren(...customTrackers.map((tracker) => {
    const text = document.createElement('span');
    text.className = 'custom-text';
    const pattern = document.createElement('span');
    pattern.className = 'custom-pattern';
    pattern.textContent = tracker.pattern;
    text.append(tracker.name, pattern);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-button';
    remove.textContent = t('Remove');
    remove.setAttribute('aria-label', t('Remove {name}', { name: tracker.name }));
    remove.addEventListener('click', () => updateCustomTrackers(customTrackers.filter((t) => t !== tracker)));

    const item = document.createElement('li');
    item.append(text, remove);
    return item;
  }));
}

async function updateCustomTrackers(updated) {
  if (!await save({ customTrackers: updated })) return false;
  customTrackers = updated;
  renderCustomTrackers();
  return true;
}

byId('customForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = byId('customName').value.trim();
  const pattern = normalizeCustomPattern(byId('customPattern').value);
  if (!name || !pattern) return;
  const others = customTrackers.filter((t) => t.pattern !== pattern); // same address: replace it
  if (await updateCustomTrackers([...others, { name, pattern }])) {
    event.target.reset();
    byId('customName').focus();
  }
});

(async () => {
  const data = await chrome.storage.sync.get(['disabledDetectors', 'customTrackers']);
  if (Array.isArray(data.disabledDetectors)) disabledDetectors = data.disabledDetectors;
  if (Array.isArray(data.customTrackers)) customTrackers = data.customTrackers;
  renderChecklist(byId('trackerList'), TRACKERS);
  renderChecklist(byId('cmpList'), CMP_PLATFORMS);
  renderCustomTrackers();
})();

// ============================================================
// AGREEMENT
// ============================================================
async function renderAgreement() {
  const { agreedVersion } = await chrome.storage.local.get('agreedVersion');
  const hasAgreed = agreedVersion === AGREEMENT_VERSION;
  byId('agreementText').textContent = hasAgreed
    ? t('You agreed that AskedFirst reads the websites you open, to show you its findings. If you turn it off, it stops reading and forgets its findings. Your settings are kept.')
    : t('AskedFirst is off and reads nothing. It needs your agreement to start.');
  byId('turnOffBtn').hidden = !hasAgreed;
  byId('turnOnBtn').hidden = hasAgreed;
}

byId('turnOffBtn').addEventListener('click', () => chrome.storage.local.remove('agreedVersion'));
byId('turnOnBtn').addEventListener('click', () => chrome.tabs.create({ url: 'welcome.html' }));
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') renderAgreement(); });
renderAgreement();
