import { h } from './dom.js';

const komma = (x) => String(x).replace('.', ',');

/** Kurzinfo „2 von 3 negativ (66,7 %)“, bei mehr als der Hälfte rot hervorgehoben. null, solange keine Note vorliegt. */
export function negativPlakette(n) {
  if (!n || n.von === 0) return null;
  return h('span', {
    class: `status ${n.mehrAlsHaelfte ? 'negativ-viele' : n.anzahl > 0 ? 'offen' : 'ok'}`,
    title: n.mehrAlsHaelfte ? 'Mehr als die Hälfte der benoteten Schüler hat die Note 5.' : 'Anteil der Note 5 unter den benoteten Schülern (ohne Fehlende).',
  }, `${n.anzahl} von ${n.von} negativ (${komma(n.prozent)} %)`);
}

/** Deutlicher Hinweis für die Auswertung. */
export function negativHinweis(n) {
  if (!n || n.von === 0) return null;
  const text = `Negativ (Note 5): ${n.anzahl} von ${n.von} benoteten Schülern (${komma(n.prozent)} %).`;
  return n.mehrAlsHaelfte
    ? h('div', { class: 'warnung negativ-warnung', role: 'status' }, h('strong', {}, 'Mehr als die Hälfte negativ. '), text)
    : h('p', {}, text, n.anzahl > 0 && n.anzahl * 2 === n.von ? ' Das ist genau die Hälfte, nicht mehr als die Hälfte.' : '');
}
