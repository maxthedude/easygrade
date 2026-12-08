import { h, leeren, meldung } from '../dom.js';
import { api } from '../api.js';

const SPERRGRUND = {
  umgebung: 'Der Ordner ist durch die Variable NOTEN_DATA_DIR festgelegt. Zum Wählen hier die App ohne diese Variable mit „npm start“ starten.',
  entwicklung: 'Entwicklungsmodus („npm run dev“): Es werden die erfundenen Testdaten verwendet. Ihren Datenordner wählen und nutzen Sie mit „npm start“.',
};

/** Abschnitt „Datenordner“ in den Einstellungen. */
export async function datenordnerAbschnitt() {
  const info = await api.datenordner();
  const kopf = [
    h('h3', {}, 'Datenordner'),
    h('p', {}, 'Alle Daten liegen in: ', h('code', { class: 'pfad' }, info.pfad),
      info.quelle === 'standard' && h('span', { class: 'badge-warn' }, 'Testordner – nur für erfundene Daten')),
  ];
  if (!info.aenderbar) return [...kopf, h('p', { class: 'klein' }, SPERRGRUND[info.quelle] ?? 'Der Ordner kann hier nicht geändert werden.')];

  const eingabe = h('input', { type: 'text', class: 'pfad-eingabe', placeholder: 'Vollständiger Pfad zum neuen Ordner', 'aria-label': 'Neuer Datenordner' });
  const ergebnis = h('div', {});
  const tun = (fn) => async () => { try { await fn(); } catch (err) { meldung(err.message, true); } };

  const wechseln = async (pfad, modus) => {
    await api.wechsleDatenordner({ pfad, modus });
    location.reload(); // nichts aus der bisherigen Datenbank (Auswahl, Rückgängig) darf übrig bleiben
  };

  const pruefen = tun(async () => {
    leeren(ergebnis);
    const o = await api.pruefeDatenordner(eingabe.value);
    if (o.aktuell) return ergebnis.append(h('p', { class: 'klein' }, 'Dieser Ordner wird bereits verwendet.'));
    const knopf = (text, modus, klasse) => h('button', { type: 'button', class: klasse, onClick: tun(() => wechseln(o.pfad, modus)) }, text);
    ergebnis.append(h('div', { class: 'warnung' },
      h('p', {}, h('code', { class: 'pfad' }, o.pfad)),
      o.hatDaten
        ? [h('p', {}, 'In diesem Ordner liegen bereits EasyGrade-Daten (zum Beispiel vom anderen Gerät). Die Daten im bisherigen Ordner werden nicht übernommen und bleiben dort liegen.'),
          knopf('Diese Daten verwenden', 'verwenden', 'primaer')]
        : [h('p', {}, o.existiert ? 'Dieser Ordner enthält noch keine Daten.' : 'Dieser Ordner wird neu angelegt.', ' Die Daten im bisherigen Ordner bleiben dort liegen.'),
          // Vom Testordner aus ist „leer“ der übliche Weg: erfundene Daten sollen nicht mitwandern.
          ...(info.quelle === 'standard'
            ? [knopf('Dort leer beginnen', 'leer', 'primaer'), ' ', knopf('Testdaten dorthin kopieren', 'kopieren')]
            : [knopf('Aktuelle Daten dorthin kopieren', 'kopieren', 'primaer'), ' ', knopf('Dort leer beginnen', 'leer')])],
      ' ', h('button', { type: 'button', onClick: () => leeren(ergebnis) }, 'Abbrechen')));
  });
  eingabe.addEventListener('keydown', (e) => { if (e.key === 'Enter') pruefen(); });
  const uebernehme = (pfad) => { eingabe.value = pfad; return pruefen(); };

  return [
    ...kopf,
    h('div', { class: 'karte' },
      info.vorschlaege.length > 0 && h('p', { class: 'zeile-flach' }, 'Vorschlag:',
        info.vorschlaege.map((v) => h('button', { type: 'button', title: v.pfad, onClick: () => uebernehme(v.pfad) }, `${v.name} › EasyGrade-Daten`))),
      h('div', { class: 'zeile-flach' },
        info.dialog && h('button', { type: 'button', onClick: tun(async () => { const { pfad } = await api.waehleOrdner(); if (pfad) await uebernehme(pfad); }) }, 'Ordner wählen …'),
        eingabe,
        h('button', { type: 'button', onClick: pruefen }, 'Prüfen')),
      ergebnis,
      h('p', { class: 'klein' }, 'Nur Ablagen verwenden, die für Schülerdaten zugelassen sind (kein privates Cloud-Konto). Bei einem synchronisierten Ordner: EasyGrade immer nur auf einem Gerät geöffnet haben und vor dem Wechsel das Ende der Synchronisation abwarten.')),
  ];
}
