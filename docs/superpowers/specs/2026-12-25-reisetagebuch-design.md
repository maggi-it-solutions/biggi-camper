# Reisetagebuch

**Warum:** Reisetagebuch und Reifen-Kilometer ohne zusätzlichen GPS-Logger. Freigegeben im Gespräch am 25.12.2026.

## Verhalten
- Reisen bestehen aus Stopps: Foto (in der App aufgenommen), Datum/Uhrzeit, Standort, Ort, Preis pro Nacht, Notizen. Vergessene Stopps lassen sich über die Karte nachtragen.
- Bewertung: Preis, Sanitär, Lage je 1 bis 5 Sterne, alles freiwillig. Gesamtnote = Durchschnitt der vergebenen Sterne. Liste nach Note sortierbar, Stopps mit Note auf der Karte.
- Zuhause wird in der App festgelegt und steht nie im Repo. Jede Reise beginnt dort.
- Strecke: Straßenroute (OSRM). Ohne Internet Luftlinie × 1,3 als Schätzung, später Nachberechnung. Jede Strecke ist änderbar.
- Rückfahrt-Häkchen am letzten Stopp: Heimweg zählt, Reise abgeschlossen, umkehrbar.
- Reifen: Montagedatum und Tachostand je Satz. Ein eingetragener Tachostand gilt, danach wird ab dort weitergezählt.
- GPS-Logger entfällt. RuuviTags, Karte und bisherige Kilometer bleiben.
- Sicherung: Export aller Daten und Fotos als ZIP, dazu Wiederherstellen (sonst wäre der Export keine Sicherung).
- Die App läuft immer im Vollbild. In der Kopfzeile stehen Wochentag, Datum und Akkustand des Tablets.
- Keine Menüleiste: Die Kacheln der Startseite führen in Tagebuch, Kilometer und Karte, ein Tipp auf den BIGGI-Schriftzug zurück.

## Nicht enthalten
Abgleich mit dem Handy, mehrere Fotos je Stopp, Aufzeichnung der tatsächlich gefahrenen Strecke.

## Ansätze
1. **Gewählt:** vorhandene WebView-App erweitern, Kamera und Dateien über die Java-Brücke. Kein neues Werkzeug, Update über den bestehenden Weg.
2. Native Neuentwicklung: mehr Aufwand ohne Nutzen.
3. Web-App mit Server: Abgleich möglich, braucht aber Server und Login.
