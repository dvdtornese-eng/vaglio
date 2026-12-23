export const fold = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();

export const words = (s: string): string => ` ${fold(s).replace(/[^\p{L}\p{N}+#&]+/gu, ' ').trim()} `;

/** Corrispondenza a parole intere: "pr" non combacia con "product". */
export function containsTerm(haystack: string, term: string): boolean {
  const t = words(term);
  return t.trim() !== '' && words(haystack).includes(t);
}

export const matching = (haystack: string, terms: string[]): string[] => terms.filter((t) => containsTerm(haystack, t));

export function excerptAround(text: string, index: number, length: number, pad = 60): string {
  const start = Math.max(0, index - pad);
  const end = Math.min(text.length, index + length + pad);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', egrave: 'è', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', eacute: 'é' };
export const decodeEntities = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });

/** HTML non fidato ridotto a solo testo. Il risultato non viene mai interpretato come HTML. */
export const htmlToText = (html: string): string =>
  decodeEntities(
    html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '• ')
      .replace(/<[^>]*>/g, ' '),
  ).replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();
