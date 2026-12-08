import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { legeTestdatenAn, testdatenErlaubt, TESTKLASSE } from '../src/testdaten.js';
import { listeKlassen, listeSchueler } from '../src/repo.js';
import { punkteUebersicht } from '../src/punkte.js';
import { notenUebersicht } from '../src/leistung.js';
import { listeMitarbeit } from '../src/leistung.js';

test('Testdaten: Klasse mit 12 erfundenen Schülern, Schularbeit mit Aufgaben und Punkten, Test mit Noten, Mitarbeit', () => {
  const db = openDb(':memory:');
  const id = legeTestdatenAn(db);
  assert.deepEqual(listeKlassen(db).map((k) => k.name), [TESTKLASSE]);
  const schueler = listeSchueler(db, id);
  assert.equal(schueler.length, 12);
  assert.ok(schueler.every((s) => /^Test/.test(s.nachname)), 'Namen sind eindeutig als Testdaten erkennbar');

  const u = notenUebersicht(db, id);
  assert.equal(u.leistungen.length, 2);
  const sa = u.leistungen.find((l) => l.art === 'Schularbeit');
  assert.equal(sa.aufgabenAnzahl, 3);
  const pu = punkteUebersicht(db, sa.id);
  assert.equal(pu.schueler.filter((s) => s.fehlt).length, 1);
  assert.ok(pu.schueler.filter((s) => !s.fehlt).every((s) => s.vollstaendig && s.quelle === 'berechnet'));
  const noten = new Set(pu.schueler.map((s) => s.note).filter(Boolean));
  assert.ok(noten.size >= 3, 'verschiedene Noten vorhanden');
  assert.ok(schueler.some((s) => listeMitarbeit(db, s.id).length > 0));
});

test('Testdaten: zweites Anlegen wird abgelehnt (keine Doppelung)', () => {
  const db = openDb(':memory:');
  legeTestdatenAn(db);
  assert.throws(() => legeTestdatenAn(db), /existiert bereits/);
  assert.equal(listeKlassen(db).length, 1);
});

test('Testdaten dürfen nur in den Entwicklungsordner, nie in einen gesetzten NOTEN_DATA_DIR', () => {
  assert.equal(testdatenErlaubt({}), true);
  assert.equal(testdatenErlaubt({ NOTEN_DATA_DIR: '/irgendwo' }), false);
});
