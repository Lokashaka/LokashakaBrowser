# Lokashaka browser extension

Your Lokashaka characters keep you company while you browse: they react to downloads and page errors, and love headpats.

Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/eijdgkkfjafiihaijkcmgjdfdmcgmjkg) (also works in Brave) or Microsoft Edge Add-ons. You need a [lokashaka.id](https://lokashaka.id) account and an owned character. Lokashaka is for people aged 18 or older.

## Repository

- `extension/`: the unpacked extension (Manifest V3). The same package goes to Chrome and Edge.
- `.github/workflows/publish-browser.yml`: pushing a tag `v<version>` that matches `extension/manifest.json` uploads the package to the Chrome Web Store and Edge Add-ons and submits it for review.

Support: halo@lokashaka.id
