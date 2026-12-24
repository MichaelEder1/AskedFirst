// AskedFirst - Welcome page
// Explains what AskedFirst reads and asks for agreement. background.js only starts
// inspecting pages once the agreement is stored.

const byId = (id) => document.getElementById(id);

function show(id, moveFocus) {
  ['ask', 'agreed', 'declined'].forEach((name) => { byId(name).hidden = name !== id; });
  if (moveFocus) byId(id).focus();
}

byId('agreeBtn').addEventListener('click', async () => {
  try {
    await chrome.storage.local.set({ agreedVersion: AGREEMENT_VERSION });
    show('agreed', true);
  } catch (error) {
    byId('saveError').textContent = t('Your choice was not saved: {reason}', { reason: error.message });
    byId('saveError').hidden = false;
  }
});
byId('declineBtn').addEventListener('click', () => show('declined', true));

chrome.storage.local.get('agreedVersion').then(({ agreedVersion }) => {
  show(agreedVersion === AGREEMENT_VERSION ? 'agreed' : 'ask');
});
