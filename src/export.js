// Export, Sicherung/Wiederherstellung und Auskunft (DSGVO Art. 15).
import { zuDeutschemDatum } from './datum.js';
import { EingabeFehler } from './fehler.js';
import { notenUebersicht, mitarbeitSumme, MITARBEIT_WERTE } from './leistung.js';
import { punkteUebersicht, leseSchluessel } from './punkte.js';
import { sichereStandardVorlage } from './vorlagen.js';

export const EXPORT_HINWEIS =
  'Achtung: Diese Datei enthält personenbezogene Daten (Namen, Noten, Mitarbeit). Bitte sicher aufbewahren und nicht unverschlüsselt weitergeben.';

// --- CSV ------------------------------------------------------------------------

/** Excel-kompatibel; Zellen mit führendem = + - @ werden gegen Formelinjektion mit ' entschärft. */
function zelle(wert) {
  if (wert === null || wert === undefined) return '';
  let t = String(wert);
  if (typeof wert === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
}

const komma = (x) => String(x).replace('.', ',');

export function exportKlasseCsv(db, klasseId) {
  const { leistungen, schueler } = notenUebersicht(db, klasseId);
  const punkteDaten = new Map(leistungen.filter((l) => l.aufgabenAnzahl > 0).map((l) => [l.id, punkteUebersicht(db, l.id)]));
  const kopf = ['Katalognummer', 'Nachname', 'Vorname'];
  for (const l of leistungen) {
    const u = punkteDaten.get(l.id);
    if (u) {
      for (const a of u.aufgaben) kopf.push(`${l.bezeichnung} – ${/^\d/.test(a.bezeichnung) ? 'Aufgabe ' : ''}${a.bezeichnung} (max. ${komma(a.maxPunkte)})`);
      kopf.push(`${l.bezeichnung} – Gesamtpunkte (max. ${komma(l.maxPunkte)})`);
    }
    kopf.push(`${l.bezeichnung} (${l.art}, ${zuDeutschemDatum(l.datum)})`);
  }
  kopf.push(...MITARBEIT_WERTE.map((w) => `Mitarbeit ${w}`));
  const zeilen = schueler.map((s) => {
    const summe = mitarbeitSumme(db, s.id);
    const zellen = [s.katalognummer, s.nachname, s.vorname];
    for (const l of leistungen) {
      const u = punkteDaten.get(l.id);
      if (u) {
        const z = u.schueler.find((x) => x.id === s.id);
        for (const a of u.aufgaben) zellen.push(z.punkte[a.id] === undefined ? '' : komma(z.punkte[a.id]));
        zellen.push(z.gesamt === null ? '' : komma(z.gesamt));
      }
      zellen.push(s.noten[l.id]?.note ?? '');
    }
    zellen.push(...MITARBEIT_WERTE.map((w) => summe[w]));
    return zellen;
  });
  return '\uFEFF' + [kopf, ...zeilen].map((z) => z.map(zelle).join(';')).join('\r\n') + '\r\n';
}

// --- Vollsicherung ----------------------------------------------------------------

// [Tabelle, Spalten, Sortierung, optional (fehlt in alten Sicherungen)]
const TABELLEN = {
  klassen: ['klasse', ['id', 'name', 'archiviert_am'], 'id'],
  schueler: ['schueler', ['id', 'klasse_id', 'nachname', 'vorname', 'katalognummer'], 'id'],
  leistungsfeststellungen: ['leistungsfeststellung', ['id', 'klasse_id', 'art', 'datum', 'bezeichnung', 'grenze_1', 'grenze_2', 'grenze_3', 'grenze_4', 'schluessel_auto', 'ausgeteilt_am'], 'id'],
  aufgaben: ['aufgabe', ['id', 'leistungsfeststellung_id', 'position', 'bezeichnung', 'max_punkte'], 'id', true],
  noten: ['note', ['id', 'leistungsfeststellung_id', 'schueler_id', 'note', 'kommentar', 'quelle'], 'id'],
  punkte: ['punkte', ['aufgabe_id', 'schueler_id', 'punkte'], 'aufgabe_id, schueler_id', true],
  fehlt: ['fehlt', ['leistungsfeststellung_id', 'schueler_id'], 'leistungsfeststellung_id, schueler_id', true],
  unterschriften: ['unterschrift', ['leistungsfeststellung_id', 'schueler_id', 'zurueck_am'], 'leistungsfeststellung_id, schueler_id', true],
  fruehwarnungen: ['fruehwarnung', ['id', 'schueler_id', 'ausgeteilt_am', 'zurueck_am', 'notiz'], 'id', true],
  vorlagen: ['notenschluessel_vorlage', ['id', 'name', 'ist_standard', 'p1', 'm1', 'p2', 'm2', 'p3', 'm3', 'p4', 'm4'], 'id', true],
  mitarbeit: ['mitarbeit', ['id', 'schueler_id', 'datum', 'wert', 'notiz'], 'id'],
  abwesenheiten: ['abwesenheit', ['schueler_id', 'datum'], 'schueler_id, datum', true],
  einstellungen: ['einstellung', ['schluessel', 'wert'], 'schluessel'],
};
const LOESCHREIHENFOLGE = ['abwesenheiten', 'unterschriften', 'fruehwarnungen', 'punkte', 'fehlt', 'mitarbeit', 'noten', 'aufgaben', 'leistungsfeststellungen', 'schueler', 'klassen', 'vorlagen', 'einstellungen'];
const EINFUEGEREIHENFOLGE = ['klassen', 'schueler', 'leistungsfeststellungen', 'aufgaben', 'noten', 'punkte', 'fehlt', 'unterschriften', 'fruehwarnungen', 'vorlagen', 'mitarbeit', 'abwesenheiten', 'einstellungen'];
const SPALTEN_STANDARD = { schluessel_auto: 1, quelle: 'manuell' }; // für Sicherungen aus älteren Versionen
const SICHERUNG_VERSION = 4; // 4: Abwesenheiten
const AKZEPTIERTE_VERSIONEN = [1, 2, 3, 4];

export function erstelleSicherung(db) {
  const s = { version: SICHERUNG_VERSION, hinweis: EXPORT_HINWEIS };
  for (const [key, [tabelle, spalten, sortierung]] of Object.entries(TABELLEN)) {
    s[key] = db.prepare(`SELECT ${spalten.join(', ')} FROM ${tabelle} ORDER BY ${sortierung}`).all();
  }
  return s;
}

/** Ersetzt ALLE Daten durch den Inhalt der Sicherung (alles oder nichts). Sicherungen der Version 1 werden akzeptiert. */
export function stelleWiederHer(db, sicherung) {
  const ungueltig = () => new EingabeFehler('Die Sicherung ist ungültig oder beschädigt.');
  if (!sicherung || !AKZEPTIERTE_VERSIONEN.includes(sicherung.version)) throw ungueltig();
  for (const [key, def] of Object.entries(TABELLEN)) {
    const optional = def[3] === true;
    if (sicherung[key] === undefined && optional) continue;
    if (!Array.isArray(sicherung[key])) throw ungueltig();
  }
  try {
    db.transaction(() => {
      for (const key of LOESCHREIHENFOLGE) db.exec(`DELETE FROM ${TABELLEN[key][0]}`);
      for (const key of EINFUEGEREIHENFOLGE) {
        const [tabelle, spalten] = TABELLEN[key];
        const stmt = db.prepare(`INSERT INTO ${tabelle} (${spalten.join(', ')}) VALUES (${spalten.map(() => '?').join(', ')})`);
        for (const zeile of sicherung[key] ?? []) stmt.run(...spalten.map((c) => zeile?.[c] ?? SPALTEN_STANDARD[c] ?? null));
      }
      sichereStandardVorlage(db);
    })();
  } catch {
    throw ungueltig(); // bewusst ohne Originalmeldung: könnte Werte enthalten
  }
  db.exec('VACUUM');
}

// --- Auskunft (DSGVO Art. 15) -------------------------------------------------------

export function auskunftSchueler(db, schuelerId) {
  const s = db.prepare('SELECT id, klasse_id, nachname, vorname, katalognummer FROM schueler WHERE id = ?').get(schuelerId);
  if (!s) throw new EingabeFehler('Schüler nicht gefunden.');
  const klasse = db.prepare('SELECT name FROM klasse WHERE id = ?').get(s.klasse_id).name;
  const noten = db
    .prepare(
      `SELECT l.bezeichnung, l.art, l.datum, n.note, n.kommentar, n.quelle
       FROM note n JOIN leistungsfeststellung l ON l.id = n.leistungsfeststellung_id
       WHERE n.schueler_id = ? ORDER BY l.datum, n.id`,
    )
    .all(schuelerId);
  const mitarbeit = db.prepare('SELECT datum, wert, notiz FROM mitarbeit WHERE schueler_id = ? ORDER BY datum, id').all(schuelerId);
  const punkte = db
    .prepare(
      `SELECT l.id AS lfId, l.bezeichnung AS leistung, a.bezeichnung AS aufgabe, a.max_punkte AS maxPunkte, p.punkte
       FROM punkte p JOIN aufgabe a ON a.id = p.aufgabe_id JOIN leistungsfeststellung l ON l.id = a.leistungsfeststellung_id
       WHERE p.schueler_id = ? ORDER BY l.datum, l.id, a.position, a.id`,
    )
    .all(schuelerId);
  const notenschluessel = [...new Set(punkte.map((p) => p.lfId))].map((id) => {
    const k = leseSchluessel(db, id);
    return { leistung: punkte.find((p) => p.lfId === id).leistung, maxPunkte: k.maxPunkte, grenzen: k.grenzen };
  });
  const fehlt = db
    .prepare('SELECT l.bezeichnung AS leistung, l.datum FROM fehlt f JOIN leistungsfeststellung l ON l.id = f.leistungsfeststellung_id WHERE f.schueler_id = ? ORDER BY l.datum, l.id')
    .all(schuelerId);
  const unterschriften = db
    .prepare(
      `SELECT l.bezeichnung AS leistung, l.art, l.datum, l.ausgeteilt_am AS ausgeteiltAm, u.zurueck_am AS zurueckAm
       FROM unterschrift u JOIN leistungsfeststellung l ON l.id = u.leistungsfeststellung_id
       WHERE u.schueler_id = ? ORDER BY l.datum, l.id`,
    )
    .all(schuelerId);
  const abwesenheiten = db.prepare('SELECT datum FROM abwesenheit WHERE schueler_id = ? ORDER BY datum').all(schuelerId).map((r) => r.datum);
  const fruehwarnungen = db
    .prepare('SELECT ausgeteilt_am AS ausgeteiltAm, zurueck_am AS zurueckAm, notiz FROM fruehwarnung WHERE schueler_id = ? ORDER BY ausgeteilt_am, id')
    .all(schuelerId);
  return {
    erstellt: 'Auskunft nach Art. 15 DSGVO',
    schueler: { nachname: s.nachname, vorname: s.vorname, katalognummer: s.katalognummer },
    klasse,
    noten,
    punkte: punkte.map(({ lfId, ...rest }) => rest),
    notenschluessel,
    fehlt,
    unterschriften,
    fruehwarnungen,
    mitarbeit,
    abwesenheiten,
  };
}

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Eigenständige, druckbare Seite: kein Skript, keine externen Ressourcen. */
export function auskunftHtml(a) {
  const zeilenNoten = a.noten
    .map((n) => `<tr><td>${esc(zuDeutschemDatum(n.datum))}</td><td>${esc(n.art)}</td><td>${esc(n.bezeichnung)}</td><td>${esc(n.note)}</td><td>${esc(n.kommentar)}</td></tr>`)
    .join('');
  const zeilenPunkte = a.punkte
    .map((p) => `<tr><td>${esc(p.leistung)}</td><td>${esc(p.aufgabe)}</td><td>${esc(komma(p.punkte))} von ${esc(komma(p.maxPunkte))}</td></tr>`)
    .join('');
  const zeilenSchluessel = a.notenschluessel
    .map((k) => `<tr><td>${esc(k.leistung)}</td><td>${k.grenzen ? esc(k.grenzen.map((g, i) => `Note ${i + 1} ab ${komma(g)}`).join(', ')) : '–'} (max. ${esc(komma(k.maxPunkte))} Punkte)</td></tr>`)
    .join('');
  const zeilenFehlt = a.fehlt.map((f) => `<li>${esc(f.leistung)} (${esc(zuDeutschemDatum(f.datum))})</li>`).join('');
  const dt = (d) => (d ? esc(zuDeutschemDatum(d)) : '–');
  const zeilenUnterschriften = a.unterschriften
    .map((u) => `<tr><td>${esc(u.leistung)} (${esc(u.art)}, ${dt(u.datum)})</td><td>${dt(u.ausgeteiltAm)}</td><td>${dt(u.zurueckAm)}</td></tr>`)
    .join('');
  const zeilenFruehwarnungen = a.fruehwarnungen
    .map((f) => `<tr><td>${dt(f.ausgeteiltAm)}</td><td>${f.zurueckAm ? dt(f.zurueckAm) : 'noch nicht zurück'}</td><td>${esc(f.notiz)}</td></tr>`)
    .join('');
  const zeilenMitarbeit = a.mitarbeit
    .map((m) => `<tr><td>${esc(zuDeutschemDatum(m.datum))}</td><td>${esc(m.wert)}</td><td>${esc(m.notiz)}</td></tr>`)
    .join('');
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><title>Auskunft nach Art. 15 DSGVO</title>
<style>body{font-family:sans-serif;margin:2rem;color:#000}table{border-collapse:collapse;margin:.5rem 0 1.5rem}td,th{border:1px solid #666;padding:.25rem .6rem;text-align:left}</style>
</head><body>
<h1>Auskunft nach Art. 15 DSGVO</h1>
<p><strong>${esc(a.schueler.nachname)} ${esc(a.schueler.vorname)}</strong>, Klasse ${esc(a.klasse)}${a.schueler.katalognummer ? `, Katalognummer ${esc(a.schueler.katalognummer)}` : ''}</p>
<h2>Noten</h2>
<table><tr><th>Datum</th><th>Art</th><th>Bezeichnung</th><th>Note</th><th>Kommentar</th></tr>${zeilenNoten}</table>
<h2>Punkte je Aufgabe</h2>
<table><tr><th>Leistungsfeststellung</th><th>Aufgabe</th><th>Punkte</th></tr>${zeilenPunkte}</table>
<h2>Notenschlüssel</h2>
<table><tr><th>Leistungsfeststellung</th><th>Mindestpunkte</th></tr>${zeilenSchluessel}</table>
${zeilenFehlt ? `<h2>Fehlend bei</h2><ul>${zeilenFehlt}</ul>` : ''}
${zeilenUnterschriften ? `<h2>Unterschrieben zurückgegeben</h2>
<table><tr><th>Leistungsfeststellung</th><th>Ausgeteilt</th><th>Unterschrieben zurück</th></tr>${zeilenUnterschriften}</table>` : ''}
${zeilenFruehwarnungen ? `<h2>Frühwarnungen</h2>
<table><tr><th>Ausgeteilt</th><th>Unterschrieben zurück</th><th>Notiz</th></tr>${zeilenFruehwarnungen}</table>` : ''}
<h2>Stundenmitarbeit</h2>
<table><tr><th>Datum</th><th>Wert</th><th>Notiz</th></tr>${zeilenMitarbeit}</table>
${a.abwesenheiten?.length ? `<h2>Abwesend</h2><p>${a.abwesenheiten.map((d) => esc(zuDeutschemDatum(d))).join(', ')}</p>` : ''}
<p>${esc(EXPORT_HINWEIS)}</p>
</body></html>
`;
}
