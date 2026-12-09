"""Chrome Web Store API v2: upload zip ke draft, tunggu sampai selesai, lalu (opsional) kirim untuk ditinjau.

Dipakai workflow publish-browser.yml. Kunci service account dibaca dari env CWS_SERVICE_ACCOUNT_JSON (isi file JSON),
tidak pernah dicetak. Pakai: python cws_publish.py <zip> [--publish]
"""
import json
import os
import sys
import time

from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

PUBLISHER_ID = os.environ.get("CWS_PUBLISHER_ID") or "7a1788a2-61e3-4f3d-9711-02123f2d865a"
ITEM_ID = os.environ.get("CWS_ITEM_ID") or "eijdgkkfjafiihaijkcmgjdfdmcgmjkg"
BASE = "https://chromewebstore.googleapis.com"
ITEM = f"publishers/{PUBLISHER_ID}/items/{ITEM_ID}"


def show(label, response):
    try:
        body = response.json()
    except ValueError:
        body = response.text[:1000]
    print(f"{label}: HTTP {response.status_code}\n{json.dumps(body, indent=2) if isinstance(body, dict) else body}")
    if not response.ok:
        print(f"::error::{label} gagal (HTTP {response.status_code})")
        sys.exit(1)
    return body if isinstance(body, dict) else {}


def main():
    zip_path, publish = sys.argv[1], "--publish" in sys.argv[2:]
    info = json.loads(os.environ["CWS_SERVICE_ACCOUNT_JSON"])
    creds = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/chromewebstore"])
    http = AuthorizedSession(creds)

    with open(zip_path, "rb") as f:
        body = show("Upload", http.post(f"{BASE}/upload/v2/{ITEM}:upload", data=f.read(),
                                        headers={"Content-Type": "application/zip"}, timeout=300))
    state = body.get("uploadState")
    for _ in range(60):  # upload besar bisa diproses async
        if state not in ("IN_PROGRESS", "UPLOAD_IN_PROGRESS"):  # dokumentasi memakai kedua nama
            break
        time.sleep(10)
        state = show("Status", http.get(f"{BASE}/v2/{ITEM}:fetchStatus", timeout=60)).get("lastAsyncUploadState")
    if state != "SUCCEEDED":
        print(f"::error::Upload Chrome tidak berhasil (state {state})")
        sys.exit(1)
    if publish:
        show("Publish", http.post(f"{BASE}/v2/{ITEM}:publish", json={}, timeout=60))
        print("Dikirim untuk ditinjau Google; tayang setelah disetujui.")


if __name__ == "__main__":
    main()
