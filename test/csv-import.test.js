import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSchuelerCsv } from '../src/csv-import.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('erkennt Semikolon als Trennzeichen', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\nGruber;Lena\n');
  assert.equal(r.trennzeichen, ';');
  assert.deepEqual(r.schueler.map((s) => [s.nachname, s.vorname]), [['Gruber', 'Lena']]);
});

test('erkennt Komma als Trennzeichen', () => {
  const r = parseSchuelerCsv('Nachname,Vorname\nGruber,Lena\n');
  assert.equal(r.trennzeichen, ',');
  assert.equal(r.schueler.length, 1);
});

test('Komma innerhalb von Anführungszeichen zählt nicht als Trennzeichen', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\n"Gruber, jun.";Lena\n');
  assert.equal(r.schueler[0].nachname, 'Gruber, jun.');
});

test('entfernt UTF-8-BOM vor der Kopfzeile', () => {
  const r = parseSchuelerCsv('﻿Nachname;Vorname\nGruber;Lena\n');
  assert.equal(r.fehler.length, 0);
  assert.equal(r.schueler.length, 1);
});

test('Umlaute und ß bleiben erhalten, zerlegte Umlaute werden normalisiert (NFC)', () => {
  const zerlegt = 'Özdemir'; // O + kombinierendes Trema (macOS-Dateinamen/Exporte)
  const r = parseSchuelerCsv(`Nachname;Vorname\n${zerlegt};Emre\nGroß;Jörg\n`);
  assert.equal(r.schueler[0].nachname, 'Özdemir');
  assert.equal(r.schueler[0].nachname.length, 7);
  assert.equal(r.schueler[1].nachname, 'Groß');
  assert.equal(r.schueler[1].vorname, 'Jörg');
});

test('Doppelnamen mit Bindestrich und Leerzeichen bleiben ganz', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\nHuber-Steiner;Anna Maria\nvan der Berg;Jan\n');
  assert.deepEqual(r.schueler.map((s) => [s.nachname, s.vorname]), [
    ['Huber-Steiner', 'Anna Maria'],
    ['van der Berg', 'Jan'],
  ]);
});

test('leere Zeilen werden übersprungen, Zeilennummern bleiben echt', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\nGruber;Lena\n\n   \nWagner;Jonas\n');
  assert.equal(r.fehler.length, 0);
  assert.deepEqual(r.schueler.map((s) => s.zeile), [2, 5]);
});

test('Windows-Zeilenenden (CRLF) funktionieren', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\r\nGruber;Lena\r\nWagner;Jonas\r\n');
  assert.equal(r.schueler.length, 2);
  assert.equal(r.schueler[1].vorname, 'Jonas');
});

test('fehlende Pflichtspalte: Abbruch mit Fehlermeldung, keine Schüler', () => {
  const r = parseSchuelerCsv('Nachname;Klasse\nGruber;2AHIT\n');
  assert.equal(r.schueler.length, 0);
  assert.equal(r.fehler.length, 1);
  assert.match(r.fehler[0].grund, /Vorname/);
  assert.equal(r.fehler[0].zeile, 1);
});

test('leere Datei und Datei ohne Kopfzeile ergeben einen Fehler', () => {
  assert.equal(parseSchuelerCsv('').fehler.length, 1);
  assert.equal(parseSchuelerCsv('\n\n').fehler.length, 1);
});

test('Zeile mit leerem Nachnamen oder Vornamen ist fehlerhaft, mit Zeilennummer', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\nGruber;Lena\n;Anna\nWagner;\n');
  assert.equal(r.schueler.length, 1);
  assert.deepEqual(r.fehler.map((f) => f.zeile), [3, 4]);
});

test('Fehlermeldungen enthalten keine Namen oder Noten', () => {
  const r = parseSchuelerCsv('Nachname;Vorname;Katalognummer\n;Geheimvorname;1\nGeheimnachname;;x\nA;B;abc\n');
  assert.ok(r.fehler.length >= 3);
  for (const f of r.fehler) {
    assert.doesNotMatch(f.grund, /Geheim/);
    assert.doesNotMatch(f.grund, /abc/);
  }
});

test('Duplikate innerhalb der Datei werden markiert (Groß-/Kleinschreibung egal)', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\nGruber;Lena\nWagner;Jonas\ngruber;LENA\n');
  assert.equal(r.schueler.length, 3);
  assert.deepEqual(r.schueler.map((s) => s.duplikat), [false, false, true]);
});

test('Katalognummer ist optional und wird als Zahl gelesen', () => {
  const r = parseSchuelerCsv('Nachname;Vorname;Katalognummer\nGruber;Lena;12\nWagner;Jonas;\n');
  assert.equal(r.schueler[0].katalognummer, 12);
  assert.equal(r.schueler[1].katalognummer, null);
});

test('ungültige Katalognummer macht die Zeile fehlerhaft', () => {
  const r = parseSchuelerCsv('Nachname;Vorname;Katalognummer\nGruber;Lena;abc\nWagner;Jonas;0\n');
  assert.equal(r.schueler.length, 0);
  assert.deepEqual(r.fehler.map((f) => f.zeile), [2, 3]);
});

test('Spaltennamen: Groß-/Kleinschreibung und Leerraum egal', () => {
  const r = parseSchuelerCsv(' NACHNAME ; vorname \nGruber;Lena\n');
  assert.equal(r.schueler.length, 1);
});

test('WebUntis: „Langname“ gilt als Nachname', () => {
  const r = parseSchuelerCsv(fixture('webuntis-beispiel.csv'));
  assert.equal(r.fehler.length, 0);
  assert.deepEqual(r.schueler.map((s) => [s.nachname, s.vorname]), [
    ['Gruber', 'Lena'],
    ['Huber-Steiner', 'Maximilian'],
  ]);
});

test('Unbekannte Spalten werden nicht ins Ergebnis übernommen (Datenminimierung)', () => {
  const r = parseSchuelerCsv(fixture('webuntis-beispiel.csv'));
  for (const s of r.schueler) {
    assert.deepEqual(Object.keys(s).sort(), ['duplikat', 'katalognummer', 'nachname', 'vorname', 'zeile']);
  }
  assert.doesNotMatch(JSON.stringify(r), /2010|GruLe|3BHIT/);
});

test('Beispieldatei aus SPEC: 6 Zeilen gültig (davon 1 Duplikat), 1 fehlerhafte Zeile', () => {
  const r = parseSchuelerCsv(fixture('schueler-beispiel.csv'));
  assert.equal(r.schueler.length, 6);
  assert.deepEqual(r.fehler.map((f) => f.zeile), [8]);
  assert.deepEqual(r.schueler.filter((s) => s.duplikat).map((s) => s.zeile), [9]);
});

test('Felder mit Anführungszeichen und verdoppelten Anführungszeichen', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\n"O""Brien";"Sean"\n');
  assert.equal(r.schueler[0].nachname, 'O"Brien');
});

test('Leerraum um Werte wird entfernt', () => {
  const r = parseSchuelerCsv('Nachname;Vorname\n  Gruber ;  Lena \n');
  assert.deepEqual([r.schueler[0].nachname, r.schueler[0].vorname], ['Gruber', 'Lena']);
});

// --- Einfügen aus Excel (Zwischenablage) ----------------------------------------------

test('Tabulator wird als Trennzeichen erkannt (Excel-Zwischenablage)', () => {
  const r = parseSchuelerCsv('Nachname\tVorname\nGruber\tLena\n');
  assert.equal(r.trennzeichen, '\t');
  assert.equal(r.schueler.length, 1);
});

test('Dateiimport verlangt weiterhin eine Kopfzeile, auch bei Tabulator', () => {
  const r = parseSchuelerCsv('Gruber\tLena\nWagner\tJonas\n');
  assert.equal(r.schueler.length, 0);
  assert.match(r.fehler[0].grund, /Pflichtspalte/);
});

test('Einfügen ohne Kopfzeile: Spalten sind Nachname, Vorname, Katalognummer', () => {
  const r = parseSchuelerCsv('Gruber\tLena\t1\nHuber-Steiner\tMaximilian\t2\n', { kopfzeileOptional: true });
  assert.equal(r.fehler.length, 0);
  assert.deepEqual(r.schueler.map((s) => [s.zeile, s.nachname, s.vorname, s.katalognummer]), [
    [1, 'Gruber', 'Lena', 1],
    [2, 'Huber-Steiner', 'Maximilian', 2],
  ]);
});

test('Einfügen ohne Kopfzeile, nur zwei Spalten', () => {
  const r = parseSchuelerCsv('Gruber\tLena\nWagner\tJonas', { kopfzeileOptional: true });
  assert.deepEqual(r.schueler.map((s) => s.nachname), ['Gruber', 'Wagner']);
  assert.equal(r.schueler[0].katalognummer, null);
});

test('Einfügen MIT Kopfzeile (Langname/Vorname) wird weiterhin als Kopfzeile erkannt', () => {
  const r = parseSchuelerCsv('Langname\tVorname\nGruber\tLena\n', { kopfzeileOptional: true });
  assert.equal(r.schueler.length, 1);
  assert.equal(r.schueler[0].zeile, 2);
});

test('Einfügen: Excel-Zellen mit Anführungszeichen, CRLF und Leerzeilen am Ende', () => {
  const r = parseSchuelerCsv('"Gruber, jun."\tLena\r\nÖzdemir\tEmre\r\n\r\n', { kopfzeileOptional: true });
  assert.deepEqual(r.schueler.map((s) => s.nachname), ['Gruber, jun.', 'Özdemir']);
});

test('Einfügen: Zeile mit nur einer Spalte ist fehlerhaft (Vorname fehlt), Rest wird gelesen', () => {
  const r = parseSchuelerCsv('Gruber\nWagner\tJonas\n', { kopfzeileOptional: true });
  assert.equal(r.schueler.length, 1);
  assert.deepEqual(r.fehler.map((f) => f.zeile), [1]);
});

test('Einfügen: leerer Text ergibt einen Fehler', () => {
  assert.equal(parseSchuelerCsv('  \n', { kopfzeileOptional: true }).fehler.length, 1);
});
