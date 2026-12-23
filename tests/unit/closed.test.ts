import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLOSED_PATTERNS, writtenDeadline } from '../../src/domain/closed.ts';
import { canonicalUrl, findPossibleDuplicate } from '../../src/domain/dedupe.ts';
import { extract } from '../../src/domain/extract.ts';
import { gate, item, listing, NOW, one } from '../fixtures/factory.ts';

const read = (description: string, p: Parameters<typeof listing>[0] = {}) => extract(listing({ description, ...p }), NOW);

describe('annuncio chiuso', () => {
  it.each([
    'Le candidature sono chiuse.', 'Candidature chiuse', 'Non accettiamo più candidature.', 'La ricerca è chiusa.', 'Questa offerta di lavoro non è più disponibile.',
    'Posizione non più aperta', 'La posizione è stata coperta.', 'Applications are now closed.', 'This position has already been filled.',
    'This position is no longer available.', 'This job is no longer open.', "We're no longer hiring for this.", 'Job expired', 'Offerta chiusa', 'This job has expired.',
    'Candidature entro il 30 novembre 2026.', 'Scadenza per le candidature: 01/12/2026', 'Apply by November 30, 2026.',
    'Application is now closed for this role, please view other opportunities, or submit your CV.', 'Applications for this position are now closed.',
    'Inviare il CV entro e non oltre le ore 12:00 del 15 dicembre 2026', 'La posizione è stata chiusa il 3 dicembre.', 'After careful consideration, this position has been filled.', 'Candidati entro il 30/11/2026.',
  ])('«%s» => chiuso', (text) => {
    expect(read(text).closedSignal.value).toBe(true);
  });

  it.each([
    'Applications are reviewed until the position is filled.', 'We keep hiring until every position is filled.', 'La selezione è chiusa al 15 gennaio 2027: candidati subito.',
    'Ti avviseremo quando la selezione è conclusa.', 'Se la posizione è chiusa riceverai una mail.', 'Open until 31 January or the role is filled.',
    'Candidature entro il 31 gennaio 2027.', 'Candidature entro il 30 novembre.', 'Scadenza offerta: 31/02/2026', 'Il nostro ufficio non è più aperto il venerdì.',
    'Appena la posizione è coperta ti avvisiamo.', 'Application is now closed for this role please view other opportunities', 'Our application closed the gap in the market.', 'The role is closed as soon as we find the right person.', 'Offriamo: posizione coperta da CCNL.', 'I candidati assunti entro il 1 gennaio 2026 riceveranno un bonus.',
  ])('«%s» => non chiuso', (text) => {
    expect(read(text).closedSignal.value).toBeNull();
  });

  it('una scadenza di oggi vale fino a sera', () => {
    expect(read('Testo', { validThrough: '2026-12-23' }).closedSignal.value).toBeNull();
    expect(read('Testo', { validThrough: '2026-12-22' }).closedSignal.value).toBe(true);
  });

  it('la scadenza scritta nel testo esclude, con il suo passo', () => {
    const o = one(item({ listing: { description: 'Candidature entro il 30 novembre 2026.' } }));
    expect(gate(o, 'open')).toMatchObject({ state: 'fail', excerpt: expect.stringContaining('30 novembre 2026') });
    expect(writtenDeadline('Candidature entro il 30 novembre 2026.')?.date).toBe('2026-11-30');
  });

  it('app e server usano gli stessi segnali', () => {
    const php = readFileSync(new URL('../../public/lib/pagina.php', import.meta.url), 'utf8');
    const block = php.slice(php.indexOf('const VG_CHIUSO = ['), php.indexOf('];', php.indexOf('const VG_CHIUSO = [')));
    const patterns = [...block.matchAll(/^ {4}'(.*)',$/gm)].map((m) => m[1]!);
    expect(patterns).toEqual(CLOSED_PATTERNS);
  });
});

describe('candidatura spontanea', () => {
  it.each(['Autocandidatura', 'Candidati spontaneamente', 'Invia il tuo CV', 'Unsolicited application', 'Expression of interest'])('«%s» => spontanea', (title) => {
    expect(read('x', { title }).spontaneous.value).toBe(true);
  });
  it.each(['Talent Community Manager', 'Talent Network Specialist', 'Open Application Developer'])('«%s» è un ruolo vero', (title) => {
    expect(read('x', { title }).spontaneous.value).toBeNull();
  });
});

describe('contratto e laurea', () => {
  it.each<[string, string | null]>([
    ['Contratto di 6 mesi con possibilità di trasformazione a tempo indeterminato.', 'fixed_term'],
    ['Contratto a termine di 12 mesi.', 'fixed_term'],
    ['Somministrazione, con prospettiva di un indeterminato.', null],
    ['Contratto a tempo indeterminato; nel team ci sono colleghi a tempo determinato.', 'permanent'],
    ['Cerchiamo una persona da inserire in stage.', 'internship'],
    ['Offriamo un percorso di stage retribuito.', 'internship'],
    ['Lavorerai con la stagista del reparto.', null],
    ['Possibilità di assunzione a tempo indeterminato.', null],
    ['Join a leading company with a permanent contract.', 'permanent'],
    ["Gestirai l'inserimento in stage dei neolaureati. Contratto a tempo indeterminato.", 'permanent'],
  ])('«%s»', (text, kind) => {
    expect(read(text).contract.value).toBe(kind);
  });

  it.each(['Early Stage Sales Manager', 'Growth Stage Investment Analyst', 'Stage Manager'])('«%s» non è uno stage', (title) => {
    expect(read('x', { title }).contract.value).toBeNull();
  });

  it('due durate senza una frase sul contratto restano da chiarire', () => {
    const o = one(item({ listing: { description: 'Tempo determinato o tempo indeterminato secondo il profilo.' } }));
    expect(o.extraction.contract).toMatchObject({ value: null, state: 'conflicting' });
    expect(gate(o, 'contract')?.reason).toBe('Il testo indica due durate di contratto diverse');
  });

  it.each(['Laurea non richiesta.', 'Non è richiesta la laurea.', 'A degree is not required.', 'Requisiti: diploma o laurea.', 'Scrum Master certification required.'])('«%s» non chiede la laurea', (text) => {
    expect(read(text).degreeRequired.value).toBeNull();
  });
  it.each(['Laurea magistrale richiesta.', "A master's degree is required."])('«%s» la chiede', (text) => {
    expect(read(text).degreeRequired.value).toBe(true);
  });
});

describe('doppioni tra fonti diverse', () => {
  const long = 'Guiderai la squadra commerciale, curerai il bilancio annuale, parlerai con i fornitori principali e preparerai i rapporti mensili per la direzione.';
  const existing = [one(item({ listing: { title: 'Project Manager (m/f/d)', description: long, location: 'Milano, Lombardia' } }))];
  const other = (p: Parameters<typeof listing>[0]) => listing({ provider: 'adzuna', sourceJobId: 'z', url: 'https://example.org/z', title: 'Project Manager', description: long, location: 'Milano', ...p });

  it('riconosce genere, sede nel titolo ed estratto troncato', () => {
    expect(findPossibleDuplicate(other({ title: 'Project Manager M/F - Milano', description: `${long.slice(0, 110)}…` }), existing)?.id).toBe('1');
  });
  it('un\'altra città o un altro testo non è un doppione', () => {
    expect(findPossibleDuplicate(other({ location: 'Roma' }), existing)).toBeUndefined();
    expect(findPossibleDuplicate(other({ description: 'Gestirai il magazzino di notte, i turni del personale e gli ordini urgenti in arrivo dai clienti esteri.' }), existing)).toBeUndefined();
  });
  it('il link tiene le rotte e i parametri che dicono quale annuncio è', () => {
    expect(canonicalUrl('https://example.com/careers#/jobs/1')).not.toBe(canonicalUrl('https://example.com/careers#/jobs/2'));
    expect(canonicalUrl('https://example.com/j?ref=A17')).not.toBe(canonicalUrl('https://example.com/j?ref=B22'));
    expect(canonicalUrl('https://example.com/j?utm_source=x')).toBe(canonicalUrl('https://example.com/j'));
  });
});
