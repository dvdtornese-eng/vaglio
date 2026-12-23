import { describe, expect, it } from 'vitest';
import { canonicalUrl, findPossibleDuplicate, findSame } from '../../src/domain/dedupe.ts';
import { item, listing, one } from '../fixtures/factory.ts';

const existing = [one(item())];

describe('doppioni', () => {
  it.each<[string, Parameters<typeof listing>[0], boolean]>([
    ['stesso id della fonte, titolo e link cambiati', { title: 'Head of Supply Chain', url: 'https://jobs.example.com/nuovo' }, true],
    ['stesso link con tracciamento', { sourceJobId: null, url: 'https://JOBS.example.com/zorblat/1001/?utm_source=x&gh_src=y#form' }, true],
    ['stesso titolo, requisizione diversa', { sourceJobId: '1002', url: 'https://jobs.example.com/zorblat/1002' }, false],
    ['stesso id ma fonte diversa e link diverso', { provider: 'lever', url: 'https://other.example.org/1001' }, false],
  ])('%s', (_n, p, same) => {
    expect(findSame(listing(p), existing) !== undefined).toBe(same);
  });

  it('stesso ruolo con altra requisizione: segnalato come possibile doppione, non unito', () => {
    const l = listing({ sourceJobId: '1002', url: 'https://jobs.example.com/zorblat/1002' });
    expect(findSame(l, existing)).toBeUndefined();
    expect(findPossibleDuplicate(l, existing)?.id).toBe('1');
  });

  it('canonicalUrl conserva i parametri che identificano l\'annuncio', () => {
    expect(canonicalUrl('https://jobs.example.com/j?id=2&utm_medium=a')).not.toBe(canonicalUrl('https://jobs.example.com/j?id=3'));
  });
});
