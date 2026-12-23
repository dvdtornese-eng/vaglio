import { z } from 'zod';

// Ogni criterio personale vive qui. I default sono neutri: nessun dato di persone reali.
const action = z.enum(['exclude', 'clarify', 'ignore']);
export type Action = z.infer<typeof action>;
const list = z.array(z.string().trim().min(1).max(120)).max(200).default([]);
const optNum = z.number().nonnegative().nullable().default(null);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const weekday = z.enum(WEEKDAYS);
export const MODES = ['rail', 'longdistance', 'subway', 'tram', 'bus', 'ferry', 'coach'] as const;
/** Chi usa i treni a lunga percorrenza per andare al lavoro lo dice: di norma vogliono un biglietto a parte. */
const DEFAULT_MODES = MODES.filter((m) => m !== 'longdistance');

const timezone = z.string().refine((tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}, 'Fuso orario non riconosciuto');

const commute = z.object({
  enabled: z.boolean().default(false),
  originLabel: z.string().max(200).default(''),
  originLat: z.number().min(-90).max(90).nullable().default(null),
  originLon: z.number().min(-180).max(180).nullable().default(null),
  outbound: z.object({
    enabled: z.boolean().default(true),
    arriveBy: hhmm.default('09:00'),
    maxMinutes: z.number().int().min(5).max(300).default(60),
    /** Puoi arrivare fino a questi minuti dopo l'orario. */
    flexMinutes: z.number().int().min(0).max(120).default(0),
    /** Non vuoi uscire di casa prima di quest'ora. */
    notBefore: hhmm.nullable().default(null),
  }).prefault({}),
  inbound: z.object({
    enabled: z.boolean().default(true),
    departAt: hhmm.default('17:30'),
    maxMinutes: z.number().int().min(5).max(300).default(60),
    /** Puoi uscire fino a questi minuti prima dell'orario. */
    flexMinutes: z.number().int().min(0).max(120).default(0),
    /** Vuoi essere a casa entro quest'ora. */
    homeBy: hhmm.nullable().default(null),
  }).prefault({}),
  /** Orari diversi in certi giorni della settimana (vuoto = quelli di sopra). */
  dayTimes: z.array(z.object({ day: weekday, arriveBy: hhmm.nullable().default(null), departAt: hhmm.nullable().default(null) })).max(7).default([]),
  walkSpeed: z.enum(['slow', 'normal', 'fast']).default('normal'),
  /** Minuti che aggiungi tu, a ogni viaggio: dalla porta di casa al punto di partenza, e dall'arrivo alla scrivania. */
  originExtraMinutes: z.number().int().min(0).max(60).default(0),
  officeExtraMinutes: z.number().int().min(0).max(60).default(0),
  /** Tra gli itinerari che rispettano i limiti, quale mostrare. */
  preference: z.enum(['fastest', 'transfers', 'walk']).default('fastest'),
  /** Sede trovata cercando il nome del datore: da confermare, oppure buona se il risultato è uno solo. */
  destinationByName: z.enum(['clarify', 'accept']).default('clarify'),
  /** Se gli orari di qualche gestore non arrivano alla data di prova: provare una data vicina, o lasciare così. */
  outsideCoverage: z.enum(['nearest', 'keep']).default('nearest'),
  /** journey = solo il viaggio; total = dalla disponibilità a partire (attesa iniziale compresa). */
  limitBasis: z.enum(['journey', 'total']).default('journey'),
  toleranceMinutes: z.number().int().min(0).max(120).default(0),
  days: z.array(weekday).min(1).default(['TU', 'TH']),
  daysRequired: z.enum(['all', 'majority', 'any']).default('all'),
  samples: z.number().int().min(1).max(5).default(2),
  blackout: z.array(z.object({ from: z.string().regex(/^\d\d-\d\d$/), to: z.string().regex(/^\d\d-\d\d$/) }))
    .default([{ from: '12-20', to: '01-07' }, { from: '08-01', to: '08-31' }]),
  modes: z.array(z.enum(MODES)).min(1).default(DEFAULT_MODES),
  excludedLines: list,
  excludedOperators: list,
  maxTransfers: z.number().int().min(0).max(10).default(3),
  maxWalkTotalMinutes: z.number().int().min(0).max(180).default(30),
  maxWalkLegMinutes: z.number().int().min(0).max(120).default(20),
  maxTransferWaitMinutes: z.number().int().min(0).max(180).default(20),
  maxInitialWaitMinutes: z.number().int().min(0).max(240).nullable().default(null),
  minTransferMinutes: z.number().int().min(0).max(30).default(0),
  maxDailyMinutes: z.number().int().min(10).max(600).nullable().default(null),
  onExceed: action.default('clarify'),
  onUnknown: action.default('clarify'),
}).prefault({});

export const settingsSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  profile: z.object({
    displayName: z.string().max(80).default(''),
    headline: z.string().max(400).default(''),
    skills: list,
    sectors: list,
    /** Competenze che NON vanno attribuite: se l'annuncio le chiede sono un gap. */
    gaps: list,
    degree: z.enum(['unspecified', 'completed', 'not_completed']).default('unspecified'),
  }).prefault({}),
  search: z.object({
    roleKeywords: list,
    excludedKeywords: list,
    advancementKeywords: z.array(z.string().trim().min(1)).default(['manager', 'lead', 'head', 'responsabile', 'team', 'budget', 'strategia', 'strategy', 'coordinamento']),
    minAdvancementSignals: z.number().int().min(0).max(10).default(1),
    companyPreference: z.enum(['in_house', 'agency', 'none']).default('none'),
    onIrrelevant: action.default('exclude'),
    onLowAdvancement: action.default('clarify'),
    dailyTarget: z.number().int().min(1).max(100).default(10),
    includeClarification: z.boolean().default(true),
  }).prefault({}),
  blacklist: z.array(z.object({ name: z.string().trim().min(1).max(120), aliases: list })).max(500).default([]),
  compensation: z.object({
    currency: z.string().length(3).default('EUR'),
    targetMin: optNum,
    targetMax: optNum,
    hardFloor: optNum,
    belowTarget: action.default('clarify'),
    undisclosed: action.default('clarify'),
  }).prefault({}),
  workMode: z.object({
    officeDays: z.number().int().min(0).max(7).nullable().default(null),
    match: z.enum(['exact', 'at_most']).default('exact'),
    onMismatch: action.default('exclude'),
    onUnknown: action.default('clarify'),
  }).prefault({}),
  contract: z.object({
    accepted: z.array(z.enum(['permanent', 'fixed_term', 'freelance', 'internship'])).default(['permanent', 'fixed_term']),
    onMismatch: action.default('exclude'),
    onUnknown: action.default('ignore'),
  }).prefault({}),
  location: z.object({
    /** Elenco di città o aree accettate (vuoto = qualsiasi). */
    accepted: list,
    onMismatch: action.default('exclude'),
  }).prefault({}),
  anonymousEmployer: action.default('clarify'),
  commute,
  ranking: z.object({
    fit: z.number().min(0).max(100).default(35),
    advancement: z.number().min(0).max(100).default(20),
    organization: z.number().min(0).max(100).default(15),
    sector: z.number().min(0).max(100).default(10),
    salary: z.number().min(0).max(100).default(10),
    freshness: z.number().min(0).max(100).default(10),
  }).prefault({}),
  verification: z.object({ ttlHours: z.number().int().min(1).max(720).default(24) }).prefault({}),
  /** Quando Vaglio suggerisce un sollecito e quando di considerare chiusa una candidatura senza risposta. */
  applications: z.object({
    followUpDays: z.number().int().min(1).max(120).default(10),
    closeAfterDays: z.number().int().min(1).max(365).default(45),
  }).prefault({}),
  schedule: z.object({
    enabled: z.boolean().default(false),
    time: hhmm.default('08:00'),
    leadMinutes: z.number().int().min(0).max(180).default(30),
    weekdays: z.array(weekday).default([...WEEKDAYS]),
    timezone: timezone.default('Europe/Rome'),
    /** Report scritto anche a browser chiuso: il calcolo gira su GitHub, quindi i dati ci passano. Spento di partenza. */
    serverReport: z.boolean().default(false),
  }).prefault({}),
  integrations: z.object({
    /** Contatto inviato ai servizi pubblici di trasporto, richiesto dalle loro regole (URL o email). */
    transitContact: z.string().max(200).regex(/^[\x20-\x7e]*$/).default(''),
  }).prefault({}),
}).refine((s) => s.compensation.targetMin == null || s.compensation.targetMax == null || s.compensation.targetMin <= s.compensation.targetMax,
  { message: 'La RAL minima supera la massima', path: ['compensation', 'targetMin'] });

export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings = (): Settings => settingsSchema.parse({});
