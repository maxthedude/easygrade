import { h, leeren, meldung, deDatum, vollerName, keineKlasse, keineSchueler } from '../dom.js';
import { api } from '../api.js';
import { notizenDesTages } from '../notiz.js';

const KLASSE = { '+': 'wert-plus', '~': 'wert-mitte', '–': 'wert-minus' };
const ZEITRAEUME = [['sem1', '1. Semester'], ['sem2', '2. Semester'], ['jahr', 'ganzes Schuljahr']];

const wochentag = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('de-AT', { weekday: 'short' });
const kurzDatum = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const zaehler = (summe) => h('span', { class: 'zaehler' }, ['+', '~', '–'].map((w) => h('span', { title: `Anzahl ${w}` }, `${w} ${summe[w]}`)));

/** Umschalter zwischen Erfassen (#heute) und Übersicht (#stunden) im Reiter „Mitarbeit“. */
export function mitarbeitUmschalter(ctx, aktiv) {
  const knopf = (ansicht, text) => h('button', {
    type: 'button', 'aria-pressed': String(aktiv === ansicht), class: aktiv === ansicht ? 'primaer' : '',
    onClick: () => { if (aktiv !== ansicht) ctx.geheZu(ansicht); },
  }, text);
  return h('div', { class: 'umschalter', role: 'group', 'aria-label': 'Mitarbeit' }, knopf('heute', 'Erfassen'), knopf('stunden', 'Übersicht nach Stunden'));
}

/** Klassenübersicht: an welchen Tagen wurde für wen welche Mitarbeit eingetragen. */
export async function renderMitarbeitUebersicht(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const daten = await api.mitarbeitStunden(ctx.klasseId, ctx.mitarbeitZeitraum);
  if (daten.schueler.length === 0) return keineSchueler(container);

  const auswahl = h('select', { 'aria-label': 'Zeitraum' },
    ZEITRAEUME.map(([wert, text]) => h('option', { value: wert, selected: wert === daten.zeitraum }, text)));
  auswahl.addEventListener('change', async () => {
    ctx.mitarbeitZeitraum = auswahl.value;
    try { await renderMitarbeitUebersicht(container, ctx); } catch (err) { meldung(err.message, true); }
  });

  /** Klick auf einen Tag: zur Erfassung mit diesem Datum (zum Nachtragen). */
  const nachtragen = (datum) => { ctx.mitarbeitDatum = datum; ctx.geheZu('heute'); };

  const anzahl = daten.stunden.reduce((x, s) => x + s.anzahl, 0);
  const klasse = ctx.klassen.find((k) => k.id === ctx.klasseId);
  const titel = ZEITRAEUME.find(([w]) => w === daten.zeitraum)[1];

  container.append(
    h('div', { class: 'zeile-werkzeuge nicht-drucken' },
      mitarbeitUmschalter(ctx, 'stunden'),
      h('label', {}, 'Zeitraum ', auswahl),
      h('span', { class: 'klein' }, `${deDatum(daten.von)} – ${deDatum(daten.bis)}`),
      h('button', { type: 'button', onClick: () => window.print() }, 'Drucken')),
    h('h2', {}, `Mitarbeit ${klasse?.name ?? ''} `,
      h('span', { class: 'klein' }, `${titel} · ${daten.stunden.length} ${daten.stunden.length === 1 ? 'Tag' : 'Tage'} mit Einträgen · ${anzahl} ${anzahl === 1 ? 'Eintrag' : 'Einträge'}`)),
  );

  if (daten.stunden.length === 0) {
    container.append(h('div', { class: 'karte leer' },
      h('h2', {}, 'Noch keine Mitarbeit eingetragen'),
      h('p', {}, `Im Zeitraum ${deDatum(daten.von)} bis ${deDatum(daten.bis)} gibt es für diese Klasse keine Einträge.`),
      h('button', { type: 'button', class: 'primaer', onClick: () => ctx.geheZu('heute') }, 'Mitarbeit erfassen')));
    return;
  }

  const alleEintraege = daten.schueler.flatMap((s) => s.eintraege);
  const kopfTitel = (datum) => {
    const notizen = notizenDesTages(alleEintraege.filter((e) => e.datum === datum));
    const text = notizen.map((n) => `${n.notiz} (${n.anzahl}×)`).join(', ');
    return `${deDatum(datum)}${text ? ` · Notizen: ${text}` : ''} · Klick: Mitarbeit nachtragen`;
  };
  const hatNotiz = (datum) => alleEintraege.some((e) => e.datum === datum && e.notiz);

  const zelle = (eintraege, fehlte) => h('td', { class: `stunde${fehlte ? ' abwesend' : ''}` },
    fehlte ? h('span', { class: 'abwesend-marke', title: 'abwesend' }, 'abw.') : null,
    eintraege.map((e) => h('span', {
      class: `${KLASSE[e.wert]}${e.notiz ? ' mit-notiz' : ''}`,
      title: e.notiz ? `${e.wert}: ${e.notiz}` : e.wert,
    }, e.wert)));

  const rahmen = h('div', { class: 'breit' }, h('table', { class: 'stundentabelle' },
    h('thead', {}, h('tr', {},
      h('th', {}, 'Nr.'),
      h('th', { class: 'fix' }, 'Name'),
      daten.stunden.map((s) => h('th', { class: 'stunde' },
        h('button', { type: 'button', class: `link klein-link${hatNotiz(s.datum) ? ' mit-notiz' : ''}`, title: kopfTitel(s.datum), onClick: () => nachtragen(s.datum) },
          h('span', { class: 'wochentag' }, wochentag(s.datum)), kurzDatum(s.datum)))),
      h('th', { class: 'summe' }, 'Summe'))),
    h('tbody', {}, daten.schueler.map((s) => {
      const proTag = new Map();
      for (const e of s.eintraege) proTag.set(e.datum, [...(proTag.get(e.datum) ?? []), e]);
      return h('tr', {},
        h('td', {}, s.katalognummer ?? ''),
        h('td', { class: 'fix' }, h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler(s) }, vollerName(s))),
        daten.stunden.map((st) => zelle(proTag.get(st.datum) ?? [], s.abwesend.includes(st.datum))),
        h('td', { class: 'summe' }, zaehler(s.summe),
          s.abwesend.length ? h('span', { class: 'abwesend-marke', title: 'Anzahl Tage abwesend' }, ` abw. ${s.abwesend.length}`) : null));
    })),
    h('tfoot', {}, h('tr', {},
      h('td', {}),
      h('td', { class: 'fix' }, 'Einträge'),
      daten.stunden.map((s) => h('td', { class: 'stunde', title: `+ ${s.summe['+']} · ~ ${s.summe['~']} · – ${s.summe['–']} · abwesend ${s.abwesend}` },
        String(s.anzahl), s.abwesend ? h('div', { class: 'abwesend-marke' }, `abw. ${s.abwesend}`) : null)),
      h('td', { class: 'summe' }, String(anzahl))))));
  container.append(rahmen, h('p', { class: 'klein nicht-drucken' }, 'Gepunktet unterstrichene Einträge und Tage haben Notizen (Maus darüber zeigt sie an). „abw.“ = an diesem Tag abwesend. Klick auf ein Datum öffnet die Erfassung für diesen Tag.'));
  rahmen.scrollLeft = rahmen.scrollWidth; // die jüngsten Stunden zuerst sichtbar
}
