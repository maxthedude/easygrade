// Übersicht der Stundenmitarbeit einer Klasse nach Unterrichtstagen: an welchen Tagen wurde
// für wen welche Mitarbeit eingetragen und wer war abwesend. Nur Lesen, nichts wird gespeichert.
import { heuteIso, istIsoDatum } from './datum.js';
import { EingabeFehler } from './fehler.js';
import { MITARBEIT_WERTE } from './leistung.js';
import { listeSchueler } from './repo.js';
import { schuljahrVon, leseJahreseinstellung, tagDanach } from './jahresuebersicht.js';

export const ZEITRAEUME = ['sem1', 'sem2', 'jahr'];

const leereSumme = () => Object.fromEntries(MITARBEIT_WERTE.map((w) => [w, 0]));

/**
 * Mitarbeit der Klasse im gewählten Zeitraum des aktuellen Schuljahres.
 * zeitraum: 'sem1' | 'sem2' | 'jahr'; ohne Angabe das Semester, in dem „heute“ liegt.
 * Ergebnis: Tage mit Einträgen (chronologisch) und je Schüler seine Einträge in diesem Zeitraum.
 */
export function mitarbeitNachStunden(db, klasseId, { zeitraum, heute = heuteIso() } = {}) {
  if (!istIsoDatum(heute)) throw new EingabeFehler('Ungültiges Datum (erwartet JJJJ-MM-TT).');
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  const { halbjahrBis } = leseJahreseinstellung(db, heute);
  const schuljahr = schuljahrVon(heute);
  const z = zeitraum ?? (heute <= halbjahrBis ? 'sem1' : 'sem2');
  const bereiche = {
    sem1: [schuljahr.von, halbjahrBis],
    sem2: [tagDanach(halbjahrBis), schuljahr.bis],
    jahr: [schuljahr.von, schuljahr.bis],
  };
  if (!bereiche[z]) throw new EingabeFehler('Ungültiger Zeitraum (erlaubt: sem1, sem2, jahr).');
  const [von, bis] = bereiche[z];

  const eintraege = db.prepare(
    `SELECT m.id, m.schueler_id s, m.datum, m.wert, m.notiz FROM mitarbeit m
     JOIN schueler sc ON sc.id = m.schueler_id
     WHERE sc.klasse_id = ? AND m.datum BETWEEN ? AND ?
     ORDER BY m.datum, m.id`,
  ).all(klasseId, von, bis);

  const abwesenheiten = db.prepare(
    `SELECT a.schueler_id s, a.datum FROM abwesenheit a
     JOIN schueler sc ON sc.id = a.schueler_id
     WHERE sc.klasse_id = ? AND a.datum BETWEEN ? AND ?`,
  ).all(klasseId, von, bis);

  // Ein Tag erscheint, sobald es Mitarbeit oder eine Abwesenheit gibt.
  const stunden = new Map();
  const stunde = (datum) => {
    if (!stunden.has(datum)) stunden.set(datum, { datum, anzahl: 0, summe: leereSumme(), abwesend: 0 });
    return stunden.get(datum);
  };
  for (const e of eintraege) {
    const st = stunde(e.datum);
    st.anzahl++;
    st.summe[e.wert]++;
  }
  for (const a of abwesenheiten) stunde(a.datum).abwesend++;

  return {
    zeitraum: z,
    von,
    bis,
    halbjahrBis,
    stunden: [...stunden.values()].sort((x, y) => x.datum.localeCompare(y.datum)),
    schueler: listeSchueler(db, klasseId).map((s) => {
      const meine = eintraege.filter((e) => e.s === s.id);
      const summe = leereSumme();
      for (const e of meine) summe[e.wert]++;
      return {
        id: s.id, nachname: s.nachname, vorname: s.vorname, katalognummer: s.katalognummer,
        summe,
        abwesend: abwesenheiten.filter((a) => a.s === s.id).map((a) => a.datum).sort(),
        eintraege: meine.map((e) => ({ id: e.id, datum: e.datum, wert: e.wert, notiz: e.notiz })),
      };
    }),
  };
}
