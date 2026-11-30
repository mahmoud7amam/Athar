#!/usr/bin/env python3
"""Static release-readiness checks for Athar; device behavior still needs manual testing."""
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
errors = []

def require(condition, message):
    if not condition:
        errors.append(message)

def read(path):
    return (ROOT / path).read_text(encoding="utf-8")

def parse_json(path):
    try:
        return json.loads(read(path))
    except Exception as exc:
        errors.append(f"{path}: invalid JSON: {exc}")
        return None

class MarkupAudit(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids, self.duplicate_ids = set(), []
        self.local_scripts, self.local_styles = [], []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        element_id = attrs.get("id")
        if element_id:
            if element_id in self.ids:
                self.duplicate_ids.append(element_id)
            self.ids.add(element_id)
        if tag == "script" and attrs.get("src"):
            src = attrs["src"]
            if not re.match(r"^(https?:)?//|^(data:|blob:)", src):
                self.local_scripts.append(src.split("?",1)[0].split("#",1)[0])
        if tag == "link" and attrs.get("href") and attrs.get("rel","").lower() in {"stylesheet","manifest"}:
            href = attrs["href"]
            if not re.match(r"^(https?:)?//|^(data:|blob:)", href):
                self.local_styles.append(href.split("?",1)[0].split("#",1)[0])

def main():
    for path in ["manifest.json","package.json","firebase.json","database.rules.json",".well-known/assetlinks.json"]:
        parse_json(path)
    html = MarkupAudit()
    try:
        html.feed(read("index.html"))
    except Exception as exc:
        errors.append(f"index.html: {exc}")
    require(not html.duplicate_ids, f"Duplicate HTML IDs: {sorted(set(html.duplicate_ids))}")
    for src in html.local_scripts:
        require((ROOT/src).is_file(), f"Missing local script: {src}")
    for href in html.local_styles:
        require((ROOT/href).is_file(), f"Missing local stylesheet/manifest: {href}")

    gradle = read("android/app/build.gradle")
    app_id = re.search(r'applicationId\s+"([^"]+)"', gradle)
    target_sdk = re.search(r'targetSdk\s+(\d+)', gradle)
    version_code = re.search(r'versionCode\s+(\d+)', gradle)
    version_name = re.search(r'versionName\s+"([^"]+)"', gradle)
    require(bool(app_id), "applicationId missing")
    require(bool(target_sdk and int(target_sdk.group(1)) >= 36), "targetSdk must be at least 36")
    require(bool(version_code and int(version_code.group(1)) >= 18), "versionCode must be at least 18")
    require(bool(version_name), "versionName missing")
    require(bool(version_name and version_name.group(1) == "2.5.2"), "versionName must be 2.5.2 for this release")
    for token, message in [
        ("debuggable false","Release must be non-debuggable"),
        ("minifyEnabled true","Release R8 minification must be enabled"),
        ("shrinkResources true","Release resource shrinking must be enabled"),
        ("verifyReleaseSigning","Release signing gate is missing"),
        ("KEYSTORE_PATH","CI signing input is missing"),
        ("keystore.properties","Local signing properties are missing")
    ]:
        require(token in gradle, message)

    android_manifest_path = ROOT/"android/app/src/main/AndroidManifest.xml"
    try:
        manifest = ET.parse(android_manifest_path).getroot()
    except Exception as exc:
        manifest = None
        errors.append(f"AndroidManifest.xml invalid: {exc}")
    for xml_path in (ROOT/"android/app/src/main").rglob("*.xml"):
        try:
            ET.parse(xml_path)
        except Exception as exc:
            errors.append(f"{xml_path.relative_to(ROOT)} invalid XML: {exc}")
    if manifest is not None:
        ns = "{http://schemas.android.com/apk/res/android}"
        app = manifest.find("application")
        require(app is not None, "application node missing")
        if app is not None:
            require(app.get(ns+"name") is None, "Unexpected crash-logging Application class is installed")
        permissions = {x.get(ns+"name") for x in manifest.findall("uses-permission")}
        require("android.permission.SYSTEM_ALERT_WINDOW" not in permissions, "Unused SYSTEM_ALERT_WINDOW permission remains")
        require("android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" not in permissions, "Direct battery exemption permission remains")
        require("android.permission.USE_FULL_SCREEN_INTENT" in permissions, "Full-screen adhan permission missing")
        require("android.permission.SCHEDULE_EXACT_ALARM" in permissions, "User-granted exact alarm permission declaration missing")
    sync = read("android/app/src/main/java/com/atharqurani/app/SyncActivity.java")
    require("ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT" in sync, "User-controlled full-screen permission is missing")
    require("ACTION_REQUEST_SCHEDULE_EXACT_ALARM" in sync, "User-controlled exact alarm permission flow is missing")
    scheduler = read("android/app/src/main/java/com/atharqurani/app/AdhanScheduler.java")
    require("canScheduleExactAlarms()" in scheduler and "scheduleFallback" in scheduler, "Exact alarm permission check or inexact fallback is missing")
    require("ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" not in sync, "Direct battery exemption request remains")

    require(not (ROOT/"android/app/src/main/java/com/atharqurani/app/CrashApp.java").exists(), "CrashApp auto-export logger still exists")
    ignore = read(".gitignore")
    require("android/keystore.properties" in ignore and "*.jks" in ignore and "*.keystore" in ignore, "Signing secrets are not ignored")
    require((ROOT/"android/keystore.properties.example").is_file(), "Local signing template missing")
    require("'./js/features/khatma.js'" in read("firebase-messaging-sw.js"), "Khatma file is missing from offline shell")
    require("js/features/khatma.js" in read("index.html"), "Khatma file is not loaded by the page")
    require('id="p-khatma"' in read("index.html") and 'data-page="p-khatma"' in read("index.html"), "Standalone Khatma page or bottom navigation item is missing")
    require('css/quran-layout.css' in read("index.html") and "'./css/quran-layout.css'" in read("firebase-messaging-sw.js"), "Quran layout CSS is missing from page or offline shell")
    require("status: 'processing'" in read("functions/index.js"), "Firebase notification function does not report processing state")
    require("no_registered_tokens" in read("functions/index.js"), "Firebase notification function must report missing FCM recipients")
    require("FIREBASE_SERVICE_ACCOUNT" in read(".github/workflows/firebase-functions.yml"), "Protected Firebase Functions deployment workflow is missing")
    require("ic_stat_athar" in read("android/app/src/main/java/com/atharqurani/app/AdhanService.java"), "Native adhan notification does not use Athar icon")
    require((ROOT/"android/app/src/main/res/drawable/ic_stat_athar.xml").is_file(), "Athar notification icon resource is missing")

    links = parse_json(".well-known/assetlinks.json")
    if isinstance(links,list) and app_id:
        packages = {x.get("target",{}).get("package_name") for x in links if isinstance(x,dict)}
        require(app_id.group(1) in packages, "Current Android applicationId not found in assetlinks.json")

    for css in (ROOT/"css").glob("*.css"):
        content = css.read_text(encoding="utf-8")
        if content.count("{") != content.count("}"):
            errors.append(f"{css.relative_to(ROOT)} has unbalanced CSS braces")
    if errors:
        print("Release static checks FAILED:")
        for err in errors:
            print(" - "+err)
        return 1
    print("Release static checks passed.")
    print(f"HTML IDs: {len(html.ids)}; local scripts: {len(html.local_scripts)}; styles/manifest: {len(html.local_styles)}")
    print(f"Android {version_name.group(1)} (code {version_code.group(1)}), target SDK {target_sdk.group(1)}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
