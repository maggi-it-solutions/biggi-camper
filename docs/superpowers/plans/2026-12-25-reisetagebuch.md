# Reisetagebuch Implementation Plan

**Spec:** ../specs/2026-12-25-reisetagebuch-design.md
**Architektur:** Rechenlogik in `logic.js` (mit Node testbar), Tagebuch-Oberfläche in `diary.js`, Übersicht/Kilometer/Karte in `app.js`, Kamera und ZIP in Java.

## Randbedingungen
Nur vorhandene Werkzeuge (Java 8, API 23, kein Gradle). Vorhandene Daten in localStorage werden übernommen.

## Review Focus
- Kamera beendet die App im Hintergrund: Entwurf und Foto bleiben erhalten.
- Kein Internet: Schätzung statt Fehler, spätere Nachberechnung.
- Stopp zwischen zwei Stopps nachgetragen: Folgestrecke wird neu berechnet.
- Alte Reifendaten und Tachostände bleiben nach dem Update richtig.
- Fehlerhafte ZIP-Datei beim Wiederherstellen ändert nichts.

## Aufgaben
- [x] 1. `logic.js`: `migrate`, `legs`, `odoAt`, `addReading`, `setKm`, `syncLegs`, `setManual`, `rating`; Tests in `test/test.js`
- [x] 2. Java: Logger entfernen, `takePhoto`, `takePending`, `deletePhoto`, `exportBackup`, `importBackup`; `PhotoProvider`
- [x] 3. `diary.js`, `index.html`, `app.js`: Formular, Liste, Karte, Reifen, Sicherung
- [x] 4. Browser-Test mit nachgebildeter Brücke, APK-Build
