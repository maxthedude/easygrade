// Notenvorschlag aus Stundenmitarbeit und Leistungsfeststellungen, für einen Stichtag (Standard: heute).
// Das Ergebnis ist ein Vorschlag, keine Note, und wird nirgends gespeichert.
import { heuteIso, istIsoDatum } from './datum.js';
import { EingabeFehler } from './fehler.js';
import { ARTEN, MITARBEIT_WERTE } from './leistung.js';

/** Mitarbeit wird als Note gelesen: + = 1, ~ = 3, – = 5. */
export const MITARBEIT_NOTE = { '+': 1, '~': 3, '–': 5 };
export const STANDARD_GEWICHTUNG = { Schularbeit: 3, Test: 2, Mündlich: 2, Projekt: 2, Sonstiges: 1, Mitarbeit: 2 };
const SCHLUESSEL = [...ARTEN, 'Mitarbeit'];
const MAX_GEWICHT = 10;
const KEY = 'gewichtung';

const runde2 = (x) => Math.round(x * 100) / 100;

export function leseGewichtung(db) {
  const roh = db.prepare('SELECT wert FROM einstellung WHERE schluessel = ?').get(KEY)?.wert;
  let gespeichert = {};
  try { gespeichert = roh ? JSON.parse(roh) : {}; } catch { /* beschädigt: Standard */ }
  return Object.fromEntries(SCHLUESSEL.map((k) => [k, Number.isFinite(gespeichert[k]) ? gespeichert[k] : STANDARD_GEWICHTUNG[k]]));
}

/** Setzt einzelne Gewichte (nicht genannte bleiben). Erlaubt: 0 bis 10; mindestens ein Gewicht über 0. */
export function setzeGewichtung(db, aenderung) {
  const fehler = () => new EingabeFehler(`Ungültige Gewichtung (erlaubt: Zahlen von 0 bis ${MAX_GEWICHT} für ${SCHLUESSEL.join(', ')}; mindestens ein Gewicht über 0).`);
  if (!aenderung || typeof aenderung !== 'object' || Array.isArray(aenderung)) throw fehler();
  const neu = { ...leseGewichtung(db) };
  for (const [k, v] of Object.entries(aenderung)) {
    if (!SCHLUESSEL.includes(k) || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_GEWICHT) throw fehler();
    neu[k] = v;
  }
  if (Object.values(neu).every((v) => v === 0)) throw fehler();
  db.prepare('INSERT INTO einstellung (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert').run(KEY, JSON.stringify(neu));
}

export const rundeWert = runde2;
export const alsNote = (wert) => (wert === null ? null : Math.min(5, Math.max(1, Math.round(wert))));

/** Rechnet je Schüler alle Einträge von „von“ bis „bis“ (beide eingeschlossen). genau = ungerundeter Gesamtwert. */
export function berechneZeitraum(db, klasseId, von, bis, gewichtung) {
  const schueler = db.prepare('SELECT id, nachname, vorname, katalognummer FROM schueler WHERE klasse_id = ?').all(klasseId)
    .sort((a, b) => (a.katalognummer ?? Infinity) - (b.katalognummer ?? Infinity) || a.nachname.localeCompare(b.nachname, 'de-AT') || a.vorname.localeCompare(b.vorname, 'de-AT'));
  const noten = db.prepare(
    `SELECT n.schueler_id s, n.note, l.art FROM note n
     JOIN leistungsfeststellung l ON l.id = n.leistungsfeststellung_id
     WHERE l.klasse_id = ? AND l.datum BETWEEN ? AND ?`,
  ).all(klasseId, von, bis);
  const mitarbeit = db.prepare(
    `SELECT m.schueler_id s, m.wert FROM mitarbeit m
     JOIN schueler sc ON sc.id = m.schueler_id WHERE sc.klasse_id = ? AND m.datum BETWEEN ? AND ?`,
  ).all(klasseId, von, bis);

  return schueler.map((s) => {
    const meine = noten.filter((n) => n.s === s.id);
    const summe = Object.fromEntries(MITARBEIT_WERTE.map((w) => [w, 0]));
    for (const m of mitarbeit) if (m.s === s.id) summe[m.wert]++;
    const mAnzahl = MITARBEIT_WERTE.reduce((x, w) => x + summe[w], 0);
    const mDurchschnitt = mAnzahl ? MITARBEIT_WERTE.reduce((x, w) => x + summe[w] * MITARBEIT_NOTE[w], 0) / mAnzahl : null;

    let lGewicht = 0;
    let lSumme = 0;
    for (const n of meine) {
      lGewicht += gewichtung[n.art];
      lSumme += gewichtung[n.art] * n.note;
    }
    const lDurchschnitt = lGewicht > 0 ? lSumme / lGewicht : null;

    const mGewicht = mDurchschnitt !== null ? gewichtung.Mitarbeit : 0;
    const gesamt = lGewicht + mGewicht;
    return {
      schuelerId: s.id, nachname: s.nachname, vorname: s.vorname, katalognummer: s.katalognummer,
      mitarbeit: { anzahl: mAnzahl, summe, durchschnitt: mDurchschnitt === null ? null : runde2(mDurchschnitt) },
      leistungen: { anzahl: meine.length, durchschnitt: lDurchschnitt === null ? null : runde2(lDurchschnitt) },
      genau: gesamt > 0 ? (lSumme + mGewicht * (mDurchschnitt ?? 0)) / gesamt : null,
    };
  });
}

export function berechneNotenvorschlag(db, klasseId, stichtag = heuteIso()) {
  if (!istIsoDatum(stichtag)) throw new EingabeFehler('Ungültiges Datum (erwartet JJJJ-MM-TT).');
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  const gewichtung = leseGewichtung(db);
  return {
    stichtag,
    gewichtung,
    schueler: berechneZeitraum(db, klasseId, '0000-01-01', stichtag, gewichtung).map(({ genau, ...s }) => {
      const wert = genau === null ? null : runde2(genau);
      return { ...s, wert, vorschlag: alsNote(wert) };
    }),
  };
}
