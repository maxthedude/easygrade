import { h, leeren, meldung, deDatum, vollerName } from './dom.js';
import { api } from './api.js';
import { renderHeute } from './views/heute.js';
import { renderMitarbeitUebersicht } from './views/mitarbeit-uebersicht.js';
import { renderNoten } from './views/noten.js';
import { renderLeistung } from './views/leistung.js';
import { renderVorschlag } from './views/vorschlag.js';
import { renderJahr } from './views/jahr.js';
import { renderFruehwarnung } from './views/fruehwarnung.js';
import { renderSchueler } from './views/schueler.js';
import { renderExport } from './views/export.js';
import { renderArchiv } from './views/archiv.js';
import { zeigeUebernahme } from './views/uebernahme.js';

const ANSICHTEN = { heute: renderHeute, stunden: renderMitarbeitUebersicht, noten: renderNoten, vorschlag: renderVorschlag, jahr: renderJahr, fruehwarnung: renderFruehwarnung, schueler: renderSchueler, export: renderExport, archiv: renderArchiv };

/** Adresse → Ansicht. #noten/leistung-3 (auch alt: #leistung-3) öffnet eine Leistungsfeststellung. */
function leseRoute() {
  const roh = location.hash.slice(1);
  const lf = /^(?:noten\/)?leistung-(\d+)$/.exec(roh);
  if (lf) return { ansicht: 'noten', leistungId: Number(lf[1]) };
  return { ansicht: ANSICHTEN[roh] ? roh : 'heute', leistungId: null };
}
/** Jede Navigation ändert die Adresse: Zurück/Vorwärts, Neuladen und Lesezeichen funktionieren. */
function gehe(hash) {
  if (location.hash === hash) zeige();
  else location.hash = hash;
}

const ctx = {
  klassen: [],
  klasseId: null,
  ansicht: leseRoute().ansicht,
  rueckgaengig: null,
  mitarbeitDatum: null, // aus der Übersicht gewählter Tag zum Nachtragen
  mitarbeitZeitraum: null,
  zeigeSchueler,
  zeigeLeistung: (id) => gehe(`#noten/leistung-${id}`),
  geheZu: (ansicht) => gehe(`#${ansicht}`),
  neueKlasse: () => document.getElementById('klasse-neu').click(),
  neuLaden: () => ladeKlassen(),
};

const auswahl = document.getElementById('klasse-auswahl');
const inhalt = document.getElementById('inhalt');
const dialog = document.getElementById('dialog');

async function zeige() {
  const route = leseRoute();
  ctx.ansicht = route.ansicht;
  const reiter = ctx.ansicht === 'stunden' ? 'heute' : ctx.ansicht; // Übersicht gehört zum Reiter „Mitarbeit“
  for (const b of document.querySelectorAll('#tabs button')) {
    b.setAttribute('aria-current', String(b.dataset.ansicht === reiter));
  }
  try {
    if (route.leistungId && ctx.klasseId) await renderLeistung(inhalt, ctx, route.leistungId);
    else await ANSICHTEN[ctx.ansicht](inhalt, ctx);
  } catch (err) { meldung(err.message, true); }
}
window.addEventListener('hashchange', zeige);

async function ladeKlassen(waehle) {
  ctx.klassen = await api.klassen(false);
  const einst = await api.einstellungen();
  const wunsch = waehle ?? ctx.klasseId ?? einst.letzteKlasse;
  ctx.klasseId = ctx.klassen.find((k) => k.id === wunsch)?.id ?? ctx.klassen[0]?.id ?? null;
  leeren(auswahl).append(...ctx.klassen.map((k, i) => h('option', { value: String(k.id), selected: k.id === ctx.klasseId }, i < 9 ? `${i + 1}  ${k.name}` : k.name)));
  await zeige();
}

async function waehleKlasse(id) {
  ctx.klasseId = id;
  auswahl.value = String(id);
  await api.speichereEinstellungen({ letzteKlasse: id });
  if (leseRoute().leistungId) return gehe('#noten'); // die Leistungsfeststellung gehört zur alten Klasse
  await zeige();
}

// Klassenmenü schließen bei Auswahl oder Klick daneben
const menue = document.getElementById('klassenmenue');
menue.addEventListener('click', (e) => { if (e.target.closest('button')) menue.open = false; });
document.addEventListener('click', (e) => { if (!e.target.closest('.menue')) menue.open = false; });

auswahl.addEventListener('change', () => waehleKlasse(Number(auswahl.value)));
document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-ansicht]');
  if (b) gehe(`#${b.dataset.ansicht}`);
});

const aktuelleKlasse = () => ctx.klassen.find((k) => k.id === ctx.klasseId);
async function aktion(fn) { try { await fn(); } catch (err) { meldung(err.message, true); } }

document.getElementById('klasse-neu').addEventListener('click', () => aktion(async () => {
  const name = prompt('Name der neuen Klasse (z. B. 2AHIT):');
  if (name === null) return;
  const { id } = await api.neueKlasse(name);
  await ladeKlassen(id);
  await api.speichereEinstellungen({ letzteKlasse: id });
  gehe('#schueler'); // nächster Schritt: Schülerliste importieren
}));
document.getElementById('klasse-umbenennen').addEventListener('click', () => aktion(async () => {
  const k = aktuelleKlasse();
  if (!k) return;
  const name = prompt('Neuer Name der Klasse:', k.name);
  if (name === null) return;
  await api.aendereKlasse(k.id, { name });
  await ladeKlassen();
}));
document.getElementById('klasse-uebernehmen').addEventListener('click', () => aktion(async () => {
  const k = aktuelleKlasse();
  if (!k) return;
  await zeigeUebernahme(dialog, k, async (id) => {
    await ladeKlassen(id);
    await api.speichereEinstellungen({ letzteKlasse: id });
    gehe('#schueler'); // die neue Klasse prüfen, Nachzügler per Import ergänzen
  });
}));
document.getElementById('klasse-archivieren').addEventListener('click', () => aktion(async () => {
  const k = aktuelleKlasse();
  if (!k || !confirm(`Klasse ${k.name} archivieren?`)) return;
  const heuteIso = new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT in lokaler Zeit
  await api.aendereKlasse(k.id, { archiviertAm: heuteIso });
  ctx.klasseId = null;
  await ladeKlassen();
}));
document.getElementById('klasse-loeschen').addEventListener('click', () => aktion(async () => {
  const k = aktuelleKlasse();
  if (!k) return;
  if (!confirm(`Klasse ${k.name} mit ALLEN Schülern, Noten und Einträgen endgültig löschen? Das kann nicht rückgängig gemacht werden.`)) return;
  await api.loescheKlasse(k.id);
  ctx.klasseId = null;
  meldung('Klasse gelöscht.');
  await ladeKlassen();
}));

document.addEventListener('keydown', (e) => {
  const ziffer = /^Digit([1-9])$/.exec(e.code);
  if (e.altKey && ziffer) {
    const k = ctx.klassen[Number(ziffer[1]) - 1];
    if (k) { e.preventDefault(); waehleKlasse(k.id); }
    return;
  }
  const imFeld = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !imFeld && ctx.ansicht === 'heute' && ctx.rueckgaengig) {
    e.preventDefault();
    ctx.rueckgaengig();
  }
});

// Übersicht pro Schüler (Noten, Mitarbeit, Auskunft, Löschen)
async function zeigeSchueler(s) {
  try {
    const [mitarbeit, tabelle, fws, abwesend] = await Promise.all([api.mitarbeitListe(s.id), api.noten(ctx.klasseId), api.fruehwarnungen(ctx.klasseId), api.abwesenheitSchueler(s.id)]);
    const eigeneFw = fws.filter((f) => f.schuelerId === s.id);
    const eigene = tabelle.schueler.find((x) => x.id === s.id);
    leeren(dialog).append(
      h('h2', {}, vollerName(s)),
      h('h3', {}, 'Noten'),
      tabelle.leistungen.filter((l) => eigene?.noten[l.id]).length === 0 ? h('p', {}, 'Keine Noten.') : h('table', {},
        h('tbody', {}, tabelle.leistungen.filter((l) => eigene.noten[l.id]).map((l) => h('tr', {},
          h('td', {}, deDatum(l.datum)), h('td', {}, `${l.art}: ${l.bezeichnung}`), h('td', {}, eigene.noten[l.id].note), h('td', {}, eigene.noten[l.id].kommentar ?? ''))))),
      h('h3', {}, 'Frühwarnungen'),
      eigeneFw.length === 0 ? h('p', {}, 'Keine.') : h('ul', {}, eigeneFw.map((f) => h('li', {},
        `ausgeteilt ${deDatum(f.ausgeteiltAm)}, `, f.zurueck ? `unterschrieben zurück ${deDatum(f.zurueckAm)}` : h('strong', {}, 'noch nicht zurück'),
        f.notiz ? ` (${f.notiz})` : ''))),
      h('p', { class: 'klein' }, h('a', { href: '#fruehwarnung', onClick: () => dialog.close() }, 'Frühwarnungen verwalten ›')),
      h('h3', {}, `Stundenmitarbeit (${mitarbeit.length})`),
      mitarbeit.length === 0 ? h('p', {}, 'Keine Einträge.') : h('table', {},
        h('tbody', {}, mitarbeit.map((m) => h('tr', {}, h('td', {}, deDatum(m.datum)), h('td', {}, m.wert), h('td', {}, m.notiz ?? ''))))),
      h('h3', {}, `Abwesend (${abwesend.length})`),
      abwesend.length === 0 ? h('p', {}, 'Keine Abwesenheiten.') : h('p', {}, abwesend.map(deDatum).join(', ')),
      h('p', {},
        h('a', { href: `/api/schueler/${s.id}/auskunft.html`, target: '_blank', rel: 'noopener' }, 'Auskunft (druckbare Seite)'), ' · ',
        h('a', { href: `/api/schueler/${s.id}/auskunft.json`, download: '' }, 'Auskunft (JSON)')),
      h('p', { class: 'klein' }, 'Hinweis: Die Auskunft enthält personenbezogene Daten.'),
      h('p', {},
        h('button', { type: 'button', onClick: () => dialog.close() }, 'Schließen'), ' ',
        h('button', {
          type: 'button', class: 'gefahr',
          onClick: () => aktion(async () => {
            if (!confirm(`${vollerName(s)} mit allen Noten und Mitarbeitseinträgen endgültig löschen?`)) return;
            await api.loescheSchueler(s.id);
            dialog.close();
            meldung('Schüler gelöscht.');
            await zeige();
          }),
        }, 'Schüler endgültig löschen')),
    );
    dialog.showModal();
  } catch (err) { meldung(err.message, true); }
}

await ladeKlassen();
