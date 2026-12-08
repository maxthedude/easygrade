# EasyGrade – Konzept für einen datenschutzkonformen Einsatz im Kollegium

Stand: Entwurf zur Abstimmung. Dieses Konzept beschreibt die technische und organisatorische Seite.
Es ersetzt keine Rechtsberatung: Rechtsgrundlage, Zuständigkeiten und Dienstanweisungen sind mit
Schulleitung, Datenschutzbeauftragter/-m und Bildungsdirektion zu klären (Punkte mit **[klären]** markiert).

## 1. Kurzfassung
- EasyGrade läuft **ausschließlich lokal** auf dem Rechner der einzelnen Lehrkraft. Es gibt keinen Server, kein Konto, und die App baut keine Verbindung nach außen auf. Einzige Ausnahme für die Ablage: Der Datenordner darf in einem für die Schule zugelassenen OneDrive liegen.
- **Jede Lehrkraft hat ihre eigene Installation und ihre eigenen Daten.** Es werden keine Daten zwischen Kolleg:innen oder an den Entwickler übertragen.
- Daraus folgt: kein Auftragsverarbeiter, keine Drittlandübermittlung, kein Hosting-Vertrag. Der Datenschutz hängt am Gerät der Lehrkraft, deshalb sind die Geräteanforderungen in Abschnitt 5 verbindlich.
- Vor dem Rollout fehlen vier Punkte in der Software (Abschnitt 9). Bis dahin: nur Pilotbetrieb mit wenigen Kolleg:innen.

## 2. Verarbeitung im Überblick (Entwurf für das Verzeichnis nach Art. 30 DSGVO)
| Punkt | Inhalt |
|---|---|
| Zweck | Leistungsbeurteilung: Erfassen von Noten, Punkten und Stundenmitarbeit, Berechnen eines Notenvorschlags |
| Betroffene | Schülerinnen und Schüler der Klassen der jeweiligen Lehrkraft |
| Daten | Vorname, Nachname, Klasse, optional Katalognummer; Noten, Punkte je Aufgabe, Mitarbeit (+/~/–), Frühwarnungen (Datum ausgeteilt/zurück, Notiz), Datum der unterschriebenen Rückgabe von Arbeiten, Kurznotizen, Kommentare |
| Nicht verarbeitet | Geburtsdaten, Adressen, Fotos, Kontaktdaten, Gesundheitsdaten. Zusätzliche Spalten in importierten Listen werden verworfen |
| Empfänger | Keine. Es gibt keine Weitergabe aus der Anwendung |
| Speicherort | Datenordner auf dem Gerät der Lehrkraft (Abschnitt 5) |
| Speicherdauer | Aktive Klassen: Schuljahr. Archivierte Klassen: einstellbare Frist, Standard 1 Jahr, danach Löschvorschlag |
| Rechtsgrundlage | Voraussichtlich Art. 6 Abs. 1 lit. e DSGVO (öffentliche Aufgabe) im Rahmen des Schulrechts **[klären]** |
| Verantwortlicher | Üblicherweise die Schule/Schulleitung, die Lehrkraft handelt weisungsgebunden **[klären]** |
| Datenschutz-Folgenabschätzung | Kleine Datenmenge, keine besonderen Kategorien, kein Profiling, aber Minderjährige; Notwendigkeit durch die/den Datenschutzbeauftragte/n bewerten lassen **[klären]** |

## 3. Betriebsmodelle
| Modell | Beschreibung | Bewertung |
|---|---|---|
| **A. Lokal je Lehrkraft** | Installation auf dem (dienstlichen) Rechner, Daten im Benutzerordner | **Empfohlen.** Kleinste Angriffsfläche, kein Zugriff Dritter, keine Verträge |
| B. Gemeinsamer Schulserver | Eine Instanz für alle | Nicht vorgesehen: kein Login, keine Mandantentrennung, Server bindet bewusst nur an 127.0.0.1 |
| C. Cloud/Hosting | Externer Anbieter | Ausgeschlossen: widerspricht den Grundsätzen (Datenschutz-Abschnitt in SPEC.md) |

Gemeinsame Nutzung durch mehrere Personen auf einem Rechner ist nicht vorgesehen. Wer eine Klasse im Team führt, tauscht
keine Datenbanken aus, sondern legt Daten getrennt an (Sicherungsdateien enthalten Personendaten, siehe Abschnitt 6).

## 4. Rollen und Verantwortung
- **Schulleitung/Verantwortlicher:** erlaubt den Einsatz, nimmt EasyGrade ins Verzeichnis der Verarbeitungstätigkeiten auf, regelt dienstliche vs. private Geräte **[klären]**.
- **Lehrkraft:** setzt die Gerätevorgaben um (Abschnitt 5), importiert nur eigene Klassen, löscht Daten nach Ablauf der Frist.
- **Entwickler:in/Betreuung:** liefert Software und Updates, hat **keinen Zugriff auf Daten**. Supportfälle werden nur mit erfundenen Beispieldaten nachgestellt. Echte Daten, Sicherungen oder Screenshots mit Namen werden nicht an den Support geschickt.

## 5. Verbindliche Anforderungen an das Gerät
1. **Festplattenverschlüsselung** aktiv (FileVault am Mac, BitLocker unter Windows). EasyGrade verschlüsselt die Datenbank nicht selbst. Das ist die zentrale Maßnahme gegen Verlust oder Diebstahl des Geräts.
2. **Eigenes Benutzerkonto mit Passwort**, automatische Bildschirmsperre (z. B. 5 Minuten). Keine Nutzung auf Geräten, die mit Familie oder Schüler:innen geteilt werden.
3. **Datenordner außerhalb des Programmordners**, gewählt in der App (Einstellungen → Datenordner) oder per Umgebungsvariable `NOTEN_DATA_DIR`. Die Datenbankdatei wird nur für den eigenen Benutzer lesbar angelegt (0600).
4. **Betriebssystem und Browser aktuell** halten. EasyGrade selbst prüft nicht auf Updates, weil das eine ausgehende Verbindung wäre.
5. **Synchronisation nur über das Schul-OneDrive** (Freigabe der Schule **[schriftlich festhalten]**). Keine privaten Cloud-Konten, kein iCloud Drive/Dropbox/Google Drive. Nur ein Gerät gleichzeitig, vor dem Wechsel Synchronisation abwarten. Hinweis: Die Datenbank ist dort unverschlüsselt (Schutz durch das Schulkonto), und Versionsverlauf sowie Papierkorb von OneDrive halten gelöschte Daten noch eine Zeit lang vor.
6. **Kein Fernzugriff** mit Bildschirmfreigabe, solange EasyGrade offen ist.
7. **Keine Echtdaten in Tests, Screenshots oder Fehlermeldungen.** Für Demo und Schulungen: `npm run seed` (erfundene Klasse `TEST-1A`).

## 6. Technische Maßnahmen in der Software (Ist-Stand)
| Maßnahme | Stand |
|---|---|
| Bindung nur an 127.0.0.1, Schutz gegen fremde Webseiten (Host-/Origin-Prüfung, DNS-Rebinding) | umgesetzt, getestet |
| Keine Anfragen nach außen: keine CDNs, Webfonts, Analytics, Update-Checks; strenge Content-Security-Policy | umgesetzt, getestet |
| Datenminimierung: nur die oben genannten Felder, Import verwirft weitere Spalten | umgesetzt, getestet |
| Keine Namen/Noten in Logs und Fehlermeldungen | umgesetzt, getestet |
| Endgültiges Löschen (Schüler, Klasse, Aufgabe): Cascade, `secure_delete`, `VACUUM` | umgesetzt, getestet |
| Betroffenenrechte: Auskunft (Art. 15) als JSON und druckbare Seite, Löschung, Berichtigung durch Bearbeiten | umgesetzt |
| Aufbewahrungsfrist mit Löschvorschlag für archivierte Klassen | umgesetzt (kein automatisches Löschen) |
| Datenbankdatei nur für Besitzer lesbar (0600) | umgesetzt, getestet |
| Hinweis auf personenbezogene Daten bei Exporten | umgesetzt |

### Bekannte Risiken
- **Kein Zugriffsschutz in der Anwendung.** Wer auf dem Gerät angemeldet ist oder ein anderes Benutzerkonto hat, kann `http://127.0.0.1:3210` aufrufen. Gegenmaßnahme: Geräteanforderung 2, geplant: Startschlüssel (Abschnitt 9).
- **Exporte sind unverschlüsselt.** Sicherung (JSON), Klassen-CSV und Auskunft landen im Download-Ordner. Gegenmaßnahme: sofort in den Datenordner oder auf verschlüsselten Datenträger verschieben, Download-Ordner leeren; geplant: verschlüsselte Sicherung.
- **Wiederherstellung prüft die Struktur, nicht jeden Inhalt.** Eine manipulierte Sicherung könnte inkonsistente Werte enthalten. Nur eigene Sicherungen einspielen.
- **Freitextfelder** (Notizen, Kommentare, Bezeichnungen) können Personen nennen. Schulungshinweis: sachlich und sparsam formulieren, keine Gesundheits- oder Familiendaten. Sie sind Teil der Auskunft.
- **Dateilöschung** ist kein sicheres Überschreiben des Datenträgers. Mit aktiver Festplattenverschlüsselung ausreichend.

## 7. Betrieb im Alltag
- **Installation:** Programm in einen festen Ordner, Datenordner einmalig festlegen. Start per Starter-Datei, die `NOTEN_DATA_DIR` setzt (Abschnitt 9).
- **Sicherung:** Wöchentlich (Export → Vollständige Sicherung). Ablage nur auf verschlüsseltem Datenträger oder im verschlüsselten Datenordner, nie per unverschlüsselter E-Mail oder in Messengern. Alte Sicherungen löschen, sobald sie nicht mehr gebraucht werden: Sie sind ebenfalls Personendaten.
- **Updates:** Verteilung durch die Schule/Betreuung als neue Programmversion (Dateien tauschen, Datenordner unverändert lassen). Vor jedem Update eine Sicherung anlegen. Die Datenbank wird beim Start automatisch migriert.
- **Schuljahreswechsel:** Klassen archivieren, nach Ablauf der Frist die Löschvorschläge unter „Archiv & Einstellungen“ abarbeiten (Endgültig löschen).
- **Wechsel/Ausscheiden der Lehrkraft:** Daten der Klassen an die Nachfolge nicht per Kopie weitergeben, sondern nach Weisung der Schulleitung **[klären]**; danach eigenen Datenordner löschen und das Gerät nach Vorgabe bereinigen.
- **Geräteverlust oder Fehlversand einer Sicherung:** Sofort Schulleitung/Datenschutzbeauftragte/n informieren (Meldefristen nach Art. 33 DSGVO beachten, 72 Stunden **[klären]**). Mit aktiver Festplattenverschlüsselung ist das Risiko deutlich geringer.
- **Deinstallation:** Programmordner und Datenordner löschen, Sicherungen und Exporte im Download-Ordner suchen und löschen.

## 8. Information der Betroffenen
Schüler:innen und Erziehungsberechtigte werden über die Verarbeitung informiert (Art. 13 DSGVO). Das erfolgt üblicherweise zentral
durch die Schule; ein kurzer Absatz zu EasyGrade (lokale Speicherung, Zweck, Dauer, Rechte) ist dort zu ergänzen **[klären]**.
Anfragen auf Auskunft bearbeitet die Lehrkraft mit der Funktion „Auskunft“ in der Schülerübersicht.

## 9. Maßnahmen vor dem Rollout (Umsetzungsplan)
Priorität 1 = vor dem ersten Einsatz bei Kolleg:innen.

| Nr. | Maßnahme | Prio | Hinweis |
|---|---|---|---|
| 1 | **Sicherer Standard-Datenordner:** Ohne `NOTEN_DATA_DIR` nicht still `./dev-data` verwenden, sondern nur mit ausdrücklichem Entwicklungsschalter. Im Betrieb ein fester Ordner im Benutzerverzeichnis und eine klare Fehlermeldung | 1 | Verhindert, dass echte Daten im Programmordner landen |
| 2 | **Paketierung für Nicht-Techniker:** Fertiges Archiv je Betriebssystem mit Node-Laufzeit und fertig gebauten Abhängigkeiten, Starter-Datei (Doppelklick) für Mac und Windows, die den Datenordner setzt und den Browser öffnet | 1 | Kein `npm install` beim Kollegium; Prüfsummen (SHA-256) der Archive veröffentlichen |
| 3 | **Startschlüssel gegen lokale Mitnutzung:** Beim Start wird ein zufälliger Schlüssel erzeugt und mit der Browser-URL übergeben, die API verlangt ihn | 1 | Schützt vor Zugriff durch andere Benutzerkonten auf demselben Rechner |
| 4 | **Verschlüsselte Sicherung** mit Passwort (AES-256-GCM, Schlüsselableitung scrypt), mit Bordmitteln von Node, ohne neue Abhängigkeit | 1 | Schließt das größte Restrisiko: Datei im Download-Ordner |
| 5 | Konsistenzprüfung bei der Wiederherstellung (Punkte ≤ Maximum, Klassenzugehörigkeit, Schlüssel plausibel) | 2 | Integrität |
| 6 | Versionsanzeige und Update-Anleitung in der Oberfläche | 2 | Support, ohne Netzwerkzugriff |
| 7 | Optional: Automatische Sperre der Oberfläche nach Inaktivität | 3 | Ergänzt Bildschirmsperre |
| 8 | Optional: Hinweis beim Start, wenn die Festplattenverschlüsselung nicht erkennbar aktiv ist (macOS: `fdesetup status`) | 3 | Nur Hinweis, keine Garantie |

## 10. Einführungsschritte
1. **Klärung:** Schulleitung und Datenschutzbeauftragte/r einbinden, Punkte **[klären]** abarbeiten, Eintrag im Verzeichnis der Verarbeitungstätigkeiten.
2. **Maßnahmen 1–4** umsetzen und testen (Testlauf auf einem frischen Rechner, ohne Entwicklungswerkzeuge).
3. **Pilot** mit 2–3 Kolleg:innen für ein Quartal, nur mit klarer Rückmeldung zu Bedienung und Datenschutz.
4. **Schulung (30 Minuten):** Geräteanforderungen, Datenordner, Sicherung, Löschen, Auskunft, Umgang mit Freitext.
5. **Rollout** mit Kurzanleitung und Checkliste (Abschnitt 11).

## 11. Checkliste für Kolleg:innen (vor dem ersten Start)
- [ ] Festplattenverschlüsselung ist aktiv (FileVault/BitLocker)
- [ ] Eigenes Benutzerkonto mit Passwort, Bildschirmsperre eingestellt
- [ ] Datenordner liegt außerhalb des Programmordners; wenn synchronisiert, dann nur im Schul-OneDrive und immer nur ein Gerät geöffnet
- [ ] Ich nutze nur Daten meiner eigenen Klassen
- [ ] Sicherungen lege ich nur verschlüsselt/auf verschlüsseltem Datenträger ab und lösche alte Sicherungen
- [ ] Exporte und Auskünfte aus dem Download-Ordner entferne ich nach Gebrauch
- [ ] Archivierte Klassen lösche ich nach Ablauf der Aufbewahrungsfrist
- [ ] Bei Verlust des Geräts oder Fehlversand informiere ich sofort die Schulleitung

## 12. Offene Entscheidungen
1. Dienstliche oder private Geräte? Gibt es eine Dienstanweisung zu Software auf Privatgeräten?
2. Wer ist Verantwortlicher, wer trägt EasyGrade ins Verzeichnis ein?
3. Aufbewahrungsfrist für archivierte Klassen im Einklang mit der Schulordnung (Standard 1 Jahr).
4. Wer verteilt Updates und leistet Support, in welchem Rahmen (nur mit erfundenen Daten)?
5. Lizenz und Weitergabe der Software an Kolleg:innen und andere Schulen.
