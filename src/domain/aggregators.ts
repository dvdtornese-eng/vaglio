// Adzuna e Jooble: ricerche con la chiave della persona. Restituiscono estratti, cioè piste da verificare.
// Adzuna chiede che ogni annuncio mostrato porti il suo nome con un collegamento al sito.
export const AGGREGATORS = {
  adzuna: { name: 'Adzuna', url: 'https://www.adzuna.it' },
  jooble: { name: 'Jooble', url: 'https://it.jooble.org' },
} as const;
export type Aggregator = keyof typeof AGGREGATORS;
export const isAggregator = (provider: string): provider is Aggregator => Object.hasOwn(AGGREGATORS, provider);
