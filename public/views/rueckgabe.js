import { h, meldung, heute, vollerName } from '../dom.js';
import { api } from '../api.js';

/**
 * Karte „Rückgabe und Unterschrift“ für eine Leistungsfeststellung: wann ausgeteilt, wer hat
 * unterschrieben zurückgebracht. Aktualisiert sich selbst, ohne die übrige Seite neu aufzubauen.
 */
export async function rueckgabeKarte(lfId) {
  const karte = h('div', { class: 'karte' });
  let nurOffene = false;

  const baue = async () => {
    const u = await api.unterschriften(lfId);
    const tun = (fn) => async () => { try { await fn(); } catch (err) { meldung(err.message, true); } await baue(); };

    const ausgeteilt = h('input', { type: 'date', value: u.ausgeteiltAm ?? '', 'aria-label': 'Ausgeteilt am' });
    ausgeteilt.addEventListener('change', tun(() => api.setzeAusgeteilt(lfId, ausgeteilt.value || null)));
    const filter = h('input', { type: 'checkbox', checked: nurOffene });
    filter.addEventListener('change', () => { nurOffene = filter.checked; baue(); });

    const sichtbar = u.schueler.filter((s) => !nurOffene || (!s.fehlt && s.zurueckAm === null));
    const zeilen = sichtbar.map((s) => {
      if (s.fehlt) {
        return h('tr', { class: 'erledigt' }, h('td', {}, s.katalognummer ?? ''), h('td', {}, vollerName(s)), h('td', { colspan: 2 }, h('span', { class: 'klein' }, 'fehlt – keine Unterschrift nötig')));
      }
      const haken = h('input', { type: 'checkbox', checked: s.zurueckAm !== null, 'aria-label': `${vollerName(s)} unterschrieben zurück` });
      haken.addEventListener('change', tun(() => api.setzeUnterschrift({ leistungsfeststellungId: lfId, schuelerId: s.id, zurueckAm: haken.checked ? heute() : null })));
      const datum = h('input', { type: 'date', value: s.zurueckAm ?? '', disabled: s.zurueckAm === null, 'aria-label': 'Zurück am' });
      datum.addEventListener('change', tun(() => api.setzeUnterschrift({ leistungsfeststellungId: lfId, schuelerId: s.id, zurueckAm: datum.value || null })));
      return h('tr', { class: s.zurueckAm ? 'erledigt' : '' },
        h('td', {}, s.katalognummer ?? ''), h('td', {}, vollerName(s)),
        h('td', {}, h('label', { class: 'abhaken' }, haken, s.zurueckAm ? h('span', { class: 'status ok' }, 'zurück') : h('span', { class: 'status offen' }, 'offen'))),
        h('td', {}, datum));
    });

    karte.replaceChildren(
      h('div', { class: 'zeile-flach' },
        h('label', {}, 'Ausgeteilt am ', ausgeteilt),
        h('button', { type: 'button', onClick: tun(() => api.setzeAusgeteilt(lfId, heute())) }, 'Heute'),
        h('strong', {}, `${u.zurueck} von ${u.zurueck + u.offen} unterschrieben zurück`),
        u.offen > 0 ? h('span', { class: 'status offen' }, `${u.offen} offen`) : h('span', { class: 'status ok' }, 'alle zurück'),
        h('label', { class: 'klein' }, filter, ' nur offene zeigen')),
      zeilen.length === 0
        ? h('p', { class: 'klein' }, 'Keine offenen Unterschriften.')
        : h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'), h('th', {}, 'Unterschrieben zurück'), h('th', {}, 'Datum'))),
          h('tbody', {}, zeilen)),
      h('p', { class: 'klein' }, 'Haken setzen trägt das heutige Datum ein. Schüler, die gefehlt haben, zählen nicht.'),
    );
  };
  await baue();
  return karte;
}
