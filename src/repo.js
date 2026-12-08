// Datenzugriff. Fehlermeldungen enthalten keine Namen oder Noten (Datenschutz Punkt 5).
import { heuteIso } from './datum.js';
import { EingabeFehler } from './fehler.js';
import { parseSchuelerCsv, namensSchluessel } from './csv-import.js';

const sortiere = (liste) =>
  liste.sort(
    (a, b) =>
      (a.katalognummer ?? Infinity) - (b.katalognummer ?? Infinity) ||
      a.nachname.localeCompare(b.nachname, 'de-AT') ||
      a.vorname.localeCompare(b.vorname, 'de-AT'),
  );

// --- Klassen -----------------------------------------------------------------

function pruefeKlassenname(db, name, ausser = null) {
  const n = String(name ?? '').normalize('NFC').trim();
  if (!n) throw new EingabeFehler('Klassenname darf nicht leer sein.');
  const vorhanden = db.prepare('SELECT id FROM klasse WHERE name = ?').get(n);
  if (vorhanden && vorhanden.id !== ausser) throw new EingabeFehler('Eine Klasse mit diesem Namen existiert bereits.');
  return n;
}

function klasseMussExistieren(db, id) {
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(id)) throw new EingabeFehler('Klasse nicht gefunden.');
}

export function legeKlasseAn(db, name) {
  const n = pruefeKlassenname(db, name);
  return Number(db.prepare('INSERT INTO klasse (name) VALUES (?)').run(n).lastInsertRowid);
}

export function benenneKlasseUm(db, id, name) {
  klasseMussExistieren(db, id);
  db.prepare('UPDATE klasse SET name = ? WHERE id = ?').run(pruefeKlassenname(db, name, id), id);
}

export function archiviereKlasse(db, id, datum = heuteIso()) {
  klasseMussExistieren(db, id);
  db.prepare('UPDATE klasse SET archiviert_am = ? WHERE id = ?').run(datum, id);
}

export function reaktiviereKlasse(db, id) {
  klasseMussExistieren(db, id);
  db.prepare('UPDATE klasse SET archiviert_am = NULL WHERE id = ?').run(id);
}

/**
 * Neue Klasse (nächstes Schuljahr) aus ausgewählten Schülern einer Klasse. Übernommen werden nur Name und Katalognummer;
 * Noten, Mitarbeit, Punkte, Frühwarnungen usw. bleiben in der alten Klasse. Ganz oder gar nicht.
 */
export function uebernehmeKlasse(db, quelleId, { name, schuelerIds, archiviereAlte = true, datum = heuteIso() } = {}) {
  klasseMussExistieren(db, quelleId);
  const n = pruefeKlassenname(db, name);
  if (!Array.isArray(schuelerIds) || schuelerIds.length === 0) throw new EingabeFehler('Bitte mindestens einen Schüler wählen.');
  if (!schuelerIds.every((i) => Number.isInteger(i) && i > 0)) throw new EingabeFehler('Ungültige Schülerauswahl.');
  return db.transaction(() => {
    const lies = db.prepare('SELECT klasse_id, nachname, vorname, katalognummer FROM schueler WHERE id = ?');
    const schueler = [...new Set(schuelerIds)].map((id) => {
      const s = lies.get(id);
      if (!s) throw new EingabeFehler('Schüler nicht gefunden.');
      if (s.klasse_id !== quelleId) throw new EingabeFehler('Ein gewählter Schüler gehört nicht zur Klasse.');
      return s;
    });
    const id = legeKlasseAn(db, n);
    const neu = db.prepare('INSERT INTO schueler (klasse_id, nachname, vorname, katalognummer) VALUES (?, ?, ?, ?)');
    for (const s of schueler) neu.run(id, s.nachname, s.vorname, s.katalognummer);
    if (archiviereAlte) archiviereKlasse(db, quelleId, datum);
    return { id, anzahl: schueler.length };
  })();
}

export function listeKlassen(db, { archiviert } = {}) {
  const alle = db.prepare('SELECT id, name, archiviert_am FROM klasse').all().map((k) => ({
    id: k.id,
    name: k.name,
    archiviertAm: k.archiviert_am,
    archiviert: k.archiviert_am !== null,
  }));
  return alle
    .filter((k) => archiviert === undefined || k.archiviert === archiviert)
    .sort((a, b) => a.name.localeCompare(b.name, 'de-AT', { numeric: true }));
}

/** Endgültig löschen: Klasse, Schüler und alle Einträge (Cascade), danach VACUUM. */
export function loescheKlasse(db, id) {
  klasseMussExistieren(db, id);
  db.prepare('DELETE FROM klasse WHERE id = ?').run(id);
  db.exec('VACUUM');
}

// --- Schüler -----------------------------------------------------------------

export function listeSchueler(db, klasseId) {
  const zeilen = db
    .prepare('SELECT id, klasse_id, nachname, vorname, katalognummer FROM schueler WHERE klasse_id = ?')
    .all(klasseId)
    .map((s) => ({ id: s.id, klasseId: s.klasse_id, nachname: s.nachname, vorname: s.vorname, katalognummer: s.katalognummer }));
  return sortiere(zeilen);
}

/** Endgültig löschen: Schüler samt Noten und Mitarbeit (Cascade), danach VACUUM. */
export function loescheSchueler(db, id) {
  if (!db.prepare('SELECT 1 FROM schueler WHERE id = ?').get(id)) throw new EingabeFehler('Schüler nicht gefunden.');
  db.prepare('DELETE FROM schueler WHERE id = ?').run(id);
  db.exec('VACUUM');
}

// --- CSV-Import ---------------------------------------------------------------

const schluesselVon = (s) => `${namensSchluessel(s.nachname)}\u0000${namensSchluessel(s.vorname)}`;

function vorhandeneSchluessel(db, klasseId) {
  return new Set(listeSchueler(db, klasseId).map(schluesselVon));
}

/** Parst die CSV und markiert zusätzlich Duplikate gegenüber der bestehenden Klasse. Schreibt nichts. */
export function vorschauImport(db, klasseId, csvText, optionen = {}) {
  klasseMussExistieren(db, klasseId);
  const ergebnis = parseSchuelerCsv(csvText, optionen);
  const vorhanden = vorhandeneSchluessel(db, klasseId);
  ergebnis.schueler = ergebnis.schueler.map((s) => ({ ...s, duplikat: s.duplikat || vorhanden.has(schluesselVon(s)) }));
  return ergebnis;
}

/**
 * Übernimmt alle Zeilen der Vorschau, die kein Duplikat sind. Vorhandene Einträge bleiben
 * unverändert. Duplikate werden gegen den aktuellen Stand der Datenbank erneut geprüft.
 */
export function fuehreImportDurch(db, klasseId, vorschau) {
  klasseMussExistieren(db, klasseId);
  const einfuegen = db.prepare('INSERT INTO schueler (klasse_id, nachname, vorname, katalognummer) VALUES (?, ?, ?, ?)');
  const ergebnis = { hinzugefuegt: 0, uebersprungen: 0, fehlerhaft: vorschau.fehler.length };
  db.transaction(() => {
    const vorhanden = vorhandeneSchluessel(db, klasseId);
    for (const s of vorschau.schueler) {
      const key = schluesselVon(s);
      if (s.duplikat || vorhanden.has(key)) {
        ergebnis.uebersprungen++;
        continue;
      }
      einfuegen.run(klasseId, s.nachname, s.vorname, s.katalognummer);
      vorhanden.add(key);
      ergebnis.hinzugefuegt++;
    }
  })();
  return ergebnis;
}
