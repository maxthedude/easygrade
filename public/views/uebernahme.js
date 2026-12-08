import { h, leeren, meldung, vollerName } from '../dom.js';
import { api } from '../api.js';
import { naechsterKlassenname } from '../klassenname.js';

/** Dialog: Schüler einer Klasse in die Klasse des nächsten Schuljahrs übernehmen (z. B. 3AHIT → 4AHIT). */
export async function zeigeUebernahme(dialog, klasse, fertig) {
  const schueler = await api.schueler(klasse.id);
  if (schueler.length === 0) return meldung('Diese Klasse hat keine Schüler zum Übernehmen.', true);

  const name = h('input', { type: 'text', value: naechsterKlassenname(klasse.name), placeholder: 'z. B. 4AHIT', 'aria-label': 'Name der neuen Klasse' });
  const boxen = schueler.map((s) => ({ s, box: h('input', { type: 'checkbox', checked: true }) }));
  const alle = (an) => () => { for (const { box } of boxen) box.checked = an; zaehle(); };
  const archivieren = h('input', { type: 'checkbox', checked: true });
  const los = h('button', { type: 'button', class: 'primaer' });
  const zaehle = () => {
    const n = boxen.filter(({ box }) => box.checked).length;
    los.disabled = n === 0;
    los.textContent = n === 1 ? '1 Schüler übernehmen' : `${n} Schüler übernehmen`;
  };
  for (const { box } of boxen) box.addEventListener('change', zaehle);
  zaehle();

  los.addEventListener('click', async () => {
    try {
      const { id, anzahl } = await api.uebernehmeKlasse(klasse.id, {
        name: name.value,
        schuelerIds: boxen.filter(({ box }) => box.checked).map(({ s }) => s.id),
        archiviereAlte: archivieren.checked,
      });
      dialog.close();
      meldung(`${anzahl} Schüler in die neue Klasse übernommen.`);
      await fertig(id);
    } catch (err) { meldung(err.message, true); }
  });

  leeren(dialog).append(
    h('h2', {}, `${klasse.name} ins nächste Schuljahr übernehmen`),
    h('p', {}, 'Es wird eine neue Klasse mit den gewählten Schülern angelegt. Übernommen werden nur Name und Katalognummer. Noten, Mitarbeit, Punkte und Frühwarnungen bleiben in der alten Klasse.'),
    h('p', {}, h('label', {}, 'Name der neuen Klasse ', name)),
    h('p', { class: 'zeile-flach' }, h('strong', {}, 'Wer wird übernommen?'),
      h('button', { type: 'button', onClick: alle(true) }, 'Alle'), h('button', { type: 'button', onClick: alle(false) }, 'Keine'),
      h('span', { class: 'klein' }, 'Wer die Klasse wiederholt oder verlässt, abwählen.')),
    h('div', { class: 'auswahl-liste', role: 'group', 'aria-label': 'Schüler wählen' }, boxen.map(({ s, box }) =>
      h('label', { class: 'abhaken' }, box, h('span', {}, `${s.katalognummer ? `${s.katalognummer}  ` : ''}${vollerName(s)}`)))),
    h('p', {}, h('label', { class: 'abhaken' }, archivieren, h('span', {}, `Alte Klasse ${klasse.name} archivieren (wird nach der Aufbewahrungsfrist zum Löschen vorgeschlagen)`))),
    h('p', {}, los, ' ', h('button', { type: 'button', onClick: () => dialog.close() }, 'Abbrechen')),
  );
  dialog.showModal();
}
