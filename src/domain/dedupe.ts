import { normalizeEmployer } from './employer.ts';
import { fold, words } from './text.ts';
import type { Listing, Opportunity } from './types.ts';

const TRACKING = /^(utm_.*|gclid|fbclid|msclkid|mc_[ce]id|trk|trackingid|refid|ref|source|src|gh_src|lever-source.*|lever-origin|ashby_src)$/i;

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

function similarity(a: string, b: string): number {
  const set = (s: string) => new Set(words(s).split(' ').filter((w) => w.length > 3));
  const x = set(a), y = set(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / (x.size + y.size - common);
}

export function findPossibleDuplicate(listing: Listing, existing: Opportunity[]): Opportunity | undefined {
  if (!listing.employer) return undefined;
  const employer = normalizeEmployer(listing.employer);
  return existing.find((o) => o.listing.employer && normalizeEmployer(o.listing.employer) === employer
    && fold(o.listing.title) === fold(listing.title) && similarity(o.listing.description, listing.description) > 0.6);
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
