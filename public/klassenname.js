// Vorschlag für den Namen der Klasse im nächsten Schuljahr: 3AHIT → 4AHIT. Ohne führende Zahl kein Vorschlag.
export function naechsterKlassenname(name) {
  const m = /^(\d+)(.*)$/s.exec(String(name ?? '').trim());
  return m ? `${Number(m[1]) + 1}${m[2]}` : '';
}
