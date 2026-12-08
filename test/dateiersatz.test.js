// OneDrive & Co. ersetzen noten.db im laufenden Betrieb (SQLITE_READONLY_DBMOVED). Die App muss sich davon erholen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, copyFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeKlassen } from '../src/repo.js';
import { startServer } from '../src/server.js';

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

async function aufbau(t) {
  const basis = mkdtempSync(join(tmpdir(), 'ersatz-'));
  const datei = join(basis, 'noten.db');
  const db = openDb(datei);
  legeKlasseAn(db, 'TEST-1A');
  const srv = await startServer({ db, port: 0 });
  t.after(() => { srv.close(); rmSync(basis, { recursive: true, force: true }); });
  /** Wie die Synchronisation: eine fertige Datei wird per Umbenennen an die Stelle der alten gesetzt. */
  const ersetze = (inhaltVon = datei) => {
    const neu = join(basis, 'sync-neu.db');
    copyFileSync(inhaltVon, neu);
    renameSync(neu, datei);
  };
  return { basis, datei, srv, ersetze, p: srv.port };
}

test('Wird noten.db im Betrieb ersetzt, arbeitet der Server danach mit der neuen Datei weiter', async (t) => {
  const { datei, ersetze, p } = await aufbau(t);
  assert.equal((await anfrage(p, '/api/klassen', { method: 'POST', body: { name: 'TEST-VOR' } })).status, 201);
  ersetze();
  assert.equal((await anfrage(p, '/api/klassen', { method: 'POST', body: { name: 'TEST-NACH' } })).status, 201);
  const namen = (await anfrage(p, '/api/klassen')).json.map((k) => k.name).sort();
  assert.deepEqual(namen, ['TEST-1A', 'TEST-NACH', 'TEST-VOR']);
  const kontrolle = openDb(datei); // die Änderung steht wirklich in der Datei auf der Platte
  t.after(() => kontrolle.close());
  assert.ok(listeKlassen(kontrolle, {}).some((k) => k.name === 'TEST-NACH'));
});

test('Zeigt die Datei danach Daten vom anderen Gerät, werden sie verwendet (nicht die alten)', async (t) => {
  const { basis, ersetze, p } = await aufbau(t);
  const anderes = join(basis, 'anderes-geraet.db');
  const d2 = openDb(anderes);
  legeKlasseAn(d2, 'TEST-ANDERES-GERAET');
  d2.close();
  ersetze(anderes);
  assert.deepEqual((await anfrage(p, '/api/klassen')).json.map((k) => k.name), ['TEST-ANDERES-GERAET']);
});

test('Fehlt die Datei (Synchronisation läuft), kommt eine verständliche Meldung ohne Datenverlust', async (t) => {
  const { datei, p } = await aufbau(t);
  rmSync(datei);
  const r = await anfrage(p, '/api/klassen', { method: 'POST', body: { name: 'TEST-X' } });
  assert.equal(r.status, 503);
  assert.match(r.json.fehler, /Synchronisation/);
});

test('Ist die neue Datei noch nicht fertig (kein gültiges SQLite), bleibt die alte Verbindung und es kommt eine Meldung', async (t) => {
  const { datei, basis, p } = await aufbau(t);
  writeFileSync(join(basis, 'halb.db'), 'unfertig');
  renameSync(join(basis, 'halb.db'), datei);
  const r = await anfrage(p, '/api/klassen');
  assert.equal(r.status, 503);
  assert.match(r.json.fehler, /Synchronisation/);
  assert.doesNotMatch(JSON.stringify(r.json), /TEST-1A|unfertig/);
});
