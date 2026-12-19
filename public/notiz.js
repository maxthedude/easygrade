// Notiz eines Mitarbeitseintrags: gemeinsame Notiz der Stunde (z. B. „Kontrolle Bsp. 3.12“)
// und eigene Notiz zum Schüler. Beide vorhanden → „gemeinsam – eigene“.
export function kombiniereNotiz(gemeinsam, eigene) {
  const g = String(gemeinsam ?? '').trim();
  const e = String(eigene ?? '').trim();
  return g && e ? `${g} – ${e}` : g || e;
}

/** Verschiedene Notizen eines Tages mit Anzahl, häufigste zuerst. */
export function notizenDesTages(eintraege) {
  const anzahl = new Map();
  for (const e of eintraege) if (e.notiz) anzahl.set(e.notiz, (anzahl.get(e.notiz) ?? 0) + 1);
  return [...anzahl].sort((a, b) => b[1] - a[1]).map(([notiz, n]) => ({ notiz, anzahl: n }));
}
