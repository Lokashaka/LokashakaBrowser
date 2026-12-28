"""Bangun ekstensi Firefox dari ekstensi Chrome (extensions/browser).

Jalankan build_browser.py dulu, lalu: py -3.12 extensions/build_firefox.py
Hasil: extensions/firefox (bisa dimuat lewat about:debugging) dan extensions/dist/lokashaka-firefox-<versi>.zip (untuk AMO).
CI di repo LokashakaBrowser memakai salinan berkas ini: python build_firefox.py <folder ekstensi Chrome> <folder hasil>, tanpa zip.

Bedanya dengan versi Chrome:
- background pakai "scripts" (Firefox tidak mendukung service_worker);
- storage.session tidak bisa dibaca content script di Firefox, jadi keadaan sementara disimpan di storage.local;
- gaya shadow root pakai <style> (adoptedStyleSheets tidak bisa dipasang dari content script);
- reaksi ke aplikasi desktop hanya dikirim kalau pengguna mengizinkannya (aturan pengumpulan data Mozilla).
"""
import json
import shutil
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "browser"
OUT = HERE / "firefox"

GECKO = {
    "id": "browser@lokashaka.id",
    "strict_min_version": "140.0",  # versi pertama yang menampilkan izin data di dialog pemasangan
    "data_collection_permissions": {
        # masuk akun: email dan kata sandi dikirim ke lokashaka.id
        "required": ["authenticationInfo", "personallyIdentifyingInfo"],
        # hanya kalau pengguna menyalakan "reaksi ke aplikasi desktop": nama situs yang error dan nama berkas unduhan
        "optional": ["browsingActivity", "websiteActivity"],
    },
}
CONSENT = "{ data_collection: ['browsingActivity', 'websiteActivity'] }"
# Firefox melaporkan error jaringan sebagai angka ("Error code 2152398878"); tampilkan nama seperti di Chrome
ERROR_NAMES = """// Firefox reports network errors as numbers; show a readable name instead
const NET_ERRORS = {
  2152398878: 'ERR_NAME_NOT_RESOLVED',
  2152398861: 'ERR_CONNECTION_REFUSED',
  2152398862: 'ERR_CONNECTION_TIMED_OUT',
  2152398868: 'ERR_CONNECTION_RESET',
  2152398864: 'ERR_INTERNET_DISCONNECTED',
};
const netError = (error) => NET_ERRORS[error.match(/[0-9]+/)?.[0]] || 'ERR_FAILED';

"""

# Firefox mengisi tabId -1 di onCompleted kalau permintaannya belum "dilihat" saat masih berjalan: catat lebih awal
HTTP_ERRORS = """// Firefox reports tabId -1 in onCompleted unless the request was already seen while loading, so remember it early
const MAIN_FRAME = { urls: ['<all_urls>'], types: ['main_frame'] };
const tabOf = new Map();
chrome.webRequest.onHeadersReceived.addListener((d) => { if (d.tabId >= 0) tabOf.set(d.requestId, d.tabId); }, MAIN_FRAME);
chrome.webRequest.onErrorOccurred.addListener((d) => tabOf.delete(d.requestId), MAIN_FRAME);
chrome.webRequest.onCompleted.addListener((d) => {
  const tabId = tabOf.get(d.requestId) ?? d.tabId;
  tabOf.delete(d.requestId);
  if (d.statusCode >= 400 && tabId >= 0) emit({ type: 'http-error', code: d.statusCode, host: new URL(d.url).host }, tabId);
}, MAIN_FRAME);
"""


def patch(text, old, new, count=1):
    found = text.count(old)
    assert found == count, f"{old[:70]!r}: ketemu {found}, harusnya {count}"
    return text.replace(old, new)


def session_to_local(text):
    assert "chrome.storage.session" in text
    return text.replace("chrome.storage.session", "chrome.storage.local")


def build_background(text):
    start = text.index("// The sign-in token stays out of reach of content scripts")
    end = text.index("const getJson")
    text = text[:start] + text[end:]
    text = session_to_local(text)
    text = patch(text, "// Lokashaka (Chrome, Edge, Brave):", "// Lokashaka (Firefox):")
    text = patch(text, "  if (navigator.brave) return 'brave';\n",
                 "  if (navigator.userAgent.includes('Firefox/')) return 'firefox';\n  if (navigator.brave) return 'brave';\n")
    text = patch(text, "const query = chosen ? '?client=chrome' : '';", "const query = chosen ? '?client=firefox' : '';")
    # aplikasi desktop lama tidak mengenal Firefox: tanpa ini karakternya bisa muncul dua kali
    text = patch(text, "info.follow_chrome === true", "info.follow_firefox === true")
    text = patch(text, "  if (!desktopPort) return;\n",
                 f"  if (!desktopPort) return;\n  if (!(await chrome.permissions.contains({CONSENT}).catch(() => false))) return;\n")
    text = patch(text, "/ERR_ABORTED|ERR_BLOCKED/", "/ERR_ABORTED|ERR_BLOCKED|NS_BINDING_ABORTED|NS_ERROR_ABORT|2152398850|2147500036/")
    text = patch(text, "code: d.error.replace('net::', '')", "code: netError(d.error)")
    text = patch(text, "chrome.webNavigation.onErrorOccurred.addListener", ERROR_NAMES + "chrome.webNavigation.onErrorOccurred.addListener")
    text = patch(text, "// client=chrome tells the app", "// client=firefox tells the app")
    start = text.index("chrome.webRequest.onCompleted.addListener")
    end = text.index("chrome.tabs.onCreated.addListener")
    assert "type: 'http-error'" in text[start:end]
    text = text[:start] + HTTP_ERRORS + "\n" + text[end:]
    return text


def build_content(text):
    text = session_to_local(text)
    text = patch(text, "  const sheet = new CSSStyleSheet();\n  sheet.replaceSync(`", "  const style = document.createElement('style');\n  style.textContent = `")
    text = patch(text, "`);\n  root.adoptedStyleSheets = [sheet];\n", "`;\n")
    markup = "  root.innerHTML = '<canvas id=\"box\"></canvas><canvas id=\"pet\"></canvas><div id=\"bubble\" hidden></div>';\n"
    text = patch(text, markup, markup + "  root.prepend(style);\n")
    text = patch(text, "URL chrome-extension:// dikecualikan", "URL ekstensi dikecualikan")
    return text


def build_popup_js(text):
    text = session_to_local(text)
    text = patch(text, "char_auto: 'Automatic (follow desktop app)', showing: 'Showing here',",
                 "char_auto: 'Automatic (follow desktop app)', showing: 'Showing here',\n    to_desktop: 'Send reactions to the desktop app',")
    text = patch(text, "char_auto: 'Otomatis (ikut aplikasi desktop)', showing: 'Tampil di sini',",
                 "char_auto: 'Otomatis (ikut aplikasi desktop)', showing: 'Tampil di sini',\n    to_desktop: 'Kirim reaksi ke aplikasi desktop',")
    text = patch(text, "  $('site').textContent = site || t('this_page');\n",
                 "  $('site').textContent = site || t('this_page');\n"
                 "  const { desktopAlive } = await chrome.storage.local.get('desktopAlive');\n"
                 f"  const allowed = await chrome.permissions.contains({CONSENT}).catch(() => false);\n"
                 "  $('to-desktop-row').hidden = !desktopAlive && !allowed;\n"
                 "  $('to-desktop').checked = allowed;\n")
    # permissions.request hanya boleh dipanggil langsung dari klik pengguna
    text = patch(text, "$('language').addEventListener('change'",
                 "$('to-desktop').addEventListener('change', () => {\n"
                 f"  const change = $('to-desktop').checked ? chrome.permissions.request({CONSENT}) : chrome.permissions.remove({CONSENT});\n"
                 "  change.then(render, render);\n"
                 "});\n"
                 "$('language').addEventListener('change'")
    return text


def build_popup_html(text):
    row = ('  <label class="row" id="to-desktop-row" hidden>\n'
           '    <span data-t="to_desktop"></span>\n'
           '    <input type="checkbox" id="to-desktop" class="switch">\n'
           '  </label>\n')
    marker = '  <label class="row">\n    <span data-t="language"></span>'
    return patch(text, marker, row + marker)


def build_manifest(text):
    manifest = json.loads(text)
    manifest["background"] = {"scripts": ["background.js"]}
    manifest["browser_specific_settings"] = {"gecko": GECKO}
    # CSP bawaan MV3 Firefox memaksa http jadi https, padahal aplikasi desktop ada di http://127.0.0.1
    manifest["content_security_policy"] = {"extension_pages": "script-src 'self'; object-src 'self'"}
    return json.dumps(manifest, indent=2) + "\n"


def convert(src, out):
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(src, out)
    for name, build in (("background.js", build_background), ("content.js", build_content), ("popup.js", build_popup_js),
                        ("popup.html", build_popup_html), ("manifest.json", build_manifest)):
        source = (src / name).read_text(encoding="utf-8")
        (out / name).write_text(build(source), encoding="utf-8", newline="\n")


def main():
    if len(sys.argv) == 3:
        convert(Path(sys.argv[1]), Path(sys.argv[2]))
        return
    convert(SRC, OUT)
    version = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))["version"]
    (HERE / "dist").mkdir(exist_ok=True)
    target = HERE / "dist" / f"lokashaka-firefox-{version}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(OUT.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(OUT).as_posix())
    print(f"{target.name}: {target.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
