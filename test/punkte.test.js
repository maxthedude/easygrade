import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import {
  legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch, loescheSchueler, loescheKlasse,
} from '../src/repo.js';
import { legeLeistungsfeststellungAn, loescheLeistungsfeststellung, setzeNote, notenUebersicht } from '../src/leistung.js';
import {
  legeAufgabeAn, aendereAufgabe, loescheAufgabe, ordneAufgaben, uebernehmeAufgaben, listeAufgaben,
  setzePunkte, setzeFehlt, setzeSchluessel, setzeSchluesselAutomatisch, wendeVorlageAn, leseSchluessel, punkteUebersicht, auswertung,
} from '../src/punkte.js';
import { berechneNote } from '../src/notenberechnung.js';
import { legeVorlageAn, aendereVorlage, standardVorlage } from '../src/vorlagen.js';
import { berechneNotenvorschlag } from '../src/notenvorschlag.js';
import { exportKlasseCsv, erstelleSicherung, stelleWiederHer, auskunftSchueler, auskunftHtml } from '../src/export.js';

function aufbau() {
  const db = openDb(':memory:');
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nWagner;Jonas;2\nMüller;Sophie;3\n'));
  const [a, b, c] = listeSchueler(db, klasse);
  const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Schularbeit', datum: '2026-10-01', bezeichnung: 'SA 1' });
  const a1 = legeAufgabeAn(db, lf, { bezeichnung: '1', maxPunkte: 10 });
  const a2 = legeAufgabeAn(db, lf, { bezeichnung: '2', maxPunkte: 20 });
  const note = (s) => notenUebersicht(db, klasse).schueler.find((x) => x.id === s.id).noten[lf];
  const punkte = (s, p1, p2) => { setzePunkte(db, { aufgabeId: a1, schuelerId: s.id, punkte: p1 }); setzePunkte(db, { aufgabeId: a2, schuelerId: s.id, punkte: p2 }); };
  return { db, klasse, a, b, c, lf, a1, a2, note, punkte };
}

// --- Aufgaben --------------------------------------------------------------------------

test('Aufgaben: anlegen, Maximalpunkte summieren, Reihenfolge nach Anlage', () => {
  const { db, lf } = aufbau();
  assert.deepEqual(listeAufgaben(db, lf).map((x) => [x.bezeichnung, x.maxPunkte, x.position]), [['1', 10, 1], ['2', 20, 2]]);
  assert.equal(leseSchluessel(db, lf).maxPunkte, 30);
});

test('Aufgaben-Validierung: Bezeichnung, Maximalpunkte > 0 in Halbpunkten, unbekannte Leistungsfeststellung', () => {
  const { db, lf } = aufbau();
  for (const falsch of [0, -1, 1.3, 'x', null, NaN, undefined]) {
    assert.throws(() => legeAufgabeAn(db, lf, { bezeichnung: 'x', maxPunkte: falsch }), /Maximalpunkte/, String(falsch));
  }
  assert.throws(() => legeAufgabeAn(db, lf, { bezeichnung: ' ', maxPunkte: 5 }), /Bezeichnung/);
  assert.throws(() => legeAufgabeAn(db, 9999, { bezeichnung: 'x', maxPunkte: 5 }), /nicht gefunden/);
  assert.equal(legeAufgabeAn(db, lf, { bezeichnung: 'halb', maxPunkte: 2.5 }) > 0, true);
});

test('Aufgaben sortieren', () => {
  const { db, lf, a1, a2 } = aufbau();
  ordneAufgaben(db, lf, [a2, a1]);
  assert.deepEqual(listeAufgaben(db, lf).map((x) => x.id), [a2, a1]);
  assert.throws(() => ordneAufgaben(db, lf, [a1]), /Aufgaben/);
});

test('Aufgaben aus anderer Leistungsfeststellung derselben Klasse übernehmen (nur Struktur)', () => {
  const { db, klasse, a, lf, a1 } = aufbau();
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 5 });
  const lf2 = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-11-01', bezeichnung: 'T1' });
  assert.equal(uebernehmeAufgaben(db, lf2, lf), 2);
  assert.deepEqual(listeAufgaben(db, lf2).map((x) => [x.bezeichnung, x.maxPunkte]), [['1', 10], ['2', 20]]);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte WHERE aufgabe_id IN (SELECT id FROM aufgabe WHERE leistungsfeststellung_id = ?)').get(lf2).c, 0);
  const andere = legeKlasseAn(db, '3BHIT');
  const lf3 = legeLeistungsfeststellungAn(db, { klasseId: andere, art: 'Test', datum: '2026-11-01', bezeichnung: 'x' });
  assert.throws(() => uebernehmeAufgaben(db, lf3, lf), /Klasse/);
});

// --- Punkte -----------------------------------------------------------------------------

test('Punkte werden je Aufgabe gespeichert und unverändert zurückgegeben (auch Halbpunkte)', () => {
  const { db, lf, a, a1, a2 } = aufbau();
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 7.5 });
  setzePunkte(db, { aufgabeId: a2, schuelerId: a.id, punkte: 0 });
  const z = punkteUebersicht(db, lf).schueler.find((s) => s.id === a.id);
  assert.deepEqual(z.punkte, { [a1]: 7.5, [a2]: 0 });
  assert.equal(z.gesamt, 7.5);
});

test('Punkte: Komma-Schreibweise wird akzeptiert', () => {
  const { db, lf, a, a1 } = aufbau();
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: '8,5' });
  assert.equal(punkteUebersicht(db, lf).schueler.find((s) => s.id === a.id).punkte[a1], 8.5);
});

test('Punkte-Validierung: negativ, über Maximum, kein Halbpunkt, Text, unbekannte IDs', () => {
  const { db, a, a1 } = aufbau();
  for (const falsch of [-1, 10.5, 11, 0.3, 'abc', NaN, Infinity, '1,2,3', undefined]) {
    assert.throws(() => setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: falsch }), /Punkte/, String(falsch));
  }
  assert.throws(() => setzePunkte(db, { aufgabeId: 9999, schuelerId: a.id, punkte: 1 }), /nicht gefunden/);
  assert.throws(() => setzePunkte(db, { aufgabeId: a1, schuelerId: 9999, punkte: 1 }), /nicht gefunden/);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte').get().c, 0);
});

test('Punkte für Schüler einer anderen Klasse werden abgelehnt', () => {
  const { db, a1 } = aufbau();
  const andere = legeKlasseAn(db, '3BHIT');
  fuehreImportDurch(db, andere, vorschauImport(db, andere, 'Nachname;Vorname\nFremd;Person\n'));
  const [fremd] = listeSchueler(db, andere);
  assert.throws(() => setzePunkte(db, { aufgabeId: a1, schuelerId: fremd.id, punkte: 1 }), /Klasse/);
});

test('Punkte null entfernt den Eintrag (nicht erfasst)', () => {
  const { db, a, a1 } = aufbau();
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 3 });
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: null });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte').get().c, 0);
});

test('Maximum senken unter erfassten Wert wird abgelehnt, sonst erlaubt', () => {
  const { db, a, a1 } = aufbau();
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 8 });
  assert.throws(() => aendereAufgabe(db, a1, { maxPunkte: 7.5 }), /Maximalpunkte/);
  assert.equal(listeAufgaben(db, db.prepare('SELECT leistungsfeststellung_id l FROM aufgabe WHERE id = ?').get(a1).l)[0].maxPunkte, 10);
  aendereAufgabe(db, a1, { maxPunkte: 8, bezeichnung: '1a' });
  assert.equal(db.prepare('SELECT bezeichnung FROM aufgabe WHERE id = ?').get(a1).bezeichnung, '1a');
});

// --- Notenschlüssel -----------------------------------------------------------------------

test('Erste Aufgabe: Schlüssel kommt automatisch aus der Standardvorlage und wächst mit den Aufgaben', () => {
  const { db, klasse } = aufbau();
  const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-11-01', bezeichnung: 'T' });
  assert.equal(leseSchluessel(db, lf).grenzen, null);
  legeAufgabeAn(db, lf, { bezeichnung: '1', maxPunkte: 10 });
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [9, 7.5, 6.5, 5.5]);
  legeAufgabeAn(db, lf, { bezeichnung: '2', maxPunkte: 20 });
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [26.5, 22.5, 19, 15.5]);
  assert.equal(leseSchluessel(db, lf).automatisch, true);
});

test('Schlüssel in Punkten: Bereiche und Prozentwerte werden angezeigt', () => {
  const { db, lf } = aufbau();
  assert.deepEqual(leseSchluessel(db, lf).bereiche, [
    { note: 1, von: 26.5, bis: 30, prozent: 88.3 },
    { note: 2, von: 22.5, bis: 26, prozent: 75 },
    { note: 3, von: 19, bis: 22, prozent: 63.3 },
    { note: 4, von: 15.5, bis: 18.5, prozent: 51.7 },
    { note: 5, von: 0, bis: 15, prozent: 0 },
  ]);
});

test('Note aus Punkten: genau auf der Grenze gibt die bessere Note; 15 von 30 ist Note 5, 15,5 Note 4', () => {
  const g = [26.5, 22.5, 19, 15.5];
  const erwartet = [[30, 1], [26.5, 1], [26, 2], [22.5, 2], [22, 3], [19, 3], [18.5, 4], [15.5, 4], [15, 5], [0, 5]];
  for (const [punkte, note] of erwartet) assert.equal(berechneNote(g, punkte), note, `${punkte} Punkte`);
});

test('Schlüssel manuell setzen: Validierung (Halbpunkte, absteigend, > 0, ≤ Maximum, vier Werte)', () => {
  const { db, lf } = aufbau();
  for (const falsch of [[26.5, 22.5, 19], [22, 26, 19, 15], [26, 22, 19, 19], [26, 22, 19, 0], [31, 22, 19, 15], [26.3, 22, 19, 15], [26, 22, 19, 'x'], null]) {
    assert.throws(() => setzeSchluessel(db, lf, falsch), /Schlüssel/, JSON.stringify(falsch));
  }
  setzeSchluessel(db, lf, [27, 24, 21, 16]);
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [27, 24, 21, 16]);
  assert.equal(leseSchluessel(db, lf).automatisch, false);
});

test('Schlüssel ohne Aufgaben wird abgelehnt', () => {
  const { db, klasse } = aufbau();
  const leer = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-11-01', bezeichnung: 'leer' });
  assert.throws(() => setzeSchluessel(db, leer, [4, 3, 2, 1]), /Aufgaben/);
});

test('Manueller Schlüssel bleibt bei Aufgabenänderung; Änderung über das Maximum hinaus wird abgelehnt', () => {
  const { db, lf, a2 } = aufbau();
  setzeSchluessel(db, lf, [27, 24, 21, 16]);
  legeAufgabeAn(db, lf, { bezeichnung: '3', maxPunkte: 10 });
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [27, 24, 21, 16]);
  assert.throws(() => aendereAufgabe(db, a2, { maxPunkte: 1 }), /Schlüssel/); // Maximum würde 21 < 27
  assert.equal(listeAufgaben(db, lf).find((x) => x.id === a2).maxPunkte, 20);
});

test('„Neu aus Vorlage“: Vorlage anwenden kopiert die Zahlen, spätere Vorlagenänderung ändert nichts', () => {
  const { db, lf } = aufbau();
  const v = legeVorlageAn(db, { name: 'Streng', grenzen: [{ prozent: 90, modus: 'ab' }, { prozent: 80, modus: 'ab' }, { prozent: 70, modus: 'ab' }, { prozent: 60, modus: 'mehr_als' }] });
  wendeVorlageAn(db, lf, v);
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [27, 24, 21, 18.5]);
  assert.equal(leseSchluessel(db, lf).automatisch, false);
  aendereVorlage(db, v, { grenzen: [{ prozent: 50, modus: 'ab' }, { prozent: 40, modus: 'ab' }, { prozent: 30, modus: 'ab' }, { prozent: 20, modus: 'ab' }] });
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [27, 24, 21, 18.5]);
  assert.throws(() => wendeVorlageAn(db, lf, 9999), /nicht gefunden/);
});

test('Automatischer Schlüssel folgt der Standardvorlage der Zeit des Berechnens', () => {
  const { db, lf } = aufbau();
  const v = standardVorlage(db).id;
  aendereVorlage(db, v, { grenzen: [{ prozent: 90, modus: 'ab' }, { prozent: 80, modus: 'ab' }, { prozent: 70, modus: 'ab' }, { prozent: 60, modus: 'ab' }] });
  const neu = legeLeistungsfeststellungAn(db, { klasseId: db.prepare('SELECT klasse_id k FROM leistungsfeststellung WHERE id = ?').get(lf).k, art: 'Test', datum: '2026-11-01', bezeichnung: 'N' });
  legeAufgabeAn(db, neu, { bezeichnung: '1', maxPunkte: 10 });
  assert.deepEqual(leseSchluessel(db, neu).grenzen, [9, 8, 7, 6]);
});

// --- Note aus Punkten ---------------------------------------------------------------------

test('Note wird erst berechnet, wenn alle Aufgaben erfasst sind; fehlt eine Punktzahl, verschwindet sie', () => {
  const { db, a, a1, a2, note } = aufbau();
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 10 });
  assert.equal(note(a), undefined);
  setzePunkte(db, { aufgabeId: a2, schuelerId: a.id, punkte: 20 });
  assert.deepEqual([note(a).note, note(a).quelle], [1, 'berechnet']);
  setzePunkte(db, { aufgabeId: a2, schuelerId: a.id, punkte: null });
  assert.equal(note(a), undefined);
});

test('Note folgt Punkteänderungen und dem Schlüssel', () => {
  const { db, lf, a, punkte, note } = aufbau();
  punkte(a, 5, 10); // 15 von 30 → 5
  assert.equal(note(a).note, 5);
  punkte(a, 5.5, 10); // 15,5 → 4
  assert.equal(note(a).note, 4);
  setzeSchluessel(db, lf, [28, 24, 20, 14]);
  assert.equal(note(a).note, 4); // 15,5 ≥ 14
  setzeSchluessel(db, lf, [28, 24, 20, 16]);
  assert.equal(note(a).note, 5);
});

test('Manuelle Note hat Vorrang und bleibt; Zurücksetzen (Note null) stellt die berechnete wieder her', () => {
  const { db, lf, a, punkte, note } = aufbau();
  punkte(a, 10, 20);
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 3, kommentar: 'Absprache' });
  assert.deepEqual([note(a).note, note(a).quelle], [3, 'manuell']);
  punkte(a, 0, 0);
  setzeSchluessel(db, lf, [28, 24, 20, 14]);
  assert.deepEqual([note(a).note, note(a).quelle, note(a).kommentar], [3, 'manuell', 'Absprache']);
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: null });
  assert.deepEqual([note(a).note, note(a).quelle], [5, 'berechnet']);
});

test('Schlüsseländerung berechnet nur „berechnet“ neu, „manuell“ bleibt', () => {
  const { db, lf, a, b, punkte, note } = aufbau();
  punkte(a, 8, 17); // 25 → 2
  punkte(b, 8, 17);
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: b.id, note: 1 });
  setzeSchluessel(db, lf, [29, 27, 25.5, 20]);
  assert.equal(note(a).note, 4); // 25 ≥ 20, < 25,5
  assert.equal(note(b).note, 1);
});

test('Ohne Aufgaben bleibt alles wie bisher: Noten direkt, Quelle manuell', () => {
  const { db, klasse, a } = aufbau();
  const lf2 = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Mündlich', datum: '2026-11-02', bezeichnung: 'M' });
  setzeNote(db, { leistungsfeststellungId: lf2, schuelerId: a.id, note: 2 });
  assert.equal(notenUebersicht(db, klasse).schueler[0].noten[lf2].quelle, 'manuell');
  setzeNote(db, { leistungsfeststellungId: lf2, schuelerId: a.id, note: null });
  assert.equal(notenUebersicht(db, klasse).schueler[0].noten[lf2], undefined);
});

test('Aufgabe löschen: Punkte weg, Note wird neu berechnet bzw. entfernt', () => {
  const { db, a, a1, a2, punkte, note } = aufbau();
  punkte(a, 10, 20);
  assert.equal(note(a).note, 1);
  loescheAufgabe(db, a2);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte WHERE aufgabe_id = ?').get(a2).c, 0);
  assert.equal(note(a).note, 1); // 10 von 10
  loescheAufgabe(db, a1); // keine Aufgaben mehr: Schlüssel weg, berechnete Note weg
  assert.equal(note(a), undefined);
  assert.throws(() => loescheAufgabe(db, 9999), /nicht gefunden/);
});

// --- Fehlt ----------------------------------------------------------------------------------

test('Fehlt: entfernt Punkte und Note, blockiert Eingaben, lässt sich zurücknehmen', () => {
  const { db, lf, a, a1, punkte, note } = aufbau();
  punkte(a, 10, 20);
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: a.id, fehlt: true });
  assert.equal(note(a), undefined);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte WHERE schueler_id = ?').get(a.id).c, 0);
  assert.throws(() => setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 1 }), /fehlt/);
  assert.throws(() => setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 2 }), /fehlt/);
  assert.equal(punkteUebersicht(db, lf).schueler.find((s) => s.id === a.id).fehlt, true);
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: a.id, fehlt: false });
  setzePunkte(db, { aufgabeId: a1, schuelerId: a.id, punkte: 1 });
});

test('Fehlt bei manueller Note: Note wird ebenfalls entfernt; Fehlt zählt nicht im Notenvorschlag', () => {
  const { db, klasse, lf, a } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 2 });
  assert.equal(berechneNotenvorschlag(db, klasse, '2026-12-01').schueler.find((s) => s.schuelerId === a.id).vorschlag, 2);
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: a.id, fehlt: true });
  assert.equal(berechneNotenvorschlag(db, klasse, '2026-12-01').schueler.find((s) => s.schuelerId === a.id).vorschlag, null);
});

// --- Auswertung -------------------------------------------------------------------------------

test('Auswertung: Notenspiegel, Durchschnittsnote, Ø-Punkte und Lösungsquote je Aufgabe', () => {
  const { db, lf, a, b, c, a1, a2, punkte } = aufbau();
  punkte(a, 10, 20); // 30 → 1
  punkte(b, 6, 10); // 16 → 4
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: c.id, fehlt: true });
  const w = auswertung(db, lf);
  assert.deepEqual(w.notenspiegel, { 1: 1, 2: 0, 3: 0, 4: 1, 5: 0 });
  assert.equal(w.durchschnittsnote, 2.5);
  assert.equal(w.anzahlFehlt, 1);
  assert.deepEqual(w.aufgaben.find((x) => x.id === a1), { id: a1, bezeichnung: '1', maxPunkte: 10, anzahl: 2, durchschnitt: 8, loesungsquote: 80 });
  assert.deepEqual(w.aufgaben.find((x) => x.id === a2), { id: a2, bezeichnung: '2', maxPunkte: 20, anzahl: 2, durchschnitt: 15, loesungsquote: 75 });
});

test('Auswertung ohne Daten: keine Durchschnitte', () => {
  const { db, lf } = aufbau();
  const w = auswertung(db, lf);
  assert.equal(w.durchschnittsnote, null);
  assert.equal(w.aufgaben[0].durchschnitt, null);
});

test('Notenvorschlag nutzt berechnete Noten wie jede andere Note', () => {
  const { db, klasse, a, punkte } = aufbau();
  punkte(a, 10, 20);
  assert.equal(berechneNotenvorschlag(db, klasse, '2026-12-01').schueler.find((s) => s.schuelerId === a.id).vorschlag, 1);
});

// --- Löschen --------------------------------------------------------------------------------------

test('Schüler löschen entfernt Punkte und Fehlt-Einträge; Klasse löschen entfernt Aufgaben und Punkte', () => {
  const { db, klasse, lf, a, b, punkte } = aufbau();
  punkte(a, 5, 5);
  punkte(b, 5, 5);
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: listeSchueler(db, klasse)[2].id, fehlt: true });
  loescheSchueler(db, a.id);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte WHERE schueler_id = ?').get(a.id).c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte').get().c, 2);
  loescheSchueler(db, listeSchueler(db, klasse)[1].id);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM fehlt').get().c, 0);
  loescheKlasse(db, klasse);
  for (const t of ['aufgabe', 'punkte', 'fehlt', 'note', 'leistungsfeststellung']) {
    assert.equal(db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, 0, t);
  }
});

test('Löschen ist endgültig: Name steht nicht mehr in der Datenbankdatei (mit Punkten)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'noten-test-'));
  try {
    const db = openDb(join(dir, 'noten.db'));
    const klasse = legeKlasseAn(db, '2AHIT');
    fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname\nEindeutigerPunktenachname;Vorname\n'));
    const [s] = listeSchueler(db, klasse);
    const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-10-01', bezeichnung: 'T' });
    const aufg = legeAufgabeAn(db, lf, { bezeichnung: '1', maxPunkte: 10 });
    setzePunkte(db, { aufgabeId: aufg, schuelerId: s.id, punkte: 5 });
    loescheSchueler(db, s.id);
    db.close();
    for (const f of readdirSync(dir)) assert.ok(!readFileSync(join(dir, f)).includes('EindeutigerPunktenachname'), f);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- Sicherung, Auskunft, Export, Migration --------------------------------------------------------

function mitAllem() {
  const x = aufbau();
  x.punkte(x.a, 8, 17.5);
  x.punkte(x.b, 3, 4);
  setzeNote(x.db, { leistungsfeststellungId: x.lf, schuelerId: x.b.id, note: 3 });
  setzeFehlt(x.db, { leistungsfeststellungId: x.lf, schuelerId: x.c.id, fehlt: true });
  legeVorlageAn(x.db, { name: 'Test streng', grenzen: [{ prozent: 90, modus: 'ab' }, { prozent: 80, modus: 'ab' }, { prozent: 70, modus: 'ab' }, { prozent: 60, modus: 'mehr_als' }] });
  return x;
}

test('Sicherung enthält Aufgaben, Punkte, Schlüssel, Quelle, Fehlt und Vorlagen und stellt alles wieder her', () => {
  const { db, klasse, lf } = mitAllem();
  const sicherung = JSON.parse(JSON.stringify(erstelleSicherung(db)));
  assert.equal(sicherung.version, 4);
  assert.ok(sicherung.aufgaben.length === 2 && sicherung.punkte.length === 4 && sicherung.fehlt.length === 1 && sicherung.vorlagen.length === 2);
  const neu = openDb(':memory:');
  stelleWiederHer(neu, sicherung);
  assert.deepEqual(erstelleSicherung(neu), erstelleSicherung(db));
  assert.deepEqual(punkteUebersicht(neu, lf), punkteUebersicht(db, lf));
  assert.deepEqual(leseSchluessel(neu, lf), leseSchluessel(db, lf));
  assert.deepEqual(notenUebersicht(neu, klasse), notenUebersicht(db, klasse));
});

test('Alte Sicherung (Version 1, ohne Aufgaben) lässt sich wiederherstellen; Standardvorlage ist danach da', () => {
  const alt = openDb(':memory:');
  const k = legeKlasseAn(alt, 'Alt');
  fuehreImportDurch(alt, k, vorschauImport(alt, k, 'Nachname;Vorname\nA;B\n'));
  const s = JSON.parse(JSON.stringify(erstelleSicherung(alt)));
  s.version = 1;
  for (const key of ['aufgaben', 'punkte', 'fehlt', 'vorlagen']) delete s[key];
  const neu = openDb(':memory:');
  stelleWiederHer(neu, s);
  assert.equal(listeSchueler(neu, k).length, 1);
  assert.equal(standardVorlage(neu).name, 'Standard');
});

test('Migration: Datenbank mit altem Schema wird erweitert, Daten bleiben, Noten gelten als manuell', () => {
  const dir = mkdtempSync(join(tmpdir(), 'noten-mig-'));
  try {
    const roh = new Database(join(dir, 'noten.db'));
    roh.exec(`
      CREATE TABLE klasse (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, archiviert_am TEXT);
      CREATE TABLE schueler (id INTEGER PRIMARY KEY, klasse_id INTEGER NOT NULL REFERENCES klasse(id) ON DELETE CASCADE, nachname TEXT NOT NULL, vorname TEXT NOT NULL, katalognummer INTEGER);
      CREATE TABLE leistungsfeststellung (id INTEGER PRIMARY KEY, klasse_id INTEGER NOT NULL REFERENCES klasse(id) ON DELETE CASCADE, art TEXT NOT NULL CHECK (art IN ('Schularbeit','Test','Mündlich','Projekt','Sonstiges')), datum TEXT NOT NULL, bezeichnung TEXT NOT NULL);
      CREATE TABLE note (id INTEGER PRIMARY KEY, leistungsfeststellung_id INTEGER NOT NULL REFERENCES leistungsfeststellung(id) ON DELETE CASCADE, schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE, note INTEGER NOT NULL CHECK (note IN (1,2,3,4,5)), kommentar TEXT, UNIQUE (leistungsfeststellung_id, schueler_id));
      CREATE TABLE mitarbeit (id INTEGER PRIMARY KEY, schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE, datum TEXT NOT NULL, wert TEXT NOT NULL CHECK (wert IN ('+','~','–')), notiz TEXT);
      CREATE TABLE einstellung (schluessel TEXT PRIMARY KEY, wert TEXT NOT NULL);
      INSERT INTO klasse (id, name) VALUES (1, 'Alt');
      INSERT INTO schueler VALUES (1, 1, 'Gruber', 'Lena', 1);
      INSERT INTO leistungsfeststellung VALUES (1, 1, 'Test', '2026-10-01', 'T');
      INSERT INTO note VALUES (1, 1, 1, 2, 'k');
    `);
    roh.close();
    const db = openDb(join(dir, 'noten.db'));
    const n = notenUebersicht(db, 1).schueler[0].noten[1];
    assert.deepEqual([n.note, n.kommentar, n.quelle], [2, 'k', 'manuell']);
    assert.equal(standardVorlage(db).name, 'Standard');
    const lf = db.prepare('SELECT * FROM leistungsfeststellung WHERE id = 1').get();
    assert.ok('grenze_1' in lf && 'schluessel_auto' in lf);
    db.close();
    openDb(join(dir, 'noten.db')).close(); // zweites Öffnen ändert nichts und schlägt nicht fehl
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Auskunft: Punkte je Aufgabe, Schlüssel und Fehlt nur für diese Person', () => {
  const { db, a, c } = mitAllem();
  const ausk = auskunftSchueler(db, a.id);
  assert.deepEqual(ausk.punkte.map((p) => [p.aufgabe, p.maxPunkte, p.punkte]), [['1', 10, 8], ['2', 20, 17.5]]);
  assert.deepEqual(ausk.notenschluessel[0].grenzen, [26.5, 22.5, 19, 15.5]);
  assert.equal(ausk.noten[0].quelle, 'berechnet');
  assert.doesNotMatch(JSON.stringify(ausk), /Wagner|Müller/);
  assert.equal(auskunftSchueler(db, c.id).fehlt.length, 1);
  const html = auskunftHtml(ausk);
  assert.match(html, /17,5/);
  assert.doesNotMatch(html, /https?:\/\/|<script|src=/i);
});

test('CSV-Export: Spalten je Aufgabe, Gesamtpunkte, Note; Dezimalkomma', () => {
  const { db, klasse } = mitAllem();
  const zeilen = exportKlasseCsv(db, klasse).slice(1).split('\r\n');
  const kopf = zeilen[0].split(';');
  assert.deepEqual(kopf.slice(3, 7), ['SA 1 – Aufgabe 1 (max. 10)', 'SA 1 – Aufgabe 2 (max. 20)', 'SA 1 – Gesamtpunkte (max. 30)', 'SA 1 (Schularbeit, 01.10.2026)']);
  assert.deepEqual(zeilen[1].split(';').slice(0, 7), ['1', 'Gruber', 'Lena', '8', '17,5', '25,5', '2']);
  assert.deepEqual(zeilen[2].split(';').slice(3, 7), ['3', '4', '7', '3']); // manuelle Note 3 bei 7 Punkten
  assert.deepEqual(zeilen[3].split(';').slice(3, 7), ['', '', '', '']); // fehlt
});

test('Zurück auf „automatisch“: Schlüssel folgt wieder der Standardvorlage', () => {
  const { db, lf } = aufbau();
  setzeSchluessel(db, lf, [27, 24, 21, 16]);
  setzeSchluesselAutomatisch(db, lf);
  assert.deepEqual(leseSchluessel(db, lf).grenzen, [26.5, 22.5, 19, 15.5]);
  assert.equal(leseSchluessel(db, lf).automatisch, true);
});

// --- Leistungsfeststellung löschen --------------------------------------------------------------

test('Leistungsfeststellung löschen: Aufgaben, Punkte, Noten, Fehlt und Schlüssel verschwinden, andere bleiben', () => {
  const { db, klasse, a, b, lf, punkte } = aufbau();
  const andere = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-10-05', bezeichnung: 'Test 1' });
  setzeNote(db, { leistungsfeststellungId: andere, schuelerId: a.id, note: 2 });
  punkte(a, 10, 20);
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: b.id, fehlt: true });
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 3, kommentar: 'manuell' });

  loescheLeistungsfeststellung(db, lf);

  const anzahl = (sql) => db.prepare(sql).get(lf).c;
  assert.equal(anzahl('SELECT COUNT(*) c FROM leistungsfeststellung WHERE id = ?'), 0);
  assert.equal(anzahl('SELECT COUNT(*) c FROM aufgabe WHERE leistungsfeststellung_id = ?'), 0);
  assert.equal(anzahl('SELECT COUNT(*) c FROM fehlt WHERE leistungsfeststellung_id = ?'), 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte').get().c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM note WHERE leistungsfeststellung_id = ?').get(lf).c, 0);
  const uebersicht = notenUebersicht(db, klasse);
  assert.deepEqual(uebersicht.leistungen.map((l) => l.id), [andere]);
  assert.equal(uebersicht.schueler.find((x) => x.id === a.id).noten[andere].note, 2);
});

test('Leistungsfeststellung löschen: unbekannte ID wird abgelehnt, zweites Löschen ebenso', () => {
  const { db, lf } = aufbau();
  assert.throws(() => loescheLeistungsfeststellung(db, 9999), /nicht gefunden/);
  loescheLeistungsfeststellung(db, lf);
  assert.throws(() => loescheLeistungsfeststellung(db, lf), /nicht gefunden/);
});

test('Leistungsfeststellung löschen: Punktwerte stehen danach nicht mehr in der Datei (VACUUM)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lf-loeschen-'));
  try {
    const pfad = join(dir, 'x.db');
    const db = openDb(pfad);
    const klasse = legeKlasseAn(db, '2AHIT');
    fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname\nZzyzxquell;Lena\n'));
    const [s] = listeSchueler(db, klasse);
    const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-10-01', bezeichnung: 'Qwertzuiop' });
    const au = legeAufgabeAn(db, lf, { bezeichnung: 'Aufgabenmarke', maxPunkte: 10 });
    setzePunkte(db, { aufgabeId: au, schuelerId: s.id, punkte: 7.5 });
    setzeNote(db, { leistungsfeststellungId: lf, schuelerId: s.id, note: 2, kommentar: 'Kommentarmarke' });
    loescheLeistungsfeststellung(db, lf);
    db.close();
    for (const f of readdirSync(dir)) {
      const inhalt = readFileSync(join(dir, f)).toString('latin1');
      assert.equal(inhalt.includes('Qwertzuiop'), false, f);
      assert.equal(inhalt.includes('Aufgabenmarke'), false, f);
      assert.equal(inhalt.includes('Kommentarmarke'), false, f);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- Negative Noten: mehr als die Hälfte? --------------------------------------------------------

test('Negativ-Bilanz: „mehr als die Hälfte negativ“ bei Schularbeit; genau die Hälfte zählt nicht', () => {
  const { db, klasse, lf, a, b, c, punkte } = aufbau();
  assert.deepEqual(auswertung(db, lf).negativ, { anzahl: 0, von: 0, prozent: null, mehrAlsHaelfte: false });
  punkte(a, 10, 20); // 1
  punkte(b, 0, 0); // 5
  assert.deepEqual(auswertung(db, lf).negativ, { anzahl: 1, von: 2, prozent: 50, mehrAlsHaelfte: false }); // genau die Hälfte
  punkte(c, 1, 1); // 5
  assert.deepEqual(auswertung(db, lf).negativ, { anzahl: 2, von: 3, prozent: 66.7, mehrAlsHaelfte: true });
  const spalte = notenUebersicht(db, klasse).leistungen.find((l) => l.id === lf);
  assert.deepEqual(spalte.negativ, { anzahl: 2, von: 3, prozent: 66.7, mehrAlsHaelfte: true });
});

test('Negativ-Bilanz: fehlende Schüler zählen nicht mit; manuelle Noten zählen; nur Schularbeit und Test lösen den Hinweis aus', () => {
  const { db, klasse, lf, a, b, c, punkte } = aufbau();
  punkte(a, 0, 0); // 5
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: b.id, note: 5 }); // manuell
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: c.id, note: 2 });
  assert.equal(auswertung(db, lf).negativ.mehrAlsHaelfte, true); // 2 von 3
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: b.id, fehlt: true });
  assert.deepEqual(auswertung(db, lf).negativ, { anzahl: 1, von: 2, prozent: 50, mehrAlsHaelfte: false });
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: b.id, fehlt: false });
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: b.id, note: 5 });

  const andere = (art) => {
    const id = legeLeistungsfeststellungAn(db, { klasseId: klasse, art, datum: '2026-10-02', bezeichnung: art });
    for (const s of [a, b]) setzeNote(db, { leistungsfeststellungId: id, schuelerId: s.id, note: 5 });
    return notenUebersicht(db, klasse).leistungen.find((l) => l.id === id).negativ;
  };
  assert.equal(andere('Test').mehrAlsHaelfte, true);
  assert.deepEqual(andere('Projekt'), { anzahl: 2, von: 2, prozent: 100, mehrAlsHaelfte: false });
});

test('UX: Negativ-Hinweis in Auswertung und Notenübersicht', () => {
  const lies = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
  assert.match(lies('views/leistung.js'), /negativHinweis\(a\.negativ\)/);
  assert.match(lies('views/noten.js'), /negativPlakette\(l\.negativ\)/);
  const n = lies('negativ.js');
  for (const text of ['mehrAlsHaelfte', 'Mehr als die Hälfte negativ', 'negativ (']) assert.ok(n.includes(text), text);
});
