import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveDataDir } from '../src/config.js';
import { openDb } from '../src/db.js';
import {
  legeKlasseAn, benenneKlasseUm, archiviereKlasse, listeKlassen, loescheKlasse,
  listeSchueler, loescheSchueler, vorschauImport, fuehreImportDurch,
} from '../src/repo.js';

const CSV = 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nHuber-Steiner;Maximilian;2\nMüller;Sophie;3\n';

function neueDb() {
  return openDb(':memory:');
}

test('Datenordner: NOTEN_DATA_DIR hat Vorrang, sonst ./dev-data', () => {
  assert.equal(resolveDataDir({ NOTEN_DATA_DIR: '/x/y' }), '/x/y');
  assert.match(resolveDataDir({}), /dev-data$/);
});

test('Schema: Fremdschlüssel sind aktiv, secure_delete ist an', () => {
  const db = neueDb();
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(db.pragma('secure_delete', { simple: true }), 1);
});

test('Schema enthält nur die erlaubten personenbezogenen Spalten (Datenminimierung)', () => {
  const db = neueDb();
  const spalten = db.prepare("SELECT name FROM pragma_table_info('schueler')").all().map((r) => r.name).sort();
  assert.deepEqual(spalten, ['id', 'katalognummer', 'klasse_id', 'nachname', 'vorname']);
});

test('Klassen anlegen, umbenennen, archivieren, auflisten', () => {
  const db = neueDb();
  const id = legeKlasseAn(db, '2AHIT');
  benenneKlasseUm(db, id, '2BHIT');
  assert.deepEqual(listeKlassen(db).map((k) => [k.name, k.archiviert]), [['2BHIT', false]]);
  archiviereKlasse(db, id, '2026-07-01');
  assert.equal(listeKlassen(db)[0].archiviert, true);
  assert.equal(listeKlassen(db, { archiviert: false }).length, 0);
});

test('Klassenname muss nicht leer und eindeutig sein', () => {
  const db = neueDb();
  legeKlasseAn(db, '2AHIT');
  assert.throws(() => legeKlasseAn(db, '  '), /Klassenname/);
  assert.throws(() => legeKlasseAn(db, '2AHIT'), /existiert bereits/);
});

test('Import-Vorschau: erkennt Schüler, Fehler, Duplikate in Datei und Klasse', () => {
  const db = neueDb();
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, CSV));

  const v = vorschauImport(db, klasse, 'Nachname;Vorname\nGruber;Lena\nNeu;Person\n;Fehler\nNeu;Person\n');
  assert.deepEqual(v.schueler.map((s) => [s.zeile, s.duplikat]), [[2, true], [3, false], [5, true]]);
  assert.equal(v.fehler.length, 1);
  assert.equal(v.fehler[0].zeile, 4);
});

test('Import fügt neue Schüler hinzu und lässt vorhandene unverändert', () => {
  const db = neueDb();
  const klasse = legeKlasseAn(db, '2AHIT');
  const r1 = fuehreImportDurch(db, klasse, vorschauImport(db, klasse, CSV));
  assert.deepEqual([r1.hinzugefuegt, r1.uebersprungen], [3, 0]);
  const vorher = listeSchueler(db, klasse);

  // gleiche Namen, aber andere Katalognummer: bestehender Eintrag bleibt unverändert
  const csv2 = 'Nachname;Vorname;Katalognummer\nGruber;Lena;99\nWagner;Jonas;4\n';
  const r2 = fuehreImportDurch(db, klasse, vorschauImport(db, klasse, csv2));
  assert.deepEqual([r2.hinzugefuegt, r2.uebersprungen], [1, 1]);
  const nachher = listeSchueler(db, klasse);
  assert.equal(nachher.length, 4);
  assert.deepEqual(nachher.find((s) => s.nachname === 'Gruber'), vorher.find((s) => s.nachname === 'Gruber'));
});

test('Import ohne Fehler-Abbruch: fehlerhafte Zeilen werden nicht importiert, Rest schon', () => {
  const db = neueDb();
  const klasse = legeKlasseAn(db, '2AHIT');
  const r = fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname\nA;B\n;C\nD;E\n'));
  assert.equal(r.hinzugefuegt, 2);
});

test('Import mit Pflichtspaltenfehler ändert nichts', () => {
  const db = neueDb();
  const klasse = legeKlasseAn(db, '2AHIT');
  const r = fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Klasse\nA;1\n'));
  assert.equal(r.hinzugefuegt, 0);
  assert.equal(listeSchueler(db, klasse).length, 0);
});

test('Gleiche Namen in verschiedenen Klassen sind erlaubt', () => {
  const db = neueDb();
  const a = legeKlasseAn(db, '2AHIT');
  const b = legeKlasseAn(db, '2BHIT');
  fuehreImportDurch(db, a, vorschauImport(db, a, CSV));
  const v = vorschauImport(db, b, CSV);
  assert.equal(v.schueler.filter((s) => s.duplikat).length, 0);
});

test('Schüler und Klasse sind sortiert nach Katalognummer, dann Nachname', () => {
  const db = neueDb();
  const k = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, k, vorschauImport(db, k, 'Nachname;Vorname;Katalognummer\nZ;A;2\nY;B;1\nM;C;\nA;D;\n'));
  assert.deepEqual(listeSchueler(db, k).map((s) => s.nachname), ['Y', 'Z', 'A', 'M']);
});

// --- Löschen (Definition of Done) -------------------------------------------------

function mitAbhaengigenDaten(db) {
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, CSV));
  const [s1, s2] = listeSchueler(db, klasse);
  const lf = db.prepare("INSERT INTO leistungsfeststellung (klasse_id, art, datum, bezeichnung) VALUES (?, 'Schularbeit', '2026-10-01', 'SA 1')").run(klasse).lastInsertRowid;
  for (const s of [s1, s2]) {
    db.prepare('INSERT INTO note (leistungsfeststellung_id, schueler_id, note, kommentar) VALUES (?, ?, 2, ?)').run(lf, s.id, 'Kommentar');
    db.prepare("INSERT INTO mitarbeit (schueler_id, datum, wert, notiz) VALUES (?, '2026-10-02', '+', 'Notiz')").run(s.id);
  }
  return { klasse, s1, s2, lf };
}

test('Noten nur 1–5, Mitarbeit nur + ~ –', () => {
  const db = neueDb();
  const { s1, lf } = mitAbhaengigenDaten(db);
  assert.throws(() => db.prepare('INSERT INTO note (leistungsfeststellung_id, schueler_id, note) VALUES (?, ?, 6)').run(lf, s1.id));
  assert.throws(() => db.prepare('INSERT INTO note (leistungsfeststellung_id, schueler_id, note) VALUES (?, ?, 2.5)').run(lf, s1.id));
  assert.throws(() => db.prepare("INSERT INTO mitarbeit (schueler_id, datum, wert) VALUES (?, '2026-10-03', '++')").run(s1.id));
  assert.throws(() => db.prepare("INSERT INTO leistungsfeststellung (klasse_id, art, datum, bezeichnung) VALUES (1, 'Quiz', '2026-10-03', 'x')").run());
});

test('Schüler löschen: kein Datensatz mit dieser ID mehr, Noten/Mitarbeit weg, andere bleiben', () => {
  const db = neueDb();
  const { klasse, s1, s2 } = mitAbhaengigenDaten(db);
  loescheSchueler(db, s1.id);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM schueler WHERE id = ?').get(s1.id).c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM note WHERE schueler_id = ?').get(s1.id).c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM mitarbeit WHERE schueler_id = ?').get(s1.id).c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM note WHERE schueler_id = ?').get(s2.id).c, 1);
  assert.equal(listeSchueler(db, klasse).length, 2);
});

test('Klasse löschen: Klasse, Schüler, Leistungsfeststellungen, Noten, Mitarbeit weg', () => {
  const db = neueDb();
  const { klasse } = mitAbhaengigenDaten(db);
  const andere = legeKlasseAn(db, '3CHIT');
  loescheKlasse(db, klasse);
  for (const t of ['klasse', 'schueler', 'leistungsfeststellung', 'note', 'mitarbeit']) {
    const erwartet = t === 'klasse' ? 1 : 0;
    assert.equal(db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, erwartet, t);
  }
  assert.equal(listeKlassen(db)[0].id, andere);
});

test('Löschen ist endgültig: Name steht danach nicht mehr in der Datenbankdatei', () => {
  const dir = mkdtempSync(join(tmpdir(), 'noten-test-'));
  try {
    const db = openDb(join(dir, 'noten.db'));
    const klasse = legeKlasseAn(db, '2AHIT');
    fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname\nEindeutigerTestnachname;Vorname\n'));
    db.close();
    const db2 = openDb(join(dir, 'noten.db'));
    const [s] = listeSchueler(db2, klasse);
    loescheSchueler(db2, s.id);
    db2.close();
    for (const f of readdirSync(dir)) {
      assert.ok(!readFileSync(join(dir, f)).includes('EindeutigerTestnachname'), `Rest in ${f}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Datenbankfehler enthalten keine Namen', () => {
  const db = neueDb();
  const k = legeKlasseAn(db, '2AHIT');
  assert.throws(() => loescheSchueler(db, 9999), (e) => !/Gruber/.test(e.message) && /nicht gefunden/.test(e.message));
  assert.throws(() => loescheKlasse(db, 9999), /nicht gefunden/);
  void k;
});

test('Datenbankdatei ist nur für den eigenen Benutzer lesbar (0600)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'noten-test-'));
  try {
    openDb(join(dir, 'noten.db')).close();
    assert.equal(statSync(join(dir, 'noten.db')).mode & 0o077, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
