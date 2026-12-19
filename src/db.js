import Database from 'better-sqlite3';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { sichereStandardVorlage } from './vorlagen.js';

// Gespeichert werden nur Vorname, Nachname, Klasse, optional Katalognummer,
// dazu Noten, Mitarbeit und Abwesenheiten (nur Datum) (SPEC.md, Datenschutz Punkt 3). Keine weiteren Personenfelder.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS klasse (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  archiviert_am TEXT            -- ISO-Datum, NULL = aktiv
);

CREATE TABLE IF NOT EXISTS schueler (
  id INTEGER PRIMARY KEY,
  klasse_id INTEGER NOT NULL REFERENCES klasse(id) ON DELETE CASCADE,
  nachname TEXT NOT NULL,
  vorname TEXT NOT NULL,
  katalognummer INTEGER CHECK (katalognummer IS NULL OR katalognummer >= 1)
);
CREATE INDEX IF NOT EXISTS idx_schueler_klasse ON schueler(klasse_id);

CREATE TABLE IF NOT EXISTS leistungsfeststellung (
  id INTEGER PRIMARY KEY,
  klasse_id INTEGER NOT NULL REFERENCES klasse(id) ON DELETE CASCADE,
  art TEXT NOT NULL CHECK (art IN ('Schularbeit','Test','Mündlich','Projekt','Sonstiges')),
  datum TEXT NOT NULL,
  bezeichnung TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS note (
  id INTEGER PRIMARY KEY,
  leistungsfeststellung_id INTEGER NOT NULL REFERENCES leistungsfeststellung(id) ON DELETE CASCADE,
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  note INTEGER NOT NULL CHECK (note IN (1,2,3,4,5)),   -- nur ganze Noten (SPEC: Entscheidungen)
  kommentar TEXT,
  UNIQUE (leistungsfeststellung_id, schueler_id)
);

CREATE TABLE IF NOT EXISTS mitarbeit (
  id INTEGER PRIMARY KEY,
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  datum TEXT NOT NULL,
  wert TEXT NOT NULL CHECK (wert IN ('+','~','–')),
  notiz TEXT
);
CREATE INDEX IF NOT EXISTS idx_mitarbeit_schueler ON mitarbeit(schueler_id);

-- Abwesend in der Stunde an diesem Tag. Nur das Datum, kein Grund (Datenminimierung).
CREATE TABLE IF NOT EXISTS abwesenheit (
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  datum TEXT NOT NULL,
  PRIMARY KEY (schueler_id, datum)
);

CREATE TABLE IF NOT EXISTS einstellung (
  schluessel TEXT PRIMARY KEY,
  wert TEXT NOT NULL
);
INSERT OR IGNORE INTO einstellung (schluessel, wert) VALUES ('aufbewahrung_jahre', '1');

CREATE TABLE IF NOT EXISTS aufgabe (
  id INTEGER PRIMARY KEY,
  leistungsfeststellung_id INTEGER NOT NULL REFERENCES leistungsfeststellung(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  bezeichnung TEXT NOT NULL,
  max_punkte REAL NOT NULL CHECK (max_punkte > 0 AND max_punkte * 2 = CAST(max_punkte * 2 AS INTEGER))
);
CREATE INDEX IF NOT EXISTS idx_aufgabe_lf ON aufgabe(leistungsfeststellung_id);

CREATE TABLE IF NOT EXISTS punkte (
  aufgabe_id INTEGER NOT NULL REFERENCES aufgabe(id) ON DELETE CASCADE,
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  punkte REAL NOT NULL CHECK (punkte >= 0 AND punkte * 2 = CAST(punkte * 2 AS INTEGER)),
  PRIMARY KEY (aufgabe_id, schueler_id)
);
CREATE INDEX IF NOT EXISTS idx_punkte_schueler ON punkte(schueler_id);

CREATE TABLE IF NOT EXISTS fehlt (
  leistungsfeststellung_id INTEGER NOT NULL REFERENCES leistungsfeststellung(id) ON DELETE CASCADE,
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  PRIMARY KEY (leistungsfeststellung_id, schueler_id)
);

CREATE TABLE IF NOT EXISTS fruehwarnung (
  id INTEGER PRIMARY KEY,
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  ausgeteilt_am TEXT NOT NULL,
  zurueck_am TEXT,              -- unterschrieben zurück; NULL = noch offen
  notiz TEXT,
  CHECK (zurueck_am IS NULL OR zurueck_am >= ausgeteilt_am)
);
CREATE INDEX IF NOT EXISTS idx_fruehwarnung_schueler ON fruehwarnung(schueler_id);

CREATE TABLE IF NOT EXISTS unterschrift (
  leistungsfeststellung_id INTEGER NOT NULL REFERENCES leistungsfeststellung(id) ON DELETE CASCADE,
  schueler_id INTEGER NOT NULL REFERENCES schueler(id) ON DELETE CASCADE,
  zurueck_am TEXT NOT NULL,     -- Datum, an dem die Arbeit unterschrieben zurückkam
  PRIMARY KEY (leistungsfeststellung_id, schueler_id)
);
CREATE INDEX IF NOT EXISTS idx_unterschrift_schueler ON unterschrift(schueler_id);

CREATE TABLE IF NOT EXISTS notenschluessel_vorlage (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ist_standard INTEGER NOT NULL DEFAULT 0,
  p1 REAL NOT NULL, m1 TEXT NOT NULL CHECK (m1 IN ('ab','mehr_als')),
  p2 REAL NOT NULL, m2 TEXT NOT NULL CHECK (m2 IN ('ab','mehr_als')),
  p3 REAL NOT NULL, m3 TEXT NOT NULL CHECK (m3 IN ('ab','mehr_als')),
  p4 REAL NOT NULL, m4 TEXT NOT NULL CHECK (m4 IN ('ab','mehr_als'))
);
`;

const spalten = (db, tabelle) => new Set(db.prepare(`SELECT name FROM pragma_table_info('${tabelle}')`).all().map((r) => r.name));

/** Ergänzt Spalten in bereits vorhandenen Datenbanken (ältere Versionen). Bestehende Daten bleiben erhalten. */
function migriere(db) {
  const lf = spalten(db, 'leistungsfeststellung');
  for (const sp of ['grenze_1', 'grenze_2', 'grenze_3', 'grenze_4']) {
    if (!lf.has(sp)) db.exec(`ALTER TABLE leistungsfeststellung ADD COLUMN ${sp} REAL`); // Mindestpunkte Note 1–4
  }
  if (!lf.has('schluessel_auto')) {
    db.exec('ALTER TABLE leistungsfeststellung ADD COLUMN schluessel_auto INTEGER NOT NULL DEFAULT 1');
  }
  if (!lf.has('ausgeteilt_am')) db.exec('ALTER TABLE leistungsfeststellung ADD COLUMN ausgeteilt_am TEXT'); // korrigierte Arbeit ausgeteilt
  if (!spalten(db, 'note').has('quelle')) {
    db.exec("ALTER TABLE note ADD COLUMN quelle TEXT NOT NULL DEFAULT 'manuell' CHECK (quelle IN ('berechnet','manuell'))");
  }
}

/** Öffnet (und legt ggf. an) die Datenbank. Pfad ':memory:' für Tests. */
export function openDb(pfad) {
  if (pfad !== ':memory:') mkdirSync(dirname(pfad), { recursive: true, mode: 0o700 });
  const db = new Database(pfad);
  db.pragma('foreign_keys = ON');
  db.pragma('secure_delete = ON'); // gelöschte Inhalte werden überschrieben
  db.exec(SCHEMA);
  migriere(db);
  sichereStandardVorlage(db);
  if (pfad !== ':memory:') chmodSync(pfad, 0o600); // nur der eigene Benutzer darf lesen
  return db;
}
