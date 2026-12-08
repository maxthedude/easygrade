import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { heuteIso } from '../src/datum.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch } from '../src/repo.js';
import {
  fuegeMitarbeitHinzu, macheLetzteMitarbeitRueckgaengig, listeMitarbeit, mitarbeitSumme,
  legeLeistungsfeststellungAn, setzeNote, notenUebersicht,
} from '../src/leistung.js';

function aufbau() {
  const db = openDb(':memory:');
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nWagner;Jonas;2\n'));
  const [a, b] = listeSchueler(db, klasse);
  return { db, klasse, a, b };
}

test('Mitarbeit: ein Eintrag mit Wert, Datum (Standard: heute) und optionaler Notiz', () => {
  const { db, a } = aufbau();
  const heute = heuteIso();
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+' });
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '–', datum: '2026-09-15', notiz: 'Nachtrag' });
  const l = listeMitarbeit(db, a.id);
  assert.equal(l.length, 2);
  assert.ok(l.some((e) => e.datum === heute && e.wert === '+' && e.notiz === null));
  assert.ok(l.some((e) => e.datum === '2026-09-15' && e.notiz === 'Nachtrag'));
});

test('Mitarbeit: ungültiger Wert, ungültiges Datum, unbekannter Schüler werden abgelehnt', () => {
  const { db, a } = aufbau();
  assert.throws(() => fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '++' }), /Wert/);
  assert.throws(() => fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '31.12.2026' }), /Datum/);
  assert.throws(() => fuegeMitarbeitHinzu(db, { schuelerId: 9999, wert: '+' }), /nicht gefunden/);
});

test('Rückgängig: entfernt immer den zuletzt angelegten Eintrag, danach der davor', () => {
  const { db, a, b } = aufbau();
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+' });
  fuegeMitarbeitHinzu(db, { schuelerId: b.id, wert: '~' });
  const r1 = macheLetzteMitarbeitRueckgaengig(db);
  assert.equal(r1.schuelerId, b.id);
  assert.equal(listeMitarbeit(db, b.id).length, 0);
  assert.equal(macheLetzteMitarbeitRueckgaengig(db).schuelerId, a.id);
  assert.equal(macheLetzteMitarbeitRueckgaengig(db), null);
});

test('Mitarbeit-Summe pro Schüler', () => {
  const { db, a } = aufbau();
  for (const w of ['+', '+', '~', '–']) fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: w });
  assert.deepEqual(mitarbeitSumme(db, a.id), { '+': 2, '~': 1, '–': 1 });
});

test('Leistungsfeststellung: nur erlaubte Arten, Datum und Bezeichnung Pflicht', () => {
  const { db, klasse } = aufbau();
  const id = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Schularbeit', datum: '2026-10-01', bezeichnung: 'SA 1' });
  assert.ok(id > 0);
  assert.throws(() => legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Quiz', datum: '2026-10-01', bezeichnung: 'x' }), /Art/);
  assert.throws(() => legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: 'gestern', bezeichnung: 'x' }), /Datum/);
  assert.throws(() => legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-10-01', bezeichnung: ' ' }), /Bezeichnung/);
});

test('Noten: nur ganze Zahlen 1–5, Überschreiben möglich, null löscht', () => {
  const { db, klasse, a } = aufbau();
  const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-10-01', bezeichnung: 'T1' });
  for (const falsch of [0, 6, 2.5, '2-3', 'x', undefined]) {
    assert.throws(() => setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: falsch }), /Note/);
  }
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 3, kommentar: 'ok' });
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 2 });
  assert.equal(notenUebersicht(db, klasse).schueler[0].noten[lf].note, 2);
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: null });
  assert.equal(notenUebersicht(db, klasse).schueler[0].noten[lf], undefined);
});

test('Note für Schüler einer anderen Klasse wird abgelehnt', () => {
  const { db, klasse, a } = aufbau();
  const andere = legeKlasseAn(db, '3BHIT');
  const lf = legeLeistungsfeststellungAn(db, { klasseId: andere, art: 'Test', datum: '2026-10-01', bezeichnung: 'T1' });
  assert.throws(() => setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 1 }), /Klasse/);
  void klasse;
});

test('Notenübersicht: Tabelle Schüler × Leistungsfeststellungen, nach Datum sortiert', () => {
  const { db, klasse, a, b } = aufbau();
  const spaet = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-11-01', bezeichnung: 'Später' });
  const frueh = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Schularbeit', datum: '2026-10-01', bezeichnung: 'Früher' });
  setzeNote(db, { leistungsfeststellungId: frueh, schuelerId: b.id, note: 4 });
  const u = notenUebersicht(db, klasse);
  assert.deepEqual(u.leistungen.map((l) => l.bezeichnung), ['Früher', 'Später']);
  assert.deepEqual(u.schueler.map((s) => s.nachname), ['Gruber', 'Wagner']);
  assert.equal(u.schueler[1].noten[frueh].note, 4);
  assert.equal(u.schueler[0].noten[spaet], undefined);
});
