import express from 'express';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOST, resolvePort, dbPfad } from './config.js';
import { konfigPfad, loeseDatenordner, speichereKonfig, erstelleDatenordnerDienst } from './datenordner.js';
import { existsSync, statSync } from 'node:fs';
import { openDb } from './db.js';
import { EingabeFehler } from './fehler.js';
import { heuteIso, istIsoDatum } from './datum.js';
import * as repo from './repo.js';
import * as leistung from './leistung.js';
import * as exp from './export.js';
import * as aufb from './aufbewahrung.js';
import * as vorschlag from './notenvorschlag.js';
import * as jahr from './jahresuebersicht.js';
import * as pkt from './punkte.js';
import * as vorl from './vorlagen.js';
import * as fw from './fruehwarnung.js';
import { mitarbeitNachStunden } from './mitarbeit-uebersicht.js';

const CSP = "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const CSP_AUSKUNFT = "default-src 'none'; style-src 'unsafe-inline'"; // eigenständige, druckbare Seite
const ERLAUBTE_HOSTS = new Set(['127.0.0.1', 'localhost']);
const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

/** Kennzeichnet die Datei auf der Platte (Gerät + Inode); ändert sich, wenn sie ersetzt wird. null = Datei fehlt. */
function dateiKennung(db) {
  if (db.memory) return 'memory';
  try {
    const st = statSync(db.name);
    return `${st.dev}:${st.ino}`;
  } catch { return null; }
}

const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new EingabeFehler('Ungültige ID.');
  return n;
};

/** datenordner: Dienst aus datenordner.js; ohne ihn (Tests) gibt es keine Ordnerwahl. */
export function createApp(db, { datenordner = null } = {}) {
  const app = express();
  app.locals.db = () => db; // beim Ordnerwechsel wird db ersetzt
  app.disable('x-powered-by');

  // Sicherheits-Header für JEDE Antwort (auch Fehler und statische Dateien)
  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Schutz vor DNS-Rebinding und Cross-Site-Anfragen anderer Webseiten an den lokalen Server
  app.use((req, res, next) => {
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (!ERLAUBTE_HOSTS.has(host)) return res.status(403).json({ fehler: 'Nicht erlaubt.' });
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ fehler: 'Nicht erlaubt.' });
    const schreibend = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (schreibend && req.headers.origin !== undefined) {
      let ok = false;
      try { ok = new URL(req.headers.origin).host === req.headers.host; } catch { /* ungültig */ }
      if (!ok) return res.status(403).json({ fehler: 'Nicht erlaubt.' });
    }
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ fehler: 'Nur JSON erlaubt.' });
    }
    next();
  });

  // Synchronisationsdienste (OneDrive) ersetzen noten.db im Betrieb durch eine neue Datei. Die offene Verbindung zeigt dann
  // auf die alte Datei (SQLITE_READONLY_DBMOVED). Darum vor jeder Anfrage prüfen und bei Bedarf neu verbinden.
  let kennung = dateiKennung(db);
  const verbindungErneuern = () => {
    const neu = openDb(db.name);
    try { db.close(); } catch { /* war schon ungültig */ }
    db = neu;
    kennung = dateiKennung(db);
  };
  const SYNC_MELDUNG = 'Die Datenbankdatei ist gerade nicht verfügbar (Synchronisation läuft?). Bitte kurz warten und es erneut versuchen.';
  app.use('/api', (req, res, next) => {
    const jetzt = dateiKennung(db);
    if (jetzt === kennung) return next();
    try {
      if (jetzt === null) throw new Error('fehlt'); // nie eine neue, leere Datenbank anlegen
      verbindungErneuern();
      next();
    } catch {
      res.status(503).json({ fehler: SYNC_MELDUNG });
    }
  });

  app.use('/api/sicherung/wiederherstellen', express.json({ limit: '100mb' }));
  app.use(express.json({ limit: '10mb' }));

  const api = express.Router();

  // Klassen
  api.get('/klassen', (req, res) => {
    const a = req.query.archiviert;
    res.json(repo.listeKlassen(db, a === undefined ? {} : { archiviert: a === 'true' }));
  });
  api.post('/klassen', (req, res) => res.status(201).json({ id: repo.legeKlasseAn(db, req.body?.name) }));
  api.patch('/klassen/:id', (req, res) => {
    const k = id(req.params.id);
    const { name, archiviertAm } = req.body ?? {};
    if (name !== undefined) repo.benenneKlasseUm(db, k, name);
    if (archiviertAm === null) repo.reaktiviereKlasse(db, k);
    else if (archiviertAm !== undefined) {
      if (!istIsoDatum(archiviertAm)) throw new EingabeFehler('Ungültiges Datum (erwartet JJJJ-MM-TT).');
      repo.archiviereKlasse(db, k, archiviertAm);
    }
    res.json({ ok: true });
  });
  api.delete('/klassen/:id', (req, res) => {
    repo.loescheKlasse(db, id(req.params.id));
    res.status(204).end();
  });

  // Schüler und CSV-Import
  api.post('/klassen/:id/uebernehmen', (req, res) => {
    const { name, schuelerIds, archiviereAlte } = req.body ?? {};
    res.status(201).json(repo.uebernehmeKlasse(db, id(req.params.id), { name, schuelerIds, archiviereAlte: archiviereAlte !== false }));
  });
  api.get('/klassen/:id/schueler', (req, res) => res.json(repo.listeSchueler(db, id(req.params.id))));
  api.post('/klassen/:id/import/vorschau', (req, res) => res.json(repo.vorschauImport(db, id(req.params.id), req.body?.csv, { kopfzeileOptional: req.body?.kopfzeileOptional === true })));
  api.post('/klassen/:id/import', (req, res) => {
    const k = id(req.params.id);
    res.json(repo.fuehreImportDurch(db, k, repo.vorschauImport(db, k, req.body?.csv, { kopfzeileOptional: req.body?.kopfzeileOptional === true })));
  });
  api.delete('/schueler/:id', (req, res) => {
    repo.loescheSchueler(db, id(req.params.id));
    res.status(204).end();
  });

  // Mitarbeit
  api.post('/mitarbeit', (req, res) => {
    const { schuelerId, wert, datum, notiz } = req.body ?? {};
    res.status(201).json({ id: leistung.fuegeMitarbeitHinzu(db, { schuelerId, wert, datum: datum ?? heuteIso(), notiz }) });
  });
  api.post('/mitarbeit/rueckgaengig', (req, res) => res.json(leistung.macheLetzteMitarbeitRueckgaengig(db)));
  api.get('/schueler/:id/mitarbeit', (req, res) => res.json(leistung.listeMitarbeit(db, id(req.params.id))));
  api.get('/klassen/:id/mitarbeit', (req, res) => {
    // Zusammenfassung je Schüler der Klasse (für die Ansicht „Heute“)
    res.json(repo.listeSchueler(db, id(req.params.id)).map((s) => ({ schuelerId: s.id, summe: leistung.mitarbeitSumme(db, s.id) })));
  });
  api.put('/abwesenheit', (req, res) => {
    const { schuelerId, datum, abwesend } = req.body ?? {};
    leistung.setzeAbwesend(db, { schuelerId, datum, abwesend });
    res.json({ ok: true });
  });
  api.get('/klassen/:id/abwesenheit', (req, res) => res.json(leistung.abwesendAm(db, id(req.params.id), String(req.query.datum ?? heuteIso()))));
  api.get('/schueler/:id/abwesenheit', (req, res) => res.json(leistung.listeAbwesenheiten(db, id(req.params.id))));
  api.get('/klassen/:id/mitarbeit/stunden', (req, res) =>
    res.json(mitarbeitNachStunden(db, id(req.params.id), { zeitraum: req.query.zeitraum === undefined ? undefined : String(req.query.zeitraum) })),
  );

  // Leistungsfeststellungen und Noten
  api.post('/klassen/:id/leistungen', (req, res) => {
    const { art, datum, bezeichnung } = req.body ?? {};
    res.status(201).json({ id: leistung.legeLeistungsfeststellungAn(db, { klasseId: id(req.params.id), art, datum, bezeichnung }) });
  });
  api.get('/klassen/:id/noten', (req, res) => res.json(leistung.notenUebersicht(db, id(req.params.id))));
  api.put('/noten', (req, res) => {
    const { leistungsfeststellungId, schuelerId, note, kommentar } = req.body ?? {};
    leistung.setzeNote(db, { leistungsfeststellungId, schuelerId, note, kommentar });
    res.json({ ok: true });
  });

  // Aufgaben, Punkte, Notenschlüssel
  api.delete('/leistungen/:id', (req, res) => {
    leistung.loescheLeistungsfeststellung(db, id(req.params.id));
    res.status(204).end();
  });
  api.get('/leistungen/:id/punkte', (req, res) => res.json(pkt.punkteUebersicht(db, id(req.params.id))));
  api.get('/leistungen/:id/auswertung', (req, res) => res.json(pkt.auswertung(db, id(req.params.id))));
  api.post('/leistungen/:id/aufgaben', (req, res) => {
    const { bezeichnung, maxPunkte } = req.body ?? {};
    res.status(201).json({ id: pkt.legeAufgabeAn(db, id(req.params.id), { bezeichnung, maxPunkte }) });
  });
  api.post('/leistungen/:id/aufgaben/uebernehmen', (req, res) =>
    res.json({ anzahl: pkt.uebernehmeAufgaben(db, id(req.params.id), id(req.body?.vonLeistungId)) }),
  );
  api.put('/leistungen/:id/aufgaben/reihenfolge', (req, res) => {
    pkt.ordneAufgaben(db, id(req.params.id), req.body?.ids);
    res.json({ ok: true });
  });
  api.patch('/aufgaben/:id', (req, res) => {
    const { bezeichnung, maxPunkte } = req.body ?? {};
    pkt.aendereAufgabe(db, id(req.params.id), { bezeichnung, maxPunkte });
    res.json({ ok: true });
  });
  api.delete('/aufgaben/:id', (req, res) => {
    pkt.loescheAufgabe(db, id(req.params.id));
    res.status(204).end();
  });
  api.put('/punkte', (req, res) => {
    const { aufgabeId, schuelerId, punkte } = req.body ?? {};
    pkt.setzePunkte(db, { aufgabeId, schuelerId, punkte: punkte === undefined ? undefined : punkte });
    res.json({ ok: true });
  });
  api.put('/fehlt', (req, res) => {
    const { leistungsfeststellungId, schuelerId, fehlt } = req.body ?? {};
    pkt.setzeFehlt(db, { leistungsfeststellungId, schuelerId, fehlt: fehlt === true });
    res.json({ ok: true });
  });
  api.put('/leistungen/:id/schluessel', (req, res) => {
    pkt.setzeSchluessel(db, id(req.params.id), req.body?.grenzen);
    res.json({ ok: true });
  });
  api.post('/leistungen/:id/schluessel/automatisch', (req, res) => {
    pkt.setzeSchluesselAutomatisch(db, id(req.params.id));
    res.json({ ok: true });
  });
  api.post('/leistungen/:id/schluessel/vorlage', (req, res) => {
    pkt.wendeVorlageAn(db, id(req.params.id), id(req.body?.vorlageId));
    res.json({ ok: true });
  });

  // Austeilen und unterschriebene Rückgabe
  api.get('/leistungen/:id/unterschriften', (req, res) => res.json(fw.unterschriftenUebersicht(db, id(req.params.id))));
  api.put('/leistungen/:id/ausgeteilt', (req, res) => {
    fw.setzeAusgeteilt(db, id(req.params.id), req.body?.datum ?? null);
    res.json({ ok: true });
  });
  api.put('/unterschrift', (req, res) => {
    const { leistungsfeststellungId, schuelerId, zurueckAm } = req.body ?? {};
    fw.setzeUnterschrift(db, { leistungsfeststellungId, schuelerId, zurueckAm: zurueckAm ?? null });
    res.json({ ok: true });
  });

  // Frühwarnungen
  api.get('/klassen/:id/fruehwarnungen', (req, res) => res.json(fw.listeFruehwarnungen(db, id(req.params.id))));
  api.post('/klassen/:id/fruehwarnungen', (req, res) => {
    const { schuelerIds, ausgeteiltAm, notiz } = req.body ?? {};
    res.status(201).json({ anzahl: fw.legeFruehwarnungenAn(db, { klasseId: id(req.params.id), schuelerIds, ausgeteiltAm: ausgeteiltAm ?? heuteIso(), notiz }) });
  });
  api.post('/fruehwarnungen', (req, res) => {
    const { schuelerId, ausgeteiltAm, zurueckAm, notiz } = req.body ?? {};
    res.status(201).json({ id: fw.legeFruehwarnungAn(db, { schuelerId, ausgeteiltAm: ausgeteiltAm ?? heuteIso(), zurueckAm, notiz }) });
  });
  api.patch('/fruehwarnungen/:id', (req, res) => {
    const { ausgeteiltAm, zurueckAm, notiz } = req.body ?? {};
    fw.aendereFruehwarnung(db, id(req.params.id), { ausgeteiltAm, zurueckAm, notiz });
    res.json({ ok: true });
  });
  api.delete('/fruehwarnungen/:id', (req, res) => {
    fw.loescheFruehwarnung(db, id(req.params.id));
    res.status(204).end();
  });

  // Schlüsselvorlagen
  api.get('/vorlagen', (req, res) => res.json(vorl.listeVorlagen(db)));
  api.post('/vorlagen', (req, res) => res.status(201).json({ id: vorl.legeVorlageAn(db, { name: req.body?.name, grenzen: req.body?.grenzen }) }));
  api.put('/vorlagen/:id', (req, res) => {
    vorl.aendereVorlage(db, id(req.params.id), { name: req.body?.name, grenzen: req.body?.grenzen });
    res.json({ ok: true });
  });
  api.post('/vorlagen/:id/standard', (req, res) => {
    vorl.setzeStandardVorlage(db, id(req.params.id));
    res.json({ ok: true });
  });
  api.delete('/vorlagen/:id', (req, res) => {
    vorl.loescheVorlage(db, id(req.params.id));
    res.status(204).end();
  });

  api.get('/klassen/:id/notenvorschlag', (req, res) =>
    res.json(vorschlag.berechneNotenvorschlag(db, id(req.params.id), req.query.stichtag === undefined ? undefined : String(req.query.stichtag))),
  );

  api.get('/klassen/:id/jahresuebersicht', (req, res) =>
    res.json(jahr.berechneJahresuebersicht(db, id(req.params.id), { halbjahrBis: req.query.halbjahrBis === undefined ? undefined : String(req.query.halbjahrBis) })),
  );

  // Export, Sicherung, Auskunft
  api.get('/klassen/:id/export.csv', (req, res) => {
    const k = id(req.params.id);
    const name = repo.listeKlassen(db).find((x) => x.id === k)?.name;
    if (!name) throw new EingabeFehler('Klasse nicht gefunden.');
    res.type('text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="noten-${name.replace(/[^\w.-]+/g, '_')}.csv"`);
    res.send(exp.exportKlasseCsv(db, k));
  });
  api.get('/sicherung', (req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="easygrade-sicherung-${heuteIso()}.json"`);
    res.json(exp.erstelleSicherung(db));
  });
  api.post('/sicherung/wiederherstellen', (req, res) => {
    exp.stelleWiederHer(db, req.body);
    res.json({ ok: true });
  });
  api.get('/schueler/:id/auskunft.json', (req, res) => {
    const a = exp.auskunftSchueler(db, id(req.params.id));
    res.setHeader('Content-Disposition', `attachment; filename="auskunft-${id(req.params.id)}.json"`);
    res.json(a);
  });
  api.get('/schueler/:id/auskunft.html', (req, res) => {
    const html = exp.auskunftHtml(exp.auskunftSchueler(db, id(req.params.id)));
    res.setHeader('Content-Security-Policy', CSP_AUSKUNFT);
    res.type('text/html; charset=utf-8').send(html);
  });

  // Einstellungen, Archiv
  api.get('/einstellungen', (req, res) =>
    res.json({ aufbewahrungJahre: aufb.leseAufbewahrungJahre(db), letzteKlasse: aufb.leseLetzteKlasse(db), gewichtung: vorschlag.leseGewichtung(db), jahr: jahr.leseJahreseinstellung(db) }),
  );
  api.put('/einstellungen', (req, res) => {
    const { aufbewahrungJahre, letzteKlasse, gewichtung, jahr: jahresWerte } = req.body ?? {};
    db.transaction(() => {
      if (aufbewahrungJahre !== undefined) aufb.setzeAufbewahrungJahre(db, aufbewahrungJahre);
      if (letzteKlasse !== undefined && letzteKlasse !== null) aufb.setzeLetzteKlasse(db, letzteKlasse);
      if (gewichtung !== undefined) vorschlag.setzeGewichtung(db, gewichtung);
      if (jahresWerte !== undefined) jahr.setzeJahreseinstellung(db, jahresWerte);
    })();
    res.json({ ok: true });
  });
  api.get('/loeschvorschlaege', (req, res) => res.json(aufb.klassenZumLoeschen(db, heuteIso())));

  // Datenordner
  if (datenordner) {
    api.get('/datenordner', (req, res) => res.json(datenordner.info()));
    api.post('/datenordner/dialog', async (req, res) => res.json(await datenordner.waehle()));
    api.post('/datenordner/pruefen', (req, res) => res.json(datenordner.pruefe(req.body?.pfad)));
    api.post('/datenordner', (req, res) => {
      db = datenordner.wechsle(db, req.body ?? {});
      kennung = dateiKennung(db);
      res.json({ ok: true });
    });
  }

  api.use((req, res) => res.status(404).json({ fehler: 'Nicht gefunden.' }));
  app.use('/api', api);
  app.get('/favicon.ico', (req, res) => res.status(204).end()); // kein Symbol, aber auch kein 404 in der Konsole
  app.use(express.static(PUBLIC_DIR));
  app.use((req, res) => res.status(404).type('text/plain').send('Nicht gefunden.')); // eigener 404, damit unsere CSP gilt

  // Fehlerbehandlung: nie Namen/Noten/Stacktraces ausgeben oder loggen (Datenschutz Punkt 5)
  app.use((err, req, res, _next) => {
    if (err instanceof EingabeFehler) return res.status(400).json({ fehler: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ fehler: 'Ungültiges JSON.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ fehler: 'Anfrage zu groß.' });
    // Datei während der Anfrage ersetzt oder gesperrt: nichts wurde geschrieben, also neu verbinden und um Wiederholung bitten
    if (/^SQLITE_(READONLY|IOERR|BUSY|CANTOPEN)/.test(err?.code ?? '')) {
      console.error('Datenbank nicht beschreibbar:', err.code);
      try { verbindungErneuern(); } catch { /* nächste Anfrage versucht es erneut */ }
      return res.status(503).json({ fehler: SYNC_MELDUNG });
    }
    console.error('Interner Fehler:', err?.code ?? err?.name ?? 'unbekannt');
    res.status(500).json({ fehler: 'Interner Fehler.' });
  });
  return app;
}

/** Startet den Server ausschließlich auf 127.0.0.1. port 0 = freier Port (Tests). */
export function startServer({ db, port = resolvePort(), datenordner = null }) {
  const app = createApp(db, { datenordner });
  return new Promise((resolve, reject) => {
    const server = app.listen(port, HOST, (err) => {
      if (err) return; // Express ruft den Callback auch bei Startfehlern auf; 'error' unten lehnt ab
      resolve({
        server,
        db: app.locals.db,
        port: server.address().port,
        close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }),
      });
    });
    server.once('error', reject);
  });
}

/** --no-browser nutzt der Entwicklungsmodus, sonst ginge bei jedem automatischen Neustart ein neuer Tab auf. */
export const sollBrowserOeffnen = (env = process.env, argv = process.argv) => !env.NOTEN_NO_BROWSER && !argv.includes('--no-browser');

function oeffneBrowser(url) {
  const [cmd, args] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let srv;
  try {
    const konfigDatei = konfigPfad();
    if (process.argv.includes('--ordner-zuruecksetzen')) speichereKonfig(konfigDatei, {});
    const { pfad, quelle } = loeseDatenordner({ konfigDatei });
    if (quelle === 'gewaehlt' && !existsSync(dbPfad(pfad))) {
      // Nie still eine leere Datenbank anlegen: OneDrive evtl. nicht angemeldet oder noch nicht synchronisiert.
      console.error(`Im gewählten Datenordner liegt keine noten.db:\n  ${pfad}\nIst OneDrive angemeldet und fertig synchronisiert?\nAuswahl zurücksetzen: npm start -- --ordner-zuruecksetzen`);
      process.exit(1);
    }
    if (quelle === 'standard' || quelle === 'entwicklung') {
      console.warn('Hinweis: Es wird ./dev-data verwendet (nur für erfundene Daten!).');
    }
    const db = openDb(dbPfad(pfad));
    srv = await startServer({ db, datenordner: erstelleDatenordnerDienst({ pfad, quelle, konfigDatei }) });
    console.log(`Datenordner: ${pfad}`);
    const url = `http://${HOST}:${srv.port}`;
    console.log(`EasyGrade läuft auf ${url}`);
    if (sollBrowserOeffnen()) oeffneBrowser(url);
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? `Der Port ist bereits belegt. Läuft EasyGrade schon (Browser-Tab oder anderes Terminal)? Beenden Sie es oder setzen Sie NOTEN_PORT auf einen anderen Port.`
      : e instanceof EingabeFehler ? e.message : 'Start fehlgeschlagen (Datenordner oder Datenbank nicht zugänglich).');
    process.exit(1);
  }
  const beenden = () => { srv.db().close(); process.exit(0); };
  process.on('SIGINT', beenden);
  process.on('SIGTERM', beenden);
}
