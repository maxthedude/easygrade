# EasyGrade (Notenverwaltung) – Spezifikation (Entwurf)

## Ziel
Eine lokale App, mit der eine Lehrkraft auf ihrem eigenen Rechner Noten und Stundenmitarbeit erfasst.
Ohne eigene Internetverbindung, ohne Konto, ohne Server. (Der Datenordner darf in einem für die Schule zugelassenen OneDrive liegen, siehe „Datenordner“.) Start in unter 2 Sekunden mit `npm start`.

## Nutzer
Genau eine Person (die Lehrkraft), auf Wunsch abwechselnd auf mehreren eigenen Geräten. Keine Mehrbenutzerverwaltung, kein gleichzeitiges Arbeiten.

## Funktionen

### Klassen
- Klassen anlegen, umbenennen, archivieren, löschen.
- Schneller Wechsel: Klassenauswahl immer sichtbar oben; Tastenkürzel Alt+1 bis Alt+9 für die ersten neun Klassen.
- Die zuletzt geöffnete Klasse ist beim Start wieder ausgewählt.
- **Ins nächste Schuljahr übernehmen** (Menü „Klasse verwalten“): legt eine neue Klasse an (Namensvorschlag: führende Jahrgangszahl + 1, z. B. 3AHIT → 4AHIT, änderbar) mit den ausgewählten Schülern (Standard: alle; Wiederholer und Abgänger abwählbar). Übernommen werden nur Nachname, Vorname und Katalognummer als neue Datensätze; Noten, Mitarbeit, Punkte, Frühwarnungen und Unterschriften bleiben in der alten Klasse (Datenminimierung). Die alte Klasse wird auf Wunsch (Standard) archiviert und nach der Aufbewahrungsfrist zum Löschen vorgeschlagen. Ganz oder gar nicht; danach öffnet sich die Schülerliste der neuen Klasse (Nachzügler per Import ergänzen).

### Schülerliste per CSV-Import
- Datei auswählen oder per Drag & Drop in die Klasse ziehen.
- Format: Trennzeichen `;` oder `,` automatisch erkennen, UTF-8 (mit oder ohne BOM), Kopfzeile erforderlich.
- Pflichtspalten: Nachname (Synonym: Langname, WebUntis), Vorname. Optional: Katalognummer. Unbekannte Spalten werden ignoriert und NICHT gespeichert (Datenminimierung).
- Vor dem Import eine Vorschau: erkannte Schüler, fehlerhafte Zeilen mit Zeilennummer, mögliche Duplikate.
- Erneuter Import in eine bestehende Klasse ergänzt neue Schüler und lässt vorhandene Einträge unverändert.
- Beispieldatei: test/fixtures/schueler-beispiel.csv

### Stundenmitarbeit
- Ansicht „Mitarbeit“ (Tab, Adresse #heute): Schülerliste der aktuellen Klasse, pro Schüler Buttons `+` / `~` / `–`, ein Klick genügt.
- Datum wird automatisch gesetzt, kann aber geändert werden (Nachtragen).
- Optionale Kurznotiz pro Eintrag.
- Optionale „Notiz für alle“ der Stunde (z. B. „Kontrolle Bsp. 3.12“): wird in jeden Eintrag übernommen, der danach in dieser Stunde erfasst wird; eine eigene Notiz wird angehängt („Kontrolle Bsp. 3.12 – unvollständig“). Bleibt stehen, solange Klasse und Datum gleich bleiben.
- Letzte Aktion rückgängig machen (Strg+Z bzw. Button).
- Pro Schüler „abwesend“ für den gewählten Tag ankreuzen (wieder entfernbar). Gespeichert wird nur das Datum, kein Grund. Abwesende Schüler sind ausgegraut; an diesem Tag ist für sie keine Mitarbeit möglich. Abwesenheiten zählen nicht im Notenvorschlag. Die Übersicht nach Stunden zeigt sie („abw.“) und zählt sie je Tag und je Schüler, der Schülerdialog listet sie. Nicht im Klassen-CSV-Export; enthalten in Sicherung und Auskunft; nicht bei „Ins nächste Schuljahr übernehmen“.
- Pro Schüler eine Übersicht aller Mitarbeitseinträge des Semesters.
- Übersicht nach Stunden (im Reiter „Mitarbeit“ umschaltbar, Adresse #stunden): Tabelle Schüler × Tage, an denen Mitarbeit eingetragen wurde (chronologisch), je Zelle die Einträge des Tages, Notiz beim Darüberfahren; Fußzeile mit Anzahl je Tag, Spalte mit Summe je Schüler. Zeitraum: 1. Semester, 2. Semester oder ganzes Schuljahr (Semestergrenze wie in der Jahresübersicht), Standard ist das aktuelle Semester. Klick auf einen Tag öffnet die Erfassung mit diesem Datum (Nachtragen). Druckbar.

### Noten
- Leistungsfeststellungen anlegen (Art: Schularbeit, Test, Mündlich, Projekt, Sonstiges; Datum; Bezeichnung).
- Note 1–5 pro Schüler eintragen, optional Kommentar.
- Übersicht pro Klasse als Tabelle (Schüler × Leistungsfeststellungen) und pro Schüler.

### Aufgaben, Punkte und Notenschlüssel
Eine Leistungsfeststellung kann optional in Aufgaben gegliedert werden. Ohne Aufgaben funktioniert sie wie bisher (Note direkt eintragen).

**Aufgaben**
- Pro Leistungsfeststellung beliebig viele Aufgaben: Bezeichnung (z. B. „1a“, „Aufgabe 2“) und maximale Punkte (> 0). Die Reihenfolge ist frei änderbar.
- Maximalpunkte der Leistungsfeststellung = Summe der Aufgaben-Maxima, wird automatisch angezeigt.
- Aufgaben einer anderen Leistungsfeststellung derselben Klasse lassen sich als Vorlage übernehmen (nur Struktur, keine Punkte).
- Maximalpunkte nachträglich senken: nur, wenn kein erfasster Wert größer als das neue Maximum ist, sonst Fehlermeldung ohne Daten. Aufgabe löschen entfernt alle dazugehörigen Punkte endgültig (nach Bestätigung).

**Punkte erfassen und speichern**
- Pro Schüler und Aufgabe werden die erreichten Punkte gespeichert (nicht nur die Summe). Erlaubt: 0 bis Maximum der Aufgabe in Halbpunkt-Schritten (0,5); Eingabe mit Komma oder Punkt.
- Leer = nicht erfasst (zählt nicht), 0 = bewusst null Punkte. Ein Schüler kann für die Leistungsfeststellung als „fehlt“ markiert werden: Seine erfassten Punkte und seine Note (auch eine manuelle) werden entfernt (nach Bestätigung, endgültig), Eingaben sind gesperrt, und er zählt nicht im Notenvorschlag und im Notenspiegel. Rücknahme der Markierung gibt die Eingabe wieder frei.
- Eingabe als Tabelle (Schüler × Aufgaben) mit Tab/Enter-Navigation. Pro Zeile live: Summe, Prozent und resultierende Note.
- Gesamtpunkte = Summe der erfassten Aufgabenpunkte, Prozent = Gesamtpunkte / Maximalpunkte aller Aufgaben.

**Notenschlüssel (pro Leistungsfeststellung, in Punkten)**
- Jede Leistungsfeststellung hat ihren eigenen Notenschlüssel. Er bezieht sich auf die Punkte: Für die Noten 1 bis 4 gibt es je eine Mindestpunktzahl (Halbpunkte), darunter ist die Note 5. Beispiel bei 30 Punkten: 1 ab 26,5, 2 ab 22,5, 3 ab 19, 4 ab 15,5.
- Gesamtpunkte ≥ Mindestpunkte einer Note ergeben diese Note (die beste zutreffende). Die Mindestpunkte müssen streng absteigend sein (Note 1 > 2 > 3 > 4 > 0) und dürfen die Maximalpunkte der Leistungsfeststellung nicht überschreiten.
- Positiv ist nur, wer **mehr als 50 %** der Punkte hat: Die Mindestpunkte der Note 4 sind der kleinste Halbpunkt-Wert über der Hälfte der Maximalpunkte (bei 30 Punkten: 15,5; bei 31 Punkten: 16). Genau 50 % ist Note 5.
- Anzeige: je Note der Punktebereich und der Prozentwert der Untergrenze (z. B. „Sehr gut: 26,5–30 Punkte, ab 88,3 %“).
- Der Schlüssel wird beim Anlegen aus der Standardvorlage berechnet und lässt sich danach für diese Leistungsfeststellung frei in Punkten ändern.
- Automatisch oder festgelegt: Solange der Schlüssel nicht von Hand geändert und keine Vorlage bewusst angewendet wurde, ist er „automatisch“: Er wird bei jeder Änderung der Aufgaben neu aus der Standardvorlage berechnet (die erste Aufgabe legt ihn an). Ein von Hand geänderter oder per Vorlage angewendeter Schlüssel ist „festgelegt“ und bleibt bei Aufgabenänderungen unverändert; „Wieder automatisch“ stellt den Automatikmodus wieder her. Eine Änderung der Aufgaben, die eine Mindestpunktzahl eines festgelegten Schlüssels über das neue Maximum heben würde, wird abgelehnt.
- Ist der Standardschlüssel für die Maximalpunkte nicht darstellbar (z. B. bei 2 Punkten, Grenzen würden zusammenfallen), gibt es keinen automatischen Schlüssel und keine berechnete Note, bis ein Schlüssel von Hand festgelegt ist.

**Schlüsselvorlagen**
- Benannte Vorlagen (z. B. „Schularbeit“, „Test streng“) sparen das Eintippen. Eine Vorlage besteht aus Name und Prozent-Untergrenzen für die Noten 1–4, je Untergrenze mit der Wahl „ab“ (Prozent erreicht reicht) oder „mehr als“ (Prozent muss überschritten werden).
- Mitgelieferte Standardvorlage „Standard“: 1 ab 87,5 %, 2 ab 75 %, 3 ab 62,5 %, 4 **mehr als** 50 %. Eine Vorlage ist als Standard für neue Leistungsfeststellungen markiert.
- Vorlage anwenden berechnet die Mindestpunkte für die aktuellen Maximalpunkte: „ab p %“ → p % der Maximalpunkte, aufgerundet auf den nächsten Halbpunkt; „mehr als p %“ → kleinster Halbpunkt-Wert über p % der Maximalpunkte.
- Das Anwenden kopiert nur die Zahlen. Späteres Ändern oder Löschen einer Vorlage verändert bestehende Leistungsfeststellungen nicht.
- Vorlagen anlegen, umbenennen, ändern, löschen (mindestens eine bleibt); Namen sind eindeutig. Die Vorlagen sind Teil der Sicherung.
- Vorlagen-Validierung wie beim Schlüssel: Prozentwerte streng absteigend, größer 0 und höchstens 100.

**Note aus Punkten**
- Sobald für einen Schüler alle Aufgaben erfasst sind, wird die Note gemäß Notenschlüssel berechnet und als Note der Leistungsfeststellung gespeichert (Quelle: „berechnet“).
- Eine von Hand eingetragene Note (Quelle: „manuell“) hat Vorrang und wird nie automatisch überschrieben; sie ist in der Tabelle gekennzeichnet und lässt sich auf „berechnet“ zurücksetzen.
- Ändert sich der Notenschlüssel oder eine Punktzahl, werden alle Noten mit Quelle „berechnet“ neu berechnet. Sind nicht mehr alle Aufgaben erfasst, wird die berechnete Note entfernt.
- Der Notenvorschlag (siehe unten) verwendet die Note der Leistungsfeststellung, unabhängig von ihrer Quelle.

**Auswertung**
- Notenspiegel pro Leistungsfeststellung: Anzahl je Note 1–5, Durchschnittsnote.
- Negative Noten: Anzahl und Anteil der Note 5 unter den benoteten Schülern (Fehlende zählen nicht). Bei Schularbeit und Test wird „Mehr als die Hälfte negativ“ rot gemeldet (streng größer als die Hälfte; genau die Hälfte löst den Hinweis nicht aus). Sichtbar im Kopf jeder Spalte der Notenübersicht (aktualisiert sich beim Ändern einer Note) und in der Auswertung der Leistungsfeststellung, auch ohne Aufgaben.
- Pro Aufgabe: Durchschnitt der erreichten Punkte und Lösungsquote in Prozent.
- Pro Schüler: Punkte je Aufgabe in der Schülerübersicht.

### Notenvorschlag
- Ansicht „Notenvorschlag“: pro Schüler ein rechnerischer Vorschlag aus Stundenmitarbeit und Leistungsfeststellungen, immer frisch berechnet (nichts wird gespeichert) für einen wählbaren Stichtag (Standard: heute). Es zählen nur Einträge bis einschließlich Stichtag.
- Mitarbeit zählt als `+` = 1, `~` = 3, `–` = 5 (Durchschnitt aller Einträge). Leistungsfeststellungen zählen mit dem Gewicht ihrer Art; Mitarbeit zählt einmal mit eigenem Gewicht. Standardgewichte: Schularbeit 3, Test 2, Mündlich 2, Projekt 2, Sonstiges 1, Mitarbeit 2; in der Ansicht einstellbar (0 bis 10, 0 = zählt nicht) und Teil der Sicherung.
- Vorschlag = gewichteter Durchschnitt, kaufmännisch auf 1–5 gerundet, der genaue Wert wird mitangezeigt. Ohne Daten kein Vorschlag. Es ist ein Vorschlag, keine Note.

### Jahresübersicht (Halbjahr und Schulschluss)
- Reiter „Jahresübersicht“ (Adresse #jahr): je Schüler 1. Semester, 2. Semester und Gesamt. Jedes Semester wird wie der Notenvorschlag berechnet (gleiche Gewichte); angezeigt werden Mitarbeit, Leistungen, genauer Wert und Note.
- Schuljahr 1.9. bis 31.8.; „1. Semester bis“ ist einstellbar (Standard 15.2., der Tag zählt zum 1. Semester). Einträge anderer Schuljahre zählen nicht. Ein gespeichertes Datum gilt nur in seinem Schuljahr.
- Gesamtwert = gewichtetes Mittel der **ungerundeten** Semesterwerte, Standard 40 % (1. Semester) zu 60 % (2. Semester), einstellbar 0–100 %; Note kaufmännisch gerundet. Fehlt ein Semester, gilt das vorhandene und wird gekennzeichnet („nur 1. Sem.“ / „nur 2. Sem.“).
- Druckansicht (A4 quer). Nichts wird als Note gespeichert; es ist ein Vorschlag. Halbjahr und Anteil sind Teil der Sicherung.

### Einfügen aus Excel
- Alternativ zum CSV-Import können Schüler aus der Zwischenablage eingefügt werden (Tabulator als Trennzeichen). Ohne Kopfzeile gilt die Spaltenreihenfolge Nachname, Vorname, Katalognummer; mit Kopfzeile wie beim CSV-Import. Gleiche Vorschau, gleiche Duplikatprüfung.

### Rückgabe und Unterschrift
- In der Detailansicht jeder Leistungsfeststellung (außer „Mündlich“) ein Bereich „Rückgabe und Unterschrift“, erreichbar über einen Sprungknopf im Kopf.
- Datum, an dem die korrigierte Arbeit ausgeteilt wurde (eines je Leistungsfeststellung, optional; „Heute“-Knopf).
- Je Schüler ein Haken „unterschrieben zurück“; der Haken trägt das heutige Datum ein, das Datum ist danach änderbar. Haken entfernen = wieder offen.
- Anzeige „x von y unterschrieben zurück, z offen“ und Filter „nur offene zeigen“. Schüler mit „fehlt“ zählen nicht und können keine Unterschrift bekommen; wird „fehlt“ nachträglich gesetzt, verschwindet eine erfasste Unterschrift.
- Das Rückgabedatum darf nicht vor dem Austeilungsdatum liegen (in beide Richtungen geprüft).
- In der Notenübersicht zeigt der Spaltenkopf „Unterschrift x/y“, sobald ausgeteilt oder eine Unterschrift erfasst ist.

### Frühwarnung
- Eigener Reiter „Frühwarnung“ (Adresse #fruehwarnung): einen oder mehrere Schüler ankreuzen („Alle“ / „Keine“), gemeinsames Datum der Austeilung (Standard heute), optionale gemeinsame Notiz; der Knopf zeigt die Anzahl. Jeder Schüler erhält eine eigene Frühwarnung (einzeln abhakbar und löschbar). Gespeichert wird ganz oder gar nicht; nur Schüler der gewählten Klasse. Wer schon eine offene Frühwarnung hat, ist markiert; vor einer weiteren wird nachgefragt.
- Liste der Frühwarnungen der Klasse, offene zuerst; je Eintrag Austeilungsdatum, Haken „unterschrieben zurück“ mit Datum, Notiz, Löschen (nach Bestätigung).
- Mehrere Frühwarnungen je Schüler möglich (z. B. je Semester). Rückgabedatum nicht vor dem Austeilungsdatum.
- Schülerübersicht (Dialog) zeigt die Frühwarnungen des Schülers.
- Notenvorschlag zeigt je Schüler den Stand der letzten Frühwarnung; bei Vorschlag 4 oder 5 ohne offene Frühwarnung ein Knopf „+ erfassen“ (heutiges Datum).
- Nicht im Klassen-CSV-Export (Datenminimierung: die CSV wird eher weitergegeben); enthalten in Sicherung und Auskunft.

### Export
- Klasse als CSV (Excel-kompatibel: `;` getrennt, UTF-8 mit BOM): Noten und Mitarbeit-Zusammenfassung. Für Leistungsfeststellungen mit Aufgaben zusätzlich eine Spalte je Aufgabe, dann Gesamtpunkte und Note.
- Vollständige Sicherung als JSON (alle Daten, inkl. Aufgaben, Punkte, Notenschlüssel, Notenquelle, „fehlt“-Markierungen, Frühwarnungen, Austeilungsdaten, Unterschriften und Abwesenheiten; Format Version 4, ältere Sicherungen der Versionen 1 bis 3 werden weiterhin akzeptiert) und Wiederherstellung aus dieser Datei.
- Auskunft für einen einzelnen Schüler (DSGVO Art. 15): alle gespeicherten Daten zu dieser Person als JSON und als druckbare HTML-Seite, einschließlich der Punkte je Aufgabe, des verwendeten Notenschlüssels, der Frühwarnungen, der unterschriebenen Rückgaben und der Abwesenheiten.
- Beim Export Hinweis anzeigen, dass die Datei personenbezogene Daten enthält.

### Löschen
- Schüler löschen: entfernt den Schüler und ALLE zugehörigen Einträge (Noten, Mitarbeit, Abwesenheiten, Punkte je Aufgabe, „fehlt“-Markierungen, Frühwarnungen, Unterschriften) endgültig (nach Bestätigung).
- Leistungsfeststellung löschen (Schaltfläche in der Detailansicht, nach Bestätigung): entfernt sie mit Aufgaben, Punkten, Noten, „fehlt“-Markierungen und Notenschlüssel endgültig (inkl. VACUUM). Die übrigen Leistungsfeststellungen und Schüler bleiben unverändert.
- Klasse löschen: entfernt Klasse, Schüler, Leistungsfeststellungen mit Aufgaben, Notenschlüsseln und alle Einträge endgültig.
- Hinweis im Archiv: archivierte Klassen, die älter als die eingestellte Aufbewahrungsfrist sind, werden zum Löschen vorgeschlagen.

### Datenordner
- Abschnitt „Datenordner“ in den Einstellungen: zeigt den aktuellen Ordner; neuen Ordner wählen über den Ordnerdialog des Systems (macOS, Windows), durch Eintippen des Pfads oder über einen Vorschlag für das eingebundene Schul-OneDrive (private Konten werden nicht vorgeschlagen).
- Enthält der Zielordner schon EasyGrade-Daten, werden diese verwendet; sie werden nie überschrieben. Ist er leer: aktuelle Daten kopieren oder leer beginnen (vom Testordner aus ist „leer“ vorausgewählt). Der bisherige Ordner bleibt unverändert.
- Abgelehnt werden Ordner im Programmordner, Pfade ohne vorhandenen Oberordner und ungültige `noten.db`-Dateien.
- Ersetzt eine Synchronisation `noten.db` im laufenden Betrieb (SQLite `SQLITE_READONLY_DBMOVED`, sichtbar als „Interner Fehler“ beim Speichern), verbindet sich der Server vor der nächsten Anfrage neu und verwendet die neue Datei. Fehlt die Datei oder ist sie noch unfertig, erscheint die Meldung „Synchronisation läuft?“ (HTTP 503); es wird nie eine neue, leere Datenbank angelegt. Test: test/dateiersatz.test.js.
- Die Auswahl gilt je Gerät (Einstellungsdatei im Benutzerprofil, außerhalb von Programm und Datenordner). Vorrang: `NOTEN_DATA_DIR`, dann Entwicklungsmodus (`npm run dev`, immer ./dev-data), dann Auswahl, sonst ./dev-data.
- Fehlt beim Start die `noten.db` im gewählten Ordner, startet die App nicht und legt nichts neu an (Hinweis; Zurücksetzen mit `npm start -- --ordner-zuruecksetzen`).
- Testdaten (`npm run seed`) und Tests verwenden nie den gewählten Ordner.
- Synchronisierte Ordner: nur ein Gerät gleichzeitig; es gibt kein Zusammenführen.

## Datenschutz (nicht verhandelbar)
1. Der Server bindet ausschließlich an 127.0.0.1.
2. Keine Anfragen nach außen: keine CDNs, Webfonts, Analytics oder Update-Checks. Content-Security-Policy `default-src 'self'`.
3. Gespeichert werden nur Vorname, Nachname, Klasse, optional Katalognummer, dazu Noten, Punkte je Aufgabe, Mitarbeit, Abwesenheiten (nur Datum, kein Grund), Frühwarnungen (Daten und Notiz) und das Datum der unterschriebenen Rückgabe. Keine Geburtsdaten, Adressen, Fotos.
4. Echte Daten liegen in einem Datenordner außerhalb des Repos, festgelegt über die Umgebungsvariable NOTEN_DATA_DIR oder in der Oberfläche (siehe „Datenordner“). Ohne beides wird ./dev-data verwendet (nur erfundene Daten). Synchronisierte Ordner nur, wenn sie für Schülerdaten zugelassen sind; die App selbst baut keine Verbindung nach außen auf.
5. Keine personenbezogenen Daten in Logs, Fehlermeldungen oder Stacktraces.
6. Endgültiges Löschen heißt endgültig: danach `VACUUM` auf die Datenbank.

## Definition of Done
Folgende Tests existieren und sind grün:
- CSV-Import: Trennzeichen-Erkennung, BOM, Umlaute, Doppelnamen, leere Zeilen, fehlende Pflichtspalten, Duplikate.
- Export: CSV öffnet sich korrekt in Excel (BOM, `;`), JSON-Sicherung lässt sich vollständig wiederherstellen.
- Löschen: nach dem Löschen eines Schülers existiert kein Datensatz mehr mit dessen ID.
- Server lauscht nur auf 127.0.0.1.
- Kein Verweis auf externe URLs (`http://`, `https://`, `//`) in public/ (Test durchsucht die Dateien).
- Startzeit von `npm start` bis zur ersten Antwort unter 2 Sekunden.
- Aufgaben und Punkte:
  - Aufgaben anlegen, ändern, sortieren, löschen; Maximalpunkte > 0; Summe der Maxima stimmt.
  - Punkte je Aufgabe werden gespeichert und kommen unverändert wieder zurück; erlaubt sind 0 bis Maximum in Halbpunkten, alles andere (negativ, über Maximum, 0,3, Text) wird abgelehnt.
  - Maximum nachträglich unter einen erfassten Wert senken wird abgelehnt.
  - Punkte für einen Schüler einer anderen Klasse werden abgelehnt.
- Notenschlüssel:
  - Der Schlüssel liegt je Leistungsfeststellung in Punkten vor; Mindestpunkte sind Halbpunkte, streng absteigend, > 0 und ≤ Maximalpunkte, sonst abgelehnt.
  - Genau die Mindestpunktzahl ergibt die bessere Note (Grenzwerttests für jede Note). Note 4 verlangt mehr als 50 %: bei 30 Punkten sind 15 Punkte Note 5 und 15,5 Punkte Note 4; bei 31 Punkten sind 15,5 Punkte Note 5 und 16 Note 4.
  - Anwenden der Standardvorlage ergibt bei 30 Punkten 26,5 / 22,5 / 19 / 15,5; bei 40 Punkten 35 / 30 / 25 / 20,5. Aufrunden auf Halbpunkte ohne Gleitkommafehler.
  - Vorlagen: anlegen, ändern, umbenennen, löschen (die letzte bleibt), eindeutiger Name, ungültige Prozentwerte abgelehnt, „ab“ und „mehr als“ rechnen unterschiedlich.
  - Neue Leistungsfeststellung übernimmt die Standardvorlage; Ändern oder Löschen der Vorlage verändert bestehende Schlüssel nicht.
  - Änderung von Maximalpunkten lässt den Schlüssel unverändert; Änderung, die eine Mindestpunktzahl über das neue Maximum heben würde, wird abgelehnt; „neu aus Vorlage berechnen“ funktioniert.
  - Änderung des Schlüssels berechnet Noten mit Quelle „berechnet“ neu, lässt „manuell“ unverändert.
- Note aus Punkten:
  - Note erst, wenn alle Aufgaben erfasst sind; fehlt danach eine Punktzahl, verschwindet die berechnete Note.
  - Manuelle Note bleibt bei Punkteänderung erhalten; Zurücksetzen stellt die berechnete Note wieder her.
  - Schüler mit Markierung „fehlt“ bekommen keine Note und zählen nicht im Notenvorschlag und im Notenspiegel.
- Auswertung: Notenspiegel und Ø-Punkte je Aufgabe stimmen mit Handrechnung überein.
- Löschen: nach dem Löschen eines Schülers oder einer Klasse existieren keine Punkte-Datensätze mit dessen/deren IDs mehr; der Name steht danach nicht mehr in der Datenbankdatei.
- Sicherung: Aufgaben, Punkte, Notenschlüssel, Notenquelle und „fehlt“-Markierungen werden vollständig wiederhergestellt; die Auskunft enthält die Punkte je Aufgabe nur dieser Person.
- Export: CSV enthält je Aufgabe eine Spalte, Gesamtpunkte und Note; Kommas als Dezimaltrenner werden Excel-kompatibel ausgegeben.
- Notenvorschlag: Gewichtung, Stichtag und Rundung (siehe Abschnitt „Notenvorschlag“) sind getestet.
- Frühwarnung und Rückgabe (test/fruehwarnung.test.js): anlegen, abhaken, Haken entfernen, ändern, löschen; Reihenfolge offen vor zurück; Datumsprüfungen; Zählung ohne fehlende Schüler; „fehlt“ entfernt Unterschrift; Cascade beim Löschen von Schüler, Leistungsfeststellung und Klasse, Notiz danach nicht mehr in der Datei; Sicherung vollständig und rückwärtskompatibel; Auskunft nur für diese Person und escaped; Migration bestehender Datenbanken; API.

## Entscheidungen (ehemals offene Fragen)
- **CSV-Quelle:** WebUntis-Export. Die Spalte „Langname“ enthält den Nachnamen, dazu eine Spalte „Vorname“. Der Import akzeptiert als Synonyme für Nachname: `Nachname`, `Langname`; für Vorname: `Vorname`. Katalognummer optional (`Katalognummer`). Alle anderen Spalten werden ignoriert und nicht gespeichert.
- **Noten:** Nur ganze Noten 1–5, keine Zwischennoten oder Tendenzen.
- **Mitarbeitsskala:** `+` / `~` / `–` bleibt wie spezifiziert.
- **Verschlüsselung:** (A) Festplattenverschlüsselung des Betriebssystems (FileVault/BitLocker) reicht. Keine verschlüsselte Datenbank, kein Passwort beim Start, keine zusätzliche Abhängigkeit. Im Benutzerhinweis/README wird die Aktivierung der Festplattenverschlüsselung empfohlen.
- **Synchronisation über mehrere Geräte (05.12.2026):** Gemeinsamer Datenordner im Schul-OneDrive; laut Lehrkraft im Schulkontext zulässig. Beachten: OneDrive behält Versionsverlauf und Papierkorb, „endgültig löschen“ wirkt dort erst nach deren Ablauf.
- **Aufbewahrungsfrist archivierter Klassen:** in den Einstellungen einstellbar, Standard 1 Jahr.
- **Punkteschritte:** Halbpunkte genügen (Aufgabenpunkte und Mindestpunkte des Schlüssels).
- **Positiv:** Mehr als 50 % der Punkte; genau 50 % ist nicht positiv. Der Schlüssel ist für jede Leistungsfeststellung eigenständig und bezieht sich auf Punkte.
- **Bonuspunkte:** Keine. Punkte einer Aufgabe dürfen das Aufgabenmaximum nicht überschreiten; Zusatzaufgaben werden als eigene Aufgabe angelegt.
- **Gewichtung:** Nur die Punktesumme, keine Aufgabengewichte.
- **Fehlt:** Eine einfache Markierung je Schüler und Leistungsfeststellung genügt (keine Unterscheidung entschuldigt/unentschuldigt).
- **Schlüsselvorlagen:** Ja, benannte Vorlagen (siehe „Schlüsselvorlagen“).
- **Annahme, noch zu bestätigen:** Für die Noten 1–3 gelten die bisherigen Standardwerte 87,5 / 75 / 62,5 % als „ab“ (Grenze gehört zur besseren Note); nur die Untergrenze für Note 4 ist „mehr als 50 %“. Jede Vorlage kann die Wahl „ab“ / „mehr als“ je Grenze selbst festlegen.

## Datenmodell-Ergänzung (Aufgaben, Punkte, Notenschlüssel)
Skizze, Details legt die Umsetzung fest. Alle neuen Tabellen hängen per `ON DELETE CASCADE` an Leistungsfeststellung bzw. Schüler.
- `aufgabe` (id, leistungsfeststellung_id, position, bezeichnung, max_punkte)
- `punkte` (aufgabe_id, schueler_id, punkte), eindeutig je Aufgabe und Schüler
- `leistungsfeststellung`: zusätzlich die vier Mindestpunktzahlen für die Noten 1–4 (Notenschlüssel in Punkten) und `schluessel_auto` (automatisch oder festgelegt)
- `notenschluessel_vorlage` (id, name, ist_standard, je Note 1–4: prozent und modus `ab` | `mehr_als`)
- `note`: zusätzlich `quelle` (`berechnet` | `manuell`)
- `fehlt` (leistungsfeststellung_id, schueler_id)
- `leistungsfeststellung`: zusätzlich `ausgeteilt_am` (Datum, NULL = noch nicht ausgeteilt)
- `unterschrift` (leistungsfeststellung_id, schueler_id, zurueck_am), eindeutig je Leistungsfeststellung und Schüler
- `fruehwarnung` (id, schueler_id, ausgeteilt_am, zurueck_am NULL = offen, notiz)
