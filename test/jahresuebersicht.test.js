import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { legeKlasseAn, listeSchueler, vorschauImport, fuehreImportDurch } from '../src/repo.js';
import { fuegeMitarbeitHinzu, legeLeistungsfeststellungAn, setzeNote } from '../src/leistung.js';
import { berechneNotenvorschlag } from '../src/notenvorschlag.js';
import {
  schuljahrVon, standardHalbjahr, leseJahreseinstellung, setzeJahreseinstellung, berechneJahresuebersicht,
} from '../src/jahresuebersicht.js';
import { erstelleSicherung, stelleWiederHer } from '../src/export.js';
import { startServer } from '../src/server.js';

const HEUTE = '2027-06-20';
const GRENZE = '2027-02-12';

function aufbau() {
  const db = openDb(':memory:');
  const klasse = legeKlasseAn(db, '2AHIT');
  fuehreImportDurch(db, klasse, vorschauImport(db, klasse, 'Nachname;Vorname;Katalognummer\nGruber;Lena;1\nWagner;Jonas;2\n'));
  const [a, b] = listeSchueler(db, klasse);
  const note = (s, n, datum, art = 'Test') => {
    const lf = legeLeistungsfeststellungAn(db, { klasseId: klasse, art, datum, bezeichnung: `${art} ${datum}` });
    setzeNote(db, { leistungsfeststellungId: lf, schuelerId: s.id, note: n });
  };
  const mit = (s, wert, datum) => fuegeMitarbeitHinzu(db, { schuelerId: s.id, wert, datum });
  const von = (s, optionen = {}) => berechneJahresuebersicht(db, klasse, { halbjahrBis: GRENZE, heute: HEUTE, ...optionen }).schueler.find((x) => x.schuelerId === s.id);
  return { db, klasse, a, b, note, mit, von };
}

test('Schuljahr läuft vom 1.9. bis 31.8.; Standard für das Halbjahr ist der 15.2.', () => {
  assert.deepEqual(schuljahrVon('2026-09-01'), { von: '2026-09-01', bis: '2027-08-31' });
  assert.deepEqual(schuljahrVon('2027-08-31'), { von: '2026-09-01', bis: '2027-08-31' });
  assert.equal(standardHalbjahr('2026-12-05'), '2027-02-15');
  assert.equal(standardHalbjahr('2027-06-20'), '2027-02-15');
});

test('Semester werden getrennt berechnet; der Grenztag zählt zum 1. Semester; andere Schuljahre zählen nicht', () => {
  const { a, note, mit, von } = aufbau();
  note(a, 5, '2026-06-01'); // voriges Schuljahr
  mit(a, '–', '2026-08-31');
  note(a, 2, '2026-10-01');
  mit(a, '+', GRENZE);
  note(a, 4, '2027-02-13');
  mit(a, '~', '2027-05-01');
  note(a, 1, '2027-09-01'); // nächstes Schuljahr
  const s = von(a);
  assert.deepEqual([s.semester1.leistungen.anzahl, s.semester1.mitarbeit.anzahl], [1, 1]);
  assert.deepEqual([s.semester2.leistungen.anzahl, s.semester2.mitarbeit.anzahl], [1, 1]);
  assert.equal(s.semester1.wert, 1.5); // Test 2 (Gewicht 2) und Mitarbeit 1 (Gewicht 2)
  assert.equal(s.semester2.wert, 3.5);
});

test('das 1. Semester entspricht dem Notenvorschlag zum Stichtag Halbjahr', () => {
  const { db, klasse, a, note, mit, von } = aufbau();
  note(a, 2, '2026-10-01', 'Schularbeit');
  note(a, 4, '2026-11-01');
  mit(a, '+', '2026-11-02');
  const v = berechneNotenvorschlag(db, klasse, GRENZE).schueler.find((x) => x.schuelerId === a.id);
  const s = von(a).semester1;
  assert.deepEqual([s.wert, s.note, s.leistungen, s.mitarbeit], [v.wert, v.vorschlag, v.leistungen, v.mitarbeit]);
});

test('Gesamtnote: Standard 40 : 60, späteres Semester zählt mehr; Gewichtung änderbar', () => {
  const { db, a, note, von } = aufbau();
  note(a, 2, '2026-10-01');
  note(a, 3, '2027-04-01');
  assert.deepEqual(von(a).gesamt, { wert: 2.6, note: 3, basis: 'beide' });
  setzeJahreseinstellung(db, { anteil1: 50 });
  assert.deepEqual(von(a).gesamt, { wert: 2.5, note: 3, basis: 'beide' });
  setzeJahreseinstellung(db, { anteil1: 70 });
  assert.deepEqual(von(a).gesamt, { wert: 2.3, note: 2, basis: 'beide' });
});

test('Gesamtnote rechnet mit den genauen Semesterwerten, nicht mit den gerundeten Semesternoten', () => {
  const { a, note, von } = aufbau();
  note(a, 1, '2026-10-01'); note(a, 2, '2026-10-02'); note(a, 2, '2026-10-03'); // Ø 1,666…
  note(a, 3, '2027-04-01');
  assert.equal(von(a).gesamt.wert, 2.47); // 0,4 · 5/3 + 0,6 · 3
  assert.equal(von(a).gesamt.note, 2);
});

test('fehlt ein Semester, wird das gekennzeichnet; ohne Daten keine Gesamtnote', () => {
  const { a, b, note, von } = aufbau();
  note(a, 2, '2026-10-01');
  assert.deepEqual(von(a).gesamt, { wert: 2, note: 2, basis: 'nur1' });
  assert.equal(von(a).semester2.note, null);
  assert.deepEqual(von(b).gesamt, { wert: null, note: null, basis: null });
  note(b, 4, '2027-04-01');
  assert.deepEqual(von(b).gesamt, { wert: 4, note: 4, basis: 'nur2' });
});

test('Einstellungen: Halbjahr und Anteil werden gespeichert; veraltetes Datum aus dem Vorjahr wird nicht weiterverwendet', () => {
  const { db } = aufbau();
  assert.deepEqual(leseJahreseinstellung(db, HEUTE), { halbjahrBis: '2027-02-15', anteil1: 40 });
  setzeJahreseinstellung(db, { halbjahrBis: GRENZE });
  setzeJahreseinstellung(db, { anteil1: 45 });
  assert.deepEqual(leseJahreseinstellung(db, HEUTE), { halbjahrBis: GRENZE, anteil1: 45 });
  assert.deepEqual(leseJahreseinstellung(db, '2027-10-01'), { halbjahrBis: '2028-02-15', anteil1: 45 });
});

test('Einstellungen: ungültige Werte werden abgelehnt', () => {
  const { db, klasse } = aufbau();
  for (const anteil1 of [-1, 101, 40.5, '40', NaN]) assert.throws(() => setzeJahreseinstellung(db, { anteil1 }), /Anteil/, String(anteil1));
  for (const halbjahrBis of ['2027-13-01', 'x', '2027-08-15', '2027-09-10']) assert.throws(() => setzeJahreseinstellung(db, { halbjahrBis }), /Halbjahr|Datum/, halbjahrBis);
  assert.throws(() => berechneJahresuebersicht(db, klasse, { halbjahrBis: 'x' }), /Datum|Halbjahr/);
  assert.throws(() => berechneJahresuebersicht(db, 9999), /Klasse nicht gefunden/);
});

test('Einstellungen sind Teil der Sicherung', () => {
  const { db } = aufbau();
  setzeJahreseinstellung(db, { halbjahrBis: GRENZE, anteil1: 30 });
  const ziel = openDb(':memory:');
  stelleWiederHer(ziel, JSON.parse(JSON.stringify(erstelleSicherung(db))));
  assert.deepEqual(leseJahreseinstellung(ziel, HEUTE), { halbjahrBis: GRENZE, anteil1: 30 });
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

test('API: Jahresübersicht abrufen (auch mit anderem Halbjahr) und Einstellungen speichern', async (t) => {
  const { db, klasse, a, note } = aufbau();
  note(a, 2, '2026-10-01');
  const srv = await startServer({ db, port: 0 });
  t.after(() => srv.close());
  const pfad = `/api/klassen/${klasse}/jahresuebersicht`;
  assert.equal((await anfrage(srv.port, '/api/einstellungen', { method: 'PUT', body: { jahr: { halbjahrBis: '2027-02-12', anteil1: 50 } } })).status, 200);
  const r = (await anfrage(srv.port, `${pfad}?halbjahrBis=2027-02-12`)).json;
  assert.deepEqual([r.halbjahrBis, r.anteil1, r.schueler.length], ['2027-02-12', 50, 2]);
  assert.equal((await anfrage(srv.port, `${pfad}?halbjahrBis=falsch`)).status, 400);
  const e = (await anfrage(srv.port, '/api/einstellungen')).json;
  assert.equal(e.jahr.anteil1, 50);
});

test('UX: Reiter „Jahresübersicht“ mit beiden Semestern, Gesamtnote und Druckknopf', () => {
  const lies = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
  assert.match(lies('index.html'), /data-ansicht="jahr">Jahresübersicht</);
  assert.match(lies('app.js'), /jahr: renderJahr/);
  const v = lies('views/jahr.js');
  for (const text of ['1. Semester', '2. Semester', 'Gesamt', 'window.print()', 'keine Note']) assert.ok(v.includes(text), text);
});

test('UX: h() fügt auch verschachtelte Kinderlisten als Elemente ein, nicht als „[object …]“', async () => {
  class Knoten { constructor() { this.kinder = []; } append(k) { this.kinder.push(k); } addEventListener() {} setAttribute() {} }
  globalThis.Node = Knoten;
  globalThis.document = { createElement: () => new Knoten(), createTextNode: (t) => t };
  try {
    const { h } = await import('../public/dom.js');
    const [a, b] = [new Knoten(), new Knoten()];
    assert.deepEqual(h('tr', {}, [[a], [b, 'x']]).kinder, [a, b, 'x']);
  } finally { delete globalThis.Node; delete globalThis.document; }
});
