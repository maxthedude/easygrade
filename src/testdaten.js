// Erfundene Testdaten für die Entwicklung (./dev-data). Alle Namen sind frei erfunden und beginnen mit „Test“.
import { legeKlasseAn, vorschauImport, fuehreImportDurch, listeSchueler } from './repo.js';
import { legeLeistungsfeststellungAn, setzeNote, fuegeMitarbeitHinzu } from './leistung.js';
import { legeAufgabeAn, setzePunkte, setzeFehlt } from './punkte.js';

export const TESTKLASSE = 'TEST-1A';

const NAMEN = [
  ['Testmann', 'Alma'], ['Testfeld', 'Ben'], ['Testberg', 'Cora'], ['Testbach', 'David'],
  ['Testhofer', 'Ella'], ['Testner', 'Felix'], ['Testweg', 'Gina'], ['Testwald', 'Hugo'],
  ['Testmeier', 'Ida'], ['Testgruber', 'Jakob'], ['Teststein', 'Klara'], ['Testauer', 'Leo'],
];

/** Testdaten gehören nur in den Entwicklungsordner: nie anlegen, wenn NOTEN_DATA_DIR (echte Daten) gesetzt ist. */
export const testdatenErlaubt = (env = process.env) => !env.NOTEN_DATA_DIR;

export function legeTestdatenAn(db) {
  const klasse = legeKlasseAn(db, TESTKLASSE); // wirft, wenn die Klasse schon existiert
  const csv = 'Katalognummer;Nachname;Vorname\n' + NAMEN.map(([n, v], i) => `${i + 1};${n};${v}`).join('\n') + '\n';
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, csv));
  const schueler = listeSchueler(db, klasse);

  const sa = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Schularbeit', datum: '2026-10-08', bezeichnung: '1. Schularbeit' });
  const aufgaben = [['1', 8], ['2', 7], ['3', 15]].map(([bezeichnung, maxPunkte]) => ({ id: legeAufgabeAn(db, sa, { bezeichnung, maxPunkte }), maxPunkte }));
  schueler.forEach((s, i) => {
    if (i === 11) return setzeFehlt(db, { leistungsfeststellungId: sa, schuelerId: s.id, fehlt: true });
    aufgaben.forEach((a, j) => {
      const halbe = (i * 7 + j * 5 + 3) % (2 * a.maxPunkte + 1); // deterministisch, 0 bis Maximum in Halbpunkten
      setzePunkte(db, { aufgabeId: a.id, schuelerId: s.id, punkte: halbe / 2 });
    });
  });

  const test = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-11-12', bezeichnung: 'Vokabeltest' });
  schueler.forEach((s, i) => setzeNote(db, { leistungsfeststellungId: test, schuelerId: s.id, note: ((i * 3) % 5) + 1 }));

  const werte = ['+', '+', '~', '–', '+', '~'];
  schueler.forEach((s, i) => {
    for (let k = 0; k < 3 + (i % 3); k++) {
      fuegeMitarbeitHinzu(db, { schuelerId: s.id, wert: werte[(i + k) % werte.length], datum: `2026-11-${String(3 + k * 2).padStart(2, '0')}` });
    }
  });
  return klasse;
}
