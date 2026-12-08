import { h, leeren, meldung, heute, deDatum, vollerName, keineKlasse, keineSchueler } from '../dom.js';
import { api } from '../api.js';

// Eingaben im Erfassungsfeld bleiben erhalten, wenn die Seite nach einer Änderung neu gezeichnet wird.
let entwurf = null;
const neuerEntwurf = (klasseId) => ({ klasseId, ids: new Set(), datum: heute(), notiz: '' });

/** Frühwarnungen der Klasse: erfassen, Rückgabe abhaken, offene auf einen Blick. */
export async function renderFruehwarnung(container, ctx) {
  leeren(container);
  if (!ctx.klasseId) return keineKlasse(container, ctx);
  const [schueler, liste] = await Promise.all([api.schueler(ctx.klasseId), api.fruehwarnungen(ctx.klasseId)]);
  if (schueler.length === 0) return keineSchueler(container);

  const neu = async () => { const y = window.scrollY; await renderFruehwarnung(container, ctx); window.scrollTo(0, y); };
  const tun = (fn) => async () => { try { await fn(); await neu(); } catch (err) { meldung(err.message, true); await neu(); } };

  if (entwurf?.klasseId !== ctx.klasseId) entwurf = neuerEntwurf(ctx.klasseId);
  const vorhanden = new Set(schueler.map((s) => s.id));
  for (const id of entwurf.ids) if (!vorhanden.has(id)) entwurf.ids.delete(id);
  const mitOffener = new Set(liste.filter((f) => !f.zurueck).map((f) => f.schuelerId));

  const erfassen = h('button', { type: 'button', class: 'primaer' });
  const zaehle = () => {
    const n = entwurf.ids.size;
    erfassen.disabled = n === 0;
    erfassen.textContent = n === 0 ? 'Frühwarnung erfassen' : n === 1 ? '1 Frühwarnung erfassen' : `${n} Frühwarnungen erfassen`;
  };

  const haken = schueler.map((s) => {
    const box = h('input', { type: 'checkbox', checked: entwurf.ids.has(s.id) });
    box.addEventListener('change', () => {
      if (box.checked) entwurf.ids.add(s.id); else entwurf.ids.delete(s.id);
      zaehle();
    });
    return { s, box };
  });
  const alle = (an) => () => {
    for (const { s, box } of haken) {
      box.checked = an;
      if (an) entwurf.ids.add(s.id); else entwurf.ids.delete(s.id);
    }
    zaehle();
  };

  const wann = h('input', { type: 'date', value: entwurf.datum, 'aria-label': 'Ausgeteilt am' });
  wann.addEventListener('change', () => { entwurf.datum = wann.value; });
  const notiz = h('input', { type: 'text', size: 24, value: entwurf.notiz, placeholder: 'Notiz für alle (optional)', 'aria-label': 'Notiz' });
  notiz.addEventListener('input', () => { entwurf.notiz = notiz.value; });

  erfassen.addEventListener('click', tun(async () => {
    const ids = [...entwurf.ids];
    const doppelt = ids.filter((id) => mitOffener.has(id)).length;
    if (doppelt > 0 && !confirm(`Bereits mit offener Frühwarnung: ${doppelt} von ${ids.length} gewählten Schülern. Trotzdem eine weitere erfassen?`)) return;
    const { anzahl } = await api.neueFruehwarnungen(ctx.klasseId, { schuelerIds: ids, ausgeteiltAm: entwurf.datum, notiz: entwurf.notiz });
    entwurf = neuerEntwurf(ctx.klasseId);
    meldung(anzahl === 1 ? '1 Frühwarnung erfasst.' : `${anzahl} Frühwarnungen erfasst.`);
  }));
  zaehle();

  const offen = liste.filter((f) => !f.zurueck).length;

  const zeile = (f) => {
    const aus = h('input', { type: 'date', value: f.ausgeteiltAm, 'aria-label': 'Ausgeteilt am' });
    aus.addEventListener('change', tun(() => api.aendereFruehwarnung(f.id, { ausgeteiltAm: aus.value })));
    const zurueck = h('input', { type: 'checkbox', checked: f.zurueck, 'aria-label': `Frühwarnung von ${vollerName(f)} unterschrieben zurück` });
    zurueck.addEventListener('change', tun(() => api.aendereFruehwarnung(f.id, { zurueckAm: zurueck.checked ? heute() : null })));
    const zurueckAm = h('input', { type: 'date', value: f.zurueckAm ?? '', disabled: !f.zurueck, 'aria-label': 'Zurück am' });
    zurueckAm.addEventListener('change', tun(() => api.aendereFruehwarnung(f.id, { zurueckAm: zurueckAm.value || null })));
    const n = h('input', { type: 'text', class: 'notiz', value: f.notiz ?? '', placeholder: 'Notiz', 'aria-label': 'Notiz' });
    n.addEventListener('change', tun(() => api.aendereFruehwarnung(f.id, { notiz: n.value })));
    return h('tr', { class: f.zurueck ? 'erledigt' : '' },
      h('td', {}, f.katalognummer ?? ''),
      h('td', {}, h('button', { type: 'button', class: 'link', onClick: () => ctx.zeigeSchueler(f) }, vollerName(f))),
      h('td', {}, aus),
      h('td', {}, h('label', { class: 'abhaken' }, zurueck, f.zurueck ? h('span', { class: 'status ok' }, 'zurück') : h('span', { class: 'status offen' }, 'offen')), ' ', zurueckAm),
      h('td', {}, n),
      h('td', {}, h('button', {
        type: 'button', class: 'gefahr',
        onClick: tun(async () => {
          if (!confirm(`Frühwarnung von ${vollerName(f)} vom ${deDatum(f.ausgeteiltAm)} endgültig löschen?`)) return;
          await api.loescheFruehwarnung(f.id);
        }),
      }, 'Löschen')));
  };

  container.append(
    h('div', { class: 'karte' },
      h('div', { class: 'zeile-flach' },
        h('strong', {}, 'Neue Frühwarnung für:'),
        h('button', { type: 'button', onClick: alle(true) }, 'Alle'),
        h('button', { type: 'button', onClick: alle(false) }, 'Keine')),
      h('div', { class: 'auswahl-liste', role: 'group', 'aria-label': 'Schüler wählen' }, haken.map(({ s, box }) =>
        h('label', { class: 'abhaken' }, box,
          h('span', {}, `${s.katalognummer ? `${s.katalognummer}  ` : ''}${vollerName(s)}`),
          mitOffener.has(s.id) && h('span', { class: 'status offen' }, 'offen')))),
      h('div', { class: 'zeile-flach' }, h('label', {}, 'ausgeteilt am ', wann), notiz, erfassen)),
    h('h3', {}, 'Frühwarnungen ', h('span', { class: 'klein' }, liste.length === 0 ? '' : `${offen} offen, ${liste.length - offen} unterschrieben zurück`)),
    liste.length === 0
      ? h('p', { class: 'klein' }, 'In dieser Klasse wurden noch keine Frühwarnungen erfasst.')
      : h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'), h('th', {}, 'Ausgeteilt'), h('th', {}, 'Unterschrieben zurück'), h('th', {}, 'Notiz'), h('th', {}, ''))),
        h('tbody', {}, liste.map(zeile))),
    h('p', { class: 'klein' }, 'Haken setzen trägt das heutige Datum ein, es lässt sich danach ändern. Offene Frühwarnungen stehen oben.'),
  );
}
