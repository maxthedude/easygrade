// Datenordner in der Oberfläche wählen. Alle Tests arbeiten in Wegwerf-Ordnern mit erfundenen Namen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeKlassen } from '../src/repo.js';
import { resolveDataDir, dbPfad } from '../src/config.js';
import {
  konfigPfad, leseKonfig, speichereKonfig, loeseDatenordner, normalisierePfad, pruefeOrdner, wechsleDatenordner,
  oneDriveVorschlaege, waehleOrdnerDialog, erstelleDatenordnerDienst,
} from '../src/datenordner.js';
import { startServer } from '../src/server.js';

function umgebung(t) {
  const basis = mkdtempSync(join(tmpdir(), 'datenordner-'));
  t.after(() => rmSync(basis, { recursive: true, force: true }));
  const alt = join(basis, 'alt');
  mkdirSync(alt);
  const db = openDb(dbPfad(alt));
  legeKlasseAn(db, 'TEST-ALT');
  return { basis, alt, db, konfig: join(basis, 'konfig', 'einstellungen.json') };
}
const namen = (db) => listeKlassen(db, {}).map((k) => k.name);

test('Konfigurationsdatei liegt außerhalb des Programms; NOTEN_KONFIG hat Vorrang', () => {
  assert.equal(konfigPfad({ env: { NOTEN_KONFIG: '/x/k.json' } }), '/x/k.json');
  assert.equal(konfigPfad({ env: {}, platform: 'darwin', home: '/Users/t' }), '/Users/t/Library/Application Support/EasyGrade/einstellungen.json');
  assert.match(konfigPfad({ env: { APPDATA: '/a' }, platform: 'win32', home: '/h' }), /^\/a.EasyGrade.einstellungen\.json$/);
  assert.equal(konfigPfad({ env: {}, platform: 'linux', home: '/h' }), '/h/.config/easygrade/einstellungen.json');
});

test('Konfiguration speichern und lesen; fehlende Datei ist leer, kaputte Datei wird gemeldet', (t) => {
  const { konfig } = umgebung(t);
  assert.deepEqual(leseKonfig(konfig), {});
  speichereKonfig(konfig, { datenordner: '/a/b' });
  assert.deepEqual(leseKonfig(konfig), { datenordner: '/a/b' });
  if (process.platform !== 'win32') assert.equal(statSync(konfig).mode & 0o777, 0o600);
  writeFileSync(konfig, '{kaputt');
  assert.throws(() => leseKonfig(konfig), /Einstellungsdatei/);
});

test('Welcher Ordner gilt: Umgebungsvariable vor Entwicklungsmodus vor Auswahl vor Standard', (t) => {
  const { konfig } = umgebung(t);
  const lose = (env, argv = []) => loeseDatenordner({ env, argv, konfigDatei: konfig });
  assert.deepEqual(lose({}), { pfad: resolveDataDir({}), quelle: 'standard' });
  speichereKonfig(konfig, { datenordner: '/gewaehlt' });
  assert.deepEqual(lose({}), { pfad: '/gewaehlt', quelle: 'gewaehlt' });
  assert.deepEqual(lose({}, ['--dev-daten']), { pfad: resolveDataDir({}), quelle: 'entwicklung' });
  assert.deepEqual(lose({ NOTEN_DATA_DIR: '/env' }, ['--dev-daten']), { pfad: '/env', quelle: 'umgebung' });
});

test('Testdaten (seed) folgen nie der Auswahl in der Oberfläche', () => {
  const quelle = readFileSync(new URL('../src/seed-dev.js', import.meta.url), 'utf8');
  assert.doesNotMatch(quelle, /datenordner\.js|loeseDatenordner/);
  assert.match(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts.dev, /--dev-daten/);
});

test('Pfadeingabe: ~ wird aufgelöst, Anführungszeichen entfernt, relative und leere Pfade abgelehnt', () => {
  assert.equal(normalisierePfad('~/Daten', '/home/t'), '/home/t/Daten');
  assert.equal(normalisierePfad('  "/a/b c/" ', '/home/t'), '/a/b c');
  for (const falsch of ['', '  ', 'relativ/pfad', undefined, 5]) assert.throws(() => normalisierePfad(falsch, '/h'), /Pfad/, String(falsch));
});

test('Ordner prüfen: leer, neu, mit Daten; abgelehnt werden Programmordner, fehlender Oberordner, Datei, fremde Datenbank', (t) => {
  const { basis, alt, db } = umgebung(t);
  db.close();
  assert.deepEqual(pruefeOrdner(join(basis, 'neu')), { pfad: join(basis, 'neu'), existiert: false, hatDaten: false });
  assert.deepEqual(pruefeOrdner(alt), { pfad: alt, existiert: true, hatDaten: true });
  assert.throws(() => pruefeOrdner(new URL('../src', import.meta.url).pathname), /Programmordner/);
  assert.equal(pruefeOrdner(resolveDataDir({})).pfad, resolveDataDir({}), 'Zurück zum Standardordner bleibt möglich');
  assert.throws(() => pruefeOrdner(join(basis, 'gibt', 'es', 'nicht')), /übergeordnete Ordner/);
  writeFileSync(join(basis, 'datei'), 'x');
  assert.throws(() => pruefeOrdner(join(basis, 'datei')), /kein Ordner/);
  const fremd = join(basis, 'fremd');
  mkdirSync(fremd);
  writeFileSync(join(fremd, 'noten.db'), 'das ist keine Datenbank');
  assert.throws(() => pruefeOrdner(fremd), /keine gültige/);
  assert.equal(readFileSync(join(fremd, 'noten.db'), 'utf8'), 'das ist keine Datenbank');
});

test('Wechsel mit „kopieren“: Daten kommen mit, Auswahl wird gespeichert, alter Ordner bleibt', (t) => {
  const { basis, alt, db, konfig } = umgebung(t);
  const ziel = join(basis, 'ziel');
  const neu = wechsleDatenordner({ db, aktuell: alt, pfad: ziel, modus: 'kopieren', konfigDatei: konfig });
  assert.deepEqual(namen(neu), ['TEST-ALT']);
  legeKlasseAn(neu, 'TEST-NEU');
  neu.close();
  assert.equal(db.open, false);
  assert.deepEqual(leseKonfig(konfig), { datenordner: ziel });
  const altDb = openDb(dbPfad(alt));
  assert.deepEqual(namen(altDb), ['TEST-ALT']);
  altDb.close();
});

test('Wechsel mit „leer“ beginnt ohne Daten', (t) => {
  const { basis, alt, db, konfig } = umgebung(t);
  const neu = wechsleDatenordner({ db, aktuell: alt, pfad: join(basis, 'leer'), modus: 'leer', konfigDatei: konfig });
  assert.deepEqual(namen(neu), []);
  neu.close();
});

test('Vorhandene Daten im Zielordner werden verwendet und nie überschrieben', (t) => {
  const { basis, alt, db, konfig } = umgebung(t);
  const ziel = join(basis, 'geteilt');
  mkdirSync(ziel);
  const anderes = openDb(dbPfad(ziel));
  legeKlasseAn(anderes, 'TEST-ANDERES-GERAET');
  anderes.close();
  for (const modus of ['kopieren', 'leer']) {
    assert.throws(() => wechsleDatenordner({ db, aktuell: alt, pfad: ziel, modus, konfigDatei: konfig }), /bereits Daten/, modus);
  }
  assert.equal(db.open, true);
  assert.deepEqual(leseKonfig(konfig), {});
  const neu = wechsleDatenordner({ db, aktuell: alt, pfad: ziel, modus: 'verwenden', konfigDatei: konfig });
  assert.deepEqual(namen(neu), ['TEST-ANDERES-GERAET']);
  neu.close();
});

test('Wechsel abgelehnt: gleicher Ordner, „verwenden“ ohne Daten, unbekannter Modus; bisherige Datenbank bleibt offen', (t) => {
  const { basis, alt, db, konfig } = umgebung(t);
  const w = (pfad, modus) => () => wechsleDatenordner({ db, aktuell: alt, pfad, modus, konfigDatei: konfig });
  assert.throws(w(alt, 'verwenden'), /bereits verwendet/);
  assert.throws(w(join(basis, 'x'), 'verwenden'), /keine Daten/);
  assert.throws(w(join(basis, 'x'), 'ueberschreiben'), /Modus|Auswahl/);
  assert.equal(existsSync(join(basis, 'x')), false);
  assert.equal(db.open, true);
  db.close();
});

test('Scheitert das Speichern der Auswahl, bleibt alles beim Alten und die Kopie wird entfernt', (t) => {
  const { basis, alt, db } = umgebung(t);
  writeFileSync(join(basis, 'blockiert'), 'x');
  const ziel = join(basis, 'ziel');
  assert.throws(() => wechsleDatenordner({ db, aktuell: alt, pfad: ziel, modus: 'kopieren', konfigDatei: join(basis, 'blockiert', 'k.json') }), /nicht gespeichert/);
  assert.equal(db.open, true);
  assert.equal(existsSync(dbPfad(ziel)), false);
  db.close();
});

test('OneDrive-Vorschläge: Schul-OneDrive ja; privates, temporäres und alte Sicherungsordner nein', (t) => {
  const { basis } = umgebung(t);
  const wolke = join(basis, 'Library', 'CloudStorage');
  for (const n of ['OneDrive-schule.example', 'OneDrive-schule.example (01.10.26 20:07)', 'OneDrive-OneDriveCloudTemp', 'OneDrive-Persönlich', 'OneDrive-Personal', 'Dropbox']) {
    mkdirSync(join(wolke, n), { recursive: true });
  }
  assert.deepEqual(oneDriveVorschlaege({ platform: 'darwin', home: basis, env: {} }), [
    { name: 'OneDrive-schule.example', pfad: join(wolke, 'OneDrive-schule.example', 'EasyGrade-Daten') },
  ]);
  const win = oneDriveVorschlaege({ platform: 'win32', home: basis, env: { OneDriveCommercial: basis, OneDriveConsumer: '/privat' } });
  assert.deepEqual(win.map((v) => v.pfad), [join(basis, 'EasyGrade-Daten')]);
  assert.deepEqual(oneDriveVorschlaege({ platform: 'linux', home: basis, env: {} }), []);
});

test('Ordnerdialog des Systems: liefert den Pfad, Abbruch ergibt null, ohne Dialog Hinweis', async () => {
  const mit = (fehler, ausgabe) => (befehl, args, optionen, fertig) => fertig(fehler, ausgabe, fehler ? 'User canceled. (-128)' : '');
  assert.equal(await waehleOrdnerDialog({ platform: 'darwin', exec: mit(null, '/Users/t/Ordner/\n') }), '/Users/t/Ordner');
  assert.equal(await waehleOrdnerDialog({ platform: 'darwin', exec: mit(new Error('x'), '') }), null);
  assert.equal(await waehleOrdnerDialog({ platform: 'win32', exec: mit(null, '') }), null);
  await assert.rejects(waehleOrdnerDialog({ platform: 'linux', exec: mit(null, '') }), /Pfad bitte eintippen/);
});

// --- API --------------------------------------------------------------------------------------

function anfrage(port, pfad, { method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const daten = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: pfad, method, headers: { ...(daten ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; });
      res.on('end', () => resolve({ status: res.statusCode, json: t ? JSON.parse(t) : null }));
    });
    req.on('error', reject);
    req.end(daten);
  });
}

test('API: anzeigen, prüfen, wechseln; danach arbeiten alle Anfragen im neuen Ordner', async (t) => {
  const { basis, alt, db, konfig } = umgebung(t);
  const dienst = erstelleDatenordnerDienst({ pfad: alt, quelle: 'gewaehlt', konfigDatei: konfig, home: basis, platform: 'darwin', env: {}, dialog: async () => join(basis, 'ziel') });
  const srv = await startServer({ db, port: 0, datenordner: dienst });
  t.after(async () => { await srv.close(); srv.db().close(); });
  const p = srv.port;

  const info = (await anfrage(p, '/api/datenordner')).json;
  assert.deepEqual([info.pfad, info.quelle, info.aenderbar, info.dialog], [alt, 'gewaehlt', true, true]);
  assert.equal((await anfrage(p, '/api/datenordner/dialog', { method: 'POST', body: {} })).json.pfad, join(basis, 'ziel'));
  const pr = (await anfrage(p, '/api/datenordner/pruefen', { method: 'POST', body: { pfad: '~/ziel' } })).json;
  assert.deepEqual([pr.pfad, pr.hatDaten, pr.aktuell], [join(basis, 'ziel'), false, false]);

  const fremd = await anfrage(p, '/api/datenordner', { method: 'POST', body: { pfad: pr.pfad, modus: 'kopieren' }, headers: { origin: 'http://boese.example' } });
  assert.equal(fremd.status, 403);
  assert.equal((await anfrage(p, '/api/datenordner', { method: 'POST', body: { pfad: pr.pfad, modus: 'kopieren' } })).status, 200);
  await anfrage(p, '/api/klassen', { method: 'POST', body: { name: 'TEST-NACH-WECHSEL' } });
  assert.equal((await anfrage(p, '/api/datenordner')).json.pfad, join(basis, 'ziel'));
  assert.deepEqual((await anfrage(p, '/api/klassen')).json.map((k) => k.name), ['TEST-ALT', 'TEST-NACH-WECHSEL']);
  assert.equal((await anfrage(p, '/api/datenordner', { method: 'POST', body: { pfad: 'relativ', modus: 'leer' } })).status, 400);
});

test('API: bei gesetzter Umgebungsvariable oder im Entwicklungsmodus ist die Wahl gesperrt', async (t) => {
  for (const quelle of ['umgebung', 'entwicklung']) {
    const { basis, alt, db, konfig } = umgebung(t);
    const srv = await startServer({ db, port: 0, datenordner: erstelleDatenordnerDienst({ pfad: alt, quelle, konfigDatei: konfig, home: basis, env: {} }) });
    assert.equal((await anfrage(srv.port, '/api/datenordner')).json.aenderbar, false);
    const r = await anfrage(srv.port, '/api/datenordner', { method: 'POST', body: { pfad: join(basis, 'z'), modus: 'leer' } });
    assert.equal(r.status, 400);
    assert.equal(existsSync(konfig), false);
    await srv.close();
    db.close();
  }
});

test('Start: fehlt die Datenbank im gewählten Ordner, wird NICHTS neu angelegt', async (t) => {
  const { basis, konfig, db } = umgebung(t);
  db.close();
  const weg = join(basis, 'weg');
  mkdirSync(weg);
  speichereKonfig(konfig, { datenordner: weg });
  const { spawnSync } = await import('node:child_process');
  const env = { ...process.env, NOTEN_KONFIG: konfig, NOTEN_NO_BROWSER: '1', NOTEN_PORT: '1' };
  delete env.NOTEN_DATA_DIR;
  const r = spawnSync(process.execPath, ['src/server.js'], { cwd: new URL('..', import.meta.url).pathname, env, encoding: 'utf8', timeout: 8000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /keine noten\.db/);
  assert.match(r.stderr, /--ordner-zuruecksetzen/);
  assert.deepEqual(readdirSync(weg), []);
});

test('UX: Einstellungen zeigen den Datenordner mit Auswahl', () => {
  const quelle = readFileSync(new URL('../public/views/datenordner.js', import.meta.url), 'utf8');
  assert.match(quelle, /Ordner wählen/);
  assert.match(quelle, /location\.reload\(\)/, 'nach dem Wechsel darf kein Zustand der alten Datenbank übrig bleiben');
  assert.match(readFileSync(new URL('../public/views/archiv.js', import.meta.url), 'utf8'), /datenordnerAbschnitt/);
});
