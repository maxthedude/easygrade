// Datumshilfen. Alle Daten werden als ISO-Datum (JJJJ-MM-TT) gespeichert, in lokaler Zeit.
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function heuteIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function istIsoDatum(s) {
  const m = ISO.exec(String(s ?? ''));
  if (!m) return false;
  const [j, mo, t] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

export const zuDeutschemDatum = (iso) => iso.split('-').reverse().join('.');

/** ISO-Datum minus ganze Jahre. */
export function minusJahre(iso, jahre) {
  const [j, m, t] = iso.split('-').map(Number);
  return new Date(Date.UTC(j - jahre, m - 1, t)).toISOString().slice(0, 10);
}
