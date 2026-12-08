import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch, loescheSchueler, loescheKlasse } from '../src/repo.js';
import { legeLeistungsfeststellungAn, notenUebersicht, loescheLeistungsfeststellung } from '../src/leistung.js';
import { setzeFehlt } from '../src/punkte.js';
import { erstelleSicherung, stelleWiederHer, auskunftSchueler, auskunftHtml } from '../src/export.js';
import {
  legeFruehwarnungAn, legeFruehwarnungenAn, aendereFruehwarnung, loescheFruehwarnung, listeFruehwarnungen,
  setzeAusgeteilt, setzeUnterschrift, unterschriftenUebersicht,
} from '../src/fruehwarnung.js';
import { startServer } from '../src/server.js';

function aufbau(pfad = ':memory:') {
  const db = openDb(pfad);
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nHuber;Max;2\nÖzdemir;Emre;3\n'));
  const [a, b, c] = listeSchueler(db, klasse);
  const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art: 'Test', datum: '2026-11-10', bezeichnung: '1. Test' });
  return { db, klasse, lf, a, b, c };
}

// --- Frühwarnung ------------------------------------------------------------------------------

test('Frühwarnung: anlegen, als zurück markieren, Markierung wieder entfernen', () => {
  const { db, klasse, a } = aufbau();
  const id = legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20', notiz: 'Mathematik' });
  let [f] = listeFruehwarnungen(db, klasse);
  assert.deepEqual([f.id, f.schuelerId, f.ausgeteiltAm, f.zurueckAm, f.zurueck, f.notiz], [id, a.id, '2026-11-20', null, false, 'Mathematik']);
  aendereFruehwarnung(db, id, { zurueckAm: '2026-11-24' });
  [f] = listeFruehwarnungen(db, klasse);
  assert.deepEqual([f.zurueckAm, f.zurueck, f.notiz], ['2026-11-24', true, 'Mathematik']);
  aendereFruehwarnung(db, id, { zurueckAm: null });
  assert.equal(listeFruehwarnungen(db, klasse)[0].zurueckAm, null);
});

test('Frühwarnung: offene stehen vor zurückgekommenen; mehrere je Schüler möglich', () => {
  const { db, klasse, a, b } = aufbau();
  const erste = legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20', zurueckAm: '2026-11-21' });
  legeFruehwarnungAn(db, { schuelerId: b.id, ausgeteiltAm: '2026-11-20' });
  legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2027-04-10' });
  const liste = listeFruehwarnungen(db, klasse);
  assert.deepEqual(liste.map((f) => [f.schuelerId, f.zurueck]), [[a.id, false], [b.id, false], [a.id, true]]);
  assert.equal(liste[2].id, erste);
});

test('Frühwarnung: ungültige Daten werden abgelehnt', () => {
  const { db, a } = aufbau();
  assert.throws(() => legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: null }), /Datum angeben/);
  assert.throws(() => legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-02-30' }), /Ungültiges Datum/);
  assert.throws(() => legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20', zurueckAm: '2026-11-19' }), /vor dem Austeilungsdatum/);
  assert.throws(() => legeFruehwarnungAn(db, { schuelerId: 9999, ausgeteiltAm: '2026-11-20' }), /Schüler nicht gefunden/);
  const id = legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20' });
  assert.throws(() => aendereFruehwarnung(db, id, { zurueckAm: '2026-11-01' }), /vor dem Austeilungsdatum/);
  assert.throws(() => aendereFruehwarnung(db, id, { ausgeteiltAm: null }), /Datum angeben/);
  assert.throws(() => aendereFruehwarnung(db, 9999, { zurueckAm: '2026-12-01' }), /nicht gefunden/);
});

test('Frühwarnung löschen entfernt nur diesen Eintrag', () => {
  const { db, klasse, a, b } = aufbau();
  const weg = legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20' });
  legeFruehwarnungAn(db, { schuelerId: b.id, ausgeteiltAm: '2026-11-20' });
  loescheFruehwarnung(db, weg);
  assert.deepEqual(listeFruehwarnungen(db, klasse).map((f) => f.schuelerId), [b.id]);
  assert.throws(() => loescheFruehwarnung(db, weg), /nicht gefunden/);
});

// --- Austeilen und unterschriebene Rückgabe ---------------------------------------------------

test('Rückgabe: zählt zurückgekommene und offene Unterschriften, fehlende Schüler zählen nicht', () => {
  const { db, klasse, lf, a, b, c } = aufbau();
  setzeAusgeteilt(db, lf, '2026-11-17');
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: c.id, fehlt: true });
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
  const u = unterschriftenUebersicht(db, lf);
  assert.equal(u.ausgeteiltAm, '2026-11-17');
  assert.deepEqual([u.zurueck, u.offen], [1, 1]);
  assert.deepEqual(u.schueler.map((s) => [s.id, s.zurueckAm, s.fehlt]), [[a.id, '2026-11-18', false], [b.id, null, false], [c.id, null, true]]);
  const l = notenUebersicht(db, klasse).leistungen[0];
  assert.deepEqual([l.ausgeteiltAm, l.unterschriftenZurueck, l.unterschriftenErwartet], ['2026-11-17', 1, 2]);
});

test('Rückgabe: Markierung entfernen, ändern und Plausibilitätsprüfungen', () => {
  const { db, lf, a, c } = aufbau();
  setzeAusgeteilt(db, lf, '2026-11-17');
  assert.throws(() => setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-16' }), /vor dem Austeilungsdatum/);
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-19' });
  assert.equal(unterschriftenUebersicht(db, lf).schueler[0].zurueckAm, '2026-11-19');
  assert.throws(() => setzeAusgeteilt(db, lf, '2026-11-20'), /vor dem Austeilungsdatum/); // Rückgabe läge vor dem Austeilen
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: null });
  assert.equal(unterschriftenUebersicht(db, lf).zurueck, 0);
  setzeAusgeteilt(db, lf, null);
  assert.equal(unterschriftenUebersicht(db, lf).ausgeteiltAm, null);
  // fremde Klasse, fehlender Schüler
  const andere = legeKlasseAn(db, '3BHIT');
  const lf2 = legeLeistungsfeststellungAn(db, { klasseId: andere, art: 'Test', datum: '2026-11-10', bezeichnung: 'X' });
  assert.throws(() => setzeUnterschrift(db, { leistungsfeststellungId: lf2, schuelerId: a.id, zurueckAm: '2026-11-18' }), /gehört nicht zur Klasse/);
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: c.id, fehlt: true });
  assert.throws(() => setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: c.id, zurueckAm: '2026-11-18' }), /fehlt/);
});

test('Rückgabe: ohne Austeilungsdatum ist die Unterschrift trotzdem erfassbar', () => {
  const { db, lf, a } = aufbau();
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
  assert.equal(unterschriftenUebersicht(db, lf).zurueck, 1);
});

test('Rückgabe: „fehlt“ nachträglich setzen entfernt die Unterschrift dieses Schülers', () => {
  const { db, lf, a } = aufbau();
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
  setzeFehlt(db, { leistungsfeststellungId: lf, schuelerId: a.id, fehlt: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM unterschrift').get().n, 0);
});

// --- Löschen, Sicherung, Auskunft --------------------------------------------------------------

test('Löschen: Schüler, Leistungsfeststellung und Klasse entfernen Frühwarnungen und Unterschriften; Notiz ist danach nicht mehr in der Datei', () => {
  const dir = mkdtempSync(join(tmpdir(), 'easygrade-fw-'));
  try {
    const pfad = join(dir, 'noten.db');
    const { db, klasse, lf, a, b } = aufbau(pfad);
    legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20', notiz: 'GEHEIMNOTIZXYZ' });
    setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
    setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: b.id, zurueckAm: '2026-11-18' });
    loescheSchueler(db, a.id);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM fruehwarnung WHERE schueler_id = ?').get(a.id).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM unterschrift WHERE schueler_id = ?').get(a.id).n, 0);
    db.pragma('wal_checkpoint(TRUNCATE)');
    assert.ok(!readFileSync(pfad).includes('GEHEIMNOTIZXYZ'), 'Notiz steht noch in der Datenbankdatei');
    loescheLeistungsfeststellung(db, lf);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM unterschrift').get().n, 0);
    legeFruehwarnungAn(db, { schuelerId: b.id, ausgeteiltAm: '2026-11-20' });
    loescheKlasse(db, klasse);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM fruehwarnung').get().n, 0);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Sicherung: Frühwarnungen, Austeilungsdatum und Unterschriften werden vollständig wiederhergestellt', () => {
  const { db, klasse, lf, a } = aufbau();
  setzeAusgeteilt(db, lf, '2026-11-17');
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
  legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20', zurueckAm: '2026-11-22', notiz: 'n' });
  const s = erstelleSicherung(db);
  assert.equal(s.version, 3);
  const ziel = openDb(':memory:');
  stelleWiederHer(ziel, JSON.parse(JSON.stringify(s)));
  assert.deepEqual(erstelleSicherung(ziel), s);
  assert.deepEqual(unterschriftenUebersicht(ziel, lf), unterschriftenUebersicht(db, lf));
  assert.deepEqual(listeFruehwarnungen(ziel, klasse), listeFruehwarnungen(db, klasse));
});

test('Sicherung: ältere Sicherungen ohne die neuen Daten lassen sich weiterhin einspielen', () => {
  const { db, lf } = aufbau();
  const alt = erstelleSicherung(db);
  alt.version = 2;
  delete alt.unterschriften;
  delete alt.fruehwarnungen;
  for (const l of alt.leistungsfeststellungen) delete l.ausgeteilt_am;
  const ziel = openDb(':memory:');
  stelleWiederHer(ziel, alt);
  assert.equal(unterschriftenUebersicht(ziel, lf).ausgeteiltAm, null);
});

test('Auskunft: enthält Frühwarnungen und Unterschriften nur dieser Person, HTML ist escaped', () => {
  const { db, lf, a, b } = aufbau();
  setzeAusgeteilt(db, lf, '2026-11-17');
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' });
  setzeUnterschrift(db, { leistungsfeststellungId: lf, schuelerId: b.id, zurueckAm: '2026-11-19' });
  legeFruehwarnungAn(db, { schuelerId: a.id, ausgeteiltAm: '2026-11-20', notiz: '<script>x</script>' });
  legeFruehwarnungAn(db, { schuelerId: b.id, ausgeteiltAm: '2026-11-21', notiz: 'andere' });
  const aus = auskunftSchueler(db, a.id);
  assert.deepEqual(aus.unterschriften, [{ leistung: '1. Test', art: 'Test', datum: '2026-11-10', ausgeteiltAm: '2026-11-17', zurueckAm: '2026-11-18' }]);
  assert.deepEqual(aus.fruehwarnungen, [{ ausgeteiltAm: '2026-11-20', zurueckAm: null, notiz: '<script>x</script>' }]);
  const html = auskunftHtml(aus);
  assert.match(html, /<h2>Frühwarnungen<\/h2>/);
  assert.match(html, /noch nicht zurück/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /andere|19\.11\.2026/);
});

test('Migration: bestehende Datenbank ohne die neuen Tabellen und Spalten wird ohne Datenverlust ergänzt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'easygrade-mig-'));
  try {
    const pfad = join(dir, 'noten.db');
    const { db, lf } = aufbau(pfad);
    db.exec('DROP TABLE unterschrift; DROP TABLE fruehwarnung; ALTER TABLE leistungsfeststellung DROP COLUMN ausgeteilt_am;');
    db.close();
    const roh = new Database(pfad);
    assert.ok(!roh.prepare("SELECT name FROM pragma_table_info('leistungsfeststellung')").all().some((r) => r.name === 'ausgeteilt_am'));
    roh.close();
    const neu = openDb(pfad);
    assert.equal(neu.prepare('SELECT bezeichnung FROM leistungsfeststellung WHERE id = ?').get(lf).bezeichnung, '1. Test');
    setzeAusgeteilt(neu, lf, '2026-11-17');
    assert.equal(unterschriftenUebersicht(neu, lf).ausgeteiltAm, '2026-11-17');
    neu.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- API ----------------------------------------------------------------------------------------

function anfrage(port, pfad, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const daten = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: pfad, method, headers: daten ? { 'content-type': 'application/json' } : {} }, (res) => {
      const teile = [];
      res.on('data', (c) => teile.push(c));
      res.on('end', () => {
        const text = Buffer.concat(teile).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { /* leer */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    if (daten) req.write(daten);
    req.end();
  });
}

test('API: Frühwarnung und Rückgabe über die Schnittstelle; Fehler ohne Namen', async () => {
  const { db, klasse, lf, a } = aufbau();
  const srv = await startServer({ db, port: 0 });
  try {
    const p = srv.port;
    const neu = await anfrage(p, '/api/fruehwarnungen', { method: 'POST', body: { schuelerId: a.id, ausgeteiltAm: '2026-11-20' } });
    assert.equal(neu.status, 201);
    assert.equal((await anfrage(p, `/api/fruehwarnungen/${neu.json.id}`, { method: 'PATCH', body: { zurueckAm: '2026-11-25' } })).status, 200);
    assert.equal((await anfrage(p, `/api/klassen/${klasse}/fruehwarnungen`)).json[0].zurueckAm, '2026-11-25');
    const falsch = await anfrage(p, `/api/fruehwarnungen/${neu.json.id}`, { method: 'PATCH', body: { zurueckAm: '2026-11-01' } });
    assert.equal(falsch.status, 400);
    assert.doesNotMatch(falsch.json.fehler, /Gruber|Lena/);
    assert.equal((await anfrage(p, `/api/fruehwarnungen/${neu.json.id}`, { method: 'DELETE' })).status, 204);

    assert.equal((await anfrage(p, `/api/leistungen/${lf}/ausgeteilt`, { method: 'PUT', body: { datum: '2026-11-17' } })).status, 200);
    assert.equal((await anfrage(p, '/api/unterschrift', { method: 'PUT', body: { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: '2026-11-18' } })).status, 200);
    const u = (await anfrage(p, `/api/leistungen/${lf}/unterschriften`)).json;
    assert.deepEqual([u.ausgeteiltAm, u.zurueck, u.offen], ['2026-11-17', 1, 2]);
    assert.equal((await anfrage(p, '/api/unterschrift', { method: 'PUT', body: { leistungsfeststellungId: lf, schuelerId: a.id, zurueckAm: null } })).status, 200);
    assert.equal((await anfrage(p, `/api/leistungen/${lf}/unterschriften`)).json.zurueck, 0);
  } finally {
    await srv.close();
  }
});

// --- Frühwarnung für mehrere Schüler ----------------------------------------------------------

test('Frühwarnung mehrfach: je gewähltem Schüler eine Warnung mit gleichem Datum und gleicher Notiz', () => {
  const { db, klasse, a, c } = aufbau();
  assert.equal(legeFruehwarnungenAn(db, { klasseId: klasse, schuelerIds: [c.id, a.id, c.id], ausgeteiltAm: '2026-11-20', notiz: 'Mathematik' }), 2);
  const liste = listeFruehwarnungen(db, klasse);
  assert.deepEqual(liste.map((f) => [f.schuelerId, f.ausgeteiltAm, f.notiz, f.zurueck]), [[a.id, '2026-11-20', 'Mathematik', false], [c.id, '2026-11-20', 'Mathematik', false]]);
});

test('Frühwarnung mehrfach: ganz oder gar nicht, nur Schüler dieser Klasse, leere Auswahl und fehlendes Datum abgelehnt', () => {
  const { db, klasse, a, b } = aufbau();
  const andere = legeKlasseAn(db, '3BHIT');
  fuehreImportDurch(db, andere, vorschauImport(db, andere, 'Nachname;Vorname\nFremd;Fritz\n'));
  const [fremd] = listeSchueler(db, andere);
  const anlegen = (daten) => () => legeFruehwarnungenAn(db, { klasseId: klasse, schuelerIds: [a.id, b.id], ausgeteiltAm: '2026-11-20', ...daten });
  assert.throws(anlegen({ schuelerIds: [a.id, fremd.id] }), /gehört nicht zur Klasse/);
  assert.throws(anlegen({ schuelerIds: [a.id, 9999] }), /nicht gefunden/);
  assert.throws(anlegen({ schuelerIds: [] }), /mindestens einen/);
  assert.throws(anlegen({ schuelerIds: undefined }), /mindestens einen/);
  assert.throws(anlegen({ schuelerIds: ['1'] }), /Ungültige/);
  assert.throws(anlegen({ ausgeteiltAm: '' }), /Datum/);
  assert.throws(anlegen({ klasseId: 9999 }), /Klasse nicht gefunden/);
  assert.equal(listeFruehwarnungen(db, klasse).length, 0);
  assert.equal(listeFruehwarnungen(db, andere).length, 0);
});

test('API: Frühwarnungen für mehrere Schüler (201 mit Anzahl, Fehler ohne Namen, ohne Datum = heute)', async () => {
  const { db, klasse, a, b } = aufbau();
  const srv = await startServer({ db, port: 0 });
  try {
    const pfad = `/api/klassen/${klasse}/fruehwarnungen`;
    const r = await anfrage(srv.port, pfad, { method: 'POST', body: { schuelerIds: [a.id, b.id] } });
    assert.equal(r.status, 201);
    assert.equal(r.json.anzahl, 2);
    const falsch = await anfrage(srv.port, pfad, { method: 'POST', body: { schuelerIds: [a.id, 9999] } });
    assert.equal(falsch.status, 400);
    assert.doesNotMatch(falsch.json.fehler, /Gruber|Lena/);
    const liste = (await anfrage(srv.port, pfad)).json;
    assert.equal(liste.length, 2);
    assert.match(liste[0].ausgeteiltAm, /^\d{4}-\d{2}-\d{2}$/);
  } finally { await srv.close(); }
});

test('UX: Frühwarnung bietet Mehrfachauswahl mit Alle/Keine und Anzahl am Knopf', () => {
  const quelle = readFileSync(new URL('../public/views/fruehwarnung.js', import.meta.url), 'utf8');
  assert.match(quelle, /neueFruehwarnungen\(/);
  assert.match(quelle, /'Alle'/);
  assert.match(quelle, /'Keine'/);
  assert.match(quelle, /auswahl-liste/);
});
