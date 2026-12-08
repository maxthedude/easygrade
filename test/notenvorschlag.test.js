import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { heuteIso } from '../src/datum.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch } from '../src/repo.js';
import { fuegeMitarbeitHinzu, legeLeistungsfeststellungAn, setzeNote } from '../src/leistung.js';
import {
  STANDARD_GEWICHTUNG, leseGewichtung, setzeGewichtung, berechneNotenvorschlag,
} from '../src/notenvorschlag.js';
import { erstelleSicherung, stelleWiederHer } from '../src/export.js';

function aufbau() {
  const db = openDb(':memory:');
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nWagner;Jonas;2\n'));
  const [a, b] = listeSchueler(db, klasse);
  const lf = (art, datum = '2026-10-01') => legeLeistungsfeststellungAn(db, { klasseId: klasse, art, datum, bezeichnung: art });
  const mit = (s, wert, datum = '2026-10-02') => fuegeMitarbeitHinzu(db, { schuelerId: s.id, wert, datum });
  const vorschlag = (s, stichtag = '2026-12-01') => berechneNotenvorschlag(db, klasse, stichtag).schueler.find((x) => x.schuelerId === s.id);
  return { db, klasse, a, b, lf, mit, vorschlag };
}

test('Standardgewichtung: Schularbeit 3, Test/Mündlich/Projekt 2, Sonstiges 1, Mitarbeit 2', () => {
  const { db } = aufbau();
  assert.deepEqual(leseGewichtung(db), STANDARD_GEWICHTUNG);
  assert.deepEqual(STANDARD_GEWICHTUNG, { Schularbeit: 3, Test: 2, Mündlich: 2, Projekt: 2, Sonstiges: 1, Mitarbeit: 2 });
});

test('ohne Daten gibt es keinen Vorschlag', () => {
  const { a, vorschlag } = aufbau();
  const v = vorschlag(a);
  assert.equal(v.vorschlag, null);
  assert.equal(v.wert, null);
  assert.equal(v.mitarbeit.anzahl, 0);
  assert.equal(v.leistungen.anzahl, 0);
});

test('nur Mitarbeit: + = 1, ~ = 3, – = 5, Durchschnitt wird gerundet', () => {
  const { a, mit, vorschlag } = aufbau();
  mit(a, '+'); mit(a, '+'); mit(a, '–');
  const v = vorschlag(a);
  assert.equal(v.mitarbeit.durchschnitt, 2.33);
  assert.equal(v.wert, 2.33);
  assert.equal(v.vorschlag, 2);
  assert.deepEqual(v.mitarbeit.summe, { '+': 2, '~': 0, '–': 1 });
});

test('nur Leistungsfeststellungen: gewichtet nach Art', () => {
  const { db, a, lf, vorschlag } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf('Schularbeit'), schuelerId: a.id, note: 2 });
  setzeNote(db, { leistungsfeststellungId: lf('Test'), schuelerId: a.id, note: 4 });
  const v = vorschlag(a); // (2*3 + 4*2) / 5 = 2,8
  assert.equal(v.leistungen.durchschnitt, 2.8);
  assert.equal(v.wert, 2.8);
  assert.equal(v.vorschlag, 3);
  assert.equal(v.leistungen.anzahl, 2);
});

test('kombiniert: Mitarbeit zählt mit ihrem Gewicht einmal', () => {
  const { db, a, lf, mit, vorschlag } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf('Schularbeit'), schuelerId: a.id, note: 3 });
  mit(a, '+'); mit(a, '+'); mit(a, '+');
  const v = vorschlag(a); // (3*3 + 1*2) / 5 = 2,2
  assert.equal(v.wert, 2.2);
  assert.equal(v.vorschlag, 2);
});

test('Schüler werden getrennt berechnet, Schüler ohne Daten bekommen keinen Vorschlag', () => {
  const { db, a, b, lf, vorschlag } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf('Test'), schuelerId: a.id, note: 5 });
  assert.equal(vorschlag(a).vorschlag, 5);
  assert.equal(vorschlag(b).vorschlag, null);
});

test('Stichtag: spätere Einträge und Noten zählen nicht (tagesaktuell nachvollziehbar)', () => {
  const { db, a, lf, mit, vorschlag } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf('Schularbeit', '2026-10-01'), schuelerId: a.id, note: 1 });
  setzeNote(db, { leistungsfeststellungId: lf('Schularbeit', '2026-11-15'), schuelerId: a.id, note: 5 });
  mit(a, '–', '2026-11-20');
  assert.equal(vorschlag(a, '2026-10-31').wert, 1);
  assert.equal(vorschlag(a, '2026-10-31').mitarbeit.anzahl, 0);
  assert.equal(vorschlag(a, '2026-11-15').wert, 3); // Stichtag selbst zählt mit
  assert.equal(vorschlag(a, '2026-11-20').mitarbeit.anzahl, 1);
});

test('ohne Stichtag gilt heute', () => {
  const { db, klasse, a, mit } = aufbau();
  mit(a, '+', heuteIso());
  const r = berechneNotenvorschlag(db, klasse);
  assert.equal(r.stichtag, heuteIso());
  assert.equal(r.schueler.find((s) => s.schuelerId === a.id).vorschlag, 1);
});

test('ungültiger Stichtag oder unbekannte Klasse werden abgelehnt', () => {
  const { db, klasse } = aufbau();
  assert.throws(() => berechneNotenvorschlag(db, klasse, 'morgen'), /Datum/);
  assert.throws(() => berechneNotenvorschlag(db, 9999), /nicht gefunden/);
});

test('eigene Gewichtung ändert das Ergebnis, Gewicht 0 schließt eine Quelle aus', () => {
  const { db, a, lf, mit, vorschlag } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf('Schularbeit'), schuelerId: a.id, note: 4 });
  mit(a, '+');
  assert.equal(vorschlag(a).wert, 2.8); // (4*3 + 1*2) / 5
  setzeGewichtung(db, { Mitarbeit: 0 });
  assert.equal(vorschlag(a).wert, 4);
  setzeGewichtung(db, { Mitarbeit: 6, Schularbeit: 1 });
  assert.equal(leseGewichtung(db).Test, 2, 'nicht genannte Werte bleiben erhalten');
  assert.equal(vorschlag(a).wert, 1.43); // (4*1 + 1*6) / 7
});

test('Gewichtung wird validiert', () => {
  const { db } = aufbau();
  for (const falsch of [{ Test: -1 }, { Test: 'x' }, { Test: 11 }, { Quiz: 1 }, null, 'x']) {
    assert.throws(() => setzeGewichtung(db, falsch), /Gewichtung/, JSON.stringify(falsch));
  }
  const alleNull = { Schularbeit: 0, Test: 0, Mündlich: 0, Projekt: 0, Sonstiges: 0, Mitarbeit: 0 };
  assert.throws(() => setzeGewichtung(db, alleNull), /Gewichtung/);
  assert.deepEqual(leseGewichtung(db), STANDARD_GEWICHTUNG, 'fehlerhafte Eingaben ändern nichts');
});

test('Gewichtung ist Teil der Sicherung und wird wiederhergestellt', () => {
  const { db } = aufbau();
  setzeGewichtung(db, { Mitarbeit: 5 });
  const neu = openDb(':memory:');
  stelleWiederHer(neu, JSON.parse(JSON.stringify(erstelleSicherung(db))));
  assert.equal(leseGewichtung(neu).Mitarbeit, 5);
});

test('Ergebnis enthält nur Vorschlagsdaten, keine Kommentare oder Notizen', () => {
  const { db, a, lf, vorschlag } = aufbau();
  setzeNote(db, { leistungsfeststellungId: lf('Test'), schuelerId: a.id, note: 2, kommentar: 'GeheimerKommentar' });
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '2026-10-02', notiz: 'GeheimeNotiz' });
  assert.doesNotMatch(JSON.stringify(vorschlag(a)), /Geheim/);
});
