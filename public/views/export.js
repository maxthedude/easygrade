import { h, leeren, meldung } from '../dom.js';
import { api } from '../api.js';

export const EXPORT_HINWEIS = 'Achtung: Exportierte Dateien enthalten personenbezogene Daten (Namen, Noten, Mitarbeit). Bitte sicher aufbewahren und nicht unverschlüsselt weitergeben.';

export async function renderExport(container, ctx) {
  leeren(container);
  const datei = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Sicherungsdatei wählen' });
  container.append(
    h('div', { class: 'warnung' }, EXPORT_HINWEIS),
    h('p', { class: 'klein' }, 'Empfehlung: Festplattenverschlüsselung des Betriebssystems aktivieren (FileVault am Mac, BitLocker unter Windows).'),

    h('h3', {}, 'Exportieren'),
    h('div', { class: 'karte' },
      ctx.klasseId && h('p', {}, h('a', { class: 'knopf', href: `/api/klassen/${ctx.klasseId}/export.csv`, download: '' }, 'Klasse als CSV (Excel)'),
        h('span', { class: 'klein' }, ' Noten, Punkte und Mitarbeit-Zusammenfassung der gewählten Klasse')),
      h('p', {}, h('a', { class: 'knopf', href: '/api/sicherung', download: '' }, 'Vollständige Sicherung (JSON)'),
        h('span', { class: 'klein' }, ' alle Klassen, Schüler, Noten, Punkte und Einstellungen')),
      h('p', { class: 'klein' }, 'Auskunft nach Art. 15 DSGVO für einzelne Schüler: ', h('a', { href: '#schueler' }, 'Schüler'), ' → „Übersicht“ → Auskunft.')),

    h('h3', {}, 'Sicherung einspielen'),
    h('div', { class: 'karte gefahr-karte' },
      h('p', {}, h('strong', {}, 'Ersetzt ALLE aktuellen Daten'), ' (alle Klassen) durch den Inhalt der Sicherungsdatei. Das lässt sich nicht rückgängig machen. Legen Sie vorher eine Sicherung an.'),
      h('p', {}, datei, ' ', h('button', {
        type: 'button', class: 'gefahr',
        onClick: async () => {
          const f = datei.files[0];
          if (!f) return meldung('Bitte eine Sicherungsdatei wählen.', true);
          if (!confirm('Alle aktuellen Daten werden durch die Sicherung ersetzt. Fortfahren?')) return;
          try {
            await api.stelleWiederHer(JSON.parse(await f.text()));
            meldung('Sicherung eingespielt.');
            await ctx.neuLaden();
          } catch (err) { meldung(err instanceof SyntaxError ? 'Die Datei ist keine gültige Sicherung.' : err.message, true); }
        },
      }, 'Sicherung einspielen'))),
  );
}
