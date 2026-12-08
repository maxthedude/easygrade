// Notenschlüssel-Vorlagen: benannte Prozentgrenzen, die für eine Leistungsfeststellung in Punkte umgerechnet werden.
import { EingabeFehler } from './fehler.js';

export const STANDARD_GRENZEN = [
  { prozent: 87.5, modus: 'ab' },
  { prozent: 75, modus: 'ab' },
  { prozent: 62.5, modus: 'ab' },
  { prozent: 50, modus: 'mehr_als' }, // positiv nur mit MEHR als 50 %
];
const MODI = ['ab', 'mehr_als'];

function pruefeGrenzen(grenzen) {
  const fehler = () => new EingabeFehler('Ungültige Prozentgrenzen (vier Werte für die Noten 1–4, streng absteigend, größer 0 und höchstens 100, Modus „ab“ oder „mehr als“).');
  if (!Array.isArray(grenzen) || grenzen.length !== 4) throw fehler();
  let vorher = Infinity;
  for (const g of grenzen) {
    if (!g || typeof g.prozent !== 'number' || !Number.isFinite(g.prozent) || !MODI.includes(g.modus)) throw fehler();
    if (g.prozent <= 0 || g.prozent > 100 || g.prozent >= vorher) throw fehler();
    vorher = g.prozent;
  }
  return grenzen.map((g) => ({ prozent: g.prozent, modus: g.modus }));
}

const pruefeName = (name) => {
  const n = String(name ?? '').normalize('NFC').trim();
  if (!n) throw new EingabeFehler('Der Name der Vorlage darf nicht leer sein.');
  return n;
};

/**
 * Rechnet Prozentgrenzen in Mindestpunkte (Halbpunkte) um. Ganzzahlarithmetik, damit z. B.
 * 70 % von 10 Punkten exakt 7 ergibt (und nicht durch Gleitkommafehler 7,5).
 * „ab p %“: kleinster Halbpunkt-Wert ≥ p % der Maximalpunkte; „mehr als p %“: kleinster Wert > p %.
 */
export function berechneGrenzen(grenzen, maxPunkte) {
  const halbe = Math.round(maxPunkte * 2);
  const ergebnis = grenzen.map(({ prozent, modus }) => {
    const zaehler = Math.round(prozent * 100) * halbe; // Hundertstel-Prozent × halbe Punkte
    const q = Math.floor(zaehler / 10000);
    const rest = zaehler % 10000;
    return (modus === 'ab' && rest === 0 ? q : q + 1) / 2;
  });
  const ok = ergebnis.every((p, i) => p > 0 && p <= maxPunkte && (i === 0 || p < ergebnis[i - 1]));
  if (!ok) throw new EingabeFehler(`Mit ${String(maxPunkte).replace('.', ',')} Punkten lässt sich dieser Schlüssel nicht darstellen. Bitte die Grenzen von Hand in Punkten eingeben.`);
  return ergebnis;
}

const aus = (z) => ({
  id: z.id,
  name: z.name,
  istStandard: z.ist_standard === 1,
  grenzen: [1, 2, 3, 4].map((i) => ({ prozent: z[`p${i}`], modus: z[`m${i}`] })),
});

export function listeVorlagen(db) {
  return db.prepare('SELECT * FROM notenschluessel_vorlage ORDER BY id').all().map(aus);
}

export function standardVorlage(db) {
  return aus(db.prepare('SELECT * FROM notenschluessel_vorlage WHERE ist_standard = 1 ORDER BY id LIMIT 1').get());
}

/** Stellt sicher, dass es mindestens eine Vorlage gibt und genau eine als Standard markiert ist. */
export function sichereStandardVorlage(db) {
  if (db.prepare('SELECT COUNT(*) c FROM notenschluessel_vorlage').get().c === 0) {
    legeVorlageAn(db, { name: 'Standard', grenzen: STANDARD_GRENZEN });
  }
  if (!db.prepare('SELECT 1 FROM notenschluessel_vorlage WHERE ist_standard = 1').get()) {
    db.prepare('UPDATE notenschluessel_vorlage SET ist_standard = 1 WHERE id = (SELECT MIN(id) FROM notenschluessel_vorlage)').run();
  }
}

function pruefeEindeutig(db, name, ausser = null) {
  const v = db.prepare('SELECT id FROM notenschluessel_vorlage WHERE name = ?').get(name);
  if (v && v.id !== ausser) throw new EingabeFehler('Eine Vorlage mit diesem Namen existiert bereits.');
}

const spaltenWerte = (grenzen) => grenzen.flatMap((g) => [g.prozent, g.modus]);

export function legeVorlageAn(db, { name, grenzen }) {
  const n = pruefeName(name);
  const g = pruefeGrenzen(grenzen);
  pruefeEindeutig(db, n);
  const erste = db.prepare('SELECT COUNT(*) c FROM notenschluessel_vorlage').get().c === 0;
  return Number(
    db.prepare(
      'INSERT INTO notenschluessel_vorlage (name, ist_standard, p1, m1, p2, m2, p3, m3, p4, m4) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(n, erste ? 1 : 0, ...spaltenWerte(g)).lastInsertRowid,
  );
}

function vorlageMussExistieren(db, id) {
  const v = db.prepare('SELECT * FROM notenschluessel_vorlage WHERE id = ?').get(id);
  if (!v) throw new EingabeFehler('Vorlage nicht gefunden.');
  return aus(v);
}

export function aendereVorlage(db, id, { name, grenzen }) {
  const alt = vorlageMussExistieren(db, id);
  const n = name === undefined ? alt.name : pruefeName(name);
  const g = grenzen === undefined ? alt.grenzen : pruefeGrenzen(grenzen);
  pruefeEindeutig(db, n, id);
  db.prepare('UPDATE notenschluessel_vorlage SET name = ?, p1 = ?, m1 = ?, p2 = ?, m2 = ?, p3 = ?, m3 = ?, p4 = ?, m4 = ? WHERE id = ?').run(n, ...spaltenWerte(g), id);
}

export function setzeStandardVorlage(db, id) {
  vorlageMussExistieren(db, id);
  db.transaction(() => {
    db.prepare('UPDATE notenschluessel_vorlage SET ist_standard = 0').run();
    db.prepare('UPDATE notenschluessel_vorlage SET ist_standard = 1 WHERE id = ?').run(id);
  })();
}

export function loescheVorlage(db, id) {
  vorlageMussExistieren(db, id);
  if (db.prepare('SELECT COUNT(*) c FROM notenschluessel_vorlage').get().c <= 1) {
    throw new EingabeFehler('Die letzte Vorlage kann nicht gelöscht werden.');
  }
  db.transaction(() => {
    db.prepare('DELETE FROM notenschluessel_vorlage WHERE id = ?').run(id);
    sichereStandardVorlage(db);
  })();
}

export function leseVorlage(db, id) {
  return vorlageMussExistieren(db, id);
}
