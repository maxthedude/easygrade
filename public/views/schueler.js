import { h, leeren, meldung, keineKlasse, vollerName } from '../dom.js';
import { api } from '../api.js';

export async function renderSchueler(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const schueler = await api.schueler(ctx.klasseId);
  const vorschauBereich = h('div');
  const datei = h('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': 'CSV-Datei wählen' });
  const ablage = h('div', { class: 'ablage' },
    'CSV-Datei hierher ziehen oder wählen: ', datei,
    h('p', { class: 'klein' }, 'Pflichtspalten: Nachname (bzw. Langname) und Vorname, optional Katalognummer. Weitere Spalten werden ignoriert und nicht gespeichert.'));

  async function vorschau(csv, kopfzeileOptional) {
    try {
      zeigeVorschau(await api.importVorschau(ctx.klasseId, csv, kopfzeileOptional), csv, kopfzeileOptional);
    } catch (err) { meldung(err.message, true); }
  }
  const lies = async (file) => { if (file) await vorschau(await file.text(), false); };

  const einfuegen = h('textarea', {
    rows: 4, cols: 60, 'aria-label': 'Schülerliste aus Excel einfügen',
    placeholder: 'Zeilen in Excel markieren, kopieren (Strg+C) und hier einfügen (Strg+V). Spalten: Nachname, Vorname, optional Katalognummer.',
  });
  einfuegen.addEventListener('paste', () => setTimeout(() => { if (einfuegen.value.trim()) vorschau(einfuegen.value, true); }, 0));
  const einfuegenKnopf = h('button', { type: 'button', onClick: () => einfuegen.value.trim() && vorschau(einfuegen.value, true) }, 'Vorschau');

  function zeigeVorschau(v, csv, kopfzeileOptional) {
    leeren(vorschauBereich);
    const neue = v.schueler.filter((s) => !s.duplikat);
    vorschauBereich.append(
      h('h3', {}, 'Vorschau'),
      h('p', {}, `${neue.length} neue Schüler, ${v.schueler.length - neue.length} mögliche Duplikate (werden übersprungen), ${v.fehler.length} fehlerhafte Zeilen.`),
      v.fehler.length > 0 && h('div', { class: 'fehlerbox' }, h('strong', {}, 'Fehlerhafte Zeilen'),
        h('ul', {}, v.fehler.map((f) => h('li', {}, `Zeile ${f.zeile}: ${f.grund}`)))),
      v.schueler.length > 0 && h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Zeile'), h('th', {}, 'Nr.'), h('th', {}, 'Nachname'), h('th', {}, 'Vorname'), h('th', {}, 'Hinweis'))),
        h('tbody', {}, v.schueler.map((s) => h('tr', { class: s.duplikat ? 'duplikat' : '' },
          h('td', {}, s.zeile), h('td', {}, s.katalognummer ?? ''), h('td', {}, s.nachname), h('td', {}, s.vorname),
          h('td', {}, s.duplikat ? 'Mögliches Duplikat – wird übersprungen' : ''))))),
      h('p', {},
        h('button', {
          type: 'button', class: 'primaer', disabled: neue.length === 0,
          onClick: async () => {
            try {
              const r = await api.importiere(ctx.klasseId, csv, kopfzeileOptional);
              meldung(`${r.hinzugefuegt} Schüler importiert, ${r.uebersprungen} übersprungen.`);
              await renderSchueler(container, ctx);
            } catch (err) { meldung(err.message, true); }
          },
        }, `${neue.length} Schüler importieren`),
        ' ', h('button', { type: 'button', onClick: () => leeren(vorschauBereich) }, 'Abbrechen')),
    );
  }

  datei.addEventListener('change', () => lies(datei.files[0]));
  ablage.addEventListener('dragover', (e) => { e.preventDefault(); ablage.classList.add('aktiv'); });
  ablage.addEventListener('dragleave', () => ablage.classList.remove('aktiv'));
  ablage.addEventListener('drop', (e) => { e.preventDefault(); ablage.classList.remove('aktiv'); lies(e.dataTransfer.files[0]); });

  container.append(
    ablage,
    h('p', {}, h('strong', {}, 'Oder aus Excel einfügen'), h('br'), einfuegen, h('br'), einfuegenKnopf,
      h('span', { class: 'klein' }, ' Ohne Kopfzeile gilt die Reihenfolge Nachname, Vorname, Katalognummer.')),
    vorschauBereich,
    h('h3', {}, `Schüler (${schueler.length})`),
    schueler.length === 0 ? h('p', {}, 'Noch keine Schüler in dieser Klasse.') : h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Nachname'), h('th', {}, 'Vorname'), h('th', {}, ''))),
      h('tbody', {}, schueler.map((s) => h('tr', {},
        h('td', {}, s.katalognummer ?? ''), h('td', {}, s.nachname), h('td', {}, s.vorname),
        h('td', {}, h('button', { type: 'button', onClick: () => ctx.zeigeSchueler(s) }, 'Übersicht')))))),
  );
}
