import { closedPhrase, expiryTime, writtenDeadline } from './closed.ts';
import { excerptAround, fold } from './text.ts';
import type { ContractKind, Extraction, Fact, Listing, Salary } from './types.ts';

const none = <T>(): Fact<T> => ({ value: null, state: 'unknown', excerpt: null });
const found = <T>(value: T, text: string, m: RegExpExecArray | RegExpMatchArray, state: Fact<T>['state'] = 'confirmed'): Fact<T> =>
  ({ value, state, excerpt: excerptAround(text, m.index ?? 0, m[0].length) });

const first = (text: string, res: RegExp[]): RegExpMatchArray | null => {
  for (const re of res) { const m = text.match(re); if (m) return m; }
  return null;
};

function amount(raw: string, k: string | undefined): number {
  let s = raw.replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  const n = Number(s.replace(',', '.'));
  return k ? n * 1000 : n;
}

const NUM = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d{4,7}|\d{2,3}(?:[.,]\d)?)\s?(k\b)?`;
const CUR = String.raw`(?:€|\$|£|eur\b|euro\b|usd\b|gbp\b|chf\b)`;
const ANNUAL = /\b(?:annu[aeio]\b|annual\w*|per year|per annum|a year|yearly)|all['’]anno|\/\s?(?:year|anno)\b/i;
const SEP = String.raw`\s*(?:-|–|—|to|a|e|and|/)\s*`;
const SALARY_CUE = String.raw`(?:\bral\b|retribuzione|stipendio|salary|compensation|pay range|annual base)`;

const OTHER_MONEY = /\b(?:budget|fatturato|revenues?|turnover|raised|fondi|investiment\w*|investments?|donazion\w*|donations?|funding|portafoglio|portfolio|spes[ae]|spend|valore|deals?|premi[oi]?|bonus|welfare|rimbors\w*)\b/i;

/** La cifra senza etichetta parla d'altro: la stessa frase, prima, nomina un budget, un fatturato, un premio… */
function notPay(text: string, index: number, length: number): boolean {
  const before = text.slice(Math.max(0, index - 80), index).split(/[\n;!?]|\.\s/).pop()!;
  if (new RegExp(SALARY_CUE, 'i').test(before)) return false;
  return OTHER_MONEY.test(before) || /^\s*(?:di |in |of )?(?:budget|fatturato|donazion|donations)/i.test(text.slice(index + length));
}

export function extractSalary(text: string): Fact<Salary> {
  const patterns: { re: RegExp; kind: 'range' | 'min' | 'max' | 'one' }[] = [
    { re: new RegExp(`${SALARY_CUE}[^\\n\\d]{0,40}?${CUR}?\\s?${NUM}\\s?${CUR}?${SEP}${CUR}?\\s?${NUM}`, 'i'), kind: 'range' },
    { re: new RegExp(`${CUR}\\s?${NUM}${SEP}${CUR}?\\s?${NUM}`, 'i'), kind: 'range' },
    { re: new RegExp(`${NUM}${SEP}${NUM}\\s?${CUR}`, 'i'), kind: 'range' },
    { re: new RegExp(`${SALARY_CUE}[^\\n\\d]{0,30}?(?:fino a|up to|max(?:imum)?\\.?|massim[oa])\\s*${CUR}?\\s?${NUM}`, 'i'), kind: 'max' },
    { re: new RegExp(`${SALARY_CUE}[^\\n\\d]{0,30}?(?:da|a partire da|from|starting at|min(?:imum|im[oa])?\\.?)\\s*${CUR}?\\s?${NUM}`, 'i'), kind: 'min' },
    { re: new RegExp(`${SALARY_CUE}[^\\n\\d]{0,20}?${CUR}?\\s?${NUM}`, 'i'), kind: 'one' },
  ];
  for (const { re, kind } of patterns) {
    // senza «RAL» o simili davanti, una coppia di cifre può essere un budget: si passa alla successiva
    const m = [...text.matchAll(new RegExp(re, 'gi'))].find((x) => new RegExp(SALARY_CUE, 'i').test(x[0]) || !notPay(text, x.index, x[0].length));
    if (!m) continue;
    const k2 = kind === 'range' ? m[4] : undefined;
    let a = amount(m[1]!, m[2] ?? k2);
    let b = kind === 'range' ? amount(m[3]!, k2 ?? m[2]) : a;
    const context = text.slice(m.index!, m.index! + m[0].length + 30);
    // "14 mensilità" dice in quante rate è pagata una RAL; rende mensile solo una cifra troppo piccola per essere annua.
    const small = Math.max(a, b) < 10_000;
    const perMonth = /mensil(?:e|i|mente)\b|al mese|per month|monthly|\/\s?(mese|month)/i.test(context);
    const monthly = small ? perMonth || /mensilit/i.test(context) : perMonth && !/\bral\b/i.test(m[0]) && !ANNUAL.test(context);
    const floor = monthly ? 300 : 10_000;
    if (a < floor || b < floor || a > 2_000_000 || b > 2_000_000 || a > b) continue;
    if (kind === 'max') a = NaN;
    // «30k+» è un minimo; «30k + bonus» no
    if (kind === 'min' || (kind === 'one' && /^\+(?!\s*\w)/.test(text.slice(m.index! + m[0].length)))) b = NaN;
    const currency = /£|gbp/i.test(context) ? 'GBP' : /\$|usd/i.test(context) ? 'USD' : /chf/i.test(context) ? 'CHF' : 'EUR';
    return found({ min: Number.isNaN(a) ? null : a, max: Number.isNaN(b) ? null : b, currency, period: monthly ? 'month' : 'year' }, text, m);
  }
  return none();
}

const COUNT: Record<string, number> = { uno: 1, una: 1, one: 1, due: 2, two: 2, tre: 3, three: 3, quattro: 4, four: 4, cinque: 5, five: 5 };
const N = String.raw`(\d|uno|una|one|due|two|tre|three|quattro|four|cinque|five)`;
const DAYS = String.raw`(?:giorni|giorno|gg|days?)`;
const WEEK = String.raw`(?:\s+(?:a|alla|la|per|each|a\s+)\s*(?:settimana|week)|\s+settimanali|\s+weekly)?`;
const OFFICE = String.raw`(?:in (?:ufficio|sede|presenza|azienda)|(?:in|from) (?:the )?office|on[- ]?site|in[- ]office)`;
const HOME = String.raw`(?:(?:di |in |of )?(?:smart[ -]?working|remoto|lavoro da remoto|lavoro agile|telelavoro|remote(?: work(?:ing)?)?)|da (?:remoto|casa)|from home|working from home|wfh)`;
const toNum = (s: string): number => COUNT[s.toLowerCase()] ?? Number(s);

// Un tetto, un minimo o un intervallo subito prima del numero: non è uno schema garantito.
const BOUND = /\b(?:fino a|up to|massimo(?: di)?|max(?:imum)?(?: of)?\.?|almeno|at least|at most|minimo(?: di)?|minimum(?: of)?|no more than|non più di|circa|primi|prime|first)\s*$/i;
const RANGE = /(?:\d|\buno|\buna|\bdue|\btre|\bquattro|\bone|\btwo|\bthree|\bfour)\s*(?:[-–—/]|\bo\b|\ba\b|\bor\b|\bto\b)\s*$/i;
const MONTHLY = /al mese|per month|monthly|mensil(?:e|i|mente)\b/i;

function days(text: string, place: string, compound: string): { m: RegExpMatchArray; n: number; soft: boolean } | null {
  const m = first(text, [
    `\\b${N}\\s*${DAYS}${WEEK}\\s+${place}`, // "3 giorni in ufficio"
    `\\b${N}\\s+${compound}\\s+days?\\b`, // "3 office days"
    `(?<=\\b${DAYS}\\b[^.\\n]{0,40}?(?:,|\\+|\\be\\b|\\band\\b)\\s*)\\b${N}\\s+${place}`, // "3 giorni in ufficio e 2 da remoto"
    `${place}[^.\\n\\d]{0,20}?\\b${N}\\s*${DAYS}\\b(?!${WEEK}\\s+(?:${OFFICE}|${HOME}))`, // "in ufficio 3 giorni"
  ].map((source) => new RegExp(source, 'id')));
  if (!m) return null;
  // Si guarda cosa precede il numero, non l'inizio della frase trovata: "smart working fino a 2 giorni".
  const at = m.indices![1]![0];
  const before = text.slice(Math.max(0, at - 30), at);
  const around = text.slice(Math.max(0, m.index! - 25), m.index! + m[0].length + 25);
  return { m, n: toNum(m[1]!), soft: BOUND.test(before) || RANGE.test(before) || MONTHLY.test(around) };
}

export function extractWorkMode(text: string, workplace: Listing['workplace']): Pick<Extraction, 'officeDays' | 'remoteDays' | 'workLabel'> {
  const office = days(text, OFFICE, String.raw`(?:office|in[- ]office|on[- ]?site)`);
  const home = days(text, HOME, String.raw`(?:remote|wfh|home[- ](?:working|office)|work[- ]from[- ]home)`);
  // due numeri diversi nello stesso testo (un primo periodo in sede, poi il regime) non confermano nessuno dei due
  const stated = [...text.matchAll(new RegExp(`\\b${N}\\s*${DAYS}${WEEK}\\s+${OFFICE}`, 'gi'))].map((m) => toNum(m[1]!));
  const conflicting = new Set(stated).size > 1;
  const officeDays: Fact<number> = office && office.n <= 7 ? found(office.n, text, office.m, conflicting ? 'conflicting' : office.soft ? 'unknown' : 'confirmed') : none();
  const remoteDays: Fact<number> = home && home.n <= 7 ? found(home.n, text, home.m, home.soft ? 'unknown' : 'confirmed') : none();
  // «non è un ruolo full remote» non dice che il ruolo è da remoto
  const affirmed = text.replace(/\b(?:non|not|no)\s+(?:(?:è|sarà|si tratta di|prevediamo|previsto|prevista|is|a|an|un|una|il|lavoro|ruolo|posizione|role|position|the)\s+){0,4}(?:full(?:y)?[- ]remote|100\s?% (?:da )?remot[oe])/gi, ' ');
  // lo stesso quando la negazione viene dopo: «full remote is not an option», «full remote non previsto»
  const offered = affirmed.replace(/(?:full(?:y)?[- ]remote|100\s?% (?:da )?remot[oe])[^.\n]{0,20}?\b(?:not|non)\b[^.\n]{0,15}?(?:option|possible|available|offered|previsto|prevista|possibile|disponibile)/gi, ' ');
  const full = first(offered, [/\bfull[- ]remote\b/i, /\b100\s?% (?:da )?remot[oe]\b/i, /\b(?:completamente|totalmente|interamente) (?:da remoto|in smart ?working)\b/i, /\bfully remote\b/i]);
  const onsite = first(text, [/\b(?:full|100\s?%) on[- ]?site\b/i, /\b(?:5|cinque) giorni (?:su 5 )?in (?:ufficio|sede|presenza)\b/i, /\bfully on[- ]?site\b/i, /\bno (?:smart ?working|remote)\b/i]);
  // "completamente in smart working" è remoto pieno: quelle parole non valgono anche come indizio di ibrido.
  const rest = full ? offered.replace(full[0], ' ') : offered;
  const hybrid = /\b(ibrid[oa]|hybrid|smart ?working|lavoro agile)\b/i.test(rest) || workplace === 'hybrid';

  if (office || home) return { officeDays, remoteDays, workLabel: 'days_stated' };
  if (onsite) return { officeDays: found(5, text, onsite), remoteDays: found(0, text, onsite), workLabel: 'onsite' };
  // «lavorerai con un team full remote» parla dei colleghi: non conferma il tuo posto
  const aboutTeam = full != null && /\bteam(?:\s+[\p{L}]+)?\s+$/iu.test(offered.slice(0, full.index));
  if (full && !hybrid && !aboutTeam) return { officeDays: found(0, offered, full), remoteDays: found(5, offered, full), workLabel: 'full_remote' };
  if (hybrid) return { officeDays, remoteDays, workLabel: 'hybrid' };
  if (workplace === 'remote') return { officeDays: { value: 0, state: 'confirmed', excerpt: 'La fonte indica: remoto' }, remoteDays, workLabel: 'full_remote' };
  if (workplace === 'onsite') return { officeDays: { value: 5, state: 'inferred', excerpt: 'La fonte indica: in sede' }, remoteDays, workLabel: 'onsite' };
  return { officeDays, remoteDays, workLabel: 'unknown' };
}

// "coordinerai designer freelance" o la P.IVA in calce non dicono nulla del posto: serve il contesto del rapporto offerto.
const FREELANCE = String.raw`(?:partita iva|p\.\s?iva|freelancer?|contractor)`;
const FREELANCE_OFFER = [
  String.raw`\b(?:contratto|collaborazione|rapporto|incarico|inquadramento)\s*[:-]?\s*(?:di lavoro\s+)?(?:(?:in|a|come|da)\s+)?(?:regime di )?${FREELANCE}\b`,
  String.raw`\bcollaborazione\s+con\s+(?:partita iva|p\.\s?iva)\b`,
  String.raw`\b(?:contract|employment|job) type\s*:?\s*${FREELANCE}\b`,
  String.raw`\b(?:freelance|contractor)\s+(?:contract|position|role|basis|opportunity|assignment|engagement)\b`,
  String.raw`\b(?:as an?|come|in qualit[aà] di)\s+(?:independent\s+)?(?:freelancer?|contractor)\b`,
  String.raw`(?<!\b(?:clienti|titolari) )\b(?:in|a) (?:partita iva|p\.\s?iva)\b`,
  String.raw`\b(?:richiest[ao]|richiediamo|necessaria)\s+(?:la )?(?:partita iva|p\.\s?iva)\b|\b(?:partita iva|p\.\s?iva)\s+(?:richiesta|necessaria)\b`,
  String.raw`\b(?:cerchiamo|ricerchiamo|cercasi|looking for|seeking|hiring)\s+(?:(?:an?|un|una|un\/a)\s+)?freelancer?\b`,
  String.raw`\b(?:cerchiamo|ricerchiamo|cercasi)\s+(?:un|una|un\/a)\s+[a-zà-ù-]+\s+freelance\b`,
].map((source) => new RegExp(source, 'i'));
const FREELANCE_TITLE = /\b(?:partita iva|p\.iva|freelance|contractor)\b(?!\s+(?:manager|coordinator|relations|management))/i;

const KINDS: [ContractKind, RegExp][] = [
  // «early stage», «stage gate», «stage manager» non sono tirocini
  ['internship', /(?<!\b(?:early|growth|late|seed|multi)[- ])\b(stage(?![- ](?:gate|manager))|stagista|tirocinio|tirocinante|internship|intern)\b/i],
  ['freelance', /\b(partita iva|p\.iva|freelance|contractor)\b/i],
  ['fixed_term', /\b(tempo determinato|contratto a termine|fixed[- ]term|temporary contract|sostituzione (?:di )?maternit[aà]|maternity cover|contratto(?: di lavoro)? (?:di|della durata di) \d+ mesi)\b/i],
  ['permanent', /\b(tempo indeterminato|permanent (?:contract|position|role)|indeterminato)\b/i],
];
// Lo stage si dice anche senza la parola «contratto».
const INTERNSHIP_OFFER = /\b(?:percorso|inserimento|inseriment[oi]|contratto|proposta|offriamo(?: uno?)?) (?:di |in |uno )?(?:stage|tirocinio)\b|\b(?:inserire|inserimento|assumere) (?:in )?(?:stage|tirocinio)\b|\b(?:stage|tirocinio) (?:extracurriculare|curriculare|formativo|retribuito)\b/i;
// Un indeterminato promesso per dopo non è il contratto offerto.
const LATER = /\b(?:possibilit[aà]|prospettiva|finalizzat[oa]|in vista|poi|successiv\w*|trasformazione|conversione|potential|possibility|with a view|leading to)(?!\p{L})[^.;\n]{0,70}?\b(?:indeterminato|permanent(?: (?:contract|position|role))?)\b/giu;

function extractContract(title: string, text: string, type: string | null): Fact<ContractKind> {
  // Il tipo dichiarato dalla fonte conta, ma "full time" non dice la durata.
  if (type) for (const [kind, re] of KINDS) { const m = type.match(re); if (m) return found(kind, type, m); }
  if (type && /\bpermanent\b/i.test(type)) return { value: 'permanent', state: 'confirmed', excerpt: type };
  const now = text.replace(LATER, (m) => ' '.repeat(m.length));
  const clause = now.match(/\b(contratto|contract)[^.;\n]{0,60}/i)?.[0] ?? '';
  const durations = (source: string) => KINDS.slice(2).flatMap(([kind, re]) => { const m = source.match(re); return m ? [{ kind, m }] : []; });
  for (const [kind, re] of KINDS) {
    if (kind === 'freelance') {
      const inTitle = title.match(FREELANCE_TITLE);
      if (inTitle) return found(kind, title, inTitle);
      const offer = first(text, FREELANCE_OFFER);
      if (offer) return found(kind, text, offer);
    } else if (kind === 'internship') {
      const m = title.match(re) ?? clause.match(re);
      if (m) return found(kind, m.input!, m);
      // «gestirai l'inserimento in stage»: se la frase del contratto dice altro, vale quella
      const offer = durations(clause).length ? null : text.match(INTERNSHIP_OFFER);
      if (offer) return found(kind, text, offer);
    }
  }
  // Ciò che dice la frase del contratto vale più di un cenno altrove («il team ha colleghi a tempo determinato»).
  for (const source of [clause, now]) {
    const hits = durations(source);
    if (hits.length === 1) return found(hits[0]!.kind, source, hits[0]!.m);
    // due durate diverse: non si sceglie, si mostra il passo e si chiede di chiarire
    if (hits.length > 1) return { value: null, state: 'conflicting', excerpt: excerptAround(source, hits[0]!.m.index!, hits[0]!.m[0].length) };
  }
  return none();
}

const flag = (text: string, res: RegExp[]): Fact<true> => { const m = first(text, res); return m ? found(true as const, text, m) : none(); };

// Nella descrizione solo una dichiarazione esplicita: "join our talent community" è spesso il piè di pagina di un annuncio vero.
function extractSpontaneous(listing: Listing): Fact<true> {
  // «Talent Community Manager» è un ruolo vero: dopo quelle parole non deve seguire il nome di un mestiere
  const inTitle = flag(listing.title, [/candidatur[ae] spontane[ae]|auto-?candidatur[ae]|candidat[ei] spontaneamente|invia(?:ci)? (?:il )?(?:tuo )?(?:cv|curriculum)/i,
    /(?:spontaneous|unsolicited|open|general) application(?!s? (?:developer|engineer|manager|specialist))|expression of interest/i,
    /talent (?:community|pool|network)(?!\s+(?:manager|specialist|lead|coordinator|director|officer|partner))/i,
    /(?:don'?t|do not|didn'?t) (?:see|find) (?:what|the (?:right )?(?:role|job|position))|non trovi (?:la posizione|quello)/i]);
  return inTitle.value ? inTitle : flag(listing.description, [/questa (?:è|e) una candidatura spontanea/i]);
}

// «laurea non richiesta», «diploma o laurea», «a degree is not required»: la laurea non è un requisito.
const NO_DEGREE = /\blaurea\b[^.\n]{0,20}\bnon\b[^.\n]{0,20}(?:richiest|necessari|obbligatori|requisito)|\bnon (?:è |e )?(?:richiest|necessari|obbligatori)[^.\n]{0,25}\blaurea\b|\bdiploma\b\s*(?:o|e\/o|oppure|\/)\s*(?:la )?laurea|\blaurea\b\s*(?:o|e\/o|oppure|\/)\s*diploma|\bdegree\b[^.\n]{0,30}\bnot (?:required|necessary|needed)|\bno (?:university )?degree\b/i;
const degree = (text: string): Fact<true> => NO_DEGREE.test(text) ? none() : flag(text, [
  /\blaurea\b[^.\n]{0,60}(?:richiesta|necessaria|obbligatoria|requisito)/i,
  /(?:richiesta|richiediamo|requisiti?)[^.\n]{0,60}\blaurea\b/i,
  /(?:degree|bachelor|master['’]?s(?: degree)?|master degree)[^.\n]{0,60}(?:required|is a must)/i,
  /(?:required|must have)[^.\n]{0,60}(?:degree|bachelor)/i,
]);

export function extract(listing: Listing, now = new Date()): Extraction {
  const text = `${listing.title}\n${listing.description}`;
  const deadline = writtenDeadline(text);
  const saysClosed = closedPhrase(text);
  const closed: Fact<true> = listing.validThrough && expiryTime(listing.validThrough) < now.getTime()
    ? { value: true, state: 'confirmed', excerpt: `Scadenza indicata: ${listing.validThrough}` }
    : saysClosed ? found(true as const, text, saysClosed)
    : deadline && expiryTime(deadline.date) < now.getTime() ? found(true as const, text, deadline.match)
    : none();
  return {
    salary: listing.salary ? { value: listing.salary, state: 'confirmed', excerpt: 'Dato strutturato della fonte' } : extractSalary(text),
    ...extractWorkMode(text, listing.workplace),
    contract: extractContract(listing.title, text, listing.employmentType),
    closedSignal: closed,
    spontaneous: extractSpontaneous(listing),
    degreeRequired: degree(text),
    anonymousClient: flag(text, [/(?:per|for) (?:un |una |a |an |our )?(?:importante |nostro |nostra |prestigios[oa] )?(?:cliente|client)\b/i, /(?:il )?nostro cliente/i, /our client\b/i, /azienda cliente/i]),
    agency: /\b(agenzia (?:di )?(?:comunicazione|pr|marketing)|(?:pr|communications?|marketing|creative) agency)\b/i.test(fold(text)),
  };
}
