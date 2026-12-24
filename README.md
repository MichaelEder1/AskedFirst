# 🔍 AskedFirst

**See exactly what's tracking you — trackers, consent tools, and cookies, live, on any page.**

![Manifest V3](https://img.shields.io/badge/Manifest-V3-3b3d40?style=flat-square)
![Chrome Extension](https://img.shields.io/badge/Chrome-114%2B-3b3d40?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-3b3d40?style=flat-square)
![Status](https://img.shields.io/badge/status-alpha-b83a2b?style=flat-square)

AskedFirst is a Manifest V3 Chrome extension that inspects any webpage and shows you, in a docked side panel that stays open while you browse:

- which **tracking scripts** are loaded (GA4, Google Ads, Meta Pixel, TikTok, Microsoft/Bing UET, Hotjar, and 15+ more) — including tags fired asynchronously from inside a GTM container that never touch the DOM
- which **consent management platform** (CMP) is running (Cookiebot, OneTrust, Usercentrics, Didomi, Klaro, and a dozen others)
- the live **Google Consent Mode v2** state (granted / denied / not set, per category) and **IAB TCF v2** purpose/vendor consent
- every **cookie** on the page — including `httpOnly` ones a page's own JavaScript can never see — and who it belongs to

It's built to handle the cases that trip up most tag inspectors: **SSR pages**, **SPA soft navigation**, and tags that only fire **after** a cookie banner is accepted.

---

## ✨ Features

| | |
|---|---|
| 🔎 **Tracking scripts** | Detects 20+ trackers by script signature *and* live network requests, extracting real tag IDs (`G-XXXX`, `AW-XXXX`, ...) even when a tag fires purely inside a GTM container. Scripts that a cookie banner is still blocking are not counted |
| 🛡️ **CMP detection** | Recognizes 17 major consent platforms |
| ⚙️ **Consent Mode v2** | Live granted/denied/not set per category, with the source of the reading (Google's own resolved state, dataLayer, or the choices made in Cookiebot, Usercentrics, Didomi, Klaro or OneTrust) |
| 📜 **IAB TCF v2** | Decodes purpose consents, vendor consent ratio, and GDPR applicability where a CMP implements it |
| 🍪 **Cookies** | Full cookie jar via `chrome.cookies`, including `httpOnly`/`secure` flags and best-guess service ownership |
| 🧭 **The answer first** | One sentence tells you whether trackers run without consent. Below it, trackers are grouped by the consent category they depend on |
| ⏱️ **Timeline** | When each tracker started and when consent changed, in seconds since the page opened, so tags that start before consent stand out |
| 🔢 **Toolbar badge** | Tracker count at a glance, no need to open the panel |
| 📤 **Export** | One click to download the current findings as a JSON report. Cookie values are left out. Page addresses and dataLayer contents are included and can contain personal data, so check a report before you share it |
| 🧹 **Clear site data** | Clears cache and storage for the current origin and cookies for its whole domain (including subdomains), after a confirmation |
| ⚡ **Live updates** | Side panel stays open and updates as you browse — SPA route changes, async GTM tags, and post-consent tags all refresh automatically |
| 🎛️ **Settings** | Toggle individual trackers/CMPs off, or add your own custom domain patterns |

---

## 🚀 Install (development)

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
4. Read the welcome page that opens and click **I agree, start AskedFirst**. Until then, AskedFirst reads nothing
5. Click the AskedFirst icon in the toolbar to open the side panel

> After editing source files, click **Reload** on the extension card *and* refresh any already-open tabs — existing content script instances aren't replaced automatically.

### Try it

Open a site that uses GTM/GA4 with a consent banner (Cookiebot, OneTrust, Usercentrics, Didomi, Klaro, or plain Google Consent Mode v2), open the side panel, and accept/reject consent — trackers, consent state, and the timeline all update live, including tags that only start firing after you click Accept.

---

## 🧩 How it works

| File | Runs in | Responsibility |
|---|---|---|
| `manifest.json` | — | Declares the permissions, side panel, options page, and background service worker |
| `strings.js` | Extension pages | The German texts of the interface, and the sentences that depend on numbers in both languages. The interface follows Chrome's language: German, otherwise English |
| `_locales/` | — | Name, short description and icon tooltip in English and German, used by Chrome and the Chrome Web Store |
| `welcome.*` | Extension page | Opens after installing. Explains what AskedFirst reads and asks for agreement |
| `trackers.js` | All contexts except `mainworld.js` | The one list of trackers, consent platforms and consent categories |
| `mainworld.js` | Page's own JS world | Reads `window.dataLayer`, `Cookiebot`, `UC_UI`, `Didomi`, `klaro`, `OnetrustActiveGroups`, `google_tag_data.ics` (Google's resolved consent state), `__tcfapi` — globals that are otherwise invisible from a content script — and relays them via `CustomEvent` |
| `content.js` | Isolated world | Scans the DOM for tracker/CMP script signatures, merges in the main-world bridge data, reports per-frame findings to the background worker; a `MutationObserver` and a slow poll pick up later changes |
| `background.js` | Service worker | Source of truth. Registers the two content scripts once the user has agreed, and drops every event before that. Aggregates every frame's findings, watches `chrome.webRequest` for network-only tags and extracts real IDs from request URLs, reads the true cookie jar via `chrome.cookies`, detects SPA navigation via `chrome.webNavigation`, keeps start times and consent history, judges each tracker against them, updates the toolbar badge, and handles `clearSiteData` |
| `sidepanel.*` | Extension page | The UI — requests the aggregated snapshot from background and re-renders on live push updates or tab switches |
| `options.*` | Extension page | Settings — toggle detectors, add custom tracker patterns, synced via `chrome.storage.sync` |
| `theme.css` | Extension pages | Shared colors and base styles, light and dark |

**Why two content scripts per frame?** Content scripts run in an *isolated* JS world — they share the page's DOM but not its JavaScript globals. `window.dataLayer` (and every CMP's own consent API) lives in the page's *main* world and is invisible to a normal content script. `mainworld.js` runs there instead and relays what it reads across the world boundary via DOM `CustomEvent`s.

---

## 🔐 Permissions

| Permission | Why |
|---|---|
| `cookies` | Read the real cookie jar, including `httpOnly` cookies |
| `webRequest` | Detect trackers that fire via network request only (no visible script) |
| `webNavigation` | Detect SPA route changes reliably |
| `scripting` | Start the content scripts only after the user has agreed |
| `storage` | Persist per-tab state across service-worker restarts, and sync your Settings |
| `sidePanel` | Show the docked panel UI |
| `browsingData` | Power the "Clear site data" button, scoped to the current site |
| `<all_urls>` (host) | Inspect any page you visit, and know which page the side panel is showing |

## 🕵️ Privacy

AskedFirst only *reads* what's on the page you're currently looking at. Nothing is sent anywhere — there's no analytics, no remote server, no telemetry. All the data it shows you stays local to your browser. It starts reading only after you agree on the welcome page, and you can turn it off in the settings. See the [privacy policy](PRIVACY.md).

If a change makes AskedFirst read or use more than the welcome page says, update `welcome.html` and `PRIVACY.md`, and raise `AGREEMENT_VERSION` in `trackers.js` so everyone is asked again.

---

## 🤝 Contributing

- Add trackers to `TRACKERS` and consent platforms to `CMP_PLATFORMS` in `trackers.js`. The panel, the background worker and the settings page all read from there. Don't rename existing entries: the names are stored in people's settings.
- If a consent platform is only visible as a page global, add the global to `CMP_GLOBALS` in `mainworld.js` too. To read its consent state, add a reader to `CMP_READERS` in the same file. Reading `window.X` from `content.js` won't work.
- If you add or change a text in the interface, add its German version in `strings.js`.
- The toolbar icons are rendered from `icons/icon.svg`.
- Keep detection fast and defensive (`try`/`catch` everywhere) — never let the content script throw.

## 🔤 Font

The panel uses [Figtree](https://github.com/erikdkennedy/figtree), bundled in `fonts/` under the SIL Open Font License ([OFL.txt](fonts/OFL.txt)), so nothing is loaded from the internet.

## 📄 License

[MIT](LICENSE) © 2026 Michael Eder
