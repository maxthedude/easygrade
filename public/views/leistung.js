import { h, leeren, meldung, deDatum, vollerName, zahl } from '../dom.js';
import { api } from '../api.js';
import { rueckgabeKarte } from './rueckgabe.js';
import { negativHinweis } from '../negativ.js';

const NOTENNAMEN = { 1: 'Sehr gut', 2: 'Gut', 3: 'Befriedigend', 4: 'Genügend', 5: 'Nicht genügend' };

/** Detailansicht einer Leistungsfeststellung: Aufgaben, Notenschlüssel (in Punkten), Punkteerfassung, Auswertung. */
export async function renderLeistung(container, ctx, lfId) {
  const neu = async () => {
    const y = window.scrollY;
    await renderLeistung(container, ctx, lfId);
    window.scrollTo(0, y); // Position beibehalten, kein Sprung nach oben
  };
  const tun = (fn) => async () => { try { await fn(); await neu(); } catch (err) { if (err.message !== 'Abgebrochen.') meldung(err.message, true); } };

  const [u, w, vorlagen, uebersicht] = await Promise.all([
    api.punkteUebersicht(lfId), api.auswertung(lfId), api.vorlagen(), api.noten(ctx.klasseId),
  ]);
  leeren(container); // erst jetzt, damit die Seite beim Neuladen nicht zusammenfällt
  const { leistung, aufgaben, schluessel, schueler } = u;
  const max = schluessel.maxPunkte;

  // --- Aufgaben ---
  const bez = h('input', { type: 'text', size: 10, placeholder: 'z. B. 1a', 'aria-label': 'Bezeichnung der Aufgabe' });
  const maxEin = h('input', { type: 'text', inputMode: 'decimal', size: 5, placeholder: 'Max.', 'aria-label': 'Maximalpunkte' });
  const andere = uebersicht.leistungen.filter((l) => l.id !== lfId && l.aufgabenAnzahl > 0);
  const vonWahl = h('select', { 'aria-label': 'Aufgaben übernehmen von' }, andere.map((l) => h('option', { value: String(l.id) }, `${l.bezeichnung} (${deDatum(l.datum)})`)));

  const aufgabenZeilen = aufgaben.map((a, i) => {
    const name = h('input', { type: 'text', size: 10, value: a.bezeichnung, 'aria-label': 'Bezeichnung' });
    const m = h('input', { type: 'text', inputMode: 'decimal', size: 5, value: zahl(a.maxPunkte), 'aria-label': 'Maximalpunkte' });
    const speichern = tun(() => api.aendereAufgabe(a.id, { bezeichnung: name.value, maxPunkte: Number(m.value.replace(',', '.')) }));
    name.addEventListener('change', speichern);
    m.addEventListener('change', speichern);
    const verschiebe = (d) => tun(() => {
      const ids = aufgaben.map((x) => x.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      return api.ordneAufgaben(lfId, ids);
    });
    return h('tr', {},
      h('td', {}, name), h('td', {}, m),
      h('td', {},
        h('button', { type: 'button', disabled: i === 0, 'aria-label': 'Nach oben', onClick: verschiebe(-1) }, '↑'), ' ',
        h('button', { type: 'button', disabled: i === aufgaben.length - 1, 'aria-label': 'Nach unten', onClick: verschiebe(1) }, '↓'), ' ',
        h('button', {
          type: 'button', class: 'gefahr',
          onClick: tun(async () => {
            if (!confirm('Aufgabe mit allen erfassten Punkten endgültig löschen?')) throw new Error('Abgebrochen.');
            await api.loescheAufgabe(a.id);
          }),
        }, 'Löschen')));
  });

  // --- Notenschlüssel ---
  const g = schluessel.grenzen;
  const grenzenEin = [0, 1, 2, 3].map((i) => h('input', { type: 'text', inputMode: 'decimal', size: 5, value: g ? zahl(g[i]) : '', 'aria-label': `Mindestpunkte Note ${i + 1}` }));
  const vorlagenWahl = h('select', { 'aria-label': 'Vorlage' }, vorlagen.map((v) => h('option', { value: String(v.id) }, v.name + (v.istStandard ? ' (Standard)' : ''))));

  container.append(
    h('nav', { class: 'brotkrumen', 'aria-label': 'Brotkrumen' }, h('a', { href: '#noten' }, '← Noten'), ' › ', leistung.bezeichnung),
    h('div', { class: 'kopfzeile' },
      h('h2', {}, `${leistung.bezeichnung} `, h('span', { class: 'klein' }, `${leistung.art}, ${deDatum(leistung.datum)}`)),
      leistung.art !== 'Mündlich' && h('button', {
        type: 'button', class: 'link klein-link',
        onClick: () => container.querySelector('#rueckgabe-abschnitt')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      }, 'Rückgabe und Unterschrift ↓'),
      h('button', {
        type: 'button', class: 'gefahr',
        onClick: async () => {
          const mitDaten = aufgaben.length > 0 || schueler.some((s) => s.note != null || s.fehlt);
          const hinweis = mitDaten ? ' mit allen Aufgaben, Punkten und Noten' : '';
          if (!confirm(`Leistungsfeststellung „${leistung.bezeichnung}“${hinweis} endgültig löschen? Das kann nicht rückgängig gemacht werden.`)) return;
          try {
            await api.loescheLeistung(lfId);
            meldung('Leistungsfeststellung gelöscht.');
            ctx.geheZu('noten');
          } catch (err) { meldung(err.message, true); }
        },
      }, 'Leistungsfeststellung löschen')),

    h('h3', {}, 'Aufgaben'),
    h('div', { class: 'karte' },
      aufgaben.length === 0 ? h('p', { class: 'klein' }, 'Noch keine Aufgaben. Ohne Aufgaben tragen Sie die Note direkt in der Notenansicht ein.') : h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Aufgabe'), h('th', {}, 'Max. Punkte'), h('th', {}, ''))),
        h('tbody', {}, aufgabenZeilen)),
      h('p', { class: 'zeile-werkzeuge' }, 'Neue Aufgabe: ', bez, maxEin,
        h('button', {
          type: 'button', class: 'primaer',
          onClick: tun(async () => {
            await api.neueAufgabe(lfId, { bezeichnung: bez.value, maxPunkte: Number(maxEin.value.replace(',', '.')) });
          }),
        }, 'Hinzufügen'),
        andere.length > 0 && h('span', {}, ' oder Struktur übernehmen von ', vonWahl,
          h('button', { type: 'button', onClick: tun(() => api.uebernehmeAufgaben(lfId, Number(vonWahl.value))) }, 'Übernehmen'))),
      h('p', {}, h('strong', {}, `Maximalpunkte gesamt: ${zahl(max)}`))),
  );

  // Rückgabe und Unterschrift (nicht bei mündlichen Leistungsfeststellungen)
  const rueckgabe = leistung.art === 'Mündlich' ? null : [h('h3', { id: 'rueckgabe-abschnitt' }, 'Rückgabe und Unterschrift'), await rueckgabeKarte(lfId)];

  if (aufgaben.length === 0) {
    container.append(...[negativHinweis(w.negativ), ...(rueckgabe ?? [])].filter(Boolean)); // ohne Aufgaben gibt es keine Auswertungskarte
    return;
  }

  container.append(
    h('h3', {}, 'Notenschlüssel'),
    h('div', { class: 'karte' },
      !g
        ? h('p', { class: 'warnung' }, 'Für diese Maximalpunkte lässt sich der Standardschlüssel nicht darstellen. Bitte die Mindestpunkte von Hand eingeben.')
        : h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Note'), h('th', {}, 'Punkte'), h('th', {}, 'Untergrenze'))),
          h('tbody', {}, schluessel.bereiche.map((b) => h('tr', {},
            h('td', {}, h('span', { class: 'notenplakette', 'data-note': String(b.note) }, String(b.note)), ` ${NOTENNAMEN[b.note]}`),
            h('td', {}, `${zahl(b.von)} – ${zahl(b.bis)}`),
            h('td', {}, b.note === 5 ? '' : `${zahl(b.prozent)} %`))))),
      h('p', { class: 'klein' }, g
        ? (schluessel.automatisch ? 'Automatisch aus der Standardvorlage; ändert sich mit den Aufgaben mit.' : 'Von Hand oder per Vorlage festgelegt; ändert sich nicht mit den Aufgaben. „Genügend“ erfordert mehr als 50 % in der Standardvorlage.')
        : ''),
      h('div', { class: 'zeile-werkzeuge' }, 'Mindestpunkte Note 1 bis 4: ', grenzenEin,
        h('button', {
          type: 'button', class: 'primaer',
          onClick: tun(() => api.setzeSchluessel(lfId, grenzenEin.map((e) => Number(e.value.replace(',', '.'))))),
        }, 'Schlüssel speichern')),
      h('div', { class: 'zeile-werkzeuge' }, 'Aus Vorlage berechnen: ', vorlagenWahl,
        h('button', { type: 'button', onClick: tun(() => api.wendeVorlageAn(lfId, Number(vorlagenWahl.value))) }, 'Anwenden'),
        h('button', { type: 'button', onClick: tun(() => api.schluesselAutomatisch(lfId)) }, 'Wieder automatisch'))),
  );

  // --- Punkte erfassen ---
  // Beim Speichern bleiben die Eingabefelder unverändert (Fokus, Scrollposition); nur Summe, Note
  // und Auswertung werden nachgeführt. Enter springt zum nächsten Feld, schülerweise von links nach rechts.
  const gesamtZellen = new Map();
  const noteZellen = new Map();
  const eingaben = [];
  let kette = Promise.resolve();
  const einreihen = (fn) => { kette = kette.then(fn, fn); return kette; }; // Speichern strikt nacheinander

  const gesamtText = (s) => (s.gesamt === null ? '' : `${zahl(s.gesamt)} (${zahl(s.prozent)} %)`);
  const noteInhalt = (s) => [
    s.note === null ? null : h('span', { class: 'notenplakette', 'data-note': String(s.note), title: s.quelle === 'berechnet' ? 'aus Punkten berechnet' : 'manuell eingetragen' }, String(s.note)),
    s.quelle === 'manuell' && s.note !== null ? h('span', { class: 'klein' }, ' manuell') : null,
  ].filter(Boolean);
  const baueAuswertung = (a) => [
    negativHinweis(a.negativ),
    h('p', {}, 'Notenspiegel: ', [1, 2, 3, 4, 5].map((n) => h('span', { class: 'zaehler' }, h('span', { class: 'notenplakette', 'data-note': String(n) }, String(n)), ` ${a.notenspiegel[n]}  `)),
      a.durchschnittsnote !== null && h('span', { class: 'klein' }, ` Ø ${zahl(a.durchschnittsnote)}`),
      a.anzahlFehlt > 0 && h('span', { class: 'klein' }, `  ${a.anzahlFehlt} fehlend`)),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Aufgabe'), h('th', {}, 'Ø Punkte'), h('th', {}, 'Lösungsquote'), h('th', {}, 'erfasst'))),
      h('tbody', {}, a.aufgaben.map((x) => h('tr', {},
        h('td', {}, x.bezeichnung), h('td', {}, x.durchschnitt === null ? '–' : `${zahl(x.durchschnitt)} von ${zahl(x.maxPunkte)}`),
        h('td', {}, x.loesungsquote === null ? '–' : `${zahl(x.loesungsquote)} %`), h('td', {}, String(x.anzahl)))))),
  ];
  const auswertungKarte = h('div', { class: 'karte' }, baueAuswertung(w));

  const fokusNach = (zeile, spalte) => {
    for (let z = zeile, sp = spalte + 1; z < eingaben.length; z++, sp = 0) {
      for (; sp < eingaben[z].length; sp++) {
        if (!eingaben[z][sp].disabled) { eingaben[z][sp].focus(); return; }
      }
    }
  };

  const aktualisiere = async () => {
    const [neuU, neuW] = await Promise.all([api.punkteUebersicht(lfId), api.auswertung(lfId)]);
    neuU.schueler.forEach((s, zi) => {
      gesamtZellen.get(s.id).textContent = gesamtText(s);
      noteZellen.get(s.id).replaceChildren(...noteInhalt(s));
      aufgaben.forEach((a, ai) => {
        const e = eingaben[zi][ai];
        if (document.activeElement !== e) e.value = s.punkte[a.id] === undefined ? '' : zahl(s.punkte[a.id]);
      });
    });
    auswertungKarte.replaceChildren(...baueAuswertung(neuW).filter(Boolean));
  };

  const zeilen = schueler.map((s, zi) => {
    eingaben[zi] = aufgaben.map((a, ai) => {
      const ein = h('input', {
        type: 'text', inputMode: 'decimal', size: 4, class: 'punkte-eingabe', disabled: s.fehlt,
        value: s.punkte[a.id] === undefined ? '' : zahl(s.punkte[a.id]),
        'aria-label': `Punkte ${vollerName(s)}, Aufgabe ${a.bezeichnung}`,
      });
      ein.addEventListener('focus', () => ein.select());
      ein.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); fokusNach(zi, ai); }
      });
      ein.addEventListener('change', () => einreihen(async () => {
        try {
          await api.setzePunkte({ aufgabeId: a.id, schuelerId: s.id, punkte: ein.value.trim() === '' ? null : ein.value.trim() });
          ein.removeAttribute('aria-invalid');
          await aktualisiere();
        } catch (err) {
          meldung(err.message, true);
          ein.setAttribute('aria-invalid', 'true');
          ein.focus();
        }
      }));
      return ein;
    });
    const gesamt = h('td', {}, gesamtText(s));
    const note = h('td', {}, noteInhalt(s));
    gesamtZellen.set(s.id, gesamt);
    noteZellen.set(s.id, note);
    const fehlt = h('input', { type: 'checkbox', checked: s.fehlt, 'aria-label': `${vollerName(s)} fehlt` });
    fehlt.addEventListener('change', async () => {
      try {
        if (fehlt.checked && !confirm('Als fehlend markieren? Erfasste Punkte und die Note dieses Schülers werden entfernt.')) { fehlt.checked = false; return; }
        await api.setzeFehlt({ leistungsfeststellungId: lfId, schuelerId: s.id, fehlt: fehlt.checked });
        await neu();
      } catch (err) { meldung(err.message, true); }
    });
    return h('tr', {},
      h('td', {}, s.katalognummer ?? ''), h('td', {}, vollerName(s)), eingaben[zi].map((e) => h('td', {}, e)),
      gesamt, note, h('td', {}, fehlt));
  });

  container.append(
    h('h3', {}, 'Punkte erfassen'),
    h('p', { class: 'klein' }, 'Halbpunkte erlaubt (z. B. 7,5). Enter oder Tab springt zum nächsten Feld, schülerweise. Leer = nicht erfasst. Die Note erscheint, sobald alle Aufgaben ausgefüllt sind.'),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Nr.'), h('th', {}, 'Name'),
        aufgaben.map((a) => h('th', { class: 'th-roh' }, a.bezeichnung, h('br'), h('span', { class: 'klein' }, `max. ${zahl(a.maxPunkte)}`))),
        h('th', {}, `Gesamt (${zahl(max)})`), h('th', {}, 'Note'), h('th', {}, 'Fehlt'))),
      h('tbody', {}, zeilen)),

    h('h3', {}, 'Auswertung'),
    auswertungKarte,
  );
  if (rueckgabe) container.append(...rueckgabe);
}
