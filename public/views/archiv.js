import { h, leeren, meldung, deDatum } from '../dom.js';
import { api } from '../api.js';
import { datenordnerAbschnitt } from './datenordner.js';

export async function renderArchiv(container, ctx) {
  leeren(container);
  const einst = await api.einstellungen();
  const archiv = await api.klassen(true);
  const vorschlaege = new Set((await api.loeschvorschlaege()).map((k) => k.id));
  const vorlagen = await api.vorlagen();
  const datenordner = await datenordnerAbschnitt();
  const jahre = h('input', { type: 'number', min: 1, step: 1, value: einst.aufbewahrungJahre, 'aria-label': 'Aufbewahrungsfrist in Jahren' });

  const vorlagenKarten = vorlagen.map((v) => {
    const name = h('input', { type: 'text', value: v.name, 'aria-label': 'Name der Vorlage' });
    const prozent = v.grenzen.map((g, i) => h('input', { type: 'text', inputMode: 'decimal', size: 5, value: String(g.prozent).replace('.', ','), 'aria-label': `Prozent Note ${i + 1}` }));
    const modi = v.grenzen.map((g, i) => h('select', { 'aria-label': `Modus Note ${i + 1}` },
      h('option', { value: 'ab', selected: g.modus === 'ab' }, 'ab'), h('option', { value: 'mehr_als', selected: g.modus === 'mehr_als' }, 'mehr als')));
    const tun = (fn) => async () => { try { await fn(); await renderArchiv(container, ctx); } catch (err) { if (err.message !== 'Abgebrochen.') meldung(err.message, true); } };
    return h('div', { class: 'karte' },
      h('div', { class: 'zeile-werkzeuge' }, name, v.istStandard ? h('strong', {}, 'Standard') : h('button', { type: 'button', onClick: tun(() => api.setzeStandardVorlage(v.id)) }, 'Als Standard')),
      h('div', { class: 'gewichte' }, [1, 2, 3, 4].map((n, i) => h('label', {}, `Note ${n}`, h('span', {}, modi[i], ' ', prozent[i], ' %')))),
      h('p', {},
        h('button', {
          type: 'button', class: 'primaer',
          onClick: tun(() => api.aendereVorlage(v.id, { name: name.value, grenzen: prozent.map((p, i) => ({ prozent: Number(p.value.replace(',', '.')), modus: modi[i].value })) })),
        }, 'Speichern'), ' ',
        h('button', { type: 'button', class: 'gefahr', onClick: tun(async () => { if (!confirm('Vorlage löschen? Bestehende Schlüssel bleiben unverändert.')) throw new Error('Abgebrochen.'); await api.loescheVorlage(v.id); }) }, 'Löschen')));
  });
  const neuName = h('input', { type: 'text', placeholder: 'Name der neuen Vorlage', 'aria-label': 'Name der neuen Vorlage' });

  container.append(
    ...datenordner.flat().filter(Boolean),
    h('h3', {}, 'Aufbewahrungsfrist'),
    h('p', {}, 'Archivierte Klassen werden nach ', jahre, ' Jahr(en) zum Löschen vorgeschlagen. ',
      h('button', {
        type: 'button',
        onClick: async () => {
          try {
            await api.speichereEinstellungen({ aufbewahrungJahre: Number(jahre.value) });
            meldung('Gespeichert.');
            await renderArchiv(container, ctx);
          } catch (err) { meldung(err.message, true); }
        },
      }, 'Speichern')),
    h('h3', {}, 'Archivierte Klassen'),
    h('p', { class: 'klein' }, 'Archivierte Klassen sind in der Klassenauswahl ausgeblendet. Mit „Klasse reaktivieren“ erscheinen sie wieder.'),
    archiv.length === 0 ? h('p', {}, 'Keine archivierten Klassen.') : h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Klasse'), h('th', {}, 'Archiviert am'), h('th', {}, ''))),
      h('tbody', {}, archiv.map((k) => h('tr', {},
        h('td', {}, k.name),
        h('td', {}, deDatum(k.archiviertAm), vorschlaege.has(k.id) && h('span', { class: 'badge-warn' }, 'Aufbewahrungsfrist abgelaufen – zum Löschen vorgeschlagen')),
        h('td', {},
          h('button', { type: 'button', onClick: async () => { await api.aendereKlasse(k.id, { archiviertAm: null }); await ctx.neuLaden(); } }, 'Klasse reaktivieren'), ' ',
          h('button', {
            type: 'button', class: 'gefahr',
            onClick: async () => {
              if (!confirm(`Klasse ${k.name} mit allen Schülern, Noten und Einträgen ENDGÜLTIG löschen?`)) return;
              try { await api.loescheKlasse(k.id); meldung('Klasse gelöscht.'); await ctx.neuLaden(); } catch (err) { meldung(err.message, true); }
            },
          }, 'Endgültig löschen')))))),
    h('h3', {}, 'Schlüsselvorlagen'),
    h('p', { class: 'klein' }, 'Vorlagen rechnen Prozentgrenzen in Mindestpunkte um. Beim Anwenden werden nur die Zahlen kopiert; spätere Änderungen an einer Vorlage ändern bestehende Schlüssel nicht. Die Standardvorlage gilt für neue Leistungsfeststellungen.'),
    ...vorlagenKarten,
    h('div', { class: 'zeile-werkzeuge' }, neuName,
      h('button', {
        type: 'button',
        onClick: async () => {
          try {
            await api.neueVorlage({ name: neuName.value, grenzen: vorlagen[0].grenzen });
            await renderArchiv(container, ctx);
          } catch (err) { meldung(err.message, true); }
        },
      }, 'Neue Vorlage (Kopie der ersten)')),
  );
}
