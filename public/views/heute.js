import { h, leeren, meldung, keineKlasse, keineSchueler, heute, vollerName, initialen } from '../dom.js';
import { api } from '../api.js';

const WERTE = [['+', 'plus', 'Gut'], ['~', 'mitte', 'Mittel'], ['–', 'minus', 'Schwach']];

export async function renderHeute(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const schueler = await api.schueler(ctx.klasseId);
  if (schueler.length === 0) return keineSchueler(container);
  const summen = new Map((await api.mitarbeitSummen(ctx.klasseId)).map((s) => [s.schuelerId, s.summe]));
  const datum = h('input', { type: 'date', value: heute(), 'aria-label': 'Datum' });
  const letzte = h('span', { class: 'klein' });

  async function rueckgaengig() {
    try {
      const e = await api.mitarbeitRueckgaengig();
      meldung(e ? 'Letzte Eintragung rückgängig gemacht.' : 'Nichts zum Rückgängigmachen.');
      await renderHeute(container, ctx);
    } catch (err) { meldung(err.message, true); }
  }
  ctx.rueckgaengig = rueckgaengig;

  container.append(
    h('div', { class: 'zeile-werkzeuge' },
      h('label', {}, 'Datum ', datum),
      h('button', { type: 'button', onClick: rueckgaengig }, 'Rückgängig (Strg+Z)'),
      letzte),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'), h('th', {}, 'Mitarbeit'), h('th', {}, 'Notiz (optional)'), h('th', {}, 'Semester'))),
      h('tbody', {}, schueler.map((s) => {
        const notiz = h('input', { type: 'text', class: 'notiz', maxLength: 200, 'aria-label': `Notiz für ${vollerName(s)}` });
        const summe = summen.get(s.id) ?? { '+': 0, '~': 0, '–': 0 };
        const zusammen = h('td', {});
        const zeigeSumme = () => zusammen.replaceChildren(h('span', { class: 'zaehler' }, ['+', '~', '–'].map((w) => h('span', { title: `Anzahl ${w}` }, `${w} ${summe[w]}`))));
        zeigeSumme();
        const knoepfe = WERTE.map(([wert, klasse, titel]) => h('button', {
          type: 'button', class: klasse, title: titel, 'aria-label': `${titel} für ${vollerName(s)}`,
          onClick: async () => {
            try {
              await api.mitarbeitHinzu({ schuelerId: s.id, wert, datum: datum.value, notiz: notiz.value });
              notiz.value = '';
              summe[wert] += 1;
              summen.set(s.id, summe);
              zeigeSumme();
              letzte.textContent = `Zuletzt: ${wert} für ${vollerName(s)}`;
            } catch (err) { meldung(err.message, true); }
          },
        }, wert));
        return h('tr', {},
          h('td', {}, s.katalognummer ?? ''),
          h('td', {}, h('div', { class: 'name' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, initialen(s)), h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler(s) }, vollerName(s)))),
          h('td', { class: 'mitarbeit-knoepfe' }, knoepfe),
          h('td', {}, notiz),
          zusammen);
      }))),
  );
}
