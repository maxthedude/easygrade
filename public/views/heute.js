import { h, leeren, meldung, keineKlasse, keineSchueler, heute, vollerName, initialen } from '../dom.js';
import { api } from '../api.js';
import { mitarbeitUmschalter } from './mitarbeit-uebersicht.js';
import { kombiniereNotiz } from '../notiz.js';

const WERTE = [['+', 'plus', 'Gut'], ['~', 'mitte', 'Mittel'], ['–', 'minus', 'Schwach']];

export async function renderHeute(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const schueler = await api.schueler(ctx.klasseId);
  if (schueler.length === 0) return keineSchueler(container);
  const summen = new Map((await api.mitarbeitSummen(ctx.klasseId)).map((s) => [s.schuelerId, s.summe]));
  const datum = h('input', { type: 'date', value: ctx.mitarbeitDatum ?? heute(), 'aria-label': 'Datum' });
  ctx.mitarbeitDatum = null; // nur einmal übernehmen, danach wieder heute

  // Gemeinsame Notiz für alle Einträge dieser Stunde (z. B. „Kontrolle Bsp. 3.12“).
  // Bleibt nur für dieselbe Klasse und denselben Tag stehen, damit sie nicht versehentlich in die nächste Stunde rutscht.
  const gemerkt = ctx.stundennotiz?.klasseId === ctx.klasseId && ctx.stundennotiz?.datum === datum.value ? ctx.stundennotiz.text : '';
  const stundennotiz = h('input', {
    type: 'text', class: 'stundennotiz', maxLength: 200, value: gemerkt,
    placeholder: 'z. B. Kontrolle Bsp. 3.12', 'aria-label': 'Notiz für alle Einträge dieser Stunde',
  });
  const merke = () => {
    ctx.stundennotiz = { klasseId: ctx.klasseId, datum: datum.value, text: stundennotiz.value };
    stundennotiz.classList.toggle('aktiv', stundennotiz.value.trim() !== '');
  };
  stundennotiz.addEventListener('input', merke);
  datum.addEventListener('change', merke);
  merke();
  const letzte = h('span', { class: 'klein' });

  // Abwesend an diesem Tag: Zeile ausgegraut, keine Mitarbeit möglich. Beim Datumswechsel neu laden.
  let abwesend = new Set(await api.abwesenheit(ctx.klasseId, datum.value));
  const zeilen = [];
  datum.addEventListener('change', async () => {
    try {
      abwesend = new Set(datum.value ? await api.abwesenheit(ctx.klasseId, datum.value) : []);
      for (const z of zeilen) z.aktualisiere();
    } catch (err) { meldung(err.message, true); }
  });

  async function rueckgaengig() {
    try {
      const e = await api.mitarbeitRueckgaengig();
      meldung(e ? 'Letzte Eintragung rückgängig gemacht.' : 'Nichts zum Rückgängigmachen.');
      ctx.mitarbeitDatum = datum.value; // gewähltes Datum (und damit die Stundennotiz) bleibt stehen
      await renderHeute(container, ctx);
    } catch (err) { meldung(err.message, true); }
  }
  ctx.rueckgaengig = rueckgaengig;

  container.append(
    h('div', { class: 'zeile-werkzeuge' },
      mitarbeitUmschalter(ctx, 'heute'),
      h('label', {}, 'Datum ', datum),
      h('label', {}, 'Notiz für alle ', stundennotiz),
      h('button', { type: 'button', onClick: rueckgaengig }, 'Rückgängig (Strg+Z)'),
      letzte),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'), h('th', {}, 'Mitarbeit'), h('th', {}, 'Eigene Notiz (optional)'), h('th', {}, 'Abwesend'), h('th', {}, 'Semester'))),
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
              await api.mitarbeitHinzu({ schuelerId: s.id, wert, datum: datum.value, notiz: kombiniereNotiz(stundennotiz.value, notiz.value) });
              notiz.value = '';
              summe[wert] += 1;
              summen.set(s.id, summe);
              zeigeSumme();
              letzte.textContent = `Zuletzt: ${wert} für ${vollerName(s)}`;
            } catch (err) { meldung(err.message, true); }
          },
        }, wert));
        const fehlt = h('input', { type: 'checkbox', 'aria-label': `${vollerName(s)} abwesend` });
        fehlt.addEventListener('change', async () => {
          const wunsch = fehlt.checked;
          try {
            await api.setzeAbwesend({ schuelerId: s.id, datum: datum.value, abwesend: wunsch });
            if (wunsch) abwesend.add(s.id); else abwesend.delete(s.id);
          } catch (err) { meldung(err.message, true); }
          aktualisiere();
        });
        const tr = h('tr', {},
          h('td', {}, s.katalognummer ?? ''),
          h('td', {}, h('div', { class: 'name' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, initialen(s)), h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler(s) }, vollerName(s)))),
          h('td', { class: 'mitarbeit-knoepfe' }, knoepfe),
          h('td', {}, notiz),
          h('td', {}, h('label', { class: 'abhaken' }, fehlt, 'abwesend')),
          zusammen);
        function aktualisiere() {
          const ist = abwesend.has(s.id);
          fehlt.checked = ist;
          tr.classList.toggle('abwesend', ist);
          for (const k of knoepfe) k.disabled = ist || !datum.value;
          notiz.disabled = ist;
        }
        aktualisiere();
        zeilen.push({ aktualisiere });
        return tr;
      }))),
  );
}
