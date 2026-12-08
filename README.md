# EasyGrade

EasyGrade ist eine lokale Web-App für Lehrkräfte, die Klassen, Stundenmitarbeit und Noten übersichtlich an einem Ort verwalten wollen.
Sie läuft ausschließlich auf dem eigenen Rechner (http://127.0.0.1:3210), braucht kein Konto und keinen Server und
ruft nichts aus dem Internet ab. Die Schülerdaten bleiben in einem Datenordner Ihrer Wahl, zum Beispiel in einem für die
Schule zugelassenen OneDrive.

Projekt: <https://github.com/maxthedude/easygrade>

## Was die App kann
- **Klassen und Schüler:** Klassen anlegen, Schülerlisten per CSV oder durch Einfügen aus Excel importieren, archivieren und
  am Schuljahresende die Schüler in die nächste Klasse übernehmen (aus 3AHIT wird 4AHIT).
- **Stundenmitarbeit:** schnell erfassen mit `+`, `~` und `–`, mit Rückgängig.
- **Noten:** Schularbeiten, Tests, mündliche Leistungen, Projekte und Sonstiges mit Noten von 1 bis 5. Optional mit Aufgaben,
  Punkten und Notenschlüssel; die Note wird dann aus den Punkten berechnet. Die Auswertung zeigt Notenspiegel, Durchschnitt,
  Lösungsquote je Aufgabe und ob **mehr als die Hälfte negativ** war.
- **Notenvorschlag und Jahresübersicht:** rechnerischer Vorschlag aus Mitarbeit und Leistungen mit einstellbaren Gewichten;
  Übersicht für Halbjahr und Schulschluss mit beiden Semestern und einer Gesamtnote. Es sind Vorschläge, die Entscheidung
  trifft die Lehrkraft.
- **Frühwarnung:** Frühwarnungen für einen oder mehrere Schüler gleichzeitig anlegen und verfolgen.
- **Rückgabe und Unterschrift:** festhalten, wann eine Arbeit ausgeteilt und unterschrieben zurückgegeben wurde.
- **Export und Sicherung:** CSV-Export, Sicherung und Wiederherstellung, Auskunft nach DSGVO Art. 15 als druckbare Seite.
- **Datenschutz:** Löschen einzelner Schüler, Klassen und Leistungen mit überschriebenem Speicher, Vorschläge zum Löschen nach der
  Aufbewahrungsfrist.

Die vollständigen Anforderungen stehen in [SPEC.md](SPEC.md). Einsatz im Kollegium: [docs/DEPLOYMENT-KONZEPT.md](docs/DEPLOYMENT-KONZEPT.md).

## Installation (Kolleg:innen)
Voraussetzungen: [Node.js 24](https://nodejs.org) und Git.

    git clone https://github.com/maxthedude/easygrade.git
    cd easygrade
    npm install
    npm start

Aktualisieren: `git pull`, dann `npm install` und neu starten (Strg+C, `npm start`).
Der Programmordner enthält **keine Schülerdaten**: Die Daten liegen im Datenordner, den Sie beim ersten Start
unter **Einstellungen → Datenordner** wählen (außerhalb des Programmordners, nie im Git-Projekt).

## Start
    npm start

Den Datenordner wählen Sie in der App unter **Einstellungen → Datenordner** (auch ein für die Schule
zugelassener OneDrive-Ordner; dann nur ein Gerät gleichzeitig). Alternativ fest vorgeben:
`NOTEN_DATA_DIR=~/Notenverwaltung-Daten npm start`.

Ohne Auswahl und ohne `NOTEN_DATA_DIR` wird `./dev-data` verwendet (nur für erfundene Testdaten).

## Entwicklung: automatischer Neustart
    npm run dev

Startet den Server neu, sobald sich eine Datei in `src/` ändert (eingebaut in Node, kein Zusatzpaket).
Es öffnet sich kein Browser: http://127.0.0.1:3210 selbst aufrufen und nach Änderungen neu laden.
Beenden mit **Strg+C** (Strg+Z hält den Server nur an, der Port bleibt dann belegt).

## Technik
Node.js 24, Express 5 und SQLite (better-sqlite3). Das Frontend besteht aus einfachem HTML, CSS und JavaScript ohne Framework
und ohne Build-Schritt. Es gibt keine externen Ressourcen (kein CDN, keine Webfonts, keine Analytics).

## Datenschutz-Hinweis
Echte Schülerdaten liegen nur im Datenordner (`NOTEN_DATA_DIR` oder die Auswahl in der App). **Bitte die Festplattenverschlüsselung
des Betriebssystems aktivieren** (FileVault am Mac, BitLocker unter Windows) – die App verschlüsselt die Datenbank nicht selbst.
Exportierte Dateien (CSV, Sicherung, Auskunft) enthalten personenbezogene Daten und liegen im Download-Ordner.
Das Repository darf nie echte Schülerdaten enthalten; Tests und `dev-data` verwenden nur erfundene Namen.

## Verantwortung der Nutzer:innen und Haftung
EasyGrade speichert Daten ausschließlich lokal in dem Ordner, den Sie festlegen. Wo dieser Ordner liegt und wer darauf
zugreifen kann, bestimmen Sie selbst. Deshalb liegt die Verantwortung für die Daten und die Verzeichnisse bei den Nutzer:innen:

- **Datenordner:** Wählen Sie ihn bewusst und nur an einem Ort, der für Schülerdaten zugelassen ist (zum Beispiel das Schul-OneDrive, kein privates
  Cloud-Konto). Prüfen Sie, wer Zugriff auf den Ordner und auf die Geräte hat, und geben Sie den Ordner nicht für Dritte frei.
- **Geräte und Zugang:** Aktivieren Sie die Festplattenverschlüsselung, nutzen Sie ein eigenes Benutzerkonto mit Passwort und
  sperren Sie den Bildschirm. Die App verschlüsselt die Datenbank nicht selbst.
- **Synchronisierte Ordner:** Öffnen Sie EasyGrade immer nur auf einem Gerät und warten Sie vor dem Wechsel, bis die Synchronisation fertig ist.
  Sonst können Änderungen verloren gehen oder Konfliktkopien entstehen.
- **Exporte und Sicherungen:** CSV-Exporte, Sicherungen und Auskünfte enthalten personenbezogene Daten. Bewahren Sie sie geschützt auf
  und löschen Sie sie, wenn Sie sie nicht mehr brauchen. Das gilt auch für Papierkorb und Versionsverlauf eines Cloud-Ordners.
- **Sicherung:** Legen Sie regelmäßig eine Sicherung an. Ob und wie lange Daten aufbewahrt werden, richtet sich nach den Vorgaben Ihrer Schule.
- **Rechtliche Vorgaben:** Die Einhaltung der Datenschutzvorschriften (DSGVO, Vorgaben der Schule und der Schulbehörde) und die Klärung, ob die
  Nutzung zulässig ist, liegen bei Ihnen.
- **Rechnerische Vorschläge:** Notenvorschläge, Gesamtnoten und Hinweise (zum Beispiel „mehr als die Hälfte negativ“) sind Rechenhilfen.
  Die Beurteilung und die Notengebung liegen bei der Lehrkraft.

Die Software wird ohne Gewähr bereitgestellt. **Die Entwickler:innen und Anbieter dieser App übernehmen keine Haftung** für
Datenverlust, unbefugten Zugriff, falsche Berechnungen oder sonstige Schäden, die aus der Nutzung entstehen,
insbesondere nicht für die Wahl und Absicherung des Datenordners, der Geräte und der Cloud-Ablage.

## Tests
    npm test
