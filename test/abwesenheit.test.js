import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch, loescheSchueler, loescheKlasse, uebernehmeKlasse } from '../src/repo.js';
import { fuegeMitarbeitHinzu, listeMitarbeit, setzeAbwesend, abwesendAm, listeAbwesenheiten } from '../src/leistung.js';
import { berechneNotenvorschlag } from '../src/notenvorschlag.js';
import { mitarbeitNachStunden } from '../src/mitarbeit-uebersicht.js';
import { erstelleSicherung, stelleWiederHer, auskunftSchueler, auskunftHtml } from '../src/export.js';
import { startServer } from '../src/server.js';

function aufbau(pfad = ':memory:') {
  const db = openDb(pfad);
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nWagner;Jonas;2\n'));
  const [a, b] = listeSchueler(db, klasse);
  return { db, klasse, a, b };
}

test('Abwesend markieren und aufheben; doppelt markieren schadet nicht', () => {
  const { db, klasse, a, b } = aufbau();
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: true });
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: true });
  setzeAbwesend(db, { schuelerId: b.id, datum: '2026-12-18', abwesend: true });
  assert.deepEqual(abwesendAm(db, klasse, '2026-12-17'), [a.id]);
  assert.deepEqual(abwesendAm(db, klasse, '2026-12-19'), []);
  assert.deepEqual(listeAbwesenheiten(db, a.id), ['2026-12-17']);
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: false });
  assert.deepEqual(abwesendAm(db, klasse, '2026-12-17'), []);
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: false }); // nichts zu tun
});

test('Abwesend: ungültige Angaben werden abgelehnt, Fehler ohne Namen', () => {
  const { db, a } = aufbau();
  assert.throws(() => setzeAbwesend(db, { schuelerId: a.id, datum: '17.12.2026', abwesend: true }), /Datum/);
  assert.throws(() => setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: 'ja' }), /abwesend/);
  assert.throws(() => setzeAbwesend(db, { schuelerId: 9999, datum: '2026-12-17', abwesend: true }), (e) => /nicht gefunden/.test(e.message) && !/Gruber|Wagner/.test(e.message));
});

test('Abwesend: keine Mitarbeit an diesem Tag, an anderen Tagen schon; zählt nicht im Notenvorschlag', () => {
  const { db, klasse, a } = aufbau();
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: true });
  assert.throws(() => fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '2026-12-17' }), (e) => /abwesend/.test(e.message) && !/Gruber/.test(e.message));
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '2026-12-18' });
  assert.equal(listeMitarbeit(db, a.id).length, 1);
  const v = berechneNotenvorschlag(db, klasse, '2026-12-19').schueler.find((s) => s.schuelerId === a.id);
  assert.equal(v.mitarbeit.anzahl, 1);
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: false });
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '~', datum: '2026-12-17' });
});

test('Übersicht nach Stunden: Abwesenheiten je Tag und je Schüler, auch an Tagen ohne Mitarbeit', () => {
  const { db, klasse, a, b } = aufbau();
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '2026-12-17' });
  setzeAbwesend(db, { schuelerId: b.id, datum: '2026-12-17', abwesend: true });
  setzeAbwesend(db, { schuelerId: b.id, datum: '2026-12-10', abwesend: true }); // Tag ohne Mitarbeit
  const u = mitarbeitNachStunden(db, klasse, { heute: '2026-12-19' });
  assert.deepEqual(u.stunden.map((s) => [s.datum, s.anzahl, s.abwesend]), [['2026-12-10', 0, 1], ['2026-12-17', 1, 1]]);
  assert.deepEqual(u.schueler.find((s) => s.id === b.id).abwesend, ['2026-12-10', '2026-12-17']);
  assert.deepEqual(u.schueler.find((s) => s.id === a.id).abwesend, []);
});

test('Löschen: Schüler und Klasse entfernen ihre Abwesenheiten; Übernahme ins nächste Jahr nimmt keine mit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'easygrade-abw-'));
  try {
    const pfad = join(dir, 'noten.db');
    const { db, klasse, a, b } = aufbau(pfad);
    setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: true });
    setzeAbwesend(db, { schuelerId: b.id, datum: '2026-12-17', abwesend: true });
    const { id: neueId } = uebernehmeKlasse(db, klasse, { name: '3AHIT', schuelerIds: [a.id, b.id], archiviereAlte: true });
    assert.deepEqual(abwesendAm(db, neueId, '2026-12-17'), []);
    loescheSchueler(db, a.id);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM abwesenheit WHERE schueler_id = ?').get(a.id).n, 0);
    loescheKlasse(db, klasse);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM abwesenheit').get().n, 0);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Sicherung (Version 4) enthält Abwesenheiten und stellt sie wieder her; Version 3 ohne Abwesenheiten bleibt gültig', () => {
  const { db, klasse, a } = aufbau();
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: true });
  const s = erstelleSicherung(db);
  assert.equal(s.version, 4);
  assert.deepEqual(s.abwesenheiten, [{ schueler_id: a.id, datum: '2026-12-17' }]);
  const ziel = openDb(':memory:');
  stelleWiederHer(ziel, JSON.parse(JSON.stringify(s)));
  assert.deepEqual(abwesendAm(ziel, klasse, '2026-12-17'), [a.id]);
  const alt = JSON.parse(JSON.stringify(s));
  alt.version = 3;
  delete alt.abwesenheiten;
  stelleWiederHer(ziel, alt);
  assert.deepEqual(abwesendAm(ziel, klasse, '2026-12-17'), []);
});

test('Auskunft enthält die Abwesenheiten nur dieser Person', () => {
  const { db, a, b } = aufbau();
  setzeAbwesend(db, { schuelerId: a.id, datum: '2026-12-17', abwesend: true });
  setzeAbwesend(db, { schuelerId: b.id, datum: '2026-12-18', abwesend: true });
  const aus = auskunftSchueler(db, a.id);
  assert.deepEqual(aus.abwesenheiten, ['2026-12-17']);
  const html = auskunftHtml(aus);
  assert.match(html, /<h2>Abwesend<\/h2><p>17\.12\.2026<\/p>/);
  assert.ok(!html.includes('18.12.2026'));
  assert.ok(!auskunftHtml(auskunftSchueler(db, b.id)).includes('17.12.2026'));
});

test('Bestehende Datenbank bekommt die Tabelle beim Öffnen, vorhandene Daten bleiben', () => {
  const dir = mkdtempSync(join(tmpdir(), 'easygrade-mig-abw-'));
  try {
    const pfad = join(dir, 'noten.db');
    const { db, a } = aufbau(pfad);
    fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '2026-12-17' });
    db.exec('DROP TABLE abwesenheit'); // Stand vor dieser Version
    db.close();
    const neu = openDb(pfad);
    assert.equal(listeMitarbeit(neu, a.id).length, 1);
    setzeAbwesend(neu, { schuelerId: a.id, datum: '2026-12-18', abwesend: true });
    assert.deepEqual(listeAbwesenheiten(neu, a.id), ['2026-12-18']);
    neu.close();
    const roh = new Database(pfad, { readonly: true });
    assert.ok(roh.prepare("SELECT 1 FROM sqlite_master WHERE name = 'abwesenheit'").get());
    roh.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function anfrage(port, pfad, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const daten = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: pfad, method, headers: daten ? { 'content-type': 'application/json' } : {} }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; });
      res.on('end', () => resolve({ status: res.statusCode, json: t ? JSON.parse(t) : null }));
    });
    req.on('error', reject);
    req.end(daten);
  });
}

test('API: abwesend setzen, je Tag und je Schüler abrufen, Mitarbeit dann abgelehnt', async (t) => {
  const { db, klasse, a } = aufbau();
  const srv = await startServer({ db, port: 0 });
  t.after(() => srv.close());
  assert.equal((await anfrage(srv.port, '/api/abwesenheit', { method: 'PUT', body: { schuelerId: a.id, datum: '2026-12-17', abwesend: true } })).status, 200);
  assert.deepEqual((await anfrage(srv.port, `/api/klassen/${klasse}/abwesenheit?datum=2026-12-17`)).json, [a.id]);
  assert.deepEqual((await anfrage(srv.port, `/api/schueler/${a.id}/abwesenheit`)).json, ['2026-12-17']);
  assert.equal((await anfrage(srv.port, '/api/mitarbeit', { method: 'POST', body: { schuelerId: a.id, wert: '+', datum: '2026-12-17' } })).status, 400);
  assert.equal((await anfrage(srv.port, '/api/abwesenheit', { method: 'PUT', body: { schuelerId: a.id, datum: 'gestern', abwesend: true } })).status, 400);
  assert.equal((await anfrage(srv.port, `/api/klassen/${klasse}/abwesenheit?datum=x`)).status, 400);
});

test('UX: Erfassung hat je Schüler „abwesend“, Übersicht und Schülerdialog zeigen Abwesenheiten', () => {
  const lies = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
  const heute = lies('views/heute.js');
  assert.match(heute, /api\.setzeAbwesend\(/);
  assert.match(heute, /k\.disabled = ist/);
  assert.match(lies('views/mitarbeit-uebersicht.js'), /'abw\.'/);
  assert.match(lies('app.js'), /Abwesend \(\$\{abwesend\.length\}\)/);
});
