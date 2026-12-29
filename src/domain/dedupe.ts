import { normalizeEmployer } from './employer.ts';
import { words } from './text.ts';
import type { Listing, Opportunity } from './types.ts';

// Solo parametri che di certo servono a tracciare: «ref» o «src» a volte dicono quale annuncio è.
const TRACKING = /^(utm_.*|gclid|fbclid|msclkid|mc_[ce]id|trk|trackingid|gh_src|lever-source.*|lever-origin|ashby_src)$/i;

export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hostname = u.hostname.toLowerCase();
    if (!u.hash.startsWith('#/') && !u.hash.startsWith('#!')) u.hash = '';
    for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
    u.searchParams.sort();
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch { return raw.trim(); }
}

/** Stessa opportunità solo con ID del provider o URL canonico: il titolo da solo non basta. */
export function findSame(listing: Listing, existing: Opportunity[]): Opportunity | undefined {
  const url = canonicalUrl(listing.url);
  return existing.find((o) => listing.sourceJobId && o.listing.provider === listing.provider && o.listing.sourceJobId === listing.sourceJobId)
    ?? existing.find((o) => listing.url && canonicalUrl(o.listing.url) === url);
}

const GENDER = /[([]?\s*(?<![\p{L}\p{N}])(?:[mfdxw]\s*[/|]\s*){1,3}[mfdxwn](?![\p{L}\p{N}])\s*[)\]]?/giu;

/** La città principale di una sede, per confrontare «Milano, Lombardia» con «Milano». */
const city = (location: string | null): string => words(location?.split(/[,/(|]/)[0] ?? '').trim();
const sameCity = (a: string, b: string): boolean => !a || !b || a.startsWith(b) || b.startsWith(a);

/** Il titolo senza genere, punteggiatura e sede ripetuta in coda. */
function bareTitle(listing: Listing): string {
  const title = words(listing.title.replace(GENDER, ' ')).trim();
  const where = city(listing.location);
  return where && title.endsWith(` ${where}`) ? title.slice(0, -where.length - 1) : title;
}

/**
 * Quanto del testo più corto sta in quello più lungo: un aggregatore ne riporta solo l'inizio,
 * una bacheca può aggiungerci un piè di pagina. Sotto le 8 parole non si può dire.
 */
function overlap(a: string, b: string): number {
  const set = (s: string) => new Set(words(s).split(' ').filter((w) => w.length > 3));
  const x = set(a), y = set(b);
  const small = Math.min(x.size, y.size);
  if (!small) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return small >= 8 ? common / small : common / (x.size + y.size - common);
}

export function findPossibleDuplicate(listing: Listing, existing: Opportunity[]): Opportunity | undefined {
  if (!listing.employer) return undefined;
  const employer = normalizeEmployer(listing.employer);
  const title = bareTitle(listing);
  return existing.find((o) => o.listing.employer && normalizeEmployer(o.listing.employer) === employer
    && bareTitle(o.listing) === title && sameCity(city(o.listing.location), city(listing.location))
    && overlap(o.listing.description, listing.description) > 0.8);
}

export function diffOpportunity(before: Opportunity, after: Opportunity, at: string): Opportunity['changes'] {
  const view = (o: Opportunity): Record<string, string> => {
    const s = o.extraction.salary.value;
    return {
      Ruolo: o.listing.title,
      Sede: o.listing.location ?? 'non indicata',
      RAL: s ? `${s.min ?? '?'}–${s.max ?? '?'} ${s.currency}` : 'non dichiarata',
      'Giorni in ufficio': String(o.extraction.officeDays.value ?? 'non indicati'),
      'Giorni da casa': String(o.extraction.remoteDays.value ?? 'non indicati'),
      Contratto: o.extraction.contract.value ?? 'non indicato',
      Descrizione: words(o.listing.description).trim(),
    };
  };
  const a = view(before), b = view(after);
  return Object.keys(a).filter((k) => a[k] !== b[k]).map((field) => ({
    at, field,
    before: field === 'Descrizione' ? 'versione precedente' : a[field]!,
    after: field === 'Descrizione' ? 'testo modificato' : b[field]!,
  }));
}
