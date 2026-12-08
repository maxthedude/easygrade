// CSV-Import der Schülerliste (SPEC.md, Abschnitt "Schülerliste per CSV-Import").
// Reine Funktion ohne Dateizugriff. Fehlermeldungen enthalten NIE Namen oder
// Zellinhalte, nur Zeilennummern und feste Texte (Datenschutz Punkt 5).

const SYNONYME = {
  nachname: ['nachname', 'langname'], // „Langname“: WebUntis-Export
  vorname: ['vorname'],
  katalognummer: ['katalognummer'],
};

const normName = (s) => s.normalize('NFC').trim();
const schluessel = (s) => normName(s).toLocaleLowerCase('de-AT');

/** Zerlegt Text in Datensätze (RFC 4180, ohne Zeilenumbruch in Feldern zu verlieren). */
function zerlege(text, trennzeichen) {
  const zeilen = []; // { zeile, felder }
  let felder = [];
  let feld = '';
  let imText = false;
  let zeilenNr = 1;
  let startZeile = 1;
  let hatInhalt = false;

  const feldBeenden = () => {
    felder.push(feld);
    feld = '';
  };
  const zeileBeenden = () => {
    feldBeenden();
    zeilen.push({ zeile: startZeile, felder });
    felder = [];
    hatInhalt = false;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (imText) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          feld += '"';
          i++;
        } else {
          imText = false;
        }
      } else {
        if (c === '\n') zeilenNr++;
        feld += c;
      }
    } else if (c === '"') {
      imText = true;
      hatInhalt = true;
    } else if (c === trennzeichen) {
      feldBeenden();
      hatInhalt = true;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (hatInhalt || feld !== '') zeileBeenden();
      zeilenNr++;
      startZeile = zeilenNr;
    } else {
      feld += c;
      hatInhalt = true;
    }
  }
  if (hatInhalt || feld !== '') zeileBeenden();
  return zeilen;
}

/** Trennzeichen aus der ersten Zeile erkennen: ; , oder Tabulator (Excel-Zwischenablage). Anführungszeichen werden ignoriert. */
function erkenneTrennzeichen(text) {
  let semikolon = 0;
  let komma = 0;
  let tab = 0;
  let imText = false;
  for (const c of text) {
    if (c === '"') imText = !imText;
    else if (!imText) {
      if (c === '\n' || c === '\r') {
        if (semikolon + komma + tab > 0) break; // erste nicht-leere Zeile genügt
      } else if (c === ';') semikolon++;
      else if (c === ',') komma++;
      else if (c === '\t') tab++;
    }
  }
  if (tab > semikolon && tab > komma) return '\t';
  return komma > semikolon ? ',' : ';';
}

function findeSpalte(kopf, name) {
  return kopf.findIndex((k) => SYNONYME[name].includes(k));
}

/**
 * Optionen: kopfzeileOptional (nur Einfügen aus der Zwischenablage): Hat die erste Zeile keine
 * erkennbare Kopfzeile, gelten die Spalten Nachname, Vorname, Katalognummer in dieser Reihenfolge.
 * @returns {{
 *   trennzeichen: ';'|',',
 *   schueler: {zeile:number, nachname:string, vorname:string, katalognummer:number|null, duplikat:boolean}[],
 *   fehler: {zeile:number, grund:string}[]
 * }}
 */
export function parseSchuelerCsv(eingabe, { kopfzeileOptional = false } = {}) {
  const text = String(eingabe ?? '').replace(/^﻿/, '');
  const trennzeichen = erkenneTrennzeichen(text);
  const ergebnis = { trennzeichen, schueler: [], fehler: [] };

  const zeilen = zerlege(text, trennzeichen).filter((z) => !z.felder.every((f) => f.trim() === ''));
  if (zeilen.length === 0) {
    ergebnis.fehler.push({ zeile: 1, grund: 'Die Datei ist leer.' });
    return ergebnis;
  }

  let kopf = zeilen[0].felder.map(schluessel);
  let datenzeilen = zeilen.slice(1);
  const hatKopfzeile = findeSpalte(kopf, 'nachname') >= 0 || findeSpalte(kopf, 'vorname') >= 0;
  if (kopfzeileOptional && !hatKopfzeile) {
    kopf = ['nachname', 'vorname', 'katalognummer'];
    datenzeilen = zeilen;
  }
  const iNach = findeSpalte(kopf, 'nachname');
  const iVor = findeSpalte(kopf, 'vorname');
  const iKat = findeSpalte(kopf, 'katalognummer');
  const fehlend = [];
  if (iNach < 0) fehlend.push('Nachname');
  if (iVor < 0) fehlend.push('Vorname');
  if (fehlend.length > 0) {
    ergebnis.fehler.push({
      zeile: zeilen[0].zeile,
      grund: `Pflichtspalte fehlt in der Kopfzeile: ${fehlend.join(', ')}.`,
    });
    return ergebnis;
  }

  const gesehen = new Set();
  for (const { zeile, felder } of datenzeilen) {
    const nachname = normName(felder[iNach] ?? '');
    const vorname = normName(felder[iVor] ?? '');
    if (felder.every((f) => f.trim() === '')) continue; // nur Trennzeichen/Leerraum

    if (!nachname || !vorname) {
      ergebnis.fehler.push({
        zeile,
        grund: `${!nachname ? 'Nachname' : 'Vorname'} fehlt.`,
      });
      continue;
    }

    let katalognummer = null;
    const rohKat = iKat >= 0 ? (felder[iKat] ?? '').trim() : '';
    if (rohKat !== '') {
      if (!/^\d+$/.test(rohKat) || Number(rohKat) < 1) {
        ergebnis.fehler.push({ zeile, grund: 'Katalognummer ist keine positive ganze Zahl.' });
        continue;
      }
      katalognummer = Number(rohKat);
    }

    const key = `${schluessel(nachname)}\u0000${schluessel(vorname)}`;
    const duplikat = gesehen.has(key);
    gesehen.add(key);
    ergebnis.schueler.push({ zeile, nachname, vorname, katalognummer, duplikat });
  }
  return ergebnis;
}

export { schluessel as namensSchluessel };
