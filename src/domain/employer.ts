import { fold, words } from './text.ts';
import type { Settings } from './settings.ts';

// A parole intere da entrambi i lati: "Visa" non perde il suo "sa".
const LEGAL_FORM = /(?<![\p{L}\p{N}])(s\.?p\.?a\.?|s\.?r\.?l\.?s?\.?|s\.?a\.?s\.?|s\.?n\.?c\.?|ltd|limited|llc|inc|corp|corporation|gmbh|ag|plc|sa|nv|bv)(?![\p{L}\p{N}])/gu;
const GENERIC = /(?<![\p{L}\p{N}])(group|gruppo|holding|italia|italy)(?![\p{L}\p{N}])/gu;

const withoutLegalForm = (name: string): string =>
  words(fold(name).replace(LEGAL_FORM, ' ').replace(/[.]/g, '')).trim();

export const normalizeEmployer = (name: string): string =>
  words(fold(name).replace(LEGAL_FORM, ' ').replace(GENERIC, ' ').replace(/[.]/g, '')).trim();

export type BlacklistResult =
  | { state: 'clear' }
  | { state: 'blocked'; entry: string }
  | { state: 'review'; entry: string }
  | { state: 'unidentified' };

/**
 * Blocca solo per identità del datore (nome o alias), mai per parole nel testo dell'annuncio.
 * Un nome che contiene una voce (es. una possibile controllata) richiede revisione.
 */
export function checkBlacklist(employer: string | null, blacklist: Settings['blacklist']): BlacklistResult {
  if (!employer || !normalizeEmployer(employer)) return blacklist.length ? { state: 'unidentified' } : { state: 'clear' };
  const full = withoutLegalForm(employer);
  const name = normalizeEmployer(employer);
  let review: string | null = null;
  for (const entry of blacklist) {
    for (const alias of [entry.name, ...entry.aliases]) {
      const aFull = withoutLegalForm(alias);
      if (!aFull) continue;
      const a = normalizeEmployer(alias);
      // La forma giuridica non conta. Voci con "Italia" o "group" ("Acme Italia") bloccano quel nome, non ogni "Acme".
      const specific = a !== aFull;
      if (aFull === full || (!specific && a === name)) return { state: 'blocked', entry: entry.name };
      if (a && ` ${name} `.includes(` ${a} `)) review = entry.name;
    }
  }
  return review ? { state: 'review', entry: review } : { state: 'clear' };
}
