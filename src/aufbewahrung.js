import { minusJahre } from './datum.js';
import { EingabeFehler } from './fehler.js';

export function leseAufbewahrungJahre(db) {
  return Number(db.prepare("SELECT wert FROM einstellung WHERE schluessel = 'aufbewahrung_jahre'").get()?.wert ?? 1);
}

export function setzeAufbewahrungJahre(db, jahre) {
  if (!Number.isInteger(jahre) || jahre < 1) throw new EingabeFehler('Aufbewahrungsfrist muss eine ganze Zahl ab 1 (Jahre) sein.');
  db.prepare("INSERT INTO einstellung (schluessel, wert) VALUES ('aufbewahrung_jahre', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(String(jahre));
}

/** Archivierte Klassen, deren Archivierung länger als die Aufbewahrungsfrist zurückliegt. Nur ein Vorschlag, gelöscht wird nie automatisch. */
export function klassenZumLoeschen(db, heute) {
  const grenze = minusJahre(heute, leseAufbewahrungJahre(db));
  return db
    .prepare('SELECT id, name, archiviert_am AS archiviertAm FROM klasse WHERE archiviert_am IS NOT NULL AND archiviert_am < ? ORDER BY name')
    .all(grenze);
}

/** Zuletzt geöffnete Klasse (beim Start wieder ausgewählt). null, wenn nicht gesetzt oder gelöscht. */
export function leseLetzteKlasse(db) {
  const w = db.prepare("SELECT wert FROM einstellung WHERE schluessel = 'letzte_klasse'").get()?.wert;
  if (!w) return null;
  return db.prepare('SELECT id FROM klasse WHERE id = ?').get(Number(w))?.id ?? null;
}

export function setzeLetzteKlasse(db, klasseId) {
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  db.prepare("INSERT INTO einstellung (schluessel, wert) VALUES ('letzte_klasse', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(String(klasseId));
}
