import { h, leeren, meldung, keineKlasse, keineSchueler, heute, deDatum, vollerName } from '../dom.js';
import { api } from '../api.js';
import { negativPlakette } from '../negativ.js';

const ARTEN = ['Schularbeit', 'Test', 'Mündlich', 'Projekt', 'Sonstiges'];

export async function renderNoten(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const { leistungen, schueler } = await api.noten(ctx.klasseId);
  if (schueler.length === 0) return keineSchueler(container);

  const art = h('select', { 'aria-label': 'Art' }, ARTEN.map((a) => h('option', { value: a }, a)));
  const datum = h('input', { type: 'date', value: heute(), 'aria-label': 'Datum' });
  const bezeichnung = h('input', { type: 'text', placeholder: 'Bezeichnung, z. B. 1. Schularbeit', size: 28, 'aria-label': 'Bezeichnung' });
  const anlegen = h('button', {
    type: 'button', class: 'primaer',
    onClick: async () => {
      try {
        await api.neueLeistung(ctx.klasseId, { art: art.value, datum: datum.value, bezeichnung: bezeichnung.value });
        await renderNoten(container, ctx);
      } catch (err) { meldung(err.message, true); }
    },
  }, 'Leistungsfeststellung anlegen');

  // Negativ-Anzeige im Spaltenkopf; wird nach jeder Notenänderung aktualisiert
  const negativFelder = new Map(leistungen.map((l) => [l.id, h('div', { class: 'negativ-feld' }, negativPlakette(l.negativ))]));
  const negativAktualisieren = async () => {
    const neu = await api.noten(ctx.klasseId);
    for (const l of neu.leistungen) negativFelder.get(l.id)?.replaceChildren(...[negativPlakette(l.negativ)].filter(Boolean));
  };

  const zelle = (s, l) => {
    const aktuell = s.noten[l.id];
    const wahl = h('select', { 'aria-label': `Note für ${vollerName(s)}, ${l.bezeichnung}` },
      h('option', { value: '' }, '–'),
      [1, 2, 3, 4, 5].map((n) => h('option', { value: String(n), selected: aktuell?.note === n }, String(n))));
    wahl.dataset.note = aktuell?.note ?? '';
    if (aktuell?.quelle === 'berechnet') wahl.title = 'Aus Punkten berechnet. Eine Änderung überschreibt die berechnete Note, „–“ stellt sie wieder her.';
    const kommentar = h('input', { type: 'text', class: 'notiz', placeholder: 'Kommentar', value: aktuell?.kommentar ?? '', 'aria-label': 'Kommentar' });
    const speichern = async () => {
      try {
        await api.setzeNote({
          leistungsfeststellungId: l.id, schuelerId: s.id,
          note: wahl.value === '' ? null : Number(wahl.value), kommentar: kommentar.value,
        });
        await negativAktualisieren();
      } catch (err) { meldung(err.message, true); }
    };
    wahl.addEventListener('change', () => { wahl.dataset.note = wahl.value; speichern(); });
    kommentar.addEventListener('change', speichern);
    return h('td', {}, h('div', { class: 'notenzelle' }, wahl, kommentar));
  };

  container.append(
    h('div', { class: 'zeile-werkzeuge' }, art, datum, bezeichnung, anlegen),
    leistungen.length === 0
      ? h('p', {}, 'Noch keine Leistungsfeststellungen in dieser Klasse.')
      : h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'),
          leistungen.map((l) => h('th', { class: 'kopf-klickbar', title: 'Öffnen: Aufgaben, Punkte, Notenschlüssel – hier lässt sich die Leistungsfeststellung auch löschen', onClick: (e) => { if (!e.target.closest('button')) ctx.zeigeLeistung(l.id); } },
            h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeLeistung(l.id) }, `${l.bezeichnung} ›`), h('br'),
            h('span', { class: 'klein' }, `${l.art}, ${deDatum(l.datum)}`), h('br'),
            negativFelder.get(l.id),
            l.art !== 'Mündlich' && (l.ausgeteiltAm || l.unterschriftenZurueck > 0) && [
              h('span', { class: `status ${l.unterschriftenZurueck >= l.unterschriftenErwartet ? 'ok' : 'offen'}`, title: 'Unterschrieben zurück' },
                `Unterschrift ${l.unterschriftenZurueck}/${l.unterschriftenErwartet}`), h('br')],
            h('button', { type: 'button', onClick: () => ctx.zeigeLeistung(l.id) },
              l.aufgabenAnzahl > 0 ? `Punkte erfassen (${l.maxPunkte}) ›` : 'Aufgaben anlegen ›'), h('br'),
            h('button', { type: 'button', class: 'link klein-link', onClick: () => ctx.zeigeLeistung(l.id) }, 'Bearbeiten · Löschen ›'))))),
        h('tbody', {}, schueler.map((s) => h('tr', {},
          h('td', {}, s.katalognummer ?? ''),
          h('td', {}, h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler(s) }, vollerName(s))),
          leistungen.map((l) => zelle(s, l)))))),
  );
}
