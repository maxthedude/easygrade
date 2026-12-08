import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { startServer, sollBrowserOeffnen } from '../src/server.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let srv;
let db;

before(async () => {
  db = openDb(':memory:');
  srv = await startServer({ db, port: 0 });
});
after(async () => {
  await srv.close();
});

function anfrage(pfad, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const daten = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    const h = { ...headers };
    if (daten !== undefined && !h['content-type']) h['content-type'] = 'application/json';
    const req = http.request({ host: '127.0.0.1', port: srv.port, path: pfad, method, headers: h }, (res) => {
      const teile = [];
      res.on('data', (c) => teile.push(c));
      res.on('end', () => {
        const text = Buffer.concat(teile).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { /* kein JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (daten !== undefined) req.write(daten);
    req.end();
  });
}

// --- Datenschutz / Sicherheit -----------------------------------------------------------

test('Server lauscht nur auf 127.0.0.1', () => {
  const addr = srv.server.address();
  assert.equal(addr.address, '127.0.0.1');
  assert.equal(addr.family, 'IPv4');
});

test('Jede Antwort trägt die Content-Security-Policy default-src \'self\'', async () => {
  for (const pfad of ['/', '/api/klassen', '/gibt-es-nicht']) {
    const r = await anfrage(pfad);
    assert.match(r.headers['content-security-policy'], /^default-src 'self'/, pfad);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
});

test('Fremder Host-Header (DNS-Rebinding) wird abgelehnt', async () => {
  const r = await anfrage('/api/klassen', { headers: { host: 'boese.example' } });
  assert.equal(r.status, 403);
});

test('Schreibende Anfrage von fremder Origin wird abgelehnt (CSRF)', async () => {
  const r = await anfrage('/api/klassen', { method: 'POST', headers: { origin: 'https://boese.example' }, body: { name: 'X' } });
  assert.equal(r.status, 403);
  assert.equal((await anfrage('/api/klassen')).json.length, 0);
});

test('Schreibende Anfrage mit gleicher Origin ist erlaubt', async () => {
  const r = await anfrage('/api/klassen', { method: 'POST', headers: { origin: `http://127.0.0.1:${srv.port}` }, body: { name: 'Origin-Test' } });
  assert.equal(r.status, 201);
  await anfrage(`/api/klassen/${r.json.id}`, { method: 'DELETE' });
});

test('Schreibende Anfrage ohne JSON-Content-Type wird abgelehnt', async () => {
  const r = await anfrage('/api/klassen', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"name":"X"}' });
  assert.equal(r.status, 415);
});

test('Fehlerantworten und Logs enthalten keine Namen (unerwarteter Fehler → generische Meldung)', async () => {
  const logs = [];
  const orig = [console.log, console.error, console.warn];
  console.log = console.error = console.warn = (...a) => logs.push(a.map(String).join(' '));
  try {
    const k = (await anfrage('/api/klassen', { method: 'POST', body: { name: 'Fehlertest' } })).json.id;
    await anfrage(`/api/klassen/${k}/import`, { method: 'POST', body: { csv: 'Nachname;Vorname\nGeheimnachname;Geheimvorname\n;Geheim2\n' } });
    // ungültiges JSON → 400 ohne Echo des Inhalts
    const kaputt = await anfrage('/api/klassen', { method: 'POST', body: '{"name": "Geheimnachname"' });
    assert.equal(kaputt.status, 400);
    assert.doesNotMatch(kaputt.text, /Geheim/);
    // erzwungener interner Fehler
    db.exec('ALTER TABLE klasse RENAME TO klasse_weg');
    const r = await anfrage('/api/klassen');
    db.exec('ALTER TABLE klasse_weg RENAME TO klasse');
    assert.equal(r.status, 500);
    assert.deepEqual(r.json, { fehler: 'Interner Fehler.' });
    await anfrage(`/api/klassen/${k}`, { method: 'DELETE' });
  } finally {
    [console.log, console.error, console.warn] = orig;
  }
  assert.doesNotMatch(logs.join('\n'), /Geheim/);
});

test('Kein Verweis auf externe URLs in public/ (http://, https://, protokollrelatives //)', () => {
  const dateien = [];
  (function lies(dir) {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) lies(p);
      else dateien.push(p);
    }
  })(join(ROOT, 'public'));
  assert.ok(dateien.length > 0, 'public/ ist leer');
  for (const f of dateien.filter((p) => /\.(html|css|js|mjs|svg|json)$/.test(p))) {
    const t = readFileSync(f, 'utf8');
    assert.doesNotMatch(t, /https?:\/\//i, `${f}: absolute URL`);
    assert.doesNotMatch(t, /(src|href|action|srcset|data-src)\s*=\s*["']\s*\/\//i, `${f}: protokollrelative URL im Attribut`);
    assert.doesNotMatch(t, /url\(\s*["']?\s*\/\//i, `${f}: protokollrelative URL in url()`);
    assert.doesNotMatch(t, /@import\s+["']\s*\/\//i, `${f}: protokollrelativer @import`);
    assert.doesNotMatch(t, /["'`]\/\/[\w.-]+\.[a-z]{2,}/i, `${f}: protokollrelative URL in String`);
  }
});

test('index.html: keine Inline-Skripte, Inline-Styles oder Event-Attribute (CSP)', () => {
  const html = readFileSync(join(ROOT, 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /<style/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.match(html, /<script[^>]*type="module"[^>]*src="\/app\.js"/);
});

test('Startzeit von „npm start“ bis zur ersten Antwort unter 2 Sekunden', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'noten-start-'));
  const port = 40000 + Math.floor(Math.random() * 20000);
  const t0 = performance.now();
  const kind = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: { ...process.env, NOTEN_DATA_DIR: dir, NOTEN_PORT: String(port), NOTEN_NO_BROWSER: '1' },
    stdio: 'ignore',
  });
  try {
    let dauer = null;
    while (performance.now() - t0 < 5000) {
      const ok = await new Promise((res) => {
        http.get({ host: '127.0.0.1', port, path: '/' }, (r) => { r.resume(); res(r.statusCode === 200); }).on('error', () => res(false));
      });
      if (ok) { dauer = performance.now() - t0; break; }
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(dauer !== null, 'Server antwortet nicht');
    assert.ok(dauer < 2000, `Start dauerte ${Math.round(dauer)} ms`);
  } finally {
    kind.kill();
    await new Promise((r) => kind.once('exit', r));
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- API-Ablauf --------------------------------------------------------------------------

test('API: kompletter Ablauf Klasse → Import → Mitarbeit → Noten → Export → Löschen', async () => {
  const klasse = (await anfrage('/api/klassen', { method: 'POST', body: { name: '2AHIT' } })).json.id;

  const csv = 'Langname;Vorname;Katalognummer\nGruber;Lena;1\nWagner;Jonas;2\n;Fehler;3\n';
  const vorschau = await anfrage(`/api/klassen/${klasse}/import/vorschau`, { method: 'POST', body: { csv } });
  assert.equal(vorschau.status, 200);
  assert.equal(vorschau.json.schueler.length, 2);
  assert.equal(vorschau.json.fehler[0].zeile, 4);
  assert.equal((await anfrage(`/api/klassen/${klasse}/schueler`)).json.length, 0, 'Vorschau darf nichts speichern');

  const imp = await anfrage(`/api/klassen/${klasse}/import`, { method: 'POST', body: { csv } });
  assert.deepEqual([imp.json.hinzugefuegt, imp.json.uebersprungen], [2, 0]);
  const [a, b] = (await anfrage(`/api/klassen/${klasse}/schueler`)).json;

  assert.equal((await anfrage('/api/mitarbeit', { method: 'POST', body: { schuelerId: a.id, wert: '+' } })).status, 201);
  assert.equal((await anfrage('/api/mitarbeit', { method: 'POST', body: { schuelerId: b.id, wert: 'x' } })).status, 400);
  assert.equal((await anfrage('/api/mitarbeit/rueckgaengig', { method: 'POST', body: {} })).json.schuelerId, a.id);
  assert.equal((await anfrage('/api/mitarbeit/rueckgaengig', { method: 'POST', body: {} })).json, null);

  const lf = (await anfrage(`/api/klassen/${klasse}/leistungen`, { method: 'POST', body: { art: 'Test', datum: '2026-10-01', bezeichnung: 'T1' } })).json.id;
  assert.equal((await anfrage('/api/noten', { method: 'PUT', body: { leistungsfeststellungId: lf, schuelerId: a.id, note: 2 } })).status, 200);
  assert.equal((await anfrage('/api/noten', { method: 'PUT', body: { leistungsfeststellungId: lf, schuelerId: a.id, note: 2.5 } })).status, 400);
  const tabelle = (await anfrage(`/api/klassen/${klasse}/noten`)).json;
  assert.equal(tabelle.schueler[0].noten[lf].note, 2);

  const csvExport = await anfrage(`/api/klassen/${klasse}/export.csv`);
  assert.match(csvExport.headers['content-type'], /text\/csv/);
  assert.ok(csvExport.text.startsWith('﻿'));
  assert.match(csvExport.headers['content-disposition'], /attachment/);

  const sicherung = await anfrage('/api/sicherung');
  assert.equal(sicherung.json.version, 3);
  const auskunftHtml = await anfrage(`/api/schueler/${a.id}/auskunft.html`);
  assert.match(auskunftHtml.headers['content-type'], /text\/html/);
  assert.match(auskunftHtml.headers['content-security-policy'], /default-src 'none'/);
  assert.equal((await anfrage(`/api/schueler/${a.id}/auskunft.json`)).json.schueler.nachname, 'Gruber');

  assert.equal((await anfrage(`/api/schueler/${a.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await anfrage(`/api/schueler/${a.id}`, { method: 'DELETE' })).status, 400);
  assert.equal((await anfrage(`/api/klassen/${klasse}`, { method: 'DELETE' })).status, 204);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM schueler').get().c, 0);

  // Wiederherstellung: Sicherung von vorhin bringt alles zurück
  assert.equal((await anfrage('/api/sicherung/wiederherstellen', { method: 'POST', body: sicherung.json })).status, 200);
  assert.equal((await anfrage(`/api/klassen/${klasse}/schueler`)).json.length, 2);
});

test('API: Klasse umbenennen/archivieren, Einstellungen, Löschvorschläge, letzte Klasse', async () => {
  const k = (await anfrage('/api/klassen', { method: 'POST', body: { name: 'Archivtest' } })).json.id;
  assert.equal((await anfrage(`/api/klassen/${k}`, { method: 'PATCH', body: { name: 'Archivtest2' } })).status, 200);
  assert.equal((await anfrage(`/api/klassen/${k}`, { method: 'PATCH', body: { archiviertAm: '2020-01-01' } })).status, 200);
  const vorschlag = await anfrage('/api/loeschvorschlaege');
  assert.ok(vorschlag.json.some((x) => x.id === k));
  assert.equal((await anfrage('/api/einstellungen', { method: 'PUT', body: { aufbewahrungJahre: 0 } })).status, 400);
  assert.equal((await anfrage('/api/einstellungen', { method: 'PUT', body: { aufbewahrungJahre: 3, letzteKlasse: k } })).status, 200);
  const e = (await anfrage('/api/einstellungen')).json;
  assert.deepEqual([e.aufbewahrungJahre, e.letzteKlasse], [3, k]);
  await anfrage(`/api/klassen/${k}`, { method: 'DELETE' });
});

test('API: Import per Einfügen aus Excel (Tabulator, ohne Kopfzeile)', async () => {
  const k = (await anfrage('/api/klassen', { method: 'POST', body: { name: 'Paste' } })).json.id;
  const text = 'Gruber\tLena\t1\nWagner\tJonas\t2\n';
  const v = await anfrage(`/api/klassen/${k}/import/vorschau`, { method: 'POST', body: { csv: text, kopfzeileOptional: true } });
  assert.equal(v.json.schueler.length, 2);
  const ohne = await anfrage(`/api/klassen/${k}/import/vorschau`, { method: 'POST', body: { csv: text } });
  assert.equal(ohne.json.schueler.length, 0, 'ohne Flag bleibt die Kopfzeile Pflicht');
  const r = await anfrage(`/api/klassen/${k}/import`, { method: 'POST', body: { csv: text, kopfzeileOptional: true } });
  assert.equal(r.json.hinzugefuegt, 2);
  await anfrage(`/api/klassen/${k}`, { method: 'DELETE' });
});

// --- EasyGrade: Name und Design ------------------------------------------------------------

test('UI heißt EasyGrade (Titel, Marke im Kopf, Startmeldung)', () => {
  const html = readFileSync(join(ROOT, 'public', 'index.html'), 'utf8');
  assert.match(html, /<title>EasyGrade<\/title>/);
  assert.match(html, /class="markenname"[^>]*>Easy<span>Grade<\/span>/);
  assert.doesNotMatch(html, /Notenverwaltung/);
  assert.match(readFileSync(join(ROOT, 'src', 'server.js'), 'utf8'), /EasyGrade läuft auf/);
});

test('Design: Hell/Dunkel, reduzierte Bewegung, Fokusrahmen, systemeigene Schrift (keine Webfonts)', () => {
  const css = readFileSync(join(ROOT, 'public', 'style.css'), 'utf8');
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /font-family:[^;]*system-ui/);
  assert.doesNotMatch(css, /@font-face/);
});

test('Noten-Auswahl bekommt data-note für die Farbcodierung', () => {
  assert.match(readFileSync(join(ROOT, 'public', 'views', 'noten.js'), 'utf8'), /dataset\.note/);
});

test('API: Notenvorschlag abrufen, Stichtag, Gewichtung speichern', async () => {
  const k = (await anfrage('/api/klassen', { method: 'POST', body: { name: 'Vorschlag' } })).json.id;
  await anfrage(`/api/klassen/${k}/import`, { method: 'POST', body: { csv: 'Nachname;Vorname\nGruber;Lena\n' } });
  const s = (await anfrage(`/api/klassen/${k}/schueler`)).json[0];
  await anfrage('/api/mitarbeit', { method: 'POST', body: { schuelerId: s.id, wert: '+', datum: '2026-10-02' } });
  const lf = (await anfrage(`/api/klassen/${k}/leistungen`, { method: 'POST', body: { art: 'Schularbeit', datum: '2026-10-01', bezeichnung: 'SA' } })).json.id;
  await anfrage('/api/noten', { method: 'PUT', body: { leistungsfeststellungId: lf, schuelerId: s.id, note: 3 } });

  const r = await anfrage(`/api/klassen/${k}/notenvorschlag?stichtag=2026-12-01`);
  assert.equal(r.status, 200);
  assert.equal(r.json.stichtag, '2026-12-01');
  assert.equal(r.json.schueler[0].wert, 2.2);
  assert.equal(r.json.gewichtung.Schularbeit, 3);
  assert.equal((await anfrage(`/api/klassen/${k}/notenvorschlag`)).json.stichtag.length, 10);
  assert.equal((await anfrage(`/api/klassen/${k}/notenvorschlag?stichtag=gestern`)).status, 400);

  assert.equal((await anfrage('/api/einstellungen', { method: 'PUT', body: { gewichtung: { Mitarbeit: 0 } } })).status, 200);
  assert.equal((await anfrage(`/api/klassen/${k}/notenvorschlag?stichtag=2026-12-01`)).json.schueler[0].wert, 3);
  assert.equal((await anfrage('/api/einstellungen', { method: 'PUT', body: { gewichtung: { Mitarbeit: -1 } } })).status, 400);
  assert.equal((await anfrage('/api/einstellungen')).json.gewichtung.Mitarbeit, 0);
  await anfrage('/api/einstellungen', { method: 'PUT', body: { gewichtung: { Mitarbeit: 2 } } });
  await anfrage(`/api/klassen/${k}`, { method: 'DELETE' });
});

test('UI: Tab „Vorschlag“ und Ansicht sind vorhanden', () => {
  assert.match(readFileSync(join(ROOT, 'public', 'index.html'), 'utf8'), /data-ansicht="vorschlag"/);
  assert.match(readFileSync(join(ROOT, 'public', 'app.js'), 'utf8'), /renderVorschlag/);
});

test('API: Aufgaben, Punkte, Schlüssel, Fehlt, Vorlagen und Auswertung', async () => {
  const k = (await anfrage('/api/klassen', { method: 'POST', body: { name: 'Punkte' } })).json.id;
  await anfrage(`/api/klassen/${k}/import`, { method: 'POST', body: { csv: 'Nachname;Vorname\nGruber;Lena\nWagner;Jonas\n' } });
  const [a, b] = (await anfrage(`/api/klassen/${k}/schueler`)).json;
  const lf = (await anfrage(`/api/klassen/${k}/leistungen`, { method: 'POST', body: { art: 'Schularbeit', datum: '2026-10-01', bezeichnung: 'SA' } })).json.id;

  assert.equal((await anfrage(`/api/leistungen/${lf}/aufgaben`, { method: 'POST', body: { bezeichnung: '1', maxPunkte: 0 } })).status, 400);
  const a1 = (await anfrage(`/api/leistungen/${lf}/aufgaben`, { method: 'POST', body: { bezeichnung: '1', maxPunkte: 10 } })).json.id;
  const a2 = (await anfrage(`/api/leistungen/${lf}/aufgaben`, { method: 'POST', body: { bezeichnung: '2', maxPunkte: 20 } })).json.id;
  assert.equal((await anfrage(`/api/aufgaben/${a2}`, { method: 'PATCH', body: { bezeichnung: '2a' } })).status, 200);
  assert.equal((await anfrage(`/api/leistungen/${lf}/aufgaben/reihenfolge`, { method: 'PUT', body: { ids: [a2, a1] } })).status, 200);
  assert.equal((await anfrage(`/api/leistungen/${lf}/aufgaben/reihenfolge`, { method: 'PUT', body: { ids: [a1] } })).status, 400);

  let u = (await anfrage(`/api/leistungen/${lf}/punkte`)).json;
  assert.deepEqual(u.schluessel.grenzen, [26.5, 22.5, 19, 15.5]);
  assert.deepEqual(u.aufgaben.map((x) => x.id), [a2, a1]);

  assert.equal((await anfrage('/api/punkte', { method: 'PUT', body: { aufgabeId: a1, schuelerId: a.id, punkte: 11 } })).status, 400);
  assert.equal((await anfrage('/api/punkte', { method: 'PUT', body: { aufgabeId: a1, schuelerId: a.id, punkte: '9,5' } })).status, 200);
  assert.equal((await anfrage('/api/punkte', { method: 'PUT', body: { aufgabeId: a2, schuelerId: a.id, punkte: 20 } })).status, 200);
  u = (await anfrage(`/api/leistungen/${lf}/punkte`)).json;
  const za = u.schueler.find((s) => s.id === a.id);
  assert.deepEqual([za.gesamt, za.note, za.quelle, za.prozent], [29.5, 1, 'berechnet', 98.3]);

  assert.equal((await anfrage('/api/fehlt', { method: 'PUT', body: { leistungsfeststellungId: lf, schuelerId: b.id, fehlt: true } })).status, 200);
  assert.equal((await anfrage('/api/punkte', { method: 'PUT', body: { aufgabeId: a1, schuelerId: b.id, punkte: 1 } })).status, 400);

  const w = (await anfrage(`/api/leistungen/${lf}/auswertung`)).json;
  assert.deepEqual([w.notenspiegel[1], w.anzahlFehlt, w.durchschnittsnote], [1, 1, 1]);

  assert.equal((await anfrage(`/api/leistungen/${lf}/schluessel`, { method: 'PUT', body: { grenzen: [30, 20, 10, 5] } })).status, 200);
  assert.equal((await anfrage(`/api/leistungen/${lf}/schluessel`, { method: 'PUT', body: { grenzen: [5, 10, 20, 30] } })).status, 400);
  assert.equal((await anfrage(`/api/leistungen/${lf}/schluessel/automatisch`, { method: 'POST', body: {} })).status, 200);
  assert.deepEqual((await anfrage(`/api/leistungen/${lf}/punkte`)).json.schluessel.grenzen, [26.5, 22.5, 19, 15.5]);

  const vl = await anfrage('/api/vorlagen');
  assert.equal(vl.json[0].name, 'Standard');
  const neu = await anfrage('/api/vorlagen', { method: 'POST', body: { name: 'Streng', grenzen: [{ prozent: 90, modus: 'ab' }, { prozent: 80, modus: 'ab' }, { prozent: 70, modus: 'ab' }, { prozent: 60, modus: 'mehr_als' }] } });
  assert.equal(neu.status, 201);
  assert.equal((await anfrage('/api/vorlagen', { method: 'POST', body: { name: 'Streng', grenzen: [] } })).status, 400);
  assert.equal((await anfrage(`/api/leistungen/${lf}/schluessel/vorlage`, { method: 'POST', body: { vorlageId: neu.json.id } })).status, 200);
  assert.deepEqual((await anfrage(`/api/leistungen/${lf}/punkte`)).json.schluessel.grenzen, [27, 24, 21, 18.5]);
  assert.equal((await anfrage(`/api/vorlagen/${neu.json.id}`, { method: 'PUT', body: { name: 'Streng 2' } })).status, 200);
  assert.equal((await anfrage(`/api/vorlagen/${neu.json.id}/standard`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await anfrage(`/api/vorlagen/${neu.json.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await anfrage(`/api/vorlagen/${vl.json[0].id}`, { method: 'DELETE' })).status, 400); // letzte

  const lf2 = (await anfrage(`/api/klassen/${k}/leistungen`, { method: 'POST', body: { art: 'Test', datum: '2026-11-01', bezeichnung: 'T' } })).json.id;
  assert.equal((await anfrage(`/api/leistungen/${lf2}/aufgaben/uebernehmen`, { method: 'POST', body: { vonLeistungId: lf } })).json.anzahl, 2);

  const csv = await anfrage(`/api/klassen/${k}/export.csv`);
  assert.match(csv.text, /Gesamtpunkte/);
  assert.equal((await anfrage(`/api/schueler/${a.id}/auskunft.json`)).json.punkte.length, 2);

  assert.equal((await anfrage(`/api/aufgaben/${a1}`, { method: 'DELETE' })).status, 400); // manueller Schlüssel (27) passt nicht zu 20 Punkten
  await anfrage(`/api/leistungen/${lf}/schluessel/automatisch`, { method: 'POST', body: {} });
  assert.equal((await anfrage(`/api/aufgaben/${a1}`, { method: 'DELETE' })).status, 204);
  assert.equal((await anfrage(`/api/aufgaben/${a1}`, { method: 'DELETE' })).status, 400);
  await anfrage(`/api/klassen/${k}`, { method: 'DELETE' });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM punkte').get().c, 0);
});

test('UI: Punkteansicht und Vorlagenverwaltung sind vorhanden', () => {
  const noten = readFileSync(join(ROOT, 'public', 'views', 'noten.js'), 'utf8');
  assert.match(noten, /renderLeistung|zeigeLeistung/);
  assert.ok(readFileSync(join(ROOT, 'public', 'views', 'leistung.js'), 'utf8').includes('Notenschlüssel'));
  assert.match(readFileSync(join(ROOT, 'public', 'views', 'archiv.js'), 'utf8'), /Schlüsselvorlagen/);
});

test('UI Punkteerfassung: kein Neuaufbau pro Eingabe (Scroll/Fokus bleiben), Enter springt weiter, Scrollposition bleibt bei Neuaufbau', () => {
  const q = readFileSync(join(ROOT, 'public', 'views', 'leistung.js'), 'utf8');
  const handler = q.slice(q.indexOf("ein.addEventListener('change'"), q.indexOf('return ein;'));
  assert.match(handler, /aktualisiere\(\)/);
  assert.doesNotMatch(handler, /\bneu\(\)/, 'der Eingabe-Handler darf die Ansicht nicht neu aufbauen');
  assert.match(q, /fokusNach/);
  assert.match(q, /window\.scrollTo\(0, y\)/);
});

test('Archiv-Ansicht: Vorlagenkarten werden einzeln angehängt (kein „[object HTMLDivElement]“)', () => {
  assert.match(readFileSync(join(ROOT, 'public', 'views', 'archiv.js'), 'utf8'), /\.\.\.vorlagenKarten/);
});

test('favicon.ico antwortet ohne 404 und ohne Inhalt', async () => {
  const r = await anfrage('/favicon.ico');
  assert.equal(r.status, 204);
  assert.match(r.headers['content-security-policy'], /^default-src 'self'/);
});

// --- Navigation (UX) -------------------------------------------------------------------------

const lies = (...teile) => readFileSync(join(ROOT, 'public', ...teile), 'utf8');

test('Navigation: Ansichten haben eigene Adressen und funktionieren mit Zurück/Vorwärts (hashchange, kein replaceState)', () => {
  const app = lies('app.js');
  assert.match(app, /addEventListener\('hashchange'/);
  assert.match(app, /noten\/leistung-/);
  assert.doesNotMatch(app, /replaceState/, 'replaceState würde den Verlauf überschreiben');
  assert.match(lies('views', 'noten.js'), /ctx\.zeigeLeistung/);
});

test('Navigation: Brotkrumen in der Leistungsansicht, Link statt Zurück-Knopf', () => {
  const l = lies('views', 'leistung.js');
  assert.match(l, /brotkrumen/);
  assert.match(l, /href: '#noten'/);
  assert.doesNotMatch(l, /Zurück zu den Noten/);
});

test('Navigation: Begriffe eindeutig (Mitarbeit, Einstellungen, Reaktivieren, Sicherung einspielen)', () => {
  const html = lies('index.html');
  assert.match(html, /data-ansicht="heute">Mitarbeit</);
  assert.match(html, /data-ansicht="archiv">Einstellungen</);
  assert.match(lies('views', 'archiv.js'), /Klasse reaktivieren/);
  assert.match(lies('views', 'export.js'), /Sicherung einspielen/);
});

test('Navigation: leere Klasse führt zum Schülerimport (kein toter Zustand)', () => {
  assert.match(lies('dom.js'), /export function keineSchueler/);
  for (const v of ['heute', 'noten', 'vorschlag']) assert.match(lies('views', `${v}.js`), /keineSchueler/, v);
  assert.match(lies('app.js'), /#schueler/); // neue Klasse landet beim Import
});

test('API: Leistungsfeststellung löschen (204), danach weg; unbekannte ID 400; andere bleiben', async () => {
  const k = (await anfrage('/api/klassen', { method: 'POST', body: { name: 'LOESCH-LF' } })).json.id;
  const neu = async (bez) => (await anfrage(`/api/klassen/${k}/leistungen`, { method: 'POST', body: { art: 'Test', datum: '2026-10-01', bezeichnung: bez } })).json.id;
  const lf1 = await neu('weg');
  const lf2 = await neu('bleibt');
  await anfrage(`/api/leistungen/${lf1}/aufgaben`, { method: 'POST', body: { bezeichnung: '1', maxPunkte: 10 } });
  assert.equal((await anfrage(`/api/leistungen/${lf1}`, { method: 'DELETE' })).status, 204);
  assert.equal((await anfrage(`/api/leistungen/${lf1}`, { method: 'DELETE' })).status, 400);
  assert.equal((await anfrage(`/api/leistungen/${lf1}/punkte`)).status, 400);
  const t = (await anfrage(`/api/klassen/${k}/noten`)).json;
  assert.deepEqual(t.leistungen.map((l) => l.id), [lf2]);
  await anfrage(`/api/klassen/${k}`, { method: 'DELETE' });
});

test('UX: Detailansicht bietet „Leistungsfeststellung löschen“ mit Bestätigung und führt zurück zu Noten', () => {
  const quelle = readFileSync(join(ROOT, 'public/views/leistung.js'), 'utf8');
  assert.match(quelle, /Leistungsfeststellung löschen/);
  assert.match(quelle, /confirm\(/);
  assert.match(quelle, /api\.loescheLeistung\(/);
  assert.match(quelle, /geheZu\('noten'\)/);
  assert.match(readFileSync(join(ROOT, 'public/api.js'), 'utf8'), /loescheLeistung/);
});

test('Start: belegter Port führt zu EADDRINUSE-Ablehnung statt Absturz', async () => {
  await assert.rejects(startServer({ db, port: srv.port }), (e) => e.code === 'EADDRINUSE');
});

test('UX: Spaltenkopf der Leistungsfeststellung ist als Link erkennbar und nennt Bearbeiten/Löschen', () => {
  const noten = readFileSync(join(ROOT, 'public/views/noten.js'), 'utf8');
  assert.match(noten, /Bearbeiten · Löschen/);
  assert.match(noten, /kopf-klickbar/);
  const css = readFileSync(join(ROOT, 'public/style.css'), 'utf8');
  assert.match(css, /th\.kopf-klickbar:hover/);
  assert.match(css, /button\.link\s*\{[^}]*color:\s*var\(--primaer\)/);
});

test('Entwicklungsmodus: npm run dev startet mit automatischem Neustart und ohne neuen Browser-Tab je Neustart', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.dev, /^node --watch /);
  assert.match(pkg.scripts.dev, /--no-browser$/);
  assert.doesNotMatch(pkg.scripts.start, /--watch/);
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['better-sqlite3', 'express']);
  assert.equal(sollBrowserOeffnen({}, ['node', 'server.js']), true);
  assert.equal(sollBrowserOeffnen({}, ['node', 'server.js', '--no-browser']), false);
  assert.equal(sollBrowserOeffnen({ NOTEN_NO_BROWSER: '1' }, ['node', 'server.js']), false);
});
