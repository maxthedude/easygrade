import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch, archiviereKlasse, loescheSchueler } from '../src/repo.js';
import { fuegeMitarbeitHinzu, legeLeistungsfeststellungAn, setzeNote, notenUebersicht } from '../src/leistung.js';
import { exportKlasseCsv, erstelleSicherung, stelleWiederHer, auskunftSchueler, auskunftHtml, EXPORT_HINWEIS } from '../src/export.js';
import { klassenZumLoeschen, leseAufbewahrungJahre, setzeAufbewahrungJahre } from '../src/aufbewahrung.js';

function aufbau() {
  const db = openDb(':memory:');
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\n=Evil;Hans;2\nÖzdemir;Emre;3\n'));
  const [a, b, c] = listeSchueler(db, klasse);
  const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Schularbeit', datum: '2026-10-01', bezeichnung: 'SA; "1"' });
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 2, kommentar: 'gut <b>' });
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: c.id, note: 4 });
  for (const w of ['+', '+', '–']) fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: w, notiz: 'n' });
  return { db, klasse, lf, a, b, c };
}

test('CSV-Export: BOM, Semikolon, CRLF, Umlaute, Anführungszeichen korrekt escaped', () => {
  const { db, klasse } = aufbau();
  const csv = exportKlasseCsv(db, klasse);
  assert.ok(csv.startsWith('﻿'), 'BOM fehlt');
  const zeilen = csv.slice(1).split('\r\n');
  assert.equal(zeilen[0].split(';')[0], 'Katalognummer');
  assert.match(zeilen[0], /"SA; ""1"" \(Schularbeit, 01\.10\.2026\)"/);
  assert.match(zeilen[0], /Mitarbeit \+;Mitarbeit ~;Mitarbeit –$/);
  assert.equal(zeilen[1], '1;Gruber;Lena;2;2;0;1');
  assert.ok(zeilen[3].startsWith('3;Özdemir;Emre;4;0;0;0'));
});

test('CSV-Export: Zellen, die mit = + - @ beginnen, werden gegen Formelinjektion entschärft', () => {
  const { db, klasse } = aufbau();
  const csv = exportKlasseCsv(db, klasse);
  assert.match(csv, /2;'=Evil;Hans;/);
  assert.doesNotMatch(csv, /;=Evil/);
});

test('Sicherung: JSON enthält alle Daten und lässt sich vollständig wiederherstellen', () => {
  const { db, klasse } = aufbau();
  archiviereKlasse(db, legeKlasseAn(db, '1XHIT'), '2025-01-01');
  setzeAufbewahrungJahre(db, 3);
  const sicherung = JSON.parse(JSON.stringify(erstelleSicherung(db)));

  const neu = openDb(':memory:');
  legeKlasseAn(neu, 'Altlast'); // wird beim Wiederherstellen ersetzt
  stelleWiederHer(neu, sicherung);

  assert.deepEqual(erstelleSicherung(neu), erstelleSicherung(db));
  assert.equal(leseAufbewahrungJahre(neu), 3);
  assert.deepEqual(notenUebersicht(neu, klasse), notenUebersicht(db, klasse));
  assert.equal(neu.prepare("SELECT COUNT(*) c FROM klasse WHERE name='Altlast'").get().c, 0);
});

test('Wiederherstellung: ungültige Datei ändert nichts und nennt keine Daten', () => {
  const { db } = aufbau();
  const vorher = JSON.stringify(erstelleSicherung(db));
  assert.throws(() => stelleWiederHer(db, { version: 99 }), /Sicherung/);
  assert.throws(() => stelleWiederHer(db, null), /Sicherung/);
  const kaputt = JSON.parse(vorher);
  kaputt.noten[0].note = 9; // verletzt CHECK-Constraint mitten in der Wiederherstellung
  assert.throws(() => stelleWiederHer(db, kaputt), (e) => !/Gruber|Lena/.test(e.message));
  assert.equal(JSON.stringify(erstelleSicherung(db)), vorher);
});

test('Auskunft nach Art. 15 DSGVO: alle Daten der Person, keine Daten anderer', () => {
  const { db, a, c } = aufbau();
  const auskunft = auskunftSchueler(db, a.id);
  assert.equal(auskunft.schueler.nachname, 'Gruber');
  assert.equal(auskunft.klasse, '2AHIT');
  assert.equal(auskunft.noten.length, 1);
  assert.equal(auskunft.noten[0].note, 2);
  assert.equal(auskunft.mitarbeit.length, 3);
  assert.doesNotMatch(JSON.stringify(auskunft), /zdemir/);
  assert.equal(auskunftSchueler(db, c.id).mitarbeit.length, 0);
  assert.throws(() => auskunftSchueler(db, 9999), /nicht gefunden/);
});

test('Auskunft als HTML: druckbar, Inhalte escaped, keine externen Ressourcen, keine Skripte', () => {
  const { db, a } = aufbau();
  const html = auskunftHtml(auskunftSchueler(db, a.id));
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /gut &lt;b&gt;/);
  assert.doesNotMatch(html, /<b>/);
  assert.doesNotMatch(html, /https?:\/\/|<script|src=|<link/i);
  assert.match(html, /Gruber/);
});

test('Export-Hinweis auf personenbezogene Daten ist vorhanden', () => {
  assert.match(EXPORT_HINWEIS, /personenbezogene Daten/);
});

test('Nach dem Löschen enthält weder Sicherung noch Auskunft den Schüler', () => {
  const { db, a } = aufbau();
  loescheSchueler(db, a.id);
  assert.doesNotMatch(JSON.stringify(erstelleSicherung(db)), /Gruber/);
  assert.throws(() => auskunftSchueler(db, a.id), /nicht gefunden/);
});

test('Aufbewahrung: Standard 1 Jahr, einstellbar, nur ganze Zahlen ≥ 1', () => {
  const db = openDb(':memory:');
  assert.equal(leseAufbewahrungJahre(db), 1);
  setzeAufbewahrungJahre(db, 2);
  assert.equal(leseAufbewahrungJahre(db), 2);
  for (const falsch of [0, -1, 1.5, 'x']) assert.throws(() => setzeAufbewahrungJahre(db, falsch), /Aufbewahrungsfrist/);
});

test('Aufbewahrung: nur archivierte Klassen älter als die Frist werden zum Löschen vorgeschlagen', () => {
  const db = openDb(':memory:');
  const alt = legeKlasseAn(db, 'alt');
  const neu = legeKlasseAn(db, 'neu');
  const grenze = legeKlasseAn(db, 'grenze');
  legeKlasseAn(db, 'aktiv');
  archiviereKlasse(db, alt, '2025-11-30');
  archiviereKlasse(db, neu, '2026-06-01');
  archiviereKlasse(db, grenze, '2025-12-01');
  const vorschlag = klassenZumLoeschen(db, '2026-12-01').map((k) => k.name);
  assert.deepEqual(vorschlag, ['alt']);
  setzeAufbewahrungJahre(db, 2);
  assert.deepEqual(klassenZumLoeschen(db, '2026-12-01'), []);
  assert.deepEqual(klassenZumLoeschen(db, '2027-12-02').map((k) => k.name), ['alt', 'grenze']);
});
