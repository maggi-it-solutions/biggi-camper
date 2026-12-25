#!/bin/sh
# Ubuntu: apt install aapt android-sdk-platform-23 apksigner zipalign dalvik-exchange openjdk-21-jdk-headless
# Aufruf: KEYSTORE_PASSWORD=... [VERSION_CODE=n VERSION_NAME=x.y] ./build.sh
# Ohne VERSION_CODE/VERSION_NAME gelten die Werte aus AndroidManifest.xml.
set -e
cd "$(dirname "$0")"
# Nie automatisch einen neuen Schluessel erzeugen: sonst geht kein Update ohne Neuinstallation
[ -f biggi.keystore ] || { echo "biggi.keystore fehlt" >&2; exit 1; }
: "${KEYSTORE_PASSWORD:?KEYSTORE_PASSWORD ist nicht gesetzt}"
export KEYSTORE_PASSWORD
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf build; mkdir -p build/classes
javac -encoding UTF-8 --release 8 -cp $JAR -d build/classes src/de/biggi/camper/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes
set -- ${VERSION_CODE:+--version-code "$VERSION_CODE"} ${VERSION_NAME:+--version-name "$VERSION_NAME"}
aapt package -f --replace-version "$@" -M AndroidManifest.xml -S res -A assets -I $JAR -F build/unsigned.apk
(cd build && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/unsigned.apk build/aligned.apk
apksigner sign --ks biggi.keystore --ks-pass env:KEYSTORE_PASSWORD --out build/biggi.apk build/aligned.apk
