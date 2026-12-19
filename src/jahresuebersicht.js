// Übersicht für Halbjahr und Schulschluss: beide Semester wie im Notenvorschlag, daraus eine Gesamtnote.
// Das Ergebnis ist ein Vorschlag, keine Note, und wird nirgends gespeichert.
import { heuteIso, istIsoDatum } from './datum.js';
import { EingabeFehler } from './fehler.js';
import { berechneZeitraum, leseGewichtung, rundeWert, alsNote } from './notenvorschlag.js';

export const STANDARD_ANTEIL_1 = 40; // Prozent; das 2. Semester zählt mit dem Rest, also mehr
const KEY_BIS = 'halbjahr_bis';
const KEY_ANTEIL = 'halbjahr_anteil1';

/** Österreichisches Schuljahr: 1. September bis 31. August. */
export function schuljahrVon(datum) {
  const jahr = Number(datum.slice(0, 4)) - (Number(datum.slice(5, 7)) >= 9 ? 0 : 1);
  return { von: `${jahr}-09-01`, bis: `${jahr + 1}-08-31` };
}

export const standardHalbjahr = (heute = heuteIso()) => `${schuljahrVon(heute).bis.slice(0, 4)}-02-15`;

function pruefeHalbjahr(datum) {
  if (!istIsoDatum(datum)) throw new EingabeFehler('Ungültiges Datum für das Halbjahr (erwartet JJJJ-MM-TT).');
  if ([7, 8, 9].includes(Number(datum.slice(5, 7)))) throw new EingabeFehler('Das Halbjahr kann nicht zwischen Juli und September enden.');
  return datum;
}

const lese = (db, schluessel) => db.prepare('SELECT wert FROM einstellung WHERE schluessel = ?').get(schluessel)?.wert;
const schreibe = (db, schluessel, wert) =>
  db.prepare('INSERT INTO einstellung (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert').run(schluessel, wert);

/** Ein gespeichertes Halbjahresdatum gilt nur im eigenen Schuljahr, danach wieder der Standard. */
export function leseJahreseinstellung(db, heute = heuteIso()) {
  const bis = lese(db, KEY_BIS);
  const anteil = Number(lese(db, KEY_ANTEIL) ?? STANDARD_ANTEIL_1);
  return {
    halbjahrBis: bis && istIsoDatum(bis) && schuljahrVon(bis).von === schuljahrVon(heute).von ? bis : standardHalbjahr(heute),
    anteil1: Number.isInteger(anteil) && anteil >= 0 && anteil <= 100 ? anteil : STANDARD_ANTEIL_1,
  };
}

export function setzeJahreseinstellung(db, { halbjahrBis, anteil1 } = {}) {
  if (halbjahrBis !== undefined) pruefeHalbjahr(halbjahrBis);
  if (anteil1 !== undefined && !(Number.isInteger(anteil1) && anteil1 >= 0 && anteil1 <= 100)) {
    throw new EingabeFehler('Der Anteil des 1. Semesters muss eine ganze Zahl von 0 bis 100 (Prozent) sein.');
  }
  if (halbjahrBis !== undefined) schreibe(db, KEY_BIS, halbjahrBis);
  if (anteil1 !== undefined) schreibe(db, KEY_ANTEIL, String(anteil1));
}

export const tagDanach = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

function gesamtnote(w1, w2, anteil1) {
  if (w1 === null && w2 === null) return { wert: null, note: null, basis: null };
  const basis = w1 === null ? 'nur2' : w2 === null ? 'nur1' : 'beide';
  const wert = rundeWert(basis === 'nur1' ? w1 : basis === 'nur2' ? w2 : (w1 * anteil1 + w2 * (100 - anteil1)) / 100);
  return { wert, note: alsNote(wert), basis };
}

export function berechneJahresuebersicht(db, klasseId, { halbjahrBis, heute = heuteIso() } = {}) {
  const einst = leseJahreseinstellung(db, heute);
  const bis = pruefeHalbjahr(halbjahrBis ?? einst.halbjahrBis);
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  const schuljahr = schuljahrVon(bis);
  const gewichtung = leseGewichtung(db);
  const erstes = berechneZeitraum(db, klasseId, schuljahr.von, bis, gewichtung);
  const zweites = berechneZeitraum(db, klasseId, tagDanach(bis), schuljahr.bis, gewichtung);
  const semester = ({ mitarbeit, leistungen, genau }) => {
    const wert = genau === null ? null : rundeWert(genau);
    return { mitarbeit, leistungen, wert, note: alsNote(wert) };
  };
  return {
    halbjahrBis: bis,
    schuljahr,
    anteil1: einst.anteil1,
    schueler: erstes.map((e, i) => {
      const z = zweites[i]; // gleiche Klasse, gleiche Reihenfolge
      return {
        schuelerId: e.schuelerId, nachname: e.nachname, vorname: e.vorname, katalognummer: e.katalognummer,
        semester1: semester(e), semester2: semester(z),
        gesamt: gesamtnote(e.genau, z.genau, einst.anteil1),
      };
    }),
  };
}
