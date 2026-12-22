# IronLog for iPhone

A small native shell around the same web app. The web files are bundled, so it
starts offline, and newer ones are fetched from the website in the background
(checked against `app-files.json`) and used from the next launch. Changing the
workout logic therefore needs no new .ipa; changing anything in `ios/` does.

What the shell adds: rest alerts with the phone locked, real vibration, a
screen that stays on during a workout, and a copy of the page's storage.
Messages between page and shell: `ui/native.js` ↔ `WebViewController.swift`.

**Build:** the "iPhone app" GitHub workflow makes an unsigned `IronLog.ipa` and
puts it on the Releases page. Sign it with your own certificate to install.
Install newer builds over the old app (same signing) to keep its data.

**Locally on a Mac:** `node scripts/build-manifest.mjs --copy ios/Web && cd ios && xcodegen`.

**Every web deploy:** bump `CACHE_NAME` in `sw.js`, then `npm run manifest`.
A revert must also get a higher version number, or the phone keeps its copy.
