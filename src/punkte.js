// Aufgaben, Punkte, „fehlt“-Markierung und Notenschlüssel (in Punkten) einer Leistungsfeststellung.
// Fehlermeldungen enthalten keine Namen oder Punktzahlen (Datenschutz Punkt 5).
import { EingabeFehler } from './fehler.js';
import { aktualisiereNoten, grenzenVon, negativBilanz } from './notenberechnung.js';
import { berechneGrenzen, leseVorlage, standardVorlage } from './vorlagen.js';

const runde1 = (x) => Math.round(x * 10) / 10;
const runde2 = (x) => Math.round(x * 100) / 100;
const istHalbpunkt = (x) => typeof x === 'number' && Number.isFinite(x) && Number.isInteger(x * 2);

function lfMussExistieren(db, id) {
  const lf = db.prepare('SELECT * FROM leistungsfeststellung WHERE id = ?').get(id);
  if (!lf) throw new EingabeFehler('Leistungsfeststellung nicht gefunden.');
  return lf;
}

function pruefeMax(m) {
  if (!istHalbpunkt(m) || m <= 0) throw new EingabeFehler('Ungültige Maximalpunkte (größer 0, in Halbpunkten).');
  return m;
}

function pruefeBezeichnung(b) {
  const t = String(b ?? '').normalize('NFC').trim();
  if (!t) throw new EingabeFehler('Die Bezeichnung der Aufgabe darf nicht leer sein.');
  return t;
}

/** Punkte als Zahl oder als Text mit Komma/Punkt ("8,5"). */
function parsePunkte(p) {
  let x = p;
  if (typeof p === 'string' && /^\s*\d+([.,]\d+)?\s*$/.test(p)) x = Number(p.trim().replace(',', '.'));
  if (!istHalbpunkt(x) || x < 0) throw new EingabeFehler('Ungültige Punkte (0 bis Maximum der Aufgabe, in Halbpunkten).');
  return x;
}

export function listeAufgaben(db, lfId) {
  return db
    .prepare('SELECT id, position, bezeichnung, max_punkte AS maxPunkte FROM aufgabe WHERE leistungsfeststellung_id = ? ORDER BY position, id')
    .all(lfId);
}

const maxPunkteVon = (db, lfId) =>
  db.prepare('SELECT COALESCE(SUM(max_punkte), 0) m FROM aufgabe WHERE leistungsfeststellung_id = ?').get(lfId).m;

// --- Schlüssel ---------------------------------------------------------------------------

function schreibeSchluessel(db, lfId, grenzen, automatisch) {
  db.prepare('UPDATE leistungsfeststellung SET grenze_1 = ?, grenze_2 = ?, grenze_3 = ?, grenze_4 = ?, schluessel_auto = ? WHERE id = ?')
    .run(grenzen?.[0] ?? null, grenzen?.[1] ?? null, grenzen?.[2] ?? null, grenzen?.[3] ?? null, automatisch ? 1 : 0, lfId);
}

/** Nach jeder Änderung an den Aufgaben: automatischen Schlüssel neu rechnen, manuellen prüfen, Noten aktualisieren. */
function nachAufgabenaenderung(db, lfId) {
  const max = maxPunkteVon(db, lfId);
  const lf = lfMussExistieren(db, lfId);
  if (max === 0) {
    schreibeSchluessel(db, lfId, null, true);
  } else if (lf.schluessel_auto) {
    let g = null;
    try { g = berechneGrenzen(standardVorlage(db).grenzen, max); } catch { /* nicht darstellbar: kein Schlüssel */ }
    schreibeSchluessel(db, lfId, g, true);
  } else if (grenzenVon(lf) && lf.grenze_1 > max) {
    throw new EingabeFehler('Der Schlüssel passt nicht mehr: eine Mindestpunktzahl läge über den neuen Maximalpunkten. Bitte zuerst den Schlüssel ändern.');
  }
  aktualisiereNoten(db, lfId);
}

function pruefeSchluessel(grenzen, max) {
  const fehler = () => new EingabeFehler('Ungültiger Schlüssel (vier Mindestpunktzahlen für die Noten 1–4 in Halbpunkten, streng absteigend, größer 0 und höchstens die Maximalpunkte).');
  if (!Array.isArray(grenzen) || grenzen.length !== 4) throw fehler();
  grenzen.forEach((g, i) => {
    if (!istHalbpunkt(g) || g <= 0 || g > max || (i > 0 && g >= grenzen[i - 1])) throw fehler();
  });
  return grenzen;
}

export function setzeSchluessel(db, lfId, grenzen) {
  lfMussExistieren(db, lfId);
  const max = maxPunkteVon(db, lfId);
  if (max === 0) throw new EingabeFehler('Zuerst Aufgaben anlegen, dann den Schlüssel festlegen.');
  db.transaction(() => {
    schreibeSchluessel(db, lfId, pruefeSchluessel(grenzen, max), false);
    aktualisiereNoten(db, lfId);
  })();
}

export function wendeVorlageAn(db, lfId, vorlageId) {
  lfMussExistieren(db, lfId);
  const vorlage = leseVorlage(db, vorlageId);
  const max = maxPunkteVon(db, lfId);
  if (max === 0) throw new EingabeFehler('Zuerst Aufgaben anlegen, dann die Vorlage anwenden.');
  setzeSchluessel(db, lfId, berechneGrenzen(vorlage.grenzen, max));
}

/** Schlüssel wieder automatisch aus der Standardvorlage berechnen und bei Aufgabenänderungen mitführen. */
export function setzeSchluesselAutomatisch(db, lfId) {
  lfMussExistieren(db, lfId);
  db.transaction(() => {
    db.prepare('UPDATE leistungsfeststellung SET schluessel_auto = 1 WHERE id = ?').run(lfId);
    nachAufgabenaenderung(db, lfId);
  })();
}

export function leseSchluessel(db, lfId) {
  const lf = lfMussExistieren(db, lfId);
  const max = maxPunkteVon(db, lfId);
  const g = grenzenVon(lf);
  const bereiche = g
    ? [1, 2, 3, 4, 5].map((note) => {
      const von = note === 5 ? 0 : g[note - 1];
      const bis = note === 1 ? max : (note === 5 ? g[3] : g[note - 2]) - 0.5;
      return { note, von, bis, prozent: runde1((von / max) * 100) };
    })
    : null;
  return { maxPunkte: max, grenzen: g, automatisch: lf.schluessel_auto === 1, bereiche };
}

// --- Aufgaben ------------------------------------------------------------------------------

export function legeAufgabeAn(db, lfId, { bezeichnung, maxPunkte }) {
  const b = pruefeBezeichnung(bezeichnung);
  const m = pruefeMax(maxPunkte);
  lfMussExistieren(db, lfId);
  return db.transaction(() => {
    const pos = (db.prepare('SELECT COALESCE(MAX(position), 0) p FROM aufgabe WHERE leistungsfeststellung_id = ?').get(lfId).p) + 1;
    const id = Number(db.prepare('INSERT INTO aufgabe (leistungsfeststellung_id, position, bezeichnung, max_punkte) VALUES (?, ?, ?, ?)').run(lfId, pos, b, m).lastInsertRowid);
    nachAufgabenaenderung(db, lfId);
    return id;
  })();
}

function aufgabeMussExistieren(db, id) {
  const a = db.prepare('SELECT id, leistungsfeststellung_id lf, bezeichnung, max_punkte m FROM aufgabe WHERE id = ?').get(id);
  if (!a) throw new EingabeFehler('Aufgabe nicht gefunden.');
  return a;
}

export function aendereAufgabe(db, id, { bezeichnung, maxPunkte }) {
  const a = aufgabeMussExistieren(db, id);
  const b = bezeichnung === undefined ? a.bezeichnung : pruefeBezeichnung(bezeichnung);
  const m = maxPunkte === undefined ? a.m : pruefeMax(maxPunkte);
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM punkte WHERE aufgabe_id = ? AND punkte > ?').get(id, m)) {
      throw new EingabeFehler('Die Maximalpunkte liegen unter einem bereits erfassten Wert.');
    }
    db.prepare('UPDATE aufgabe SET bezeichnung = ?, max_punkte = ? WHERE id = ?').run(b, m, id);
    nachAufgabenaenderung(db, a.lf); // wirft, wenn ein manueller Schlüssel nicht mehr passt (Rollback)
  })();
}

export function loescheAufgabe(db, id) {
  const a = aufgabeMussExistieren(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM aufgabe WHERE id = ?').run(id); // Punkte per Cascade
    nachAufgabenaenderung(db, a.lf);
  })();
  db.exec('VACUUM'); // erfasste Punkte sind personenbezogen: endgültig löschen
}

export function ordneAufgaben(db, lfId, ids) {
  lfMussExistieren(db, lfId);
  const vorhanden = listeAufgaben(db, lfId).map((a) => a.id);
  if (!Array.isArray(ids) || ids.length !== vorhanden.length || new Set(ids).size !== ids.length || !ids.every((i) => vorhanden.includes(i))) {
    throw new EingabeFehler('Die Reihenfolge muss alle Aufgaben genau einmal enthalten.');
  }
  db.transaction(() => ids.forEach((i, idx) => db.prepare('UPDATE aufgabe SET position = ? WHERE id = ?').run(idx + 1, i)))();
}

/** Kopiert die Aufgaben-Struktur (ohne Punkte) einer anderen Leistungsfeststellung derselben Klasse. */
export function uebernehmeAufgaben(db, lfId, vonLfId) {
  const ziel = lfMussExistieren(db, lfId);
  const quelle = lfMussExistieren(db, vonLfId);
  if (ziel.klasse_id !== quelle.klasse_id) throw new EingabeFehler('Beide Leistungsfeststellungen müssen zur selben Klasse gehören.');
  const aufgaben = listeAufgaben(db, vonLfId);
  db.transaction(() => {
    for (const a of aufgaben) legeAufgabeAn(db, lfId, { bezeichnung: a.bezeichnung, maxPunkte: a.maxPunkte });
  })();
  return aufgaben.length;
}

// --- Punkte und „fehlt“ ----------------------------------------------------------------------

export function setzePunkte(db, { aufgabeId, schuelerId, punkte }) {
  const a = db.prepare('SELECT a.id, a.leistungsfeststellung_id lf, a.max_punkte m, l.klasse_id k FROM aufgabe a JOIN leistungsfeststellung l ON l.id = a.leistungsfeststellung_id WHERE a.id = ?').get(aufgabeId);
  const s = db.prepare('SELECT klasse_id k FROM schueler WHERE id = ?').get(schuelerId);
  if (!a || !s) throw new EingabeFehler('Aufgabe oder Schüler nicht gefunden.');
  if (a.k !== s.k) throw new EingabeFehler('Der Schüler gehört nicht zur Klasse dieser Leistungsfeststellung.');
  if (db.prepare('SELECT 1 FROM fehlt WHERE leistungsfeststellung_id = ? AND schueler_id = ?').get(a.lf, schuelerId)) {
    throw new EingabeFehler('Der Schüler fehlt bei dieser Leistungsfeststellung.');
  }
  db.transaction(() => {
    if (punkte === null) {
      db.prepare('DELETE FROM punkte WHERE aufgabe_id = ? AND schueler_id = ?').run(aufgabeId, schuelerId);
    } else {
      const p = parsePunkte(punkte);
      if (p > a.m) throw new EingabeFehler('Ungültige Punkte (mehr als das Maximum der Aufgabe).');
      db.prepare('INSERT INTO punkte (aufgabe_id, schueler_id, punkte) VALUES (?, ?, ?) ON CONFLICT (aufgabe_id, schueler_id) DO UPDATE SET punkte = excluded.punkte').run(aufgabeId, schuelerId, p);
    }
    aktualisiereNoten(db, a.lf, schuelerId);
  })();
}

/** „fehlt“: entfernt Punkte und Note dieses Schülers für die Leistungsfeststellung und sperrt Eingaben. */
export function setzeFehlt(db, { leistungsfeststellungId, schuelerId, fehlt }) {
  const lf = lfMussExistieren(db, leistungsfeststellungId);
  const s = db.prepare('SELECT klasse_id k FROM schueler WHERE id = ?').get(schuelerId);
  if (!s) throw new EingabeFehler('Schüler nicht gefunden.');
  if (s.k !== lf.klasse_id) throw new EingabeFehler('Der Schüler gehört nicht zur Klasse dieser Leistungsfeststellung.');
  db.transaction(() => {
    if (fehlt) {
      db.prepare('INSERT OR IGNORE INTO fehlt (leistungsfeststellung_id, schueler_id) VALUES (?, ?)').run(leistungsfeststellungId, schuelerId);
      db.prepare('DELETE FROM punkte WHERE schueler_id = ? AND aufgabe_id IN (SELECT id FROM aufgabe WHERE leistungsfeststellung_id = ?)').run(schuelerId, leistungsfeststellungId);
      db.prepare('DELETE FROM note WHERE leistungsfeststellung_id = ? AND schueler_id = ?').run(leistungsfeststellungId, schuelerId);
      db.prepare('DELETE FROM unterschrift WHERE leistungsfeststellung_id = ? AND schueler_id = ?').run(leistungsfeststellungId, schuelerId);
    } else {
      db.prepare('DELETE FROM fehlt WHERE leistungsfeststellung_id = ? AND schueler_id = ?').run(leistungsfeststellungId, schuelerId);
    }
    aktualisiereNoten(db, leistungsfeststellungId, schuelerId);
  })();
  if (fehlt) db.exec('VACUUM');
}

// --- Ansichten und Auswertung --------------------------------------------------------------------

export function punkteUebersicht(db, lfId) {
  const lf = lfMussExistieren(db, lfId);
  const aufgaben = listeAufgaben(db, lfId);
  const schluessel = leseSchluessel(db, lfId);
  const max = schluessel.maxPunkte;
  const punkteZeilen = db.prepare('SELECT p.aufgabe_id a, p.schueler_id s, p.punkte FROM punkte p JOIN aufgabe a ON a.id = p.aufgabe_id WHERE a.leistungsfeststellung_id = ?').all(lfId);
  const fehltSet = new Set(db.prepare('SELECT schueler_id s FROM fehlt WHERE leistungsfeststellung_id = ?').all(lfId).map((r) => r.s));
  const noten = new Map(db.prepare('SELECT schueler_id s, note, quelle FROM note WHERE leistungsfeststellung_id = ?').all(lfId).map((n) => [n.s, n]));
  const schueler = db.prepare('SELECT id, nachname, vorname, katalognummer FROM schueler WHERE klasse_id = ?').all(lf.klasse_id)
    .sort((a, b) => (a.katalognummer ?? Infinity) - (b.katalognummer ?? Infinity) || a.nachname.localeCompare(b.nachname, 'de-AT') || a.vorname.localeCompare(b.vorname, 'de-AT'));
  return {
    leistung: { id: lf.id, klasseId: lf.klasse_id, art: lf.art, datum: lf.datum, bezeichnung: lf.bezeichnung },
    aufgaben,
    schluessel,
    schueler: schueler.map((s) => {
      const punkte = {};
      for (const z of punkteZeilen) if (z.s === s.id) punkte[z.a] = z.punkte;
      const erfasst = Object.values(punkte);
      const gesamt = erfasst.length ? erfasst.reduce((x, y) => x + y, 0) : null;
      const n = noten.get(s.id);
      return {
        ...s,
        fehlt: fehltSet.has(s.id),
        punkte,
        gesamt,
        prozent: gesamt === null || !max ? null : runde1((gesamt / max) * 100),
        vollstaendig: aufgaben.length > 0 && erfasst.length === aufgaben.length,
        note: n?.note ?? null,
        quelle: n?.quelle ?? null,
      };
    }),
  };
}

export function auswertung(db, lfId) {
  const u = punkteUebersicht(db, lfId);
  const mitNote = u.schueler.filter((s) => !s.fehlt && s.note !== null);
  const notenspiegel = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const s of mitNote) notenspiegel[s.note]++;
  return {
    notenspiegel,
    negativ: negativBilanz(lfMussExistieren(db, lfId).art, mitNote.map((s) => s.note)),
    durchschnittsnote: mitNote.length ? runde2(mitNote.reduce((x, s) => x + s.note, 0) / mitNote.length) : null,
    anzahlFehlt: u.schueler.filter((s) => s.fehlt).length,
    aufgaben: u.aufgaben.map((a) => {
      const werte = u.schueler.filter((s) => !s.fehlt && s.punkte[a.id] !== undefined).map((s) => s.punkte[a.id]);
      const durchschnitt = werte.length ? runde2(werte.reduce((x, y) => x + y, 0) / werte.length) : null;
      return {
        id: a.id,
        bezeichnung: a.bezeichnung,
        maxPunkte: a.maxPunkte,
        anzahl: werte.length,
        durchschnitt,
        loesungsquote: durchschnitt === null ? null : runde1((durchschnitt / a.maxPunkte) * 100),
      };
    }),
  };
}
