# Lokashaka browser extension

Your Lokashaka characters keep you company while you browse: they react to downloads and page errors, and love headpats.

Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/eijdgkkfjafiihaijkcmgjdfdmcgmjkg) (also works in Brave), Microsoft Edge Add-ons or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/lokashaka/). You need a [lokashaka.id](https://lokashaka.id) account and an owned character. Lokashaka is for people aged 18 or older.

## Repository

- `extension/`: the unpacked extension (Manifest V3). The same package goes to Chrome and Edge; `.github/scripts/build_firefox.py` turns it into the Firefox package.
- `.github/workflows/publish-browser.yml`: pushing a tag `v<version>` that matches `extension/manifest.json` uploads the package to the Chrome Web Store, Edge Add-ons and Firefox Add-ons and submits it for review.

Support: halo@lokashaka.id
