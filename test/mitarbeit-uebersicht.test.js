import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { heuteIso } from '../src/datum.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch } from '../src/repo.js';
import { fuegeMitarbeitHinzu } from '../src/leistung.js';
import { setzeJahreseinstellung } from '../src/jahresuebersicht.js';
import { mitarbeitNachStunden } from '../src/mitarbeit-uebersicht.js';
import { startServer } from '../src/server.js';

function aufbau() {
  const db = openDb(':memory:');
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nWagner;Jonas;2\nGruber;Lena;1\n'));
  const [a, b] = listeSchueler(db, klasse); // nach Katalognummer: Gruber, Wagner
  const mit = (s, wert, datum, notiz) => fuegeMitarbeitHinzu(db, { schuelerId: s.id, wert, datum, notiz });
  return { db, klasse, a, b, mit };
}

test('Übersicht nach Stunden: Tage mit Einträgen chronologisch, je Tag Anzahl und Werte', () => {
  const { db, klasse, a, b, mit } = aufbau();
  mit(a, '+', '2026-10-07');
  mit(b, '–', '2026-10-07');
  mit(a, '~', '2026-09-15', 'Hausübung vergessen');
  mit(a, '+', '2026-10-07'); // zweiter Eintrag am selben Tag
  const u = mitarbeitNachStunden(db, klasse, { heute: '2026-12-19' });
  assert.equal(u.zeitraum, 'sem1');
  assert.deepEqual(u.stunden.map((s) => s.datum), ['2026-09-15', '2026-10-07']);
  assert.deepEqual(u.stunden[1], { datum: '2026-10-07', anzahl: 3, summe: { '+': 2, '~': 0, '–': 1 }, abwesend: 0 });
  assert.deepEqual(u.schueler.map((s) => s.katalognummer), [1, 2]);
  const lena = u.schueler[0];
  assert.deepEqual(lena.summe, { '+': 2, '~': 1, '–': 0 });
  assert.deepEqual(lena.eintraege.map((e) => [e.datum, e.wert, e.notiz]), [
    ['2026-09-15', '~', 'Hausübung vergessen'], ['2026-10-07', '+', null], ['2026-10-07', '+', null],
  ]);
  assert.deepEqual(u.schueler[1].eintraege.map((e) => e.wert), ['–']);
});

test('Übersicht nach Stunden: Zeitraum 1. Semester, 2. Semester, Schuljahr (Grenze aus der Jahresübersicht)', () => {
  const { db, klasse, a, mit } = aufbau();
  setzeJahreseinstellung(db, { halbjahrBis: '2027-02-12' });
  mit(a, '+', '2026-08-31'); // voriges Schuljahr
  mit(a, '+', '2026-09-01');
  mit(a, '~', '2027-02-12'); // letzter Tag 1. Semester
  mit(a, '–', '2027-02-13');
  mit(a, '+', '2027-08-31');
  const tage = (zeitraum, heute) => mitarbeitNachStunden(db, klasse, { zeitraum, heute }).stunden.map((s) => s.datum);
  assert.deepEqual(tage('sem1', '2026-12-19'), ['2026-09-01', '2027-02-12']);
  assert.deepEqual(tage('sem2', '2026-12-19'), ['2027-02-13', '2027-08-31']);
  assert.deepEqual(tage('jahr', '2026-12-19'), ['2026-09-01', '2027-02-12', '2027-02-13', '2027-08-31']);
  // ohne Angabe: das Semester, in dem heute liegt
  const imZweiten = mitarbeitNachStunden(db, klasse, { heute: '2027-03-01' });
  assert.deepEqual([imZweiten.zeitraum, imZweiten.von, imZweiten.bis], ['sem2', '2027-02-13', '2027-08-31']);
});

test('Übersicht nach Stunden: ohne Einträge leer, Schüler trotzdem vorhanden; Fehler ohne Namen', () => {
  const { db, klasse } = aufbau();
  const u = mitarbeitNachStunden(db, klasse, { heute: '2026-12-19' });
  assert.deepEqual(u.stunden, []);
  assert.equal(u.schueler.length, 2);
  assert.throws(() => mitarbeitNachStunden(db, klasse, { zeitraum: 'woche' }), /Zeitraum/);
  assert.throws(() => mitarbeitNachStunden(db, 9999), (e) => /nicht gefunden/.test(e.message) && !/Gruber|Wagner/.test(e.message));
});

test('Übersicht nach Stunden: andere Klassen erscheinen nicht', () => {
  const { db, klasse, a, mit } = aufbau();
  const andere = legeKlasseAn(db, '3BHIT');
  fuehreImportDurch(db, andere, vorschauImport(db, andere, 'Nachname;Vorname;Katalognummer\nHuber;Max;1\n'));
  const [x] = listeSchueler(db, andere);
  mit(a, '+', '2026-10-07');
  mit(x, '–', '2026-10-08');
  const u = mitarbeitNachStunden(db, klasse, { zeitraum: 'jahr', heute: '2026-12-19' });
  assert.deepEqual(u.stunden.map((s) => s.datum), ['2026-10-07']);
});

function anfrage(port, pfad) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: pfad }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; });
      res.on('end', () => resolve({ status: res.statusCode, json: t ? JSON.parse(t) : null }));
    }).on('error', reject);
  });
}

test('API: Übersicht nach Stunden abrufen, ungültiger Zeitraum ergibt 400', async (t) => {
  const { db, klasse, a, mit } = aufbau();
  mit(a, '+', heuteIso());
  const srv = await startServer({ db, port: 0 });
  t.after(() => srv.close());
  const r = await anfrage(srv.port, `/api/klassen/${klasse}/mitarbeit/stunden`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.stunden.map((s) => s.datum), [heuteIso()]); // Standard: aktuelles Semester
  assert.equal((await anfrage(srv.port, `/api/klassen/${klasse}/mitarbeit/stunden?zeitraum=jahr`)).json.zeitraum, 'jahr');
  assert.equal((await anfrage(srv.port, `/api/klassen/${klasse}/mitarbeit/stunden?zeitraum=x`)).status, 400);
  // die bisherige Zusammenfassung bleibt erreichbar
  assert.equal((await anfrage(srv.port, `/api/klassen/${klasse}/mitarbeit`)).status, 200);
});

test('UX: Reiter „Mitarbeit“ schaltet zwischen Erfassen und Übersicht nach Stunden um', () => {
  const lies = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
  assert.match(lies('app.js'), /stunden: renderMitarbeitUebersicht/);
  assert.match(lies('views/heute.js'), /mitarbeitUmschalter\(ctx, 'heute'\)/);
  const v = lies('views/mitarbeit-uebersicht.js');
  for (const text of ['Übersicht nach Stunden', '1. Semester', '2. Semester', 'window.print()', 'nachtragen']) assert.ok(v.includes(text), text);
});

test('Notiz für alle: gemeinsame Stundennotiz wird mit der eigenen Notiz kombiniert', async () => {
  const { kombiniereNotiz } = await import('../public/notiz.js');
  assert.equal(kombiniereNotiz('Kontrolle Bsp. 3.12', ''), 'Kontrolle Bsp. 3.12');
  assert.equal(kombiniereNotiz('  Kontrolle Bsp. 3.12 ', 'unvollständig'), 'Kontrolle Bsp. 3.12 – unvollständig');
  assert.equal(kombiniereNotiz('', ' nur eigene '), 'nur eigene');
  assert.equal(kombiniereNotiz(undefined, null), '');
});

test('Notiz für alle: wird bei jedem Eintrag der Stunde gespeichert und in der Übersicht je Tag gezählt', async () => {
  const { kombiniereNotiz, notizenDesTages } = await import('../public/notiz.js');
  const { db, klasse, a, b, mit } = aufbau();
  const gemeinsam = 'Kontrolle Bsp. 3.12';
  mit(a, '+', '2026-12-17', kombiniereNotiz(gemeinsam, ''));
  mit(b, '–', '2026-12-17', kombiniereNotiz(gemeinsam, 'nicht gemacht'));
  mit(a, '~', '2026-12-18', kombiniereNotiz('', ''));
  const u = mitarbeitNachStunden(db, klasse, { heute: '2026-12-19' });
  const eintraege = u.schueler.flatMap((s) => s.eintraege);
  assert.deepEqual(eintraege.filter((e) => e.datum === '2026-12-17').map((e) => e.notiz).sort(), ['Kontrolle Bsp. 3.12', 'Kontrolle Bsp. 3.12 – nicht gemacht']);
  assert.equal(eintraege.find((e) => e.datum === '2026-12-18').notiz, null); // leere Notiz wird nicht gespeichert
  assert.deepEqual(notizenDesTages([...eintraege, { datum: '2026-12-17', notiz: gemeinsam }].filter((e) => e.datum === '2026-12-17')), [
    { notiz: 'Kontrolle Bsp. 3.12', anzahl: 2 }, { notiz: 'Kontrolle Bsp. 3.12 – nicht gemacht', anzahl: 1 },
  ]);
});

test('UX: Erfassung hat ein Feld „Notiz für alle“, das in jeden Eintrag übernommen wird', () => {
  const v = readFileSync(new URL('../public/views/heute.js', import.meta.url), 'utf8');
  assert.ok(v.includes("'Notiz für alle '"));
  assert.match(v, /notiz: kombiniereNotiz\(stundennotiz\.value, notiz\.value\)/);
});
