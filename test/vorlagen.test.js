import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import {
  STANDARD_GRENZEN, berechneGrenzen, listeVorlagen, legeVorlageAn, aendereVorlage,
  loescheVorlage, setzeStandardVorlage, standardVorlage,
} from '../src/vorlagen.js';

const ab = (p) => ({ prozent: p, modus: 'ab' });
const mehrAls = (p) => ({ prozent: p, modus: 'mehr_als' });

test('Standardvorlage: 87,5 / 75 / 62,5 „ab“ und 50 „mehr als“', () => {
  assert.deepEqual(STANDARD_GRENZEN, [ab(87.5), ab(75), ab(62.5), mehrAls(50)]);
});

test('Mindestpunkte der Standardvorlage: 30, 40 und 31 Punkte', () => {
  assert.deepEqual(berechneGrenzen(STANDARD_GRENZEN, 30), [26.5, 22.5, 19, 15.5]);
  assert.deepEqual(berechneGrenzen(STANDARD_GRENZEN, 40), [35, 30, 25, 20.5]);
  assert.equal(berechneGrenzen(STANDARD_GRENZEN, 31)[3], 16); // mehr als 15,5
  assert.deepEqual(berechneGrenzen(STANDARD_GRENZEN, 10), [9, 7.5, 6.5, 5.5]);
});

test('„ab“ und „mehr als“ rechnen unterschiedlich', () => {
  const g = (modus) => berechneGrenzen([ab(90), ab(80), ab(70), { prozent: 50, modus }], 30)[3];
  assert.equal(g('ab'), 15);
  assert.equal(g('mehr_als'), 15.5);
});

test('Aufrunden auf Halbpunkte ohne Gleitkommafehler (70 % von 10 = 7, nicht 7,5)', () => {
  assert.deepEqual(berechneGrenzen([ab(90), ab(80), ab(70), ab(60)], 10), [9, 8, 7, 6]);
  assert.deepEqual(berechneGrenzen([ab(87.5), ab(75), ab(62.5), ab(50)], 40), [35, 30, 25, 20]);
});

test('Nicht darstellbare Schlüssel (zu wenige Punkte, mehr als 100 %) werden abgelehnt', () => {
  assert.throws(() => berechneGrenzen(STANDARD_GRENZEN, 2), /Punkte/);
  assert.throws(() => berechneGrenzen([ab(90), ab(80), ab(70), mehrAls(100)], 30), /Punkte/);
});

test('openDb legt genau eine Standardvorlage an', () => {
  const db = openDb(':memory:');
  const v = listeVorlagen(db);
  assert.equal(v.length, 1);
  assert.deepEqual([v[0].name, v[0].istStandard], ['Standard', true]);
  assert.deepEqual(v[0].grenzen, STANDARD_GRENZEN);
  assert.equal(standardVorlage(db).id, v[0].id);
});

test('Vorlage anlegen, ändern, umbenennen', () => {
  const db = openDb(':memory:');
  const id = legeVorlageAn(db, { name: 'Test streng', grenzen: [ab(90), ab(80), ab(70), mehrAls(60)] });
  assert.equal(listeVorlagen(db).find((v) => v.id === id).istStandard, false);
  aendereVorlage(db, id, { name: 'Test streng 2', grenzen: [ab(95), ab(85), ab(75), mehrAls(55)] });
  const v = listeVorlagen(db).find((x) => x.id === id);
  assert.equal(v.name, 'Test streng 2');
  assert.deepEqual(v.grenzen[0], ab(95));
});

test('Vorlagen-Validierung: Name, Eindeutigkeit, Prozentwerte, Modus', () => {
  const db = openDb(':memory:');
  const ok = [ab(90), ab(80), ab(70), ab(60)];
  assert.throws(() => legeVorlageAn(db, { name: ' ', grenzen: ok }), /Name/);
  assert.throws(() => legeVorlageAn(db, { name: 'standard', grenzen: ok }), /existiert bereits/);
  assert.throws(() => legeVorlageAn(db, { name: 'x', grenzen: [ab(80), ab(80), ab(70), ab(60)] }), /Prozent/);
  assert.throws(() => legeVorlageAn(db, { name: 'x', grenzen: [ab(70), ab(80), ab(70), ab(60)] }), /Prozent/);
  assert.throws(() => legeVorlageAn(db, { name: 'x', grenzen: [ab(101), ab(80), ab(70), ab(60)] }), /Prozent/);
  assert.throws(() => legeVorlageAn(db, { name: 'x', grenzen: [ab(90), ab(80), ab(70), ab(0)] }), /Prozent/);
  assert.throws(() => legeVorlageAn(db, { name: 'x', grenzen: [ab(90), ab(80), ab(70)] }), /Prozent/);
  assert.throws(() => legeVorlageAn(db, { name: 'x', grenzen: [ab(90), ab(80), ab(70), { prozent: 60, modus: 'egal' }] }), /Prozent/);
  assert.equal(listeVorlagen(db).length, 1);
});

test('Standard wechseln; Löschen: die letzte Vorlage bleibt, Standard geht auf eine andere über', () => {
  const db = openDb(':memory:');
  const erste = standardVorlage(db).id;
  const zweite = legeVorlageAn(db, { name: 'B', grenzen: [ab(90), ab(80), ab(70), ab(60)] });
  setzeStandardVorlage(db, zweite);
  assert.equal(standardVorlage(db).id, zweite);
  assert.equal(listeVorlagen(db).filter((v) => v.istStandard).length, 1);
  loescheVorlage(db, zweite);
  assert.equal(standardVorlage(db).id, erste);
  assert.throws(() => loescheVorlage(db, erste), /letzte/);
  assert.throws(() => loescheVorlage(db, 9999), /nicht gefunden/);
});
