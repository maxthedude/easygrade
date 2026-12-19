// Stundenmitarbeit, Leistungsfeststellungen und Noten.
// Fehlermeldungen enthalten keine Namen oder Noten (Datenschutz Punkt 5).
import { heuteIso, istIsoDatum } from './datum.js';
import { EingabeFehler } from './fehler.js';
import { aktualisiereNoten, negativBilanz } from './notenberechnung.js';

export const MITARBEIT_WERTE = ['+', '~', '–'];
export const ARTEN = ['Schularbeit', 'Test', 'Mündlich', 'Projekt', 'Sonstiges'];

const pruefeDatum = (d) => {
  if (!istIsoDatum(d)) throw new EingabeFehler('Ungültiges Datum (erwartet JJJJ-MM-TT).');
  return d;
};
const text = (s) => {
  const t = String(s ?? '').normalize('NFC').trim();
  return t === '' ? null : t;
};

// --- Mitarbeit ----------------------------------------------------------------

export function fuegeMitarbeitHinzu(db, { schuelerId, wert, datum = heuteIso(), notiz = null }) {
  if (!MITARBEIT_WERTE.includes(wert)) throw new EingabeFehler('Ungültiger Wert für Mitarbeit (erlaubt: + ~ –).');
  pruefeDatum(datum);
  if (!db.prepare('SELECT 1 FROM schueler WHERE id = ?').get(schuelerId)) throw new EingabeFehler('Schüler nicht gefunden.');
  if (istAbwesend(db, schuelerId, datum)) throw new EingabeFehler('An diesem Tag als abwesend markiert. Zuerst „abwesend“ aufheben.');
  return Number(
    db.prepare('INSERT INTO mitarbeit (schueler_id, datum, wert, notiz) VALUES (?, ?, ?, ?)').run(schuelerId, datum, wert, text(notiz)).lastInsertRowid,
  );
}

/** Entfernt den zuletzt angelegten Eintrag. Gibt ihn zurück oder null, wenn nichts mehr da ist. */
export function macheLetzteMitarbeitRueckgaengig(db) {
  return db.transaction(() => {
    const e = db.prepare('SELECT id, schueler_id, datum, wert FROM mitarbeit ORDER BY id DESC LIMIT 1').get();
    if (!e) return null;
    db.prepare('DELETE FROM mitarbeit WHERE id = ?').run(e.id);
    return { id: e.id, schuelerId: e.schueler_id, datum: e.datum, wert: e.wert };
  })();
}

export function listeMitarbeit(db, schuelerId) {
  return db
    .prepare('SELECT id, datum, wert, notiz FROM mitarbeit WHERE schueler_id = ? ORDER BY datum, id')
    .all(schuelerId);
}

export function mitarbeitSumme(db, schuelerId) {
  const summe = Object.fromEntries(MITARBEIT_WERTE.map((w) => [w, 0]));
  for (const r of db.prepare('SELECT wert, COUNT(*) c FROM mitarbeit WHERE schueler_id = ? GROUP BY wert').all(schuelerId)) {
    summe[r.wert] = r.c;
  }
  return summe;
}

// --- Abwesenheit ----------------------------------------------------------------

const istAbwesend = (db, schuelerId, datum) => !!db.prepare('SELECT 1 FROM abwesenheit WHERE schueler_id = ? AND datum = ?').get(schuelerId, datum);

/** Markiert einen Schüler an einem Tag als abwesend (abwesend = true) oder hebt die Markierung auf. */
export function setzeAbwesend(db, { schuelerId, datum, abwesend }) {
  pruefeDatum(datum);
  if (typeof abwesend !== 'boolean') throw new EingabeFehler('Angabe „abwesend“ fehlt (true oder false).');
  if (!db.prepare('SELECT 1 FROM schueler WHERE id = ?').get(schuelerId)) throw new EingabeFehler('Schüler nicht gefunden.');
  if (abwesend) db.prepare('INSERT OR IGNORE INTO abwesenheit (schueler_id, datum) VALUES (?, ?)').run(schuelerId, datum);
  else db.prepare('DELETE FROM abwesenheit WHERE schueler_id = ? AND datum = ?').run(schuelerId, datum);
}

/** IDs der Schüler der Klasse, die an diesem Tag abwesend sind. */
export function abwesendAm(db, klasseId, datum) {
  pruefeDatum(datum);
  return db.prepare(
    `SELECT a.schueler_id FROM abwesenheit a JOIN schueler s ON s.id = a.schueler_id
     WHERE s.klasse_id = ? AND a.datum = ? ORDER BY a.schueler_id`,
  ).all(klasseId, datum).map((r) => r.schueler_id);
}

export function listeAbwesenheiten(db, schuelerId) {
  return db.prepare('SELECT datum FROM abwesenheit WHERE schueler_id = ? ORDER BY datum').all(schuelerId).map((r) => r.datum);
}

// --- Leistungsfeststellungen & Noten -------------------------------------------

export function legeLeistungsfeststellungAn(db, { klasseId, art, datum, bezeichnung }) {
  if (!ARTEN.includes(art)) throw new EingabeFehler(`Ungültige Art (erlaubt: ${ARTEN.join(', ')}).`);
  pruefeDatum(datum);
  const b = text(bezeichnung);
  if (!b) throw new EingabeFehler('Bezeichnung darf nicht leer sein.');
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  return Number(
    db.prepare('INSERT INTO leistungsfeststellung (klasse_id, art, datum, bezeichnung) VALUES (?, ?, ?, ?)').run(klasseId, art, datum, b).lastInsertRowid,
  );
}

/**
 * Endgültig löschen: Leistungsfeststellung mit Aufgaben, Punkten, Noten, Fehlt-Markierungen und Schlüssel
 * (Cascade), danach VACUUM, damit nichts davon in der Datei zurückbleibt.
 */
export function loescheLeistungsfeststellung(db, id) {
  if (!db.prepare('SELECT 1 FROM leistungsfeststellung WHERE id = ?').get(id)) throw new EingabeFehler('Leistungsfeststellung nicht gefunden.');
  db.prepare('DELETE FROM leistungsfeststellung WHERE id = ?').run(id);
  db.exec('VACUUM');
}

/** note: ganze Zahl 1–5, oder null zum Entfernen der Note. */
export function setzeNote(db, { leistungsfeststellungId, schuelerId, note, kommentar = null }) {
  if (note !== null && !(Number.isInteger(note) && note >= 1 && note <= 5)) {
    throw new EingabeFehler('Note muss eine ganze Zahl von 1 bis 5 sein.');
  }
  const lf = db.prepare('SELECT klasse_id FROM leistungsfeststellung WHERE id = ?').get(leistungsfeststellungId);
  const s = db.prepare('SELECT klasse_id FROM schueler WHERE id = ?').get(schuelerId);
  if (!lf || !s) throw new EingabeFehler('Leistungsfeststellung oder Schüler nicht gefunden.');
  if (lf.klasse_id !== s.klasse_id) throw new EingabeFehler('Der Schüler gehört nicht zur Klasse dieser Leistungsfeststellung.');
  if (db.prepare('SELECT 1 FROM fehlt WHERE leistungsfeststellung_id = ? AND schueler_id = ?').get(leistungsfeststellungId, schuelerId)) {
    throw new EingabeFehler('Der Schüler fehlt bei dieser Leistungsfeststellung.');
  }
  db.transaction(() => {
    if (note === null) {
      db.prepare('DELETE FROM note WHERE leistungsfeststellung_id = ? AND schueler_id = ?').run(leistungsfeststellungId, schuelerId);
      aktualisiereNoten(db, leistungsfeststellungId, schuelerId); // „zurücksetzen“: berechnete Note kommt wieder
      return;
    }
    db.prepare(
      `INSERT INTO note (leistungsfeststellung_id, schueler_id, note, kommentar, quelle) VALUES (?, ?, ?, ?, 'manuell')
       ON CONFLICT (leistungsfeststellung_id, schueler_id) DO UPDATE SET note = excluded.note, kommentar = excluded.kommentar, quelle = 'manuell'`,
    ).run(leistungsfeststellungId, schuelerId, note, text(kommentar));
  })();
}

export function notenUebersicht(db, klasseId) {
  const leistungen = db
    .prepare(
      `SELECT l.id, l.art, l.datum, l.bezeichnung, l.ausgeteilt_am AS ausgeteiltAm,
              (SELECT COUNT(*) FROM unterschrift u WHERE u.leistungsfeststellung_id = l.id) AS unterschriftenZurueck,
              (SELECT COUNT(*) FROM schueler s WHERE s.klasse_id = l.klasse_id
                 AND NOT EXISTS (SELECT 1 FROM fehlt f WHERE f.leistungsfeststellung_id = l.id AND f.schueler_id = s.id)) AS unterschriftenErwartet,
              (SELECT COUNT(*) FROM aufgabe a WHERE a.leistungsfeststellung_id = l.id) AS aufgabenAnzahl,
              (SELECT COALESCE(SUM(max_punkte), 0) FROM aufgabe a WHERE a.leistungsfeststellung_id = l.id) AS maxPunkte
       FROM leistungsfeststellung l WHERE l.klasse_id = ? ORDER BY l.datum, l.id`,
    )
    .all(klasseId);
  const schueler = db
    .prepare('SELECT id, nachname, vorname, katalognummer FROM schueler WHERE klasse_id = ?')
    .all(klasseId)
    .sort(
      (a, b) =>
        (a.katalognummer ?? Infinity) - (b.katalognummer ?? Infinity) ||
        a.nachname.localeCompare(b.nachname, 'de-AT') ||
        a.vorname.localeCompare(b.vorname, 'de-AT'),
    );
  const noten = db
    .prepare('SELECT n.leistungsfeststellung_id lf, n.schueler_id s, n.note, n.kommentar, n.quelle FROM note n JOIN schueler sc ON sc.id = n.schueler_id WHERE sc.klasse_id = ?')
    .all(klasseId);
  const proSchueler = new Map(schueler.map((s) => [s.id, { ...s, noten: {} }]));
  const proLeistung = new Map(leistungen.map((l) => [l.id, []]));
  for (const n of noten) {
    proSchueler.get(n.s).noten[n.lf] = { note: n.note, kommentar: n.kommentar, quelle: n.quelle };
    proLeistung.get(n.lf)?.push(n.note);
  }
  for (const l of leistungen) l.negativ = negativBilanz(l.art, proLeistung.get(l.id));
  return { leistungen, schueler: [...proSchueler.values()] };
}
