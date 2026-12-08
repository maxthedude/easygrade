// Berechnet Noten aus Punkten. Eigenes Modul, damit leistung.js und punkte.js es ohne Zyklus nutzen können.

/** grenzen: Mindestpunkte für die Noten 1–4 (absteigend). Gesamtpunkte ≥ Grenze ergeben diese Note. */
export function berechneNote(grenzen, gesamt) {
  for (let i = 0; i < 4; i++) if (gesamt >= grenzen[i]) return i + 1;
  return 5;
}

/**
 * Negative Noten (5) einer Leistungsfeststellung. Basis sind die benoteten Schüler; wer fehlt, hat keine Note und zählt nicht.
 * „Mehr als die Hälfte“ ist streng (genau die Hälfte reicht nicht) und wird nur für Schularbeit und Test gemeldet.
 */
export function negativBilanz(art, noten) {
  const von = noten.length;
  const anzahl = noten.filter((n) => n === 5).length;
  return {
    anzahl,
    von,
    prozent: von ? Math.round((anzahl / von) * 1000) / 10 : null,
    mehrAlsHaelfte: ['Schularbeit', 'Test'].includes(art) && anzahl * 2 > von,
  };
}

export const grenzenVon =(lf) => (lf.grenze_1 === null || lf.grenze_1 === undefined ? null : [lf.grenze_1, lf.grenze_2, lf.grenze_3, lf.grenze_4]);

/**
 * Bringt die berechneten Noten einer Leistungsfeststellung (oder nur eines Schülers) auf den aktuellen Stand.
 * Manuelle Noten werden nie angefasst. Eine berechnete Note gibt es nur, wenn ein Schlüssel existiert,
 * der Schüler nicht fehlt und für ALLE Aufgaben Punkte erfasst sind.
 */
export function aktualisiereNoten(db, lfId, schuelerId = null) {
  const lf = db.prepare('SELECT * FROM leistungsfeststellung WHERE id = ?').get(lfId);
  if (!lf) return;
  const grenzen = grenzenVon(lf);
  const aufgaben = db.prepare('SELECT id FROM aufgabe WHERE leistungsfeststellung_id = ?').all(lfId).map((a) => a.id);
  const schueler = schuelerId === null
    ? db.prepare('SELECT id FROM schueler WHERE klasse_id = ?').all(lf.klasse_id).map((s) => s.id)
    : [schuelerId];
  const summe = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(punkte), 0) s FROM punkte WHERE schueler_id = ? AND aufgabe_id IN (SELECT id FROM aufgabe WHERE leistungsfeststellung_id = ?)');
  const fehlt = db.prepare('SELECT 1 FROM fehlt WHERE leistungsfeststellung_id = ? AND schueler_id = ?');
  const loesche = db.prepare("DELETE FROM note WHERE leistungsfeststellung_id = ? AND schueler_id = ? AND quelle = 'berechnet'");
  const setze = db.prepare(
    `INSERT INTO note (leistungsfeststellung_id, schueler_id, note, kommentar, quelle) VALUES (?, ?, ?, NULL, 'berechnet')
     ON CONFLICT (leistungsfeststellung_id, schueler_id) DO UPDATE SET note = excluded.note WHERE note.quelle = 'berechnet'`,
  );
  for (const s of schueler) {
    const { n, s: gesamt } = summe.get(s, lfId);
    if (grenzen && aufgaben.length > 0 && !fehlt.get(lfId, s) && n === aufgaben.length) {
      setze.run(lfId, s, berechneNote(grenzen, gesamt));
    } else {
      loesche.run(lfId, s);
    }
  }
}
