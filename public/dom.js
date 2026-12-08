// Minimaler DOM-Helfer. Inhalte werden ausschließlich als Text gesetzt (kein innerHTML),
// damit Namen und Kommentare nie als HTML interpretiert werden.
export function h(tag, attrs = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder.flat(Infinity)) { // auch verschachtelte Listen, sonst erschiene „[object …]“
    if (kind === null || kind === undefined || kind === false) continue;
    el.append(kind instanceof Node ? kind : document.createTextNode(String(kind)));
  }
  return el;
}

export const leeren = (el) => { el.replaceChildren(); return el; };

let meldungTimer;
export function meldung(text, istFehler = false) {
  const el = document.getElementById('meldung');
  el.textContent = text;
  el.className = istFehler ? 'fehler' : '';
  clearTimeout(meldungTimer);
  if (text) meldungTimer = setTimeout(() => { el.textContent = ''; }, 6000);
}

export const deDatum = (iso) => iso.split('-').reverse().join('.');
export function heute() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const vollerName = (s) => `${s.nachname} ${s.vorname}`;

export const initialen = (s) => `${s.vorname[0] ?? ''}${s.nachname[0] ?? ''}`.toUpperCase();

/** Leerer Zustand, wenn noch keine Klasse existiert. */
export function keineKlasse(container, ctx) {
  container.append(
    h('div', { class: 'karte leer' },
      h('h2', {}, 'Willkommen bei EasyGrade'),
      h('p', {}, 'Legen Sie Ihre erste Klasse an, um Schüler zu importieren und Noten oder Mitarbeit zu erfassen.'),
      h('button', { type: 'button', class: 'primaer', onClick: () => ctx.neueKlasse() }, '+ Erste Klasse anlegen')));
}

/** Zahl mit Komma anzeigen (2,5), Punktezahlen sind Halbpunkte. */
export const zahl = (x) => (x === null || x === undefined ? '' : String(x).replace('.', ','));

/** Leerer Zustand, wenn die Klasse noch keine Schüler hat: führt direkt zum Import. */
export function keineSchueler(container) {
  container.append(
    h('div', { class: 'karte leer' },
      h('h2', {}, 'Diese Klasse hat noch keine Schüler'),
      h('p', {}, 'Importieren Sie eine Liste aus WebUntis oder fügen Sie Namen aus Excel ein.'),
      h('a', { class: 'knopf primaer', href: '#schueler' }, 'Schüler importieren')));
}
