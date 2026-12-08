// Klasse ins nächste Schuljahr übernehmen (z. B. 3AHIT → 4AHIT). Alle Namen erfunden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeKlassen, listeSchueler, vorschauImport, fuehreImportDurch, uebernehmeKlasse } from '../src/repo.js';
import { fuegeMitarbeitHinzu, legeLeistungsfeststellungAn, setzeNote } from '../src/leistung.js';
import { legeFruehwarnungAn } from '../src/fruehwarnung.js';
import { startServer } from '../src/server.js';
import { naechsterKlassenname } from '../public/klassenname.js';

function aufbau() {
  const db = openDb(':memory:');
  const alt = legeKlasseAn(db, '3AHIT');
  fuehreImportDurch(db, alt, vorschauImport(db, alt, 'Nachname;Vorname;Katalognummer\nTestmann;Alma;1\nTestfeld;Ben;2\nTestberg;Cora;3\n'));
  const [a, b, c] = listeSchueler(db, alt);
  const lf = legeLeistungsfeststellungAn(db, { klasseId: alt, art: 'Test', datum: '2026-10-01', bezeichnung: 'T1' });
  setzeNote(db, { leistungsfeststellungId: lf, schuelerId: a.id, note: 2 });
  fuegeMitarbeitHinzu(db, { schuelerId: a.id, wert: '+', datum: '2026-10-02' });
  legeFruehwarnungAn(db, { schuelerId: b.id, ausgeteiltAm: '2026-11-20', notiz: 'Notiz' });
  return { db, alt, a, b, c };
}
const zaehle = (db, tabelle) => db.prepare(`SELECT COUNT(*) c FROM ${tabelle}`).get().c;

test('Namensvorschlag: führende Jahrgangszahl wird um 1 erhöht, sonst kein Vorschlag', () => {
  assert.equal(naechsterKlassenname('3AHIT'), '4AHIT');
  assert.equal(naechsterKlassenname('  1b '), '2b');
  assert.equal(naechsterKlassenname('9 C'), '10 C');
  assert.equal(naechsterKlassenname('TEST-1A'), '');
  assert.equal(naechsterKlassenname(''), '');
  assert.equal(naechsterKlassenname(undefined), '');
});

test('Übernahme: nur Name und Katalognummer kommen mit; Noten, Mitarbeit und Frühwarnungen bleiben in der alten Klasse', () => {
  const { db, alt, a, b, c } = aufbau();
  const { id, anzahl } = uebernehmeKlasse(db, alt, { name: '4AHIT', schuelerIds: [a.id, b.id, c.id] });
  assert.equal(anzahl, 3);
  const neu = listeSchueler(db, id);
  assert.deepEqual(neu.map((s) => [s.nachname, s.vorname, s.katalognummer]), [['Testmann', 'Alma', 1], ['Testfeld', 'Ben', 2], ['Testberg', 'Cora', 3]]);
  assert.notDeepEqual(neu.map((s) => s.id), [a.id, b.id, c.id], 'neue Datensätze, keine Verschiebung');
  const q = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t} WHERE schueler_id IN (SELECT id FROM schueler WHERE klasse_id = ?)`).get(id).c;
  assert.deepEqual(['note', 'mitarbeit', 'fruehwarnung', 'fehlt', 'punkte', 'unterschrift'].map(q), [0, 0, 0, 0, 0, 0]);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM leistungsfeststellung WHERE klasse_id = ?').get(id).c, 0);
  assert.equal(zaehle(db, 'note'), 1);
  assert.equal(zaehle(db, 'mitarbeit'), 1);
  assert.equal(zaehle(db, 'fruehwarnung'), 1);
  assert.equal(listeSchueler(db, alt).length, 3);
});

test('Übernahme: nur gewählte Schüler; alte Klasse wird standardmäßig archiviert, auf Wunsch nicht', () => {
  const { db, alt, a, c } = aufbau();
  const r = uebernehmeKlasse(db, alt, { name: '4AHIT', schuelerIds: [a.id, c.id, a.id], datum: '2027-09-05' });
  assert.equal(r.anzahl, 2);
  assert.deepEqual(listeSchueler(db, r.id).map((s) => s.nachname), ['Testmann', 'Testberg']);
  assert.equal(listeKlassen(db).find((k) => k.id === alt).archiviertAm, '2027-09-05');
  assert.equal(listeKlassen(db).find((k) => k.id === r.id).archiviert, false);

  const { db: db2, alt: alt2, a: a2 } = aufbau();
  uebernehmeKlasse(db2, alt2, { name: '4AHIT', schuelerIds: [a2.id], archiviereAlte: false });
  assert.equal(listeKlassen(db2).find((k) => k.id === alt2).archiviert, false);
});

test('Übernahme abgelehnt (ohne Teilergebnis): Namen leer oder vergeben, keine/fremde/unbekannte Schüler, unbekannte Klasse', () => {
  const { db, alt, a } = aufbau();
  const andere = legeKlasseAn(db, '3BHIT');
  fuehreImportDurch(db, andere, vorschauImport(db, andere, 'Nachname;Vorname\nTestfremd;Fritz\n'));
  const [fremd] = listeSchueler(db, andere);
  const ok = { name: '4AHIT', schuelerIds: [a.id] };
  const fehler = (daten, muster, klasse = alt) => assert.throws(() => uebernehmeKlasse(db, klasse, { ...ok, ...daten }), muster);
  fehler({ name: ' ' }, /Klassenname/);
  fehler({ name: '3BHIT' }, /existiert bereits/);
  fehler({ schuelerIds: [] }, /mindestens einen/);
  fehler({ schuelerIds: undefined }, /mindestens einen/);
  fehler({ schuelerIds: ['1'] }, /Ungültige/);
  fehler({ schuelerIds: [a.id, fremd.id] }, /gehört nicht zur Klasse/);
  fehler({ schuelerIds: [a.id, 9999] }, /nicht gefunden/);
  fehler({}, /Klasse nicht gefunden/, 9999);
  assert.deepEqual(listeKlassen(db).map((k) => k.name), ['3AHIT', '3BHIT']);
  assert.equal(listeKlassen(db).find((k) => k.id === alt).archiviert, false);
  assert.equal(zaehle(db, 'schueler'), 4);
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

test('API: Klasse übernehmen (201 mit neuer Klasse und Anzahl), Fehler ohne Namen', async (t) => {
  const { db, alt, a, b } = aufbau();
  const srv = await startServer({ db, port: 0 });
  t.after(() => srv.close());
  const r = await anfrage(srv.port, `/api/klassen/${alt}/uebernehmen`, { method: 'POST', body: { name: '4AHIT', schuelerIds: [a.id, b.id], archiviereAlte: true } });
  assert.equal(r.status, 201);
  assert.equal(r.json.anzahl, 2);
  assert.equal((await anfrage(srv.port, `/api/klassen/${r.json.id}/schueler`)).json.length, 2);
  assert.equal((await anfrage(srv.port, '/api/klassen?archiviert=true')).json.length, 1);
  const falsch = await anfrage(srv.port, `/api/klassen/${alt}/uebernehmen`, { method: 'POST', body: { name: '4AHIT', schuelerIds: [a.id] } });
  assert.equal(falsch.status, 400);
  assert.doesNotMatch(falsch.json.fehler, /Testmann|Alma/);
});

test('UX: Menü „Klasse verwalten“ bietet die Übernahme mit Auswahl der Schüler und Archivierung', () => {
  const lies = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
  assert.match(lies('index.html'), /id="klasse-uebernehmen"[^>]*>[^<]*nächste Schuljahr/);
  const v = lies('views/uebernahme.js');
  for (const text of ['Alle', 'Keine', 'archivieren', 'naechsterKlassenname', 'api.uebernehmeKlasse']) assert.ok(v.includes(text), text);
});
