import { h, leeren, meldung, heute, deDatum, vollerName, keineKlasse, keineSchueler } from '../dom.js';
import { api } from '../api.js';

const GEWICHT_NAMEN = [
  ['Schularbeit', 'Schularbeit'], ['Test', 'Test'], ['Mündlich', 'Mündlich'],
  ['Projekt', 'Projekt'], ['Sonstiges', 'Sonstiges'], ['Mitarbeit', 'Stundenmitarbeit (gesamt)'],
];
const komma = (x) => (x === null || x === undefined ? '–' : x.toFixed(2).replace('.', ','));

export async function renderVorschlag(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const stichtag = h('input', { type: 'date', value: ctx.stichtag ?? heute(), 'aria-label': 'Stichtag' });
  const [daten, fws] = await Promise.all([api.notenvorschlag(ctx.klasseId, stichtag.value), api.fruehwarnungen(ctx.klasseId)]);
  if (daten.schueler.length === 0) return keineSchueler(container);
  const einst = await api.einstellungen();

  const neuBerechnen = () => { ctx.stichtag = stichtag.value; renderVorschlag(container, ctx); };
  stichtag.addEventListener('change', neuBerechnen);

  // Stand der letzten Frühwarnung; bei Vorschlag 4 oder 5 ohne offene Frühwarnung ein Knopf zum Erfassen mit heutigem Datum
  const fruehwarnungZelle = (schuelerId, vorschlag) => {
    const eigene = fws.filter((f) => f.schuelerId === schuelerId).sort((a, b) => b.ausgeteiltAm.localeCompare(a.ausgeteiltAm));
    const letzte = eigene[0];
    const status = letzte && h('a', { href: '#fruehwarnung', class: `status ${letzte.zurueck ? 'ok' : 'offen'}` },
      `${deDatum(letzte.ausgeteiltAm)} ${letzte.zurueck ? '· zurück' : '· offen'}`);
    if ((letzte && !letzte.zurueck) || !(vorschlag >= 4)) return status ?? '';
    return [status, status && ' ', h('button', {
      type: 'button', class: 'link klein-link', title: 'Frühwarnung mit heutigem Datum als ausgeteilt erfassen',
      onClick: async () => {
        try {
          await api.neueFruehwarnung({ schuelerId, ausgeteiltAm: heute() });
          meldung('Frühwarnung erfasst.');
          await renderVorschlag(container, ctx);
        } catch (err) { meldung(err.message, true); }
      },
    }, '+ erfassen')];
  };

  const felder = GEWICHT_NAMEN.map(([key, name]) => ({
    key,
    eingabe: h('input', { type: 'number', min: 0, max: 10, step: 0.5, value: einst.gewichtung[key], 'aria-label': `Gewicht ${name}` }),
    name,
  }));

  container.append(
    h('div', { class: 'zeile-werkzeuge' },
      h('label', {}, 'Stand per ', stichtag),
      h('button', { type: 'button', onClick: () => { stichtag.value = heute(); neuBerechnen(); } }, 'Heute'),
      h('span', { class: 'klein' }, `Berücksichtigt alle Einträge bis einschließlich ${deDatum(daten.stichtag)}.`)),
    h('div', { class: 'warnung' }, 'Das ist ein rechnerischer Vorschlag, keine Note. Mitarbeit zählt als + = 1, ~ = 3, – = 5. Die Entscheidung trifft die Lehrkraft.'),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'),
        h('th', {}, 'Mitarbeit'), h('th', {}, 'Leistungen'), h('th', {}, 'Rechnerisch'), h('th', {}, 'Vorschlag'), h('th', {}, 'Frühwarnung'))),
      h('tbody', {}, daten.schueler.map((s) => h('tr', {},
        h('td', {}, s.katalognummer ?? ''),
        h('td', {}, h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler({ id: s.schuelerId, nachname: s.nachname, vorname: s.vorname }) }, vollerName(s))),
        h('td', {}, s.mitarbeit.anzahl ? `Ø ${komma(s.mitarbeit.durchschnitt)}` : '–', h('span', { class: 'klein' }, s.mitarbeit.anzahl ? ` (${s.mitarbeit.anzahl}×)` : '')),
        h('td', {}, s.leistungen.anzahl ? `Ø ${komma(s.leistungen.durchschnitt)}` : '–', h('span', { class: 'klein' }, s.leistungen.anzahl ? ` (${s.leistungen.anzahl}×)` : '')),
        h('td', {}, komma(s.wert)),
        h('td', {}, s.vorschlag === null ? h('span', { class: 'klein' }, 'noch keine Daten') : h('span', { class: 'notenplakette', 'data-note': String(s.vorschlag) }, String(s.vorschlag))),
        h('td', {}, fruehwarnungZelle(s.schuelerId, s.vorschlag)))))),
    h('h3', {}, 'Gewichtung'),
    h('div', { class: 'karte' },
      h('div', { class: 'gewichte' }, felder.map((f) => h('label', {}, f.name, f.eingabe))),
      h('p', {}, h('button', {
        type: 'button', class: 'primaer',
        onClick: async () => {
          try {
            await api.speichereEinstellungen({ gewichtung: Object.fromEntries(felder.map((f) => [f.key, Number(f.eingabe.value)])) });
            meldung('Gewichtung gespeichert.');
            await renderVorschlag(container, ctx);
          } catch (err) { meldung(err.message, true); }
        },
      }, 'Gewichtung speichern'), ' ', h('span', { class: 'klein' }, '0 = zählt nicht. Gilt für alle Klassen.'))),
  );
}
