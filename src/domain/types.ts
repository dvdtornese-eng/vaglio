export type TruthState = 'confirmed' | 'unknown' | 'conflicting' | 'inferred';
export type GateState = 'pass' | 'fail' | 'unknown';
export type OpenState = 'verified_open' | 'verified_closed' | 'unverifiable' | 'discovered';
export type Group = 'confirmed' | 'clarify' | 'excluded' | 'unverifiable';
export type ContractKind = 'permanent' | 'fixed_term' | 'freelance' | 'internship';

export interface Salary { min: number | null; max: number | null; currency: string; period: 'year' | 'month' | 'other' }

export interface Listing {
  provider: string;            // greenhouse | lever | ashby | smartrecruiters | workable | personio | teamtailor | pinpoint | adzuna | jooble | page | manual
  sourceJobId: string | null;
  url: string;
  title: string;
  employer: string | null;     // datore effettivo, null se non identificato
  publisher: string | null;    // chi pubblica (recruiter o datore)
  location: string | null;
  description: string;
  publishedAt: string | null;
  updatedAt: string | null;
  salary: Salary | null;       // dato strutturato della fonte, se presente
  workplace: 'remote' | 'hybrid' | 'onsite' | null;
  employmentType: string | null;
  validThrough: string | null;
}

export interface Verification { state: OpenState; checkedAt: string; note: string }

export interface Fact<T> { value: T | null; state: TruthState; excerpt: string | null }

export interface Extraction {
  salary: Fact<Salary>;
  officeDays: Fact<number>;
  remoteDays: Fact<number>;
  workLabel: 'days_stated' | 'hybrid' | 'full_remote' | 'onsite' | 'unknown';
  contract: Fact<ContractKind>;
  closedSignal: Fact<true>;
  spontaneous: Fact<true>;
  degreeRequired: Fact<true>;
  anonymousClient: Fact<true>;
  agency: boolean;
}

/** Correzioni manuali: hanno sempre nota e data, e prevalgono sull'estrazione. */
export interface Overrides {
  employer?: string;
  location?: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  officeDays?: number;
  contract?: ContractKind;
  openConfirmed?: boolean;
  officeAddress?: string;
  officeLat?: number;
  officeLon?: number;
  history?: { at: string; field: string; value: unknown; note: string }[];
}

export interface Gate { id: string; label: string; state: GateState; action: 'exclude' | 'clarify' | 'ignore'; reason: string; excerpt?: string | null }

export interface Assessment {
  group: Group;
  gates: Gate[];
  score: number;
  matched: string[];
  missing: string[];
  reasons: string[];
  settingsVersion: number;
  assessedAt: string;
}

export interface Leg { mode: string; minutes: number; waitBefore: number; line: string | null; operator: string | null; from: string; to: string }
export interface Itinerary { start: string; end: string; transfers: number; legs: Leg[] }

export interface DirectionCheck {
  direction: 'outbound' | 'inbound';
  date: string;
  verdict: 'pass' | 'borderline' | 'fail' | 'unknown';
  totalMinutes: number | null;
  journeyMinutes: number | null;
  waitMinutes: number | null;
  walkMinutes: number | null;
  itinerary: Itinerary | null;
  reasons: string[];
  /** Gestori i cui orari non arrivano alla data di prova: il risultato può essere peggiore del vero. */
  missing?: string[];
  /** La data che si voleva provare, se al suo posto ne è stata usata una vicina. */
  insteadOf?: string;
  /** Anche la data usata al suo posto non ha tutti gli orari. */
  partial?: boolean;
  /** Minuti dichiarati da te (casa e ufficio), già dentro il totale e il viaggio. */
  extraMinutes?: number;
}

export interface Destination {
  label: string; lat: number; lon: number; precision: string;
  /** Trovata cercando il nome del datore, non un indirizzo: `ambiguous` se ci sono più posti con quel nome. */
  byName?: boolean;
  ambiguous?: boolean;
}

export interface CommuteCheck {
  state: GateState;
  borderline: boolean;
  summary: string;
  destination: Destination | null;
  checks: DirectionCheck[];
  checkedAt: string;
  source: string;
}

export interface Opportunity {
  id: string;
  demo?: boolean;
  listing: Listing;
  /** La fonte è un recruiter: chi pubblica non è il datore. */
  recruiterSource: boolean;
  verification: Verification;
  extraction: Extraction;
  overrides: Overrides;
  assessment: Assessment;
  commute: CommuteCheck | null;
  firstSeenAt: string;
  updatedAt: string;
  reportedAt: string | null;
  changes: { at: string; field: string; before: string; after: string }[];
  possibleDuplicateOf: string | null;
  applicationStatus: ApplicationStatus | null;
}

export const APPLICATION_STATUSES = ['saved', 'considering', 'drafting', 'ready', 'applied', 'interview', 'offer', 'rejected', 'withdrawn', 'archived', 'unknown'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
/** Stati che indicano una candidatura realmente inviata. */
export const SENT_STATUSES: ApplicationStatus[] = ['applied', 'interview', 'offer', 'rejected', 'withdrawn'];

export interface ApplicationEvent {
  id: string;
  opportunityId: string | null;
  employer: string;
  title: string;
  status: ApplicationStatus;
  date: string | null;
  note: string;
  createdAt: string;
}

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  saved: 'Salvata', considering: 'In valutazione', drafting: 'In preparazione', ready: 'Pronta', applied: 'Inviata',
  interview: 'Colloquio', offer: 'Offerta', rejected: 'Rifiutata', withdrawn: 'Ritirata', archived: 'Archiviata', unknown: 'Stato da riconciliare',
};
export const GROUP_LABEL: Record<Group, string> = {
  confirmed: 'Confermata', clarify: 'Da chiarire', excluded: 'Esclusa', unverifiable: 'Non verificabile',
};
