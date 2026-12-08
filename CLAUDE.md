# Notenverwaltung

Lokale Web-App für eine Lehrkraft: Klassen, Schülerlisten (CSV-Import), Stundenmitarbeit, Noten, Export.
Die vollständigen Anforderungen stehen in SPEC.md. Bei Widersprüchen gilt SPEC.md.

# Commands
- Install: npm install
- Start: npm start   (öffnet http://127.0.0.1:3210 im Browser)
- Alle Tests: npm test
- Einzelne Testdatei: node --test test/<datei>.test.js

# Stack
- Node.js 24, Express, better-sqlite3
- Frontend: plain HTML/CSS/JS (ES-Module) in public/, kein Framework, kein Build-Schritt
- Tests: node:test, keine weiteren Test-Frameworks

# Datenschutz (Details in SPEC.md, Abschnitt "Datenschutz")
- Echte Schülerdaten liegen NUR in NOTEN_DATA_DIR (außerhalb des Repos). Du arbeitest ausschließlich mit erfundenen Daten aus test/fixtures/ und dev-data/.
- Keine externen Ressourcen im Frontend (kein CDN, keine Webfonts, keine Analytics). Alles wird lokal ausgeliefert.
- Der Server bindet nur an 127.0.0.1.
- Keine Namen oder Noten in Logs oder Fehlermeldungen.

# Conventions
- Neue Abhängigkeiten nur, wenn es ohne wirklich nicht sinnvoll geht. Frag vorher nach.
- UI-Texte auf Deutsch (österreichische Schulbegriffe: Schularbeit, Mitarbeit, Katalognummer).
- Jede neue Funktion bekommt einen Test, bevor sie als fertig gilt.
