// Frühwarnungen (Verständigung bei drohender negativer Beurteilung) und unterschriebene Rückgabe
// von Leistungsfeststellungen. Fehlermeldungen enthalten keine Namen oder Noten (Datenschutz Punkt 5).
import { istIsoDatum } from './datum.js';
import { EingabeFehler } from './fehler.js';

const datumOderNull = (d) => {
  if (d === null || d === undefined || d === '') return null;
  if (!istIsoDatum(d)) throw new EingabeFehler('Ungültiges Datum (erwartet JJJJ-MM-TT).');
  return d;
};
const text = (s) => {
  const t = String(s ?? '').normalize('NFC').trim();
  return t === '' ? null : t;
};
const pruefeReihenfolge = (aus, zurueck) => {
  if (aus && zurueck && zurueck < aus) throw new EingabeFehler('Das Rückgabedatum liegt vor dem Austeilungsdatum.');
};
const sortiere = (a, b) =>
  (a.katalognummer ?? Infinity) - (b.katalognummer ?? Infinity) ||
  a.nachname.localeCompare(b.nachname, 'de-AT') ||
  a.vorname.localeCompare(b.vorname, 'de-AT');

// --- Frühwarnung ----------------------------------------------------------------------------

function fruehwarnungMussExistieren(db, id) {
  const fw = db.prepare('SELECT id, schueler_id, ausgeteilt_am, zurueck_am, notiz FROM fruehwarnung WHERE id = ?').get(id);
  if (!fw) throw new EingabeFehler('Frühwarnung nicht gefunden.');
  return fw;
}

export function legeFruehwarnungAn(db, { schuelerId, ausgeteiltAm, zurueckAm = null, notiz = null }) {
  if (!db.prepare('SELECT 1 FROM schueler WHERE id = ?').get(schuelerId)) throw new EingabeFehler('Schüler nicht gefunden.');
  const aus = datumOderNull(ausgeteiltAm);
  if (!aus) throw new EingabeFehler('Bitte das Datum angeben, an dem die Frühwarnung ausgeteilt wurde.');
  const zur = datumOderNull(zurueckAm);
  pruefeReihenfolge(aus, zur);
  return Number(
    db.prepare('INSERT INTO fruehwarnung (schueler_id, ausgeteilt_am, zurueck_am, notiz) VALUES (?, ?, ?, ?)').run(schuelerId, aus, zur, text(notiz)).lastInsertRowid,
  );
}

/** Dieselbe Frühwarnung (Datum, Notiz) für mehrere Schüler einer Klasse. Ganz oder gar nicht. */
export function legeFruehwarnungenAn(db, { klasseId, schuelerIds, ausgeteiltAm, notiz = null }) {
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  if (!Array.isArray(schuelerIds) || schuelerIds.length === 0) throw new EingabeFehler('Bitte mindestens einen Schüler wählen.');
  if (!schuelerIds.every((i) => Number.isInteger(i) && i > 0)) throw new EingabeFehler('Ungültige Schülerauswahl.');
  const klasseVon = db.prepare('SELECT klasse_id k FROM schueler WHERE id = ?');
  const ids = [...new Set(schuelerIds)];
  db.transaction(() => {
    for (const schuelerId of ids) {
      const s = klasseVon.get(schuelerId);
      if (!s) throw new EingabeFehler('Schüler nicht gefunden.');
      if (s.k !== klasseId) throw new EingabeFehler('Ein gewählter Schüler gehört nicht zur Klasse.');
      legeFruehwarnungAn(db, { schuelerId, ausgeteiltAm, notiz });
    }
  })();
  return ids.length;
}

/** Ändert nur die übergebenen Felder. zurueckAm: null = „noch nicht zurück“. */
export function aendereFruehwarnung(db, id, aenderung = {}) {
  const fw = fruehwarnungMussExistieren(db, id);
  const aus = aenderung.ausgeteiltAm === undefined ? fw.ausgeteilt_am : datumOderNull(aenderung.ausgeteiltAm);
  if (!aus) throw new EingabeFehler('Bitte das Datum angeben, an dem die Frühwarnung ausgeteilt wurde.');
  const zur = aenderung.zurueckAm === undefined ? fw.zurueck_am : datumOderNull(aenderung.zurueckAm);
  const notiz = aenderung.notiz === undefined ? fw.notiz : text(aenderung.notiz);
  pruefeReihenfolge(aus, zur);
  db.prepare('UPDATE fruehwarnung SET ausgeteilt_am = ?, zurueck_am = ?, notiz = ? WHERE id = ?').run(aus, zur, notiz, id);
}

export function loescheFruehwarnung(db, id) {
  fruehwarnungMussExistieren(db, id);
  db.prepare('DELETE FROM fruehwarnung WHERE id = ?').run(id);
  db.exec('VACUUM');
}

/** Alle Frühwarnungen einer Klasse, offene (noch nicht zurück) zuerst, dann nach Katalognummer. */
export function listeFruehwarnungen(db, klasseId) {
  if (!db.prepare('SELECT 1 FROM klasse WHERE id = ?').get(klasseId)) throw new EingabeFehler('Klasse nicht gefunden.');
  return db
    .prepare(
      `SELECT f.id, f.schueler_id, f.ausgeteilt_am, f.zurueck_am, f.notiz, s.nachname, s.vorname, s.katalognummer
       FROM fruehwarnung f JOIN schueler s ON s.id = f.schueler_id WHERE s.klasse_id = ?`,
    )
    .all(klasseId)
    .map((f) => ({
      id: f.id, schuelerId: f.schueler_id, nachname: f.nachname, vorname: f.vorname, katalognummer: f.katalognummer,
      ausgeteiltAm: f.ausgeteilt_am, zurueckAm: f.zurueck_am, notiz: f.notiz, zurueck: f.zurueck_am !== null,
    }))
    .sort((a, b) => Number(a.zurueck) - Number(b.zurueck) || sortiere(a, b) || a.ausgeteiltAm.localeCompare(b.ausgeteiltAm));
}

// --- Austeilen und unterschriebene Rückgabe von Leistungsfeststellungen ---------------------

function lfMussExistieren(db, id) {
  const lf = db.prepare('SELECT id, klasse_id, ausgeteilt_am FROM leistungsfeststellung WHERE id = ?').get(id);
  if (!lf) throw new EingabeFehler('Leistungsfeststellung nicht gefunden.');
  return lf;
}

/** Datum, an dem die korrigierte Arbeit ausgeteilt wurde (null = noch nicht ausgeteilt). */
export function setzeAusgeteilt(db, lfId, datum) {
  lfMussExistieren(db, lfId);
  const d = datumOderNull(datum);
  if (d) {
    const frueheste = db.prepare('SELECT MIN(zurueck_am) m FROM unterschrift WHERE leistungsfeststellung_id = ?').get(lfId).m;
    pruefeReihenfolge(d, frueheste);
  }
  db.prepare('UPDATE leistungsfeststellung SET ausgeteilt_am = ? WHERE id = ?').run(d, lfId);
}

/** zurueckAm: Datum der unterschriebenen Rückgabe, null = noch nicht zurück. */
export function setzeUnterschrift(db, { leistungsfeststellungId, schuelerId, zurueckAm }) {
  const lf = lfMussExistieren(db, leistungsfeststellungId);
  const s = db.prepare('SELECT klasse_id k FROM schueler WHERE id = ?').get(schuelerId);
  if (!s) throw new EingabeFehler('Schüler nicht gefunden.');
  if (s.k !== lf.klasse_id) throw new EingabeFehler('Der Schüler gehört nicht zur Klasse dieser Leistungsfeststellung.');
  const d = datumOderNull(zurueckAm);
  if (d === null) {
    db.prepare('DELETE FROM unterschrift WHERE leistungsfeststellung_id = ? AND schueler_id = ?').run(leistungsfeststellungId, schuelerId);
    return;
  }
  if (db.prepare('SELECT 1 FROM fehlt WHERE leistungsfeststellung_id = ? AND schueler_id = ?').get(leistungsfeststellungId, schuelerId)) {
    throw new EingabeFehler('Der Schüler fehlt bei dieser Leistungsfeststellung.');
  }
  pruefeReihenfolge(lf.ausgeteilt_am, d);
  db.prepare(
    `INSERT INTO unterschrift (leistungsfeststellung_id, schueler_id, zurueck_am) VALUES (?, ?, ?)
     ON CONFLICT (leistungsfeststellung_id, schueler_id) DO UPDATE SET zurueck_am = excluded.zurueck_am`,
  ).run(leistungsfeststellungId, schuelerId, d);
}

/** Stand der Rückgabe: wer hat unterschrieben zurückgebracht, wer ist offen. Fehlende Schüler zählen nicht. */
export function unterschriftenUebersicht(db, lfId) {
  const lf = lfMussExistieren(db, lfId);
  const schueler = db
    .prepare(
      `SELECT s.id, s.nachname, s.vorname, s.katalognummer, u.zurueck_am,
              EXISTS (SELECT 1 FROM fehlt f WHERE f.leistungsfeststellung_id = ? AND f.schueler_id = s.id) AS fehlt
       FROM schueler s LEFT JOIN unterschrift u ON u.schueler_id = s.id AND u.leistungsfeststellung_id = ?
       WHERE s.klasse_id = ?`,
    )
    .all(lfId, lfId, lf.klasse_id)
    .map((s) => ({ id: s.id, nachname: s.nachname, vorname: s.vorname, katalognummer: s.katalognummer, fehlt: s.fehlt === 1, zurueckAm: s.zurueck_am }))
    .sort(sortiere);
  const zaehlbar = schueler.filter((s) => !s.fehlt);
  const zurueck = zaehlbar.filter((s) => s.zurueckAm !== null).length;
  return { ausgeteiltAm: lf.ausgeteilt_am, schueler, zurueck, offen: zaehlbar.length - zurueck };
}
