// Datenordner in der Oberfläche wählen (z. B. Schul-OneDrive).
// Die Auswahl gilt je Gerät und steht in einer Einstellungsdatei außerhalb des Programms und der Datenbank.
// Fehlermeldungen enthalten keine Namen oder Noten (Datenschutz Punkt 5).
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, statSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { resolveDataDir, dbPfad } from './config.js';
import { openDb } from './db.js';
import { EingabeFehler } from './fehler.js';

const PROGRAMM_ORDNER = fileURLToPath(new URL('..', import.meta.url));
const UNTERORDNER = 'EasyGrade-Daten';

export function konfigPfad({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  if (env.NOTEN_KONFIG) return env.NOTEN_KONFIG;
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'EasyGrade', 'einstellungen.json');
  if (platform === 'win32') return join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'EasyGrade', 'einstellungen.json');
  return join(home, '.config', 'easygrade', 'einstellungen.json');
}

export function leseKonfig(datei) {
  let roh;
  try {
    roh = readFileSync(datei, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new EingabeFehler('Die Einstellungsdatei ist nicht lesbar.');
  }
  try {
    return JSON.parse(roh) ?? {};
  } catch {
    throw new EingabeFehler('Die Einstellungsdatei ist beschädigt.');
  }
}

export function speichereKonfig(datei, daten) {
  mkdirSync(dirname(datei), { recursive: true, mode: 0o700 });
  const neu = `${datei}.neu`;
  writeFileSync(neu, JSON.stringify(daten, null, 2), { mode: 0o600 });
  renameSync(neu, datei); // nie eine halb geschriebene Datei
}

/** Reihenfolge: NOTEN_DATA_DIR, Entwicklungsmodus (--dev-daten), Auswahl in der Oberfläche, ./dev-data. */
export function loeseDatenordner({ env = process.env, argv = process.argv, konfigDatei = konfigPfad({ env }) } = {}) {
  if (env.NOTEN_DATA_DIR) return { pfad: env.NOTEN_DATA_DIR, quelle: 'umgebung' };
  if (argv.includes('--dev-daten')) return { pfad: resolveDataDir({}), quelle: 'entwicklung' };
  const gewaehlt = leseKonfig(konfigDatei).datenordner;
  return gewaehlt ? { pfad: gewaehlt, quelle: 'gewaehlt' } : { pfad: resolveDataDir({}), quelle: 'standard' };
}

export function normalisierePfad(eingabe, home = homedir()) {
  let p = typeof eingabe === 'string' ? eingabe.trim().replace(/^(["'])(.*)\1$/, '$2') : '';
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = join(home, p.slice(1));
  if (!p || !isAbsolute(p)) throw new EingabeFehler('Bitte einen vollständigen Pfad zu einem Ordner angeben.');
  return resolve(p);
}

function istEasyGradeDatenbank(datei) {
  let db;
  try {
    db = new Database(datei, { readonly: true, fileMustExist: true });
    const n = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type = 'table' AND name IN ('klasse', 'schueler', 'einstellung')").get().c;
    return n === 3;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

const liegtIn = (ordner, ziel) => {
  const r = relative(ordner, ziel);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};

/** Prüft einen Zielordner, ohne etwas anzulegen oder zu verändern. */
export function pruefeOrdner(pfad) {
  const ziel = resolve(pfad);
  if (liegtIn(PROGRAMM_ORDNER, ziel) && ziel !== resolve(resolveDataDir({}))) {
    throw new EingabeFehler('Der Datenordner darf nicht im Programmordner liegen.');
  }
  try {
    const existiert = existsSync(ziel);
    if (existiert && !statSync(ziel).isDirectory()) throw new EingabeFehler('Der Pfad ist kein Ordner.');
    if (!existiert && !existsSync(dirname(ziel))) throw new EingabeFehler('Der übergeordnete Ordner existiert nicht. Bitte den Pfad prüfen.');
    const hatDaten = existiert && existsSync(dbPfad(ziel));
    if (hatDaten && !istEasyGradeDatenbank(dbPfad(ziel))) {
      throw new EingabeFehler('Die Datei noten.db in diesem Ordner ist keine gültige EasyGrade-Datenbank (oder noch nicht fertig synchronisiert).');
    }
    return { pfad: ziel, existiert, hatDaten };
  } catch (e) {
    if (e instanceof EingabeFehler) throw e;
    throw new EingabeFehler('Kein Zugriff auf diesen Ordner.');
  }
}

/**
 * Wechselt den Datenordner. modus: 'verwenden' (dort liegen Daten), 'kopieren' oder 'leer' (dort liegt nichts).
 * Vorhandene Daten werden nie überschrieben, der bisherige Ordner bleibt unverändert.
 * Liefert die neu geöffnete Datenbank und schließt die alte; bei einem Fehler bleibt alles beim Alten.
 */
export function wechsleDatenordner({ db, aktuell, pfad, modus, konfigDatei }) {
  const ziel = pruefeOrdner(pfad);
  if (ziel.pfad === resolve(aktuell)) throw new EingabeFehler('Dieser Ordner wird bereits verwendet.');
  if (!['verwenden', 'kopieren', 'leer'].includes(modus)) throw new EingabeFehler('Ungültige Auswahl (Modus).');
  if (ziel.hatDaten && modus !== 'verwenden') throw new EingabeFehler('In diesem Ordner liegen bereits Daten. Sie werden nicht überschrieben.');
  if (!ziel.hatDaten && modus === 'verwenden') throw new EingabeFehler('In diesem Ordner liegen keine Daten. Ist die Synchronisation fertig?');

  const datei = dbPfad(ziel.pfad);
  let neu;
  const aufraeumen = () => {
    neu?.close();
    if (ziel.hatDaten) return; // fremde Daten nie anfassen
    rmSync(datei, { force: true });
    if (!ziel.existiert) { try { rmdirSync(ziel.pfad); } catch { /* nicht leer oder nie angelegt */ } }
  };
  try {
    mkdirSync(ziel.pfad, { recursive: true, mode: 0o700 });
    if (modus === 'kopieren') db.prepare('VACUUM INTO ?').run(datei); // in sich stimmige Kopie; bricht ab, falls die Datei existiert
    neu = openDb(datei);
  } catch {
    aufraeumen();
    throw new EingabeFehler('Der Ordner konnte nicht verwendet werden (Zugriff oder Datenbank).');
  }
  try {
    speichereKonfig(konfigDatei, { datenordner: ziel.pfad });
  } catch {
    aufraeumen();
    throw new EingabeFehler('Die Auswahl konnte nicht gespeichert werden.');
  }
  db.close();
  return neu;
}

/** Eingebundene Schul-/Dienst-OneDrive-Ordner. Private Konten werden bewusst nicht vorgeschlagen. */
export function oneDriveVorschlaege({ platform = process.platform, home = homedir(), env = process.env } = {}) {
  let wurzeln = [];
  if (platform === 'darwin') {
    const wolke = join(home, 'Library', 'CloudStorage');
    try {
      wurzeln = readdirSync(wolke, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith('OneDrive-'))
        .filter((e) => !/Pers[oö]|Personal|CloudTemp|\(\d{2}\.\d{2}\.\d{2}/.test(e.name.normalize('NFC')))
        .map((e) => ({ name: e.name, wurzel: join(wolke, e.name) }));
    } catch { /* kein CloudStorage-Ordner */ }
  } else if (platform === 'win32' && env.OneDriveCommercial && existsSync(env.OneDriveCommercial)) {
    wurzeln = [{ name: 'OneDrive (Schule)', wurzel: env.OneDriveCommercial }];
  }
  return wurzeln.map((w) => ({ name: w.name, pfad: join(w.wurzel, UNTERORDNER) }));
}

const DIALOGE = {
  darwin: ['osascript', ['-e', 'activate', '-e', 'POSIX path of (choose folder with prompt "Datenordner für EasyGrade wählen")']],
  win32: ['powershell', ['-NoProfile', '-STA', '-Command',
    "Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Datenordner für EasyGrade'; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }"]],
};

/** Öffnet den Ordnerdialog des Betriebssystems (der Browser selbst verrät keine Pfade). null = abgebrochen. */
export function waehleOrdnerDialog({ platform = process.platform, exec = execFile } = {}) {
  const dialog = DIALOGE[platform];
  if (!dialog) return Promise.reject(new EingabeFehler('Hier gibt es keinen Ordnerdialog. Den Pfad bitte eintippen.'));
  return new Promise((fertig, fehler) => {
    exec(dialog[0], dialog[1], { encoding: 'utf8' }, (err, aus, meldungen) => {
      if (err) {
        if (/-128|canceled/i.test(String(meldungen))) return fertig(null); // Abbruch durch die Benutzerin / den Benutzer
        return fehler(new EingabeFehler('Der Ordnerdialog ließ sich nicht öffnen. Den Pfad bitte eintippen.'));
      }
      const pfad = String(aus).trim();
      fertig(pfad ? resolve(pfad) : null);
    });
  });
}

/** Bündelt alles, was die Schnittstelle braucht, und merkt sich den aktuellen Ordner. */
export function erstelleDatenordnerDienst({
  pfad, quelle, konfigDatei, home = homedir(), platform = process.platform, env = process.env,
  dialog = () => waehleOrdnerDialog({ platform }),
}) {
  let aktuell = resolve(pfad);
  let art = quelle;
  const aenderbar = () => art === 'standard' || art === 'gewaehlt';
  const darfAendern = () => {
    if (!aenderbar()) throw new EingabeFehler('Der Datenordner ist durch die Startart festgelegt und kann hier nicht geändert werden.');
  };
  return {
    info: () => ({
      pfad: aktuell, quelle: art, aenderbar: aenderbar(), dialog: Boolean(DIALOGE[platform]),
      vorschlaege: aenderbar() ? oneDriveVorschlaege({ platform, home, env }) : [],
    }),
    async waehle() { darfAendern(); return { pfad: await dialog() }; },
    pruefe(eingabe) {
      darfAendern();
      const o = pruefeOrdner(normalisierePfad(eingabe, home));
      return { ...o, aktuell: o.pfad === aktuell };
    },
    wechsle(db, { pfad: eingabe, modus } = {}) {
      darfAendern();
      const ziel = normalisierePfad(eingabe, home);
      const neu = wechsleDatenordner({ db, aktuell, pfad: ziel, modus, konfigDatei });
      aktuell = ziel;
      art = 'gewaehlt';
      return neu;
    },
  };
}
