import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const HOST = '127.0.0.1'; // Datenschutz Punkt 1: ausschließlich Loopback
export const STANDARD_PORT = 3210;
export const resolvePort = (env = process.env) => Number(env.NOTEN_PORT) || STANDARD_PORT;

/** Datenordner: NOTEN_DATA_DIR (außerhalb des Repos), sonst ./dev-data (nur erfundene Daten). */
export function resolveDataDir(env = process.env) {
  if (env.NOTEN_DATA_DIR) return env.NOTEN_DATA_DIR;
  return fileURLToPath(new URL('../dev-data', import.meta.url));
}

export const dbPfad = (dir = resolveDataDir()) => join(dir, 'noten.db');
