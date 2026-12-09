# Lokashaka for Microsoft Edge

Your Lokashaka characters keep you company while you browse: they react to downloads and page errors, and love headpats.

Install from Microsoft Edge Add-ons. You need a [lokashaka.id](https://lokashaka.id) account and an owned character. Lokashaka is for people aged 18 or older.

## Repository

- `extension/`: the unpacked extension (Manifest V3), the same package as the Chrome Web Store version.
- `.github/workflows/publish-edge.yml`: pushing a tag `v<version>` that matches `extension/manifest.json` uploads the package to Edge Add-ons and submits it for review.

Support: halo@lokashaka.id
