// Quando un annuncio dice di essere chiuso, o dà una scadenza già passata. Gli elenchi valgono anche per public/lib/pagina.php.

/** Gli stessi di VG_CHIUSO in public/lib/pagina.php: una prova controlla che coincidano. */
export const CLOSED_PATTERNS = [
  'posizione (?:è )?(?:stata )?chiusa',
  'posizione (?:è|è stata|è già stata) coperta',
  'posizione non (?:è )?più (?:aperta|disponibile|attiva)',
  '(?:annuncio|offerta(?: di lavoro)?) (?:è )?(?:stat[oa] )?(?:scadut[oa]|chius[oa]|non (?:è )?più (?:disponibile|attiv[oa]|online|valid[oa]))',
  '(?:selezione|ricerca) (?:è )?(?:stata )?(?:chiusa|conclusa|terminata)',
  'candidature (?:sono )?(?:state )?chiuse',
  'non (?:si )?accett(?:iamo|ano) più (?:nuove )?candidature',
  'no longer accepting (?:new )?applications',
  'applications (?:for this (?:role|position|job|vacancy) )?(?:are |have )?(?:now )?(?:been )?closed',
  // al singolare serve il verbo; «closed for this role please…» senza virgola è il riquadro di un altro annuncio
  'application (?:for this (?:role|position|job|vacancy) )?(?:is|has been) (?:now )?closed(?! for this (?:role|position|job|vacancy) [a-z])',
  '(?:position|vacancy|job|role) (?:has (?:now |already )?been|is (?:now |already )?) ?(?:filled|closed)',
  '(?:position|job|role|vacancy|posting|opportunity) is no longer (?:available|open|active)',
  '(?:we are|we.re) no longer hiring',
  '(?:job|posting|vacancy) (?:has )?expired',
  String.raw`\bjob closed\b`,
];
// «fino a copertura», «se la posizione è chiusa»: nella stessa frase, prima, non è un annuncio chiuso.
const CONDITION = /(?:\b(?:quando|se|finch[eé]|fino a (?:quando|che)|una volta che|dopo che|appena|non appena|if|once|when|until|till|before|after|unless)(?![\p{L}]))[^.!?,;\n]{0,50}$/iu;

/** La frase che dichiara la chiusura, o null. «Chiusa al 15 gennaio» è una scadenza, non una chiusura. */
export function closedPhrase(text: string): RegExpMatchArray | null {
  for (const pattern of CLOSED_PATTERNS) {
    for (const m of text.matchAll(new RegExp(String.raw`${pattern}(?!\s+(?:al\s+\d|entro\b|fino\b|as soon as\b|non appena\b|quando\b|when\b|once\b|da\s+(?:ccnl|contratto|assicurazione)))`, 'giu'))) {
      if (!CONDITION.test(text.slice(Math.max(0, m.index - 80), m.index))) return m;
    }
  }
  return null;
}

/** Una data senza ora vale fino alla fine di quel giorno. */
export const expiryTime = (value: string): number => Date.parse(/^\d{4}-\d\d-\d\d$/.test(value) ? `${value}T23:59:59Z` : value);

const MONTHS = ['gennaio|january', 'febbraio|february', 'marzo|march', 'aprile|april', 'maggio|may', 'giugno|june', 'luglio|july',
  'agosto|august', 'settembre|september', 'ottobre|october', 'novembre|november', 'dicembre|december'];
const MONTH = MONTHS.join('|');
// solo date con l'anno: «entro il 30 novembre» da solo non dice quale
const DATE = String.raw`(?:(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)|(\d{1,2})(?:°|st|nd|rd|th)?\s+(${MONTH})\s+(20\d\d)|(${MONTH})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d))`;
const DEADLINE = new RegExp(String.raw`(?:(?:candidatur[ae]|domande|candidarsi|invia\w*(?: il)?(?: tuo)? cv)[^.\n]{0,40}?\bentro(?: e non oltre)?|candidati entro(?: e non oltre)?|scadenza(?: (?:per le |delle )?(?:candidature|domande)| (?:dell')?(?:annuncio|offerta))?\s*:?|data di scadenza\s*:?|apply (?:by|before)|applications? (?:close[sd]? (?:on)?|deadline\s*:?)|closing date\s*:?)\s*(?:il|le|on|the)?\s*(?:ore \d{1,2}(?:[:.]\d\d)? del(?:l['’])?\s*)?${DATE}`, 'i');

const monthNumber = (name: string): number => MONTHS.findIndex((m) => m.split('|').includes(name.toLowerCase())) + 1;

/** La scadenza scritta nel testo, se ha giorno, mese e anno validi. */
export function writtenDeadline(text: string): { date: string; match: RegExpMatchArray } | null {
  const m = text.match(DEADLINE);
  if (!m) return null;
  const [d, mo, y] = m[1] ? [Number(m[1]), Number(m[2]), m[3]!] : m[4] ? [Number(m[4]), monthNumber(m[5]!), m[6]!] : [Number(m[8]), monthNumber(m[7]!), m[9]!];
  const date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = Date.parse(`${date}T00:00:00Z`); // 31/02 e simili non sono date
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === date ? { date, match: m } : null;
}
