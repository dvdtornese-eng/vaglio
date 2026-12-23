import { describe, expect, it } from 'vitest';
import { siteCommands } from '../../src/web/site.ts';

const app = (demo: boolean, server: object) => ({ backend: { demo }, server }) as never;

describe('comandi del sito ospite', () => {
  it('«Torna al sito» c’è solo dentro un sito e per chi non è limitato a questa app', () => {
    const has = (demo: boolean, server: object) => siteCommands(app(demo, server)).some((c) => c.id === 'sito');
    globalThis.matchMedia ??= (() => ({ matches: false })) as never;
    expect(has(false, {})).toBe(true);
    expect(has(false, { confined: true })).toBe(false);
    expect(has(false, { standalone: true })).toBe(false);
    expect(has(true, {})).toBe(false);
  });
});
