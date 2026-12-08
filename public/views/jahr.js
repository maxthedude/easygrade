import { h, leeren, meldung, deDatum, vollerName, keineKlasse, keineSchueler } from '../dom.js';
import { api } from '../api.js';

const komma = (x) => (x === null || x === undefined ? '–' : x.toFixed(2).replace('.', ','));
const NUR = { nur1: 'nur 1. Sem.', nur2: 'nur 2. Sem.' };

const plakette = (note) => (note === null ? h('span', { class: 'klein' }, '–') : h('span', { class: 'notenplakette', 'data-note': String(note) }, String(note)));

/** Zellen eines Semesters: Grundlagen klein, rechnerischer Wert und Note. */
const semesterZellen = (s) => [
  h('td', { class: 'sem-start klein' },
    h('div', {}, s.mitarbeit.anzahl ? `Mitarb. Ø ${komma(s.mitarbeit.durchschnitt)} (${s.mitarbeit.anzahl}×)` : 'Mitarb. –'),
    h('div', {}, s.leistungen.anzahl ? `Leist. Ø ${komma(s.leistungen.durchschnitt)} (${s.leistungen.anzahl}×)` : 'Leist. –')),
  h('td', {}, komma(s.wert)),
  h('td', {}, plakette(s.note)),
];

/** Übersicht für Halbjahr und Schulschluss. */
export async function renderJahr(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const daten = await api.jahresuebersicht(ctx.klasseId);
  if (daten.schueler.length === 0) return keineSchueler(container);
  const klasse = ctx.klassen.find((k) => k.id === ctx.klasseId);

  const bis = h('input', { type: 'date', value: daten.halbjahrBis, 'aria-label': '1. Semester bis' });
  const anteil = h('input', { type: 'number', min: 0, max: 100, step: 5, value: daten.anteil1, 'aria-label': 'Anteil 1. Semester in Prozent' });
  const rest = h('strong', {}, `${100 - daten.anteil1} %`);
  anteil.addEventListener('input', () => { rest.textContent = `${100 - Number(anteil.value)} %`; });
  const speichern = async () => {
    try {
      await api.speichereEinstellungen({ jahr: { halbjahrBis: bis.value, anteil1: Number(anteil.value) } });
      await renderJahr(container, ctx);
    } catch (err) { meldung(err.message, true); }
  };
  bis.addEventListener('change', speichern);
  anteil.addEventListener('change', speichern);

  const schuljahr = `${daten.schuljahr.von.slice(0, 4)}/${daten.schuljahr.bis.slice(2, 4)}`;

  container.append(
    h('div', { class: 'zeile-werkzeuge nicht-drucken' },
      h('label', {}, '1. Semester bis ', bis),
      h('label', {}, 'Gesamtnote: 1. Semester zählt ', anteil, ' %'),
      h('span', {}, '2. Semester ', rest),
      h('button', { type: 'button', onClick: () => window.print() }, 'Drucken')),
    h('h2', {}, `Jahresübersicht ${klasse?.name ?? ''} `, h('span', { class: 'klein' }, `Schuljahr ${schuljahr} · 1. Semester bis ${deDatum(daten.halbjahrBis)} · Gewichtung ${daten.anteil1} : ${100 - daten.anteil1}`)),
    h('div', { class: 'warnung' }, 'Rechnerischer Vorschlag, keine Note. Jedes Semester wird wie im Notenvorschlag berechnet (Gewichte dort einstellbar). Die Gesamtnote entsteht aus den genauen Semesterwerten. Die Entscheidung trifft die Lehrkraft.'),
    h('div', { class: 'breit' }, h('table', { class: 'jahrtabelle' },
      h('thead', {},
        h('tr', {}, h('th', { rowSpan: 2 }, 'Nr.'), h('th', { rowSpan: 2 }, 'Name'),
          h('th', { colSpan: 3, class: 'sem-start' }, '1. Semester'),
          h('th', { colSpan: 3, class: 'sem-start' }, '2. Semester'),
          h('th', { colSpan: 2, class: 'sem-start gesamt' }, 'Gesamt')),
        h('tr', {}, [1, 2].map(() => [h('th', { class: 'sem-start' }, 'Grundlage'), h('th', {}, 'Wert'), h('th', {}, 'Note')]),
          h('th', { class: 'sem-start gesamt' }, 'Wert'), h('th', { class: 'gesamt' }, 'Note'))),
      h('tbody', {}, daten.schueler.map((s) => h('tr', {},
        h('td', {}, s.katalognummer ?? ''),
        h('td', {}, h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler({ id: s.schuelerId, nachname: s.nachname, vorname: s.vorname }) }, vollerName(s))),
        semesterZellen(s.semester1),
        semesterZellen(s.semester2),
        h('td', { class: 'sem-start gesamt' }, komma(s.gesamt.wert), NUR[s.gesamt.basis] && h('div', {}, h('span', { class: 'status offen' }, NUR[s.gesamt.basis]))),
        h('td', { class: 'gesamt' }, plakette(s.gesamt.note))))))),
  );
}
