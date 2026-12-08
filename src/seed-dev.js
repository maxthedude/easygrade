// Legt die erfundene Testklasse in ./dev-data an:  npm run seed
import { resolveDataDir, dbPfad } from './config.js';
import { openDb } from './db.js';
import { EingabeFehler } from './fehler.js';
import { legeTestdatenAn, testdatenErlaubt, TESTKLASSE } from './testdaten.js';

if (!testdatenErlaubt()) {
  console.error('Abbruch: NOTEN_DATA_DIR ist gesetzt. Testdaten gehören nur nach ./dev-data (Variable entfernen).');
  process.exit(1);
}
const db = openDb(dbPfad(resolveDataDir()));
try {
  legeTestdatenAn(db);
  console.log(`Testklasse ${TESTKLASSE} mit erfundenen Daten angelegt (dev-data). Start: npm start`);
} catch (e) {
  console.error(e instanceof EingabeFehler ? e.message : 'Anlegen der Testdaten fehlgeschlagen.');
  process.exitCode = 1;
} finally {
  db.close();
}
