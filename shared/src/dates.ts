export const EDITION_TIME_ZONE = 'America/Los_Angeles';

/** yyyy-mm-dd for the given instant in Pacific time. */
export function editionDate(at: Date = new Date(), timeZone = EDITION_TIME_ZONE): string {
  // en-CA formats as yyyy-mm-dd.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}
