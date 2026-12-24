// AskedFirst - Texts of the interface in English and German
//
// The English texts stand where they are used, in the HTML files or inside t().
// German is looked up here by the English text, so if you change an English text,
// change its key here too. Sentences whose grammar depends on numbers are written
// out for each language in WORDING. Loaded by the extension's pages only.

const IS_GERMAN = /^de\b/i.test(chrome.i18n.getUILanguage());

const GERMAN = {
  // States. They are also used as values in the data, always in English.
  'granted': 'erlaubt',
  'denied': 'abgelehnt',
  'not set': 'nicht gesetzt',

  // Side panel: buttons and messages
  'Filter': 'Filtern',
  'Refresh': 'Aktualisieren',
  'Export report as JSON': 'Bericht als JSON exportieren',
  'Clear this site\'s data': 'Daten dieser Website löschen',
  'Filter trackers, cookies and events': 'Tracker, Cookies und Events filtern',
  'Loading…': 'Wird geladen …',
  'Reload page': 'Seite neu laden',
  'Read and decide': 'Lesen und entscheiden',
  'No website': 'Keine Website',
  'AskedFirst is off. It needs your agreement before it reads anything on the websites you visit.': 'AskedFirst ist aus. Es braucht deine Zustimmung, bevor es auf den Websites, die du besuchst, etwas liest.',
  'AskedFirst can only inspect websites. Open a page that starts with http or https.': 'AskedFirst kann nur Websites prüfen. Öffne eine Seite, die mit http oder https beginnt.',
  'AskedFirst could not read this page.': 'AskedFirst konnte diese Seite nicht lesen.',
  'This page was open before AskedFirst started, so it could not be inspected. If this message stays after a reload, Chrome does not allow extensions on this page.': 'Diese Seite war schon offen, bevor AskedFirst gestartet ist, und konnte deshalb nicht geprüft werden. Bleibt diese Meldung nach dem Neuladen, erlaubt Chrome auf dieser Seite keine Erweiterungen.',
  'Nothing matches “{query}”.': 'Nichts gefunden für „{query}“.',
  'There is nothing to export yet.': 'Es gibt noch nichts zu exportieren.',
  'Report exported, without cookie values.': 'Bericht exportiert, ohne Cookie-Werte.',
  'There is no website to clear.': 'Hier gibt es keine Website, deren Daten gelöscht werden können.',
  'Clear cookies, cache and storage for {site}?': 'Cookies, Cache und gespeicherte Daten von {site} löschen?',
  'Cookies are cleared for the whole domain, including its subdomains, so you may be signed out. The page will reload.': 'Cookies werden für die ganze Domain samt Subdomains gelöscht. Du wirst dadurch vielleicht abgemeldet. Die Seite wird neu geladen.',
  'Site data cleared.': 'Websitedaten gelöscht.',
  'Could not clear the site data. Try again.': 'Die Websitedaten konnten nicht gelöscht werden. Versuche es noch einmal.',

  // Side panel: trackers
  'Advertising': 'Werbung',
  'Analytics': 'Analyse',
  'Not tied to consent': 'Ohne Bezug zur Einwilligung',
  'No trackers of this kind found.': 'Keine Tracker dieser Art gefunden.',
  'Started at {time}, before consent was granted': 'Gestartet bei {time}, vor der Einwilligung',
  'Started before consent was granted': 'Vor der Einwilligung gestartet',
  'May be sending pings without cookies, as Google allows': 'Sendet eventuell Pings ohne Cookies, wie von Google vorgesehen',
  'Seen as a network request, not as a script on the page': 'Als Netzwerkanfrage erkannt, nicht als Skript auf der Seite',
  '{platform} says {platformState}, Google Consent Mode says {googleState}.': '{platform} meldet „{platformState}“, Google Consent Mode meldet „{googleState}“.',
  'Consent platform': 'Consent-Tool',

  // Side panel: timeline
  'Timeline': 'Zeitleiste',
  'since the page opened': 'seit dem Öffnen der Seite',
  'First consent signal': 'Erstes Einwilligungssignal',
  'Other categories only': 'Nur andere Kategorien',
  'Consent changed': 'Einwilligung geändert',
  'still {state}': 'weiterhin {state}',
  'No signal for {category}': 'Kein Signal für {category}',
  'advertising': 'Werbung',
  'analytics': 'Analyse',
  'New page in the app': 'Neue Seite in der App',
  'without consent': 'ohne Einwilligung',
  'before consent': 'vor der Einwilligung',
  'possibly without cookies': 'eventuell ohne Cookies',
  'no ID seen': 'keine ID gefunden',

  // Side panel: consent details
  'Consent details': 'Details zur Einwilligung',
  'no consent platform found': 'kein Consent-Tool gefunden',
  'The page has not sent any consent signal.': 'Die Seite hat kein Einwilligungssignal gesendet.',
  'Read from {source}.': 'Quelle: {source}.',
  'Based on the current state of {source}. The page has not sent a Consent Mode signal.': 'Aktueller Stand laut {source}. Die Seite hat kein Consent-Mode-Signal gesendet.',
  'Not set means the page sent no value for that category.': '„Nicht gesetzt“ heißt, dass die Seite für diese Kategorie keinen Wert gesendet hat.',
  'Ad storage': 'Speicherung für Werbung',
  'Lets tags store data for advertising': 'Tags dürfen Daten für Werbung speichern',
  'Analytics storage': 'Speicherung für Analyse',
  'Lets tags store data for analytics': 'Tags dürfen Daten für Analysen speichern',
  'Ad user data': 'Nutzerdaten für Werbung',
  'Lets user data be sent to Google for advertising': 'Nutzerdaten dürfen für Werbung an Google gesendet werden',
  'Ad personalization': 'Personalisierte Werbung',
  'Allows personalized advertising': 'Erlaubt personalisierte Werbung',
  'Functionality storage': 'Speicherung für Funktionen',
  'Lets the site store settings such as language': 'Die Website darf Einstellungen wie die Sprache speichern',
  'Personalization storage': 'Speicherung für Personalisierung',
  'Lets the site store data for recommendations': 'Die Website darf Daten für Empfehlungen speichern',

  // Side panel: TCF
  'Vendor consent (TCF)': 'Anbieter (TCF)',
  '{granted} of {total} vendors': '{granted} von {total} Anbietern',
  'GDPR applies.': 'Die DSGVO gilt.',
  'GDPR does not apply.': 'Die DSGVO gilt nicht.',
  'Consent platform ID {id}.': 'ID des Consent-Tools: {id}.',
  'Purpose {id}': 'Zweck {id}',
  'Store or access information on the device': 'Informationen auf dem Gerät speichern oder abrufen',
  'Select basic ads': 'Einfache Werbung auswählen',
  'Create ad profiles': 'Werbeprofile erstellen',
  'Select personalised ads': 'Personalisierte Werbung auswählen',
  'Create content profiles': 'Profile für Inhalte erstellen',
  'Select personalised content': 'Personalisierte Inhalte auswählen',
  'Measure ad performance': 'Werbeleistung messen',
  'Measure content performance': 'Leistung von Inhalten messen',
  'Audience research': 'Zielgruppen erforschen',
  'Develop and improve services': 'Angebote entwickeln und verbessern',
  'Select content with limited data': 'Inhalte mit begrenzten Daten auswählen',

  // Side panel: cookies
  '{count} first party': '{count} der Website',
  '{count} third party': '{count} von Dritten',
  'none': 'keine',
  'First party': 'Von der Website',
  'Third party': 'Von Drittanbietern',
  'Unknown': 'Unbekannt',
  'Expires when the browser closes': 'Bis zum Schließen des Browsers',
  'Expires now': 'Läuft jetzt ab',
  'Expires in {n} h': 'Läuft in {n} Std. ab',
  'Expires in {n} days': 'Läuft in {n} Tagen ab',
  'Expires in {n} months': 'Läuft in {n} Monaten ab',
  'Page scripts cannot read this cookie': 'Skripte auf der Seite können dieses Cookie nicht lesen',
  'This page has no cookies.': 'Diese Seite hat keine Cookies.',
  'PHP session': 'PHP-Sitzung',
  'Java session': 'Java-Sitzung',
  'ASP.NET session': 'ASP.NET-Sitzung',

  // Side panel: dataLayer
  'dataLayer events': 'dataLayer-Events',
  'The page has not pushed anything to dataLayer.': 'Die Seite hat nichts an den dataLayer gesendet.',
  '(variables)': '(Variablen)',
  'Too large to show': 'Zu groß zum Anzeigen',
  'just now': 'gerade eben',
  '{n} s ago': 'vor {n} s',
  '{n} min ago': 'vor {n} Min.',
  '{n} h ago': 'vor {n} Std.',

  // Settings
  'AskedFirst settings': 'AskedFirst-Einstellungen',
  'Changes are saved right away and apply to all open tabs.': 'Änderungen werden sofort gespeichert und gelten für alle offenen Tabs.',
  'Your own trackers': 'Eigene Tracker',
  'Add an address, or part of one, that AskedFirst should report as a tracker. Useful for analytics that run on your own subdomain.': 'Füge eine Adresse oder einen Teil davon hinzu, die AskedFirst als Tracker melden soll. Das hilft bei Analyse-Tools, die auf deiner eigenen Subdomain laufen.',
  'Name': 'Name',
  'Address contains': 'Adresse enthält',
  'Add tracker': 'Hinzufügen',
  'Remove': 'Entfernen',
  'Remove {name}': '{name} entfernen',
  'Built-in trackers': 'Eingebaute Tracker',
  'Trackers you switch off are left out of the panel and the badge count.': 'Abgeschaltete Tracker erscheinen nicht in der Seitenleiste und zählen nicht zur Zahl am Symbol.',
  'Consent platforms': 'Consent-Tools',
  'Reading websites': 'Websites lesen',
  'Turn AskedFirst off': 'AskedFirst ausschalten',
  'You agreed that AskedFirst reads the websites you open, to show you its findings. If you turn it off, it stops reading and forgets its findings. Your settings are kept.': 'Du hast zugestimmt, dass AskedFirst die Websites liest, die du öffnest, um dir die Ergebnisse zu zeigen. Wenn du es ausschaltest, liest es nichts mehr und vergisst die Ergebnisse. Deine Einstellungen bleiben erhalten.',
  'AskedFirst is off and reads nothing. It needs your agreement to start.': 'AskedFirst ist aus und liest nichts. Zum Starten braucht es deine Zustimmung.',
  'Your change was not saved: {reason}': 'Deine Änderung wurde nicht gespeichert: {reason}',

  // Welcome page
  'Welcome to AskedFirst': 'Willkommen bei AskedFirst',
  'Before AskedFirst starts': 'Bevor AskedFirst startet',
  'AskedFirst shows which trackers, consent tools and cookies are on the websites you visit. To do that, it needs to read data from those websites. It reads nothing until you agree.': 'AskedFirst zeigt, welche Tracker, Consent-Tools und Cookies es auf den Websites gibt, die du besuchst. Dafür muss es Daten dieser Websites lesen. Bevor du zustimmst, liest es nichts.',
  'What it reads on every website you open': 'Was es auf jeder Website liest, die du öffnest',
  'The page\'s address, its scripts and the addresses of its network requests': 'Die Adresse der Seite, ihre Skripte und die Adressen ihrer Netzwerkanfragen',
  'The consent state that the page reports, and its dataLayer events, which can contain personal data': 'Den Stand der Einwilligung, den die Seite meldet, und ihre dataLayer-Events, die personenbezogene Daten enthalten können',
  'The cookies that apply to the page, including login cookies': 'Die Cookies, die für die Seite gelten, auch Login-Cookies',
  'What happens with it': 'Was damit passiert',
  'It is only used to show you the findings in the side panel and on the toolbar icon.': 'Es wird nur verwendet, um dir die Ergebnisse in der Seitenleiste und am Symbol in der Symbolleiste zu zeigen.',
  'It stays in your browser and is removed when you close the tab or the browser. Nothing is sent to the developer or anyone else.': 'Es bleibt in deinem Browser und wird entfernt, wenn du den Tab oder den Browser schließt. Nichts wird an den Entwickler oder an andere gesendet.',
  'Your settings are saved with Chrome sync, so Google copies them to your other devices if you use sync.': 'Deine Einstellungen werden mit der Chrome-Synchronisierung gespeichert. Wenn du sie nutzt, kopiert Google sie auf deine anderen Geräte.',
  'I agree, start AskedFirst': 'Ich stimme zu, AskedFirst starten',
  'Not now': 'Nicht jetzt',
  'You can turn AskedFirst off again in its settings.': 'Du kannst AskedFirst in den Einstellungen wieder ausschalten.',
  'Privacy policy': 'Datenschutzerklärung (Englisch)',
  'AskedFirst is on': 'AskedFirst ist an',
  'Reload the tabs you want to inspect, then click the AskedFirst icon in the toolbar to open the side panel. If you don\'t see the icon, open the extensions menu (the puzzle piece) and pin AskedFirst.': 'Lade die Tabs neu, die du prüfen willst, und klicke dann in der Symbolleiste auf das AskedFirst-Symbol, um die Seitenleiste zu öffnen. Wenn du das Symbol nicht siehst, öffne das Menü „Erweiterungen“ (das Puzzleteil) und pinne AskedFirst an.',
  'AskedFirst stays off': 'AskedFirst bleibt aus',
  'It reads nothing. If you change your mind, click the AskedFirst icon in the toolbar.': 'Es liest nichts. Wenn du es dir anders überlegst, klicke in der Symbolleiste auf das AskedFirst-Symbol.',
  'Your choice was not saved: {reason}': 'Deine Auswahl wurde nicht gespeichert: {reason}'
};

// Returns the text in the user's language, with {placeholders} filled in.
function t(text, values = {}) {
  const translated = IS_GERMAN && Object.hasOwn(GERMAN, text) ? GERMAN[text] : text;
  return translated.replace(/\{(\w+)\}/g, (placeholder, key) => (Object.hasOwn(values, key) ? values[key] : placeholder));
}

const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const pick = (words, n) => words[n] || String(n);
const EN_NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const DE_NUMBERS = ['kein', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn'];

// `finding` holds the sentence at the top of the panel: n is the number of
// trackers it is about, total the number of all trackers on the page.
const WORDING = IS_GERMAN ? {
  and: ' und ',
  decimal: (number) => number.toFixed(1).replace('.', ','),
  signals: (labels, state) => `${capitalize(labels)}: ${state}.`,
  labelInSentence: (label) => label.replace('Personalisierte', 'personalisierte'),
  share: (n, total) => (n === total ? (n === 1 ? 'Der einzige Tracker' : `Alle ${pick(DE_NUMBERS, n)} Tracker`)
    : `${n === 1 ? 'Einer' : capitalize(pick(DE_NUMBERS, n))} von ${pick(DE_NUMBERS, total)} Trackern`),
  finding: {
    empty: () => 'Keine Tracker auf dieser Seite gefunden.',
    denied: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'läuft' : 'laufen'} ohne die nötige Einwilligung.`,
    early: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'ist' : 'sind'} vor der Einwilligung gestartet.`,
    cookieless: () => 'Google-Tags laufen trotz abgelehnter Einwilligung, eventuell ohne Cookies.',
    cookielessConflict: () => 'Google-Tags laufen, obwohl Google Consent Mode „abgelehnt“ meldet, eventuell ohne Cookies.',
    noSignal: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'läuft' : 'laufen'}, und die Seite sendet kein Einwilligungssignal.`,
    unknown: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'hat' : 'haben'} kein Einwilligungssignal.`,
    allowed: () => 'Kein Tracker läuft ohne Einwilligung.',
    neutral: (n) => (n === 1 ? 'Auf dieser Seite läuft ein Tracker.' : `Auf dieser Seite laufen ${pick(DE_NUMBERS, n)} Tracker.`)
  }
} : {
  and: ' and ',
  decimal: (number) => number.toFixed(1),
  signals: (labels, state, count) => `${capitalize(labels)} ${count === 1 ? 'is' : 'are'} ${state}.`,
  labelInSentence: (label) => label.toLowerCase(),
  share: (n, total) => (n === total ? (n === 1 ? 'The only tracker' : `All ${pick(EN_NUMBERS, n)} trackers`)
    : `${capitalize(pick(EN_NUMBERS, n))} of ${pick(EN_NUMBERS, total)} trackers`),
  finding: {
    empty: () => 'No trackers found on this page.',
    denied: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'runs without the consent it needs' : 'run without the consent they need'}.`,
    early: (n, total) => `${WORDING.share(n, total)} started before consent was granted.`,
    cookieless: () => 'Google tags run while consent is denied, possibly without cookies.',
    cookielessConflict: () => 'Google tags run while Google Consent Mode says denied, possibly without cookies.',
    noSignal: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'runs' : 'run'}, and the page sends no consent signal.`,
    unknown: (n, total) => `${WORDING.share(n, total)} ${n === 1 ? 'has' : 'have'} no consent signal.`,
    allowed: () => 'No tracker runs without consent.',
    neutral: (n) => `${capitalize(pick(EN_NUMBERS, n))} ${n === 1 ? 'tracker runs' : 'trackers run'} on this page.`
  }
};

// Translates the texts in the HTML file. Runs once, before the page shows any
// data, so nothing that comes from a website is ever looked up.
function translatePage() {
  document.documentElement.lang = 'de';
  const nodes = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const text = nodes.currentNode.data.trim();
    if (text && nodes.currentNode.parentNode.nodeName !== 'SCRIPT') nodes.currentNode.data = nodes.currentNode.data.replace(text, () => t(text));
  }
  ['title', 'aria-label', 'placeholder'].forEach((name) => {
    document.querySelectorAll(`[${name}]`).forEach((element) => element.setAttribute(name, t(element.getAttribute(name))));
  });
}
if (IS_GERMAN) translatePage();
