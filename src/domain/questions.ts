// Le domande da fare al recruiter quando mancano dettagli, e i testi già pronti da copiare.
// Nascono dai criteri rimasti senza risposta. Non rivelano mai obiettivi, limiti o aziende escluse della persona.
import { classifySalary, effectiveEmployer, effectiveSalary, formatSalary } from './assess.ts';
import type { Settings } from './settings.ts';
import type { ContractKind, Opportunity, Overrides } from './types.ts';

export type Language = 'it' | 'en';
/** Il dato dell'annuncio che la risposta può completare, rivalutandolo. */
export type AnswerField = 'salary' | 'officeDays' | 'contract' | 'employer' | 'location' | 'officeAddress' | 'open';
export interface Question {
  id: string;
  topic: string;
  /** Perché conviene chiederlo: è per la persona, non entra nel messaggio. */
  why: string;
  text: Record<Language, string>;
  /** Manca qualcosa che i criteri giudicano. */
  essential: boolean;
  field?: AnswerField;
}

export function questionsFor(o: Opportunity, s: Settings): Question[] {
  const out: Question[] = [];
  const x = o.extraction;
  const gate = (id: string) => o.assessment.gates.find((g) => g.id === id);
  const needed = (id: string) => { const g = gate(id); return !!g && g.state !== 'pass' && g.action !== 'ignore'; };
  const ask = (id: string, topic: string, why: string, it: string, en: string, essential: boolean, field?: AnswerField) =>
    out.push({ id, topic, why, text: { it, en }, essential, field });
  const office = o.overrides.officeDays ?? (x.officeDays.state === 'confirmed' ? x.officeDays.value : null);

  if (o.verification.state !== 'verified_open' && o.verification.state !== 'verified_closed' && !o.overrides.openConfirmed) {
    ask('open', 'Apertura', "Non risulta verificato che l'annuncio sia ancora aperto",
      'La posizione è ancora aperta?', 'Is the position still open?', needed('open'), 'open');
  }
  if (!effectiveEmployer(o)) {
    ask('employer', 'Azienda', 'Il datore non è identificato',
      'Per quale azienda è la posizione?', 'Which company is the position with?', needed('blacklist'), 'employer');
  }

  const salary = effectiveSalary(o);
  const cls = classifySalary(salary, s.compensation);
  if (cls === 'undisclosed') {
    ask('salary', 'Retribuzione', "L'annuncio non dichiara la retribuzione",
      'Qual è la retribuzione annua lorda prevista, minima e massima?', 'What is the gross annual salary range for this role?', needed('salary'), 'salary');
  } else if (salary!.period !== 'year') {
    ask('salary', 'Retribuzione', `È indicata ${formatSalary(salary)}: manca il totale annuo`,
      'A quanto corrisponde la retribuzione annua lorda, e su quante mensilità?', 'What is the total gross annual salary, and how many monthly payments does it include?', needed('salary'), 'salary');
  } else if (salary!.min == null || (cls === 'overlaps_target' && salary!.max !== salary!.min)) {
    ask('salary', 'Retribuzione', `L'intervallo indicato (${formatSalary(salary)}) non dice dove cadrebbe la tua offerta`,
      `Per un profilo come il mio, dove si collocherebbe la proposta rispetto all'indicazione di ${formatSalary(salary)}?`,
      `For a profile like mine, where would the offer sit relative to the stated ${formatSalary(salary)}?`, needed('salary'), 'salary');
  }

  const remote = office === 0 || x.workLabel === 'full_remote';
  if (office == null && !remote && x.workLabel !== 'onsite') {
    ask('officeDays', 'Giorni in ufficio', x.workLabel === 'unknown' ? 'La modalità di lavoro non è indicata' : "«Ibrido» o «smart working» non dicono quanti giorni",
      'Quanti giorni a settimana sono richiesti in presenza, e sono fissi?', 'How many days a week are expected in the office, and are they fixed?', needed('workMode'), 'officeDays');
  }

  const where = o.overrides.location ?? o.listing.location;
  if (!remote && !where) {
    ask('location', 'Sede', 'La sede del ruolo non è indicata',
      'In quale sede si svolge il lavoro?', 'Where is the role based?', needed('location') || s.commute.enabled, 'location');
  } else if (!remote && s.commute.enabled && !o.overrides.officeAddress && o.overrides.officeLat == null && o.commute?.destination?.precision !== 'indirizzo') {
    ask('address', 'Indirizzo', 'Senza indirizzo i minuti di viaggio non sono provati',
      "Qual è l'indirizzo esatto della sede di lavoro?", 'What is the exact address of the office?', needed('commute'), 'officeAddress');
  }
  if (!remote && s.commute.enabled && o.commute && (o.commute.state === 'fail' || o.commute.borderline)) {
    ask('hours', 'Orari', 'Il tragitto è al limite o oltre: un orario flessibile può cambiare le cose',
      "C'è flessibilità sull'orario di entrata e di uscita?", 'Is there any flexibility on start and finish times?', false);
  }

  if (!(o.overrides.contract ?? x.contract.value)) {
    ask('contract', 'Contratto', 'La durata del contratto non è indicata',
      'Che contratto è previsto (indeterminato, determinato o altro) e con quale inquadramento?', 'What type of contract is offered (permanent, fixed-term or other), and at what level?', needed('contract'), 'contract');
  }
  if (x.degreeRequired.value && s.profile.degree !== 'completed') {
    ask('degree', 'Titolo di studio', "L'annuncio chiede la laurea",
      "La laurea è un requisito vincolante o l'esperienza equivalente viene valutata?", 'Is a degree a strict requirement, or is equivalent experience considered?', s.profile.degree === 'not_completed');
  }
  if (needed('advancement')) {
    ask('growth', 'Responsabilità', "L'annuncio dice poco su responsabilità e crescita",
      'Quali responsabilità ha il ruolo (persone, budget) e quali prospettive di crescita offre?', 'What responsibilities does the role carry (people, budget), and what are the growth prospects?', false);
  }
  ask('process', 'Selezione', 'Sapere tempi e passaggi aiuta a organizzarsi',
    'Quali sono le fasi della selezione e i tempi previsti?', 'What are the stages of the selection process, and the expected timeline?', false);
  ask('reason', 'Perché si assume', 'Dice se il ruolo è nuovo o se qualcuno se ne è andato',
    'Si tratta di un ruolo nuovo o di una sostituzione?', 'Is this a new role or a replacement?', false);
  return out;
}

/** Stima la lingua dell'annuncio dalle parole più comuni. */
export function languageOf(text: string): Language {
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  const en = count(/\b(the|and|with|you|our|will|for|are)\b/gi);
  const it = count(/\b(il|la|per|con|che|di|del|una|nel|sono)\b/gi);
  return en > it ? 'en' : 'it';
}

const sign = (name: string) => (name.trim() ? `\n${name.trim()}` : '');
const longDay = (d: string, lang: Language) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });

export interface MessageContext { title: string; employer: string | null; name: string; lang: Language }
const role = (c: MessageContext) => {
  const title = c.title || (c.lang === 'it' ? 'la posizione' : 'the role');
  return c.employer ? `${title} (${c.employer})` : title;
};

export function questionsMessage(c: MessageContext, questions: Question[]): string {
  const list = questions.map((q, i) => `${i + 1}. ${q.text[c.lang]}`).join('\n');
  return c.lang === 'it'
    ? `Buongiorno,\nho visto la posizione di ${role(c)} e mi interessa. Prima di procedere avrei bisogno di qualche informazione:\n\n${list}\n\nGrazie e un cordiale saluto${sign(c.name)}`
    : `Hello,\nI came across the ${role(c)} position and I am interested. Before going further, could you help me with a few details?\n\n${list}\n\nThank you and kind regards${sign(c.name)}`;
}

export function followUpMessage(c: MessageContext, sentOn: string | null, interviewOn: string | null = null): string {
  if (interviewOn) {
    return c.lang === 'it'
      ? `Buongiorno,\ndopo il colloquio del ${longDay(interviewOn, 'it')} per ${role(c)} vorrei sapere se ci sono novità. Confermo il mio interesse.\n\nGrazie e un cordiale saluto${sign(c.name)}`
      : `Hello,\nfollowing our conversation on ${longDay(interviewOn, 'en')} about ${role(c)}, I would be grateful for any update. I remain very interested.\n\nThank you and kind regards${sign(c.name)}`;
  }
  if (c.lang === 'it') return `Buongiorno,\n${sentOn ? `il ${longDay(sentOn, 'it')} ho inviato` : 'ho inviato'} la mia candidatura per ${role(c)}. Confermo il mio interesse e chiedo gentilmente un aggiornamento sui prossimi passi.\n\nGrazie e un cordiale saluto${sign(c.name)}`;
  return `Hello,\nI applied for ${role(c)}${sentOn ? ` on ${longDay(sentOn, 'en')}` : ''}. I am still very interested and would be grateful for an update on the next steps.\n\nThank you and kind regards${sign(c.name)}`;
}

export function thanksMessage(c: MessageContext): string {
  return c.lang === 'it'
    ? `Buongiorno,\ngrazie per il tempo dedicato al colloquio per ${role(c)}. La conversazione ha confermato il mio interesse. Resto a disposizione per qualsiasi approfondimento.\n\nUn cordiale saluto${sign(c.name)}`
    : `Hello,\nthank you for taking the time to talk about ${role(c)}. Our conversation confirmed my interest. I am happy to provide anything else you may need.\n\nKind regards${sign(c.name)}`;
}

/* ---------- la risposta diventa una correzione dell'annuncio ---------- */

export interface AnswerValue { min?: string; max?: string; value?: string }
export type AnswerResult = { overrides: Overrides; summary: string } | { error: string };

const CONTRACTS: Record<ContractKind, string> = { permanent: 'Tempo indeterminato', fixed_term: 'Tempo determinato', freelance: 'Partita IVA', internship: 'Stage' };
export const CONTRACT_ANSWERS = Object.entries(CONTRACTS) as [ContractKind, string][];

const money = (raw: string | undefined): number | null | undefined => {
  if (!raw?.trim()) return null;
  // «42.000» e «42000» sono la stessa cifra; il punto qui separa le migliaia
  const n = Number(raw.replace(/[\s.€]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 1000 && n <= 2_000_000 ? n : undefined;
};

/** Traduce la risposta strutturata in correzioni con la loro traccia. Lo stesso motore di regole poi rigiudica. */
export function answerToOverrides(current: Overrides, field: AnswerField, answer: AnswerValue, at: string): AnswerResult {
  const next: Overrides = { ...current };
  const changes: { field: string; value: unknown }[] = [];
  const put = <K extends keyof Overrides>(key: K, value: Overrides[K]) => { next[key] = value; changes.push({ field: key, value: value ?? null }); };
  const value = answer.value?.trim() ?? '';
  let summary = '';

  switch (field) {
    case 'salary': {
      const min = money(answer.min), max = money(answer.max);
      if (min === undefined || max === undefined) return { error: 'Scrivi la retribuzione annua lorda in cifre, per esempio 35000.' };
      if (min === null && max === null) return { error: 'Scrivi almeno una delle due cifre.' };
      if (min !== null && max !== null && min > max) return { error: 'La cifra minima supera la massima.' };
      put('salaryMin', min);
      put('salaryMax', max);
      summary = formatSalary({ min, max, currency: 'EUR', period: 'year' });
      break;
    }
    case 'officeDays': {
      const n = Number(value);
      if (!value || !Number.isInteger(n) || n < 0 || n > 7) return { error: 'Giorni in ufficio: un numero intero da 0 a 7.' };
      put('officeDays', n);
      summary = n === 0 ? 'Tutto da remoto' : `${n} giorni in ufficio`;
      break;
    }
    case 'contract': {
      if (!(value in CONTRACTS)) return { error: 'Scegli il tipo di contratto.' };
      put('contract', value as ContractKind);
      summary = CONTRACTS[value as ContractKind];
      break;
    }
    case 'employer':
    case 'location':
    case 'officeAddress': {
      if (!value) return { error: 'Scrivi la risposta.' };
      put(field, value.slice(0, 200));
      // un indirizzo nuovo rende superate le coordinate scritte prima
      if (field === 'officeAddress') { delete next.officeLat; delete next.officeLon; }
      summary = value.slice(0, 200);
      break;
    }
    case 'open': {
      if (value !== 'yes') return { error: "Se è chiusa, sposta la candidatura in «Archiviata»." };
      put('openConfirmed', true);
      summary = 'Sì, è ancora aperta';
      break;
    }
  }
  next.history = [...(current.history ?? []), ...changes.map((c) => ({ at, ...c, note: 'Risposta del recruiter' }))];
  return { overrides: next, summary };
}
