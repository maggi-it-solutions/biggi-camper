# BIGGI Camper

Android-App für das Camper-Tablet: RuuviTag-Temperaturen mit dauerhaftem Verlauf (SQLite, bei geschlossener App alle 15 Minuten), automatische Sicherung, Wasserwaage über einen fest montierten RuuviTag, Bordbatterie über Victron SmartShunt (nur lesend per Bluetooth), Reisetagebuch mit Fotos, Bewertungen und automatisch berechneten Strecken, Reifen-Kilometer und Karte mit Campingplätzen, Entsorgung, Trinkwasser, Tankstellen, Gas und Supermärkten, Termine nach Datum oder Tachostand, Wochenendziele nach Wetter, Restschuld eines zinsfreien Darlehens.

Alle Daten liegen nur auf dem Tablet. Zur Streckenberechnung gehen die Koordinaten der Stopps und von Zuhause an den öffentlichen OSRM-Dienst, für das Wetter der auf etwa 1 km gerundete Standort an [Open-Meteo](https://open-meteo.com/).

## Updates

Jeder Push auf `main` startet die GitHub Action [release.yml](.github/workflows/release.yml). Sie testet, baut, signiert und veröffentlicht `biggi.apk` als Release. Die Version zählt automatisch hoch (1.1, 1.2, …), der `versionCode` ebenso. Grundlage ist das letzte Tag `v1.N`. Release-Tags deshalb nicht löschen.

## Lokal bauen (Ubuntu 24.04)

`biggi.keystore` in diesen Ordner legen, dann:

    KEYSTORE_PASSWORD=... ./build.sh

Ergebnis: `build/biggi.apk`. Tests: `node test/test.js`

## Signatur

Keystore und Passwort liegen nur in den GitHub-Secrets `KEYSTORE_BASE64` und `KEYSTORE_PASSWORD`. GitHub gibt Secrets nicht wieder heraus: Beides zusätzlich sicher aufbewahren, sonst sind keine Updates ohne Neuinstallation mehr möglich.

Karte: [Leaflet](assets/leaflet-LICENSE.txt), Kartendaten © OpenStreetMap-Mitwirkende.
