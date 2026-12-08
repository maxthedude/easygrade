/** Fehler mit Meldung, die dem Benutzer gezeigt werden darf. Enthält nie Namen oder Noten. */
export class EingabeFehler extends Error {
  constructor(message) {
    super(message);
    this.name = 'EingabeFehler';
  }
}
