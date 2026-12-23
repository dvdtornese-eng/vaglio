import { useEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { isAggregator } from '../../domain/aggregators.ts';
import { z } from 'zod';
import { sampleDates } from '../../domain/commute.ts';
import { MODES, WEEKDAYS, defaultSettings, settingsSchema, type Action, type Settings } from '../../domain/settings.ts';
import { APPLICATION_STATUSES, type ContractKind } from '../../domain/types.ts';
import type { Backend } from '../backend.ts';
import { useApp, type Place } from '../store.tsx';
import { Field, day } from '../ui.tsx';
import { Icon } from '../icons.tsx';
import { useUi } from '../ui-state.tsx';
import { SOURCE_KINDS } from './Fonti.tsx';

const TABS = [
  ['profilo', 'Profilo'], ['ruoli', 'Ruoli'], ['datori', 'Datori'], ['compenso', 'Compenso'], ['lavoro', 'Lavoro'],
  ['tragitto', 'Tragitto'], ['punteggio', 'Punteggio'], ['ricerca', 'Ricerca'], ['dati', 'I tuoi dati'],
] as const;
type Tab = (typeof TABS)[number][0];

/** Ogni campo dei criteri: in che scheda sta e come si chiama. Serve a etichette, errori e riepilogo dell'importazione. */
const FIELDS = {
  'profile.displayName': ['profilo', 'Il tuo nome'],
  'profile.headline': ['profilo', 'In una frase'],
  'profile.skills': ['profilo', 'Competenze che hai'],
  'profile.sectors': ['profilo', 'Settori che conosci o cerchi'],
  'profile.gaps': ['profilo', 'Competenze che non hai'],
  'profile.degree': ['profilo', 'Laurea'],
  'search.roleKeywords': ['ruoli', 'Parole che il titolo deve contenere'],
  'search.excludedKeywords': ['ruoli', 'Parole che escludono un titolo'],
  'search.onIrrelevant': ['ruoli', 'Se il titolo non corrisponde'],
  'search.advancementKeywords': ['ruoli', 'Parole che indicano crescita o responsabilità'],
  'search.minAdvancementSignals': ['ruoli', 'Quante di queste parole servono'],
  'search.onLowAdvancement': ['ruoli', 'Se ce ne sono troppo poche'],
  blacklist: ['datori', 'Datori da escludere'],
  anonymousEmployer: ['datori', 'Se il datore non è indicato'],
  'search.companyPreference': ['datori', 'Tipo di azienda che preferisci'],
  'compensation.currency': ['compenso', 'Valuta'],
  'compensation.targetMin': ['compenso', 'RAL obiettivo minima'],
  'compensation.targetMax': ['compenso', 'RAL obiettivo massima'],
  'compensation.hardFloor': ['compenso', 'Sotto questa RAL escludi sempre'],
  'compensation.belowTarget': ['compenso', 'Se la RAL è sotto l\'obiettivo'],
  'compensation.undisclosed': ['compenso', 'Se la RAL non è dichiarata'],
  'workMode.officeDays': ['lavoro', 'Giorni in ufficio a settimana'],
  'workMode.match': ['lavoro', 'Come contare i giorni'],
  'workMode.onMismatch': ['lavoro', 'Se i giorni non vanno bene'],
  'workMode.onUnknown': ['lavoro', 'Se i giorni non sono chiari'],
  'contract.accepted': ['lavoro', 'Contratti che accetti'],
  'contract.onMismatch': ['lavoro', 'Se il contratto non è tra questi'],
  'contract.onUnknown': ['lavoro', 'Se il contratto non è indicato'],
  'location.accepted': ['lavoro', 'Città o zone accettate'],
  'location.onMismatch': ['lavoro', 'Se la sede è altrove'],
  'integrations.transitContact': ['tragitto', 'Contatto per il servizio dei trasporti'],
  'commute.enabled': ['tragitto', 'Controllo del tragitto'],
  'commute.originLabel': ['tragitto', 'Nome del punto di partenza'],
  'commute.originLat': ['tragitto', 'Latitudine'],
  'commute.originLon': ['tragitto', 'Longitudine'],
  'commute.outbound.enabled': ['tragitto', 'Controlla l\'andata'],
  'commute.outbound.arriveBy': ['tragitto', 'Arrivare in ufficio entro le'],
  'commute.outbound.maxMinutes': ['tragitto', 'Durata massima dell\'andata (minuti)'],
  'commute.inbound.enabled': ['tragitto', 'Controlla il ritorno'],
  'commute.inbound.departAt': ['tragitto', 'Uscire dall\'ufficio dalle'],
  'commute.inbound.maxMinutes': ['tragitto', 'Durata massima del ritorno (minuti)'],
  'commute.outbound.flexMinutes': ['tragitto', 'Ritardo che ti puoi permettere (minuti)'],
  'commute.outbound.notBefore': ['tragitto', 'Non uscire di casa prima delle'],
  'commute.inbound.flexMinutes': ['tragitto', 'Di quanto puoi uscire prima (minuti)'],
  'commute.inbound.homeBy': ['tragitto', 'Essere a casa entro le'],
  'commute.dayTimes': ['tragitto', 'Orari diversi in certi giorni'],
  'commute.walkSpeed': ['tragitto', 'Come cammini'],
  'commute.originExtraMinutes': ['tragitto', 'Minuti in più dal lato casa'],
  'commute.officeExtraMinutes': ['tragitto', 'Minuti in più dal lato ufficio'],
  'commute.preference': ['tragitto', 'Quale percorso preferisci'],
  'commute.destinationByName': ['tragitto', 'Sede trovata dal nome del datore'],
  'commute.outsideCoverage': ['tragitto', 'Se mancano gli orari per la data di prova'],
  'commute.limitBasis': ['tragitto', 'Cosa conta nella durata'],
  'commute.toleranceMinutes': ['tragitto', 'Tolleranza (minuti)'],
  'commute.days': ['tragitto', 'Giorni in cui vai in ufficio'],
  'commute.daysRequired': ['tragitto', 'In quanti giorni deve andare bene'],
  'commute.samples': ['tragitto', 'Date da controllare'],
  'commute.blackout': ['tragitto', 'Periodi da non usare per la prova'],
  'commute.modes': ['tragitto', 'Mezzi che usi'],
  'commute.excludedLines': ['tragitto', 'Linee da evitare'],
  'commute.excludedOperators': ['tragitto', 'Compagnie da evitare'],
  'commute.maxTransfers': ['tragitto', 'Cambi al massimo'],
  'commute.maxWalkTotalMinutes': ['tragitto', 'Minuti a piedi in tutto, al massimo'],
  'commute.maxWalkLegMinutes': ['tragitto', 'Minuti a piedi di fila, al massimo'],
  'commute.maxTransferWaitMinutes': ['tragitto', 'Attesa a un cambio, al massimo'],
  'commute.maxInitialWaitMinutes': ['tragitto', 'Anticipo o attesa alla partenza, al massimo'],
  'commute.minTransferMinutes': ['tragitto', 'Margine minimo per una coincidenza'],
  'commute.maxDailyMinutes': ['tragitto', 'Minuti di viaggio in un giorno, al massimo'],
  'commute.onExceed': ['tragitto', 'Se il tragitto supera i limiti'],
  'commute.onUnknown': ['tragitto', 'Se il tragitto non si può verificare'],
  'ranking.fit': ['punteggio', 'Ruolo e competenze'],
  'ranking.advancement': ['punteggio', 'Crescita e responsabilità'],
  'ranking.organization': ['punteggio', 'Tipo di azienda'],
  'ranking.sector': ['punteggio', 'Settore'],
  'ranking.salary': ['punteggio', 'Stipendio'],
  'ranking.freshness': ['punteggio', 'Annuncio recente'],
  'schedule.enabled': ['ricerca', 'Ricerca automatica'],
  'schedule.time': ['ricerca', 'Ora in cui vuoi il report'],
  'schedule.leadMinutes': ['ricerca', 'Minuti di anticipo'],
  'schedule.weekdays': ['ricerca', 'Giorni della ricerca'],
  'schedule.timezone': ['ricerca', 'Fuso orario'],
  'schedule.serverReport': ['ricerca', 'Report pronto anche a browser chiuso'],
  'verification.ttlHours': ['ricerca', 'Per quante ore vale una verifica'],
  'search.dailyTarget': ['ricerca', 'Quante offerte vuoi nel report'],
  'search.includeClarification': ['ricerca', 'Offerte da chiarire nel report'],
} as const satisfies Record<string, readonly [Tab, string]>;
type FieldKey = keyof typeof FIELDS;
const L = (k: FieldKey) => FIELDS[k][1];

function where(path: PropertyKey[]): { tab: Tab; label: string } {
  const parts = path.filter((p) => typeof p === 'string') as string[];
  for (let n = parts.length; n > 0; n--) {
    const f = (FIELDS as Record<string, readonly [Tab, string]>)[parts.slice(0, n).join('.')];
    if (f) return { tab: f[0], label: f[1] };
  }
  return { tab: 'profilo', label: 'Criteri' };
}

function problem(i: z.core.$ZodIssue): string {
  if (i.code === 'custom') return i.message;
  if (i.code === 'too_small') return i.origin === 'array' ? `scegli o scrivi almeno ${i.minimum}` : i.origin === 'string' ? 'non può essere vuoto' : `il valore minimo è ${i.minimum}`;
  if (i.code === 'too_big') return i.origin === 'array' ? `al massimo ${i.maximum} righe` : i.origin === 'string' ? `al massimo ${i.maximum} caratteri per voce` : `il valore massimo è ${i.maximum}`;
  if (i.path.at(-1) === 'transitContact') return 'usa solo lettere senza accenti, numeri e simboli';
  if (['time', 'arriveBy', 'departAt', 'notBefore', 'homeBy'].includes(String(i.path.at(-1)))) return 'scrivi un orario completo';
  if (i.code === 'invalid_type' && i.expected === 'int') return 'serve un numero intero';
  return 'il valore non è valido';
}
const describe = (i: z.core.$ZodIssue) => `${where(i.path).label}: ${problem(i)}`;

/** Le righe della lista datori lasciate del tutto vuote non contano. */
const clean = (s: Settings): Settings => ({ ...s, blacklist: s.blacklist.filter((b) => b.name.trim() || b.aliases.length) });

/* ---------- campi ---------- */

function TextField({ label, hint, value, onChange, ...rest }: { label: string; hint?: string; value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <Field label={label} hint={hint}><input {...rest} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
}

type NumProps = { label: string; hint?: string; min: number; max?: number; step?: number | 'any' } & (
  | { nullable: true; value: number | null; onChange: (v: number | null) => void }
  | { nullable?: false; value: number; onChange: (v: number) => void });
function NumField(p: NumProps) {
  const [raw, setRaw] = useState<string | null>(null);
  return (
    <Field label={p.label} hint={p.hint}>
      <input type="number" inputMode={p.min < 0 ? 'text' : p.step === 'any' ? 'decimal' : 'numeric'} min={p.min} max={p.max} step={p.step ?? 1}
        value={raw ?? (p.value ?? '')} onBlur={() => setRaw(null)}
        onChange={(e) => {
          const t = e.target.value;
          setRaw(t);
          if (t !== '') p.onChange(Number(t));
          else if (p.nullable) p.onChange(null);
        }} />
    </Field>
  );
}

/** Un orario che si può lasciare vuoto. Il pulsante serve dove il telefono non permette di svuotarlo. */
function OptTime({ label, name = label, hint, value, onChange }: { label: string; name?: string; hint?: string; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div className="opt-time">
      <Field label={label} hint={hint}><input type="time" aria-label={name === label ? undefined : name} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} /></Field>
      {value && <button type="button" className="link" onClick={() => onChange(null)}>Svuota<span className="sr-only"> {name}</span></button>}
    </div>
  );
}

const toLines = (text: string) => text.split('\n').map((x) => x.trim()).filter(Boolean);
/** Un elenco, una voce per riga. Mentre si scrive il testo resta com'è. */
function LinesField({ label, hint, value, onChange }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  return (
    <Field label={label} hint={hint ? `${hint} Una voce per riga.` : 'Una voce per riga.'}>
      <textarea value={raw ?? value.join('\n')} onBlur={() => setRaw(null)} onChange={(e) => { setRaw(e.target.value); onChange(toLines(e.target.value)); }} />
    </Field>
  );
}

function SelectField<T extends string>({ label, hint, value, options, onChange }: { label: string; hint?: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <Field label={label} hint={hint}>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Field>
  );
}

const ACTIONS = [['exclude', 'Escludi'], ['clarify', 'Da chiarire'], ['ignore', 'Ignora']] as const;
const ACTION_HINT: Record<Action, string> = {
  exclude: 'L\'annuncio finisce tra gli esclusi.',
  clarify: 'L\'annuncio resta in vista, tra quelli da chiarire.',
  ignore: 'Non pesa sul giudizio: l\'annuncio può risultare confermato.',
};
function ActionField({ label, note, value, onChange }: { label: string; note?: string; value: Action; onChange: (v: Action) => void }) {
  return <SelectField label={label} hint={note ? `${ACTION_HINT[value]} ${note}` : ACTION_HINT[value]} value={value} options={ACTIONS} onChange={onChange} />;
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>;
}

function Checks<T extends string>({ legend, hint, options, value, onChange }: { legend: string; hint?: string; options: readonly (readonly [T, string])[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="row">
        {options.map(([k, t]) => (
          <Check key={k} label={t} checked={value.includes(k)} onChange={(on) => onChange(options.map((o) => o[0]).filter((x) => (x === k ? on : value.includes(x))))} />
        ))}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </fieldset>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>;
}

/* ---------- schede ---------- */

type Sections = 'profile' | 'search' | 'compensation' | 'workMode' | 'contract' | 'location' | 'commute' | 'ranking' | 'verification' | 'schedule' | 'integrations';
interface Edit {
  s: Settings;
  set: (fn: (s: Settings) => Settings) => void;
  put: <K extends Sections>(k: K, patch: Partial<Settings[K]>) => void;
}

const WEEKDAY_OPTIONS = WEEKDAYS.map((d, i) => [d, ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'][i]!] as const);
const MODE_LABEL: Record<(typeof MODES)[number], string> = { rail: 'Treno regionale', longdistance: 'Frecce e Intercity', subway: 'Metro', tram: 'Tram', bus: 'Autobus', ferry: 'Traghetto', coach: 'Pullman' };
const CONTRACTS: readonly (readonly [ContractKind, string])[] = [['permanent', 'Tempo indeterminato'], ['fixed_term', 'Tempo determinato'], ['freelance', 'Partita IVA'], ['internship', 'Stage']];

function Profilo({ s, put }: Edit) {
  const p = s.profile;
  return (
    <Panel title="Chi sei">
      <TextField label={L('profile.displayName')} maxLength={80} value={p.displayName} onChange={(displayName) => put('profile', { displayName })} />
      <Field label={L('profile.headline')} hint="Per esempio il lavoro che fai e da quanto."><textarea maxLength={400} value={p.headline} onChange={(e) => put('profile', { headline: e.target.value })} /></Field>
      <LinesField label={L('profile.skills')} hint="Vengono cercate nel testo degli annunci e alzano il punteggio." value={p.skills} onChange={(skills) => put('profile', { skills })} />
      <LinesField label={L('profile.sectors')} value={p.sectors} onChange={(sectors) => put('profile', { sectors })} />
      <LinesField label={L('profile.gaps')} hint="Se un annuncio le nomina, compaiono tra i requisiti che ti mancano." value={p.gaps} onChange={(gaps) => put('profile', { gaps })} />
      <SelectField label={L('profile.degree')} value={p.degree} onChange={(degree) => put('profile', { degree })}
        options={[['unspecified', 'Preferisco non dirlo'], ['completed', 'Ce l\'ho'], ['not_completed', 'Non ce l\'ho']]} />
    </Panel>
  );
}

function Ruoli({ s, put }: Edit) {
  const r = s.search;
  return (
    <>
      <Panel title="Titolo del ruolo">
        <LinesField label={L('search.roleKeywords')} hint="Ne basta una, a parola intera. Elenco vuoto: va bene qualsiasi titolo." value={r.roleKeywords} onChange={(roleKeywords) => put('search', { roleKeywords })} />
        <LinesField label={L('search.excludedKeywords')} hint="Un titolo che ne contiene una viene sempre escluso." value={r.excludedKeywords} onChange={(excludedKeywords) => put('search', { excludedKeywords })} />
        <ActionField label={L('search.onIrrelevant')} note="Con «Escludi», la ricerca non scarica nemmeno i titoli fuori ruolo." value={r.onIrrelevant} onChange={(onIrrelevant) => put('search', { onIrrelevant })} />
      </Panel>
      <Panel title="Crescita e responsabilità">
        <LinesField label={L('search.advancementKeywords')} hint="Cercate nel titolo e nel testo." value={r.advancementKeywords} onChange={(advancementKeywords) => put('search', { advancementKeywords })} />
        <NumField label={L('search.minAdvancementSignals')} hint="Con 0 questo controllo è spento." min={0} max={10} value={r.minAdvancementSignals} onChange={(minAdvancementSignals) => put('search', { minAdvancementSignals })} />
        <ActionField label={L('search.onLowAdvancement')} value={r.onLowAdvancement} onChange={(onLowAdvancement) => put('search', { onLowAdvancement })} />
      </Panel>
    </>
  );
}

function Datori({ s, set, put }: Edit) {
  const list = s.blacklist;
  const change = (i: number, patch: Partial<Settings['blacklist'][number]>) => set((x) => ({ ...x, blacklist: x.blacklist.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
  return (
    <>
      <Panel title={L('blacklist')}>
        <p className="sub">Conta solo il nome del datore, mai le parole nel testo dell'annuncio. Un nome simile (per esempio una controllata) finisce tra quelli da chiarire.</p>
        {list.length === 0 && <p className="hint">Nessun datore escluso.</p>}
        {list.map((b, i) => (
          <fieldset className="form" key={i}>
            <legend>{b.name.trim() || `Datore ${i + 1}`}</legend>
            <div className="fields">
              <TextField label="Nome del datore" maxLength={120} value={b.name} onChange={(name) => change(i, { name })} />
              <LinesField label="Altri nomi con cui compare" hint="Sigle, marchi, vecchi nomi." value={b.aliases} onChange={(aliases) => change(i, { aliases })} />
            </div>
            <div className="row">
              <button type="button" className="danger small" onClick={() => set((x) => ({ ...x, blacklist: x.blacklist.filter((_, j) => j !== i) }))}>
                Togli<span className="sr-only"> {b.name || `datore ${i + 1}`}</span>
              </button>
            </div>
          </fieldset>
        ))}
        <div className="row"><button type="button" onClick={() => set((x) => ({ ...x, blacklist: [...x.blacklist, { name: '', aliases: [] }] }))}>Aggiungi un datore</button></div>
      </Panel>
      <Panel title="Altre scelte sui datori">
        <ActionField label={L('anonymousEmployer')} note="Succede per esempio con i selezionatori che non nominano il cliente." value={s.anonymousEmployer} onChange={(v) => set((x) => ({ ...x, anonymousEmployer: v }))} />
        <SelectField label={L('search.companyPreference')} hint="Cambia solo il punteggio, non esclude nessuno." value={s.search.companyPreference} onChange={(companyPreference) => put('search', { companyPreference })}
          options={[['in_house', 'Azienda che assume per sé'], ['agency', 'Agenzia'], ['none', 'Nessuna preferenza']]} />
      </Panel>
    </>
  );
}

function Compenso({ s, put }: Edit) {
  const c = s.compensation;
  return (
    <Panel title="Retribuzione annua lorda (RAL)">
      <p className="sub">Se lasci vuote sia la minima obiettivo sia la soglia di esclusione, lo stipendio non viene giudicato. Senza la minima obiettivo, le RAL dichiarate sopra la soglia restano da chiarire.</p>
      <div className="fields">
        <TextField label={L('compensation.currency')} hint="Sigla di tre lettere, per esempio EUR o CHF." maxLength={3} value={c.currency} onChange={(v) => put('compensation', { currency: v.toUpperCase() })} />
        <NumField label={L('compensation.targetMin')} min={0} step="any" nullable value={c.targetMin} onChange={(targetMin) => put('compensation', { targetMin })} />
        <NumField label={L('compensation.targetMax')} min={0} step="any" nullable value={c.targetMax} onChange={(targetMax) => put('compensation', { targetMax })} />
        <NumField label={L('compensation.hardFloor')} hint="Vale quando il massimo dichiarato resta sotto." min={0} step="any" nullable value={c.hardFloor} onChange={(hardFloor) => put('compensation', { hardFloor })} />
      </div>
      <div className="fields">
        <ActionField label={L('compensation.belowTarget')} value={c.belowTarget} onChange={(belowTarget) => put('compensation', { belowTarget })} />
        <ActionField label={L('compensation.undisclosed')} value={c.undisclosed} onChange={(undisclosed) => put('compensation', { undisclosed })} />
      </div>
    </Panel>
  );
}

function Lavoro({ s, put }: Edit) {
  const w = s.workMode;
  return (
    <>
      <Panel title="Giorni in ufficio">
        <div className="fields">
          <NumField label={L('workMode.officeDays')} hint="Vuoto: non importa. 0: solo da remoto." min={0} max={7} nullable value={w.officeDays} onChange={(officeDays) => put('workMode', { officeDays })} />
          <SelectField label={L('workMode.match')} value={w.match} onChange={(match) => put('workMode', { match })} options={[['exact', 'Esattamente questi giorni'], ['at_most', 'Al massimo questi giorni']]} />
          <ActionField label={L('workMode.onMismatch')} value={w.onMismatch} onChange={(onMismatch) => put('workMode', { onMismatch })} />
          <ActionField label={L('workMode.onUnknown')} value={w.onUnknown} onChange={(onUnknown) => put('workMode', { onUnknown })} />
        </div>
      </Panel>
      <Panel title="Contratto">
        <Checks legend={L('contract.accepted')} options={CONTRACTS} value={s.contract.accepted} onChange={(accepted) => put('contract', { accepted })} />
        <div className="fields">
          <ActionField label={L('contract.onMismatch')} value={s.contract.onMismatch} onChange={(onMismatch) => put('contract', { onMismatch })} />
          <ActionField label={L('contract.onUnknown')} value={s.contract.onUnknown} onChange={(onUnknown) => put('contract', { onUnknown })} />
        </div>
      </Panel>
      <Panel title="Sede">
        <LinesField label={L('location.accepted')} hint="Elenco vuoto: va bene qualsiasi sede. Una sede non indicata resta da chiarire." value={s.location.accepted} onChange={(accepted) => put('location', { accepted })} />
        <ActionField label={L('location.onMismatch')} value={s.location.onMismatch} onChange={(onMismatch) => put('location', { onMismatch })} />
      </Panel>
    </>
  );
}

function OriginSearch({ put }: Pick<Edit, 'put'>) {
  const app = useApp();
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState('');
  // il server usa il contatto salvato, non quello che si sta scrivendo
  const ready = app.saved.integrations.transitContact.trim().length >= 5;
  const off = app.backend.demo || !ready;
  const search = async () => {
    if (off || searching || q.trim().length < 3) return;
    setSearching(true); setPicked('');
    // da una città intera i minuti non vorrebbero dire niente
    setPlaces((await app.searchPlaces(q.trim()))?.filter((x) => x.precision !== 'zona') ?? null);
    setSearching(false);
  };
  return (
    <div className="form">
      <Field label="Cerca un indirizzo o una fermata" hint={app.backend.demo ? 'La ricerca non è disponibile nella demo.' : !ready ? 'Prima scrivi il contatto qui sopra e salva i criteri.' : 'Almeno tre caratteri, per esempio via, numero e città.'}>
        <input type="search" value={q} disabled={off} maxLength={200} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} />
      </Field>
      <div className="row"><button type="button" disabled={off || searching || q.trim().length < 3} onClick={search}>{searching ? 'Cerco…' : 'Cerca indirizzo'}</button></div>
      <p role="status" className="hint">
        {picked ? `Partenza impostata: ${picked}. Ricorda di salvare.` : places ? (places.length ? `${places.length} risultati: scegline uno.` : 'Nessun risultato. Se compare un avviso, spiega il motivo.') : ''}
      </p>
      {places && places.length > 0 && (
        <ul className="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {places.map((p, i) => (
            <li key={i}>
              <button type="button" onClick={() => { put('commute', { originLabel: p.label.slice(0, 200), originLat: p.lat, originLon: p.lon }); setPicked(p.label); setPlaces(null); }}>
                {p.label} ({p.precision})
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const two = (n: number) => String(n).padStart(2, '0');

/** Giorno e mese senza anno, salvati come MM-GG. */
function MonthDay({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [month = 1, dayOfMonth = 1] = value.split('-').map(Number);
  const make = (m: number, d: number) => onChange(`${two(m)}-${two(Math.min(d, MONTH_DAYS[m - 1] ?? 31))}`);
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <select aria-label={`${label}: giorno`} value={dayOfMonth} onChange={(e) => make(month, Number(e.target.value))}>
          {Array.from({ length: MONTH_DAYS[month - 1] ?? 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
        <select aria-label={`${label}: mese`} value={month} onChange={(e) => make(Number(e.target.value), dayOfMonth)}>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

const dayName = (d: string) => WEEKDAY_OPTIONS.find((o) => o[0] === d)![1];

/** Giorni della settimana con orari propri: un campo vuoto vuol dire «come negli altri giorni». */
function DayTimes({ c, put }: { c: Settings['commute'] } & Pick<Edit, 'put'>) {
  const rows = c.dayTimes;
  const taken = rows.map((r) => r.day);
  const free = WEEKDAYS.filter((d) => !taken.includes(d));
  const next = free.find((d) => c.days.includes(d)) ?? free[0];
  const change = (i: number, patch: Partial<Settings['commute']['dayTimes'][number]>) => put('commute', { dayTimes: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <Panel title={L('commute.dayTimes')}>
      <p className="sub">Per esempio, se il venerdì esci prima. Un orario lasciato vuoto vale come quello generale, scritto qui sopra.</p>
      {rows.map((r, i) => {
        const name = dayName(r.day);
        return (
          <fieldset className="form day-row" key={i}>
            <legend>{name}</legend>
            <div className="fields">
              <SelectField label="Giorno" value={r.day} onChange={(day) => change(i, { day })}
                options={WEEKDAY_OPTIONS.filter(([d]) => d === r.day || !taken.includes(d))} />
              <OptTime label="Arrivare entro le" name={`${name}: arrivare entro le`} hint={`Vuoto: ${c.outbound.arriveBy}.`} value={r.arriveBy} onChange={(arriveBy) => change(i, { arriveBy })} />
              <OptTime label="Uscire dalle" name={`${name}: uscire dalle`} hint={`Vuoto: ${c.inbound.departAt}.`} value={r.departAt} onChange={(departAt) => change(i, { departAt })} />
            </div>
            {!c.days.includes(r.day) && <p className="hint">Questo giorno non è tra quelli in cui vai in ufficio (più sotto): per ora non conta.</p>}
            <div className="row">
              <button type="button" className="danger small" onClick={() => put('commute', { dayTimes: rows.filter((_, j) => j !== i) })}>Togli<span className="sr-only"> gli orari di {name.toLowerCase()}</span></button>
            </div>
          </fieldset>
        );
      })}
      <div className="row">
        <button type="button" disabled={!next} onClick={() => { if (next) put('commute', { dayTimes: [...rows, { day: next, arriveBy: null, departAt: null }] }); }}>Aggiungi un giorno</button>
      </div>
    </Panel>
  );
}

function Tragitto({ s, set, put }: Edit) {
  const c = s.commute;
  const out = (patch: Partial<Settings['commute']['outbound']>) => put('commute', { outbound: { ...c.outbound, ...patch } });
  const back = (patch: Partial<Settings['commute']['inbound']>) => put('commute', { inbound: { ...c.inbound, ...patch } });
  const range = (i: number, patch: Partial<Settings['commute']['blackout'][number]>) => put('commute', { blackout: c.blackout.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  let dates: string[] = [];
  try { dates = sampleDates(c, s.schedule.timezone); } catch { /* fuso orario ancora incompleto */ }
  return (
    <>
      <Panel title="Controllo del tragitto">
        <Check label="Controlla il tragitto con i mezzi pubblici" checked={c.enabled} onChange={(enabled) => put('commute', { enabled })} />
        {!c.enabled && <p className="hint">Ora è spento: quello che scegli qui sotto vale quando lo accendi.</p>}
        <p className="sub">
          Gli orari vengono da Transitous, un servizio pubblico e gratuito per progetti non commerciali. Chiede un contatto (un indirizzo web o un'email) da inviare con ogni richiesta, per poter avvisare in caso di problemi.
          Per cercare un indirizzo gli arriva il testo cercato (per una sede: il datore e la città, o l'indirizzo che hai scritto); per i percorsi arrivano coordinate, orari e mezzi. Il tuo nome e il tuo profilo non vengono mai inviati.
        </p>
        <TextField label={L('integrations.transitContact')} hint="Un'email o l'indirizzo di una tua pagina. Senza, il tragitto non si può calcolare." maxLength={200} autoCapitalize="none" autoComplete="off" spellCheck={false}
          value={s.integrations.transitContact} onChange={(transitContact) => put('integrations', { transitContact })} />
      </Panel>

      <Panel title="Da dove parti">
        <OriginSearch put={put} />
        <TextField label={L('commute.originLabel')} maxLength={200} value={c.originLabel} onChange={(originLabel) => put('commute', { originLabel })} />
        <div className="fields">
          <NumField label={L('commute.originLat')} hint="Si compila scegliendo un indirizzo." min={-90} max={90} step="any" nullable value={c.originLat} onChange={(originLat) => put('commute', { originLat })} />
          <NumField label={L('commute.originLon')} hint="Si compila scegliendo un indirizzo." min={-180} max={180} step="any" nullable value={c.originLon} onChange={(originLon) => put('commute', { originLon })} />
        </div>
        {c.enabled && (c.originLat == null || c.originLon == null) && <p className="hint">Manca il punto di partenza: nessun tragitto verrà calcolato.</p>}
      </Panel>

      <Panel title="Andata">
        <Check label={L('commute.outbound.enabled')} checked={c.outbound.enabled} onChange={(enabled) => out({ enabled })} />
        <div className="fields">
          <TextField label={L('commute.outbound.arriveBy')} type="time" value={c.outbound.arriveBy} onChange={(arriveBy) => out({ arriveBy })} />
          <NumField label={L('commute.outbound.maxMinutes')} min={5} max={300} value={c.outbound.maxMinutes} onChange={(maxMinutes) => out({ maxMinutes })} />
          <NumField label={L('commute.outbound.flexMinutes')} hint="Quanto puoi arrivare dopo l'orario. 0: mai in ritardo." min={0} max={120} value={c.outbound.flexMinutes} onChange={(flexMinutes) => out({ flexMinutes })} />
          <OptTime label={L('commute.outbound.notBefore')} hint="Facoltativo. Vuoto: nessun limite." value={c.outbound.notBefore} onChange={(notBefore) => out({ notBefore })} />
        </div>
      </Panel>
      <Panel title="Ritorno">
        <Check label={L('commute.inbound.enabled')} checked={c.inbound.enabled} onChange={(enabled) => back({ enabled })} />
        <div className="fields">
          <TextField label={L('commute.inbound.departAt')} type="time" value={c.inbound.departAt} onChange={(departAt) => back({ departAt })} />
          <NumField label={L('commute.inbound.maxMinutes')} min={5} max={300} value={c.inbound.maxMinutes} onChange={(maxMinutes) => back({ maxMinutes })} />
          <NumField label={L('commute.inbound.flexMinutes')} hint="Quanto prima dell'orario puoi andare via. 0: non prima." min={0} max={120} value={c.inbound.flexMinutes} onChange={(flexMinutes) => back({ flexMinutes })} />
          <OptTime label={L('commute.inbound.homeBy')} hint="Facoltativo. Vuoto: nessun limite." value={c.inbound.homeBy} onChange={(homeBy) => back({ homeBy })} />
        </div>
      </Panel>
      <DayTimes c={c} put={put} />

      <Panel title="Come si contano i minuti">
        <div className="fields">
          <SelectField label={L('commute.limitBasis')} value={c.limitBasis} onChange={(limitBasis) => put('commute', { limitBasis })}
            hint={c.limitBasis === 'journey' ? 'Il limite vale da quando parti a quando arrivi.' : 'Il limite comprende l\'anticipo con cui arrivi al mattino e l\'attesa prima di partire la sera.'}
            options={[['journey', 'Solo il viaggio'], ['total', 'Viaggio e attesa']]} />
          <NumField label={L('commute.toleranceMinutes')} hint="Oltre il limite, ma entro questo margine, l'annuncio resta da chiarire." min={0} max={120} value={c.toleranceMinutes} onChange={(toleranceMinutes) => put('commute', { toleranceMinutes })} />
        </div>
        <fieldset className="form">
          <legend>Minuti che aggiungi tu</legend>
          <p className="hint">Per ciò che gli orari non vedono: per esempio tirare fuori la bici a casa, o salire in ufficio. Si sommano a ogni viaggio, andata e ritorno, e stanno dentro la durata totale. Non contano come minuti a piedi.</p>
          <div className="fields">
            <NumField label={L('commute.originExtraMinutes')} hint="Tra la porta di casa e il punto di partenza." min={0} max={60} value={c.originExtraMinutes} onChange={(originExtraMinutes) => put('commute', { originExtraMinutes })} />
            <NumField label={L('commute.officeExtraMinutes')} hint="Tra l'arrivo e la scrivania." min={0} max={60} value={c.officeExtraMinutes} onChange={(officeExtraMinutes) => put('commute', { officeExtraMinutes })} />
          </div>
        </fieldset>
      </Panel>

      <Panel title="Giorni della prova">
        <Checks legend={L('commute.days')} hint="Scegline almeno uno." options={WEEKDAY_OPTIONS} value={c.days} onChange={(days) => put('commute', { days })} />
        <div className="fields">
          <SelectField label={L('commute.daysRequired')} value={c.daysRequired} onChange={(daysRequired) => put('commute', { daysRequired })}
            options={[['all', 'In tutti i giorni controllati'], ['majority', 'Nella maggior parte'], ['any', 'Almeno in uno']]} />
          <NumField label={L('commute.samples')} hint="Quante date future provare, da 1 a 5." min={1} max={5} value={c.samples} onChange={(samples) => put('commute', { samples })} />
        </div>
        <p className="hint">{dates.length ? `Con queste scelte si proverebbero: ${dates.map((d) => day(d)).join(', ')}.` : 'Con queste scelte non resta nessuna data da provare.'}</p>
        <fieldset className="form">
          <legend>{L('commute.blackout')}</legend>
          <p className="hint">Ferie e festività, quando gli orari sono diversi dal solito. Si ripetono ogni anno.</p>
          {c.blackout.map((b, i) => (
            <div className="fields" key={i}>
              <MonthDay label={`Periodo ${i + 1}, dal`} value={b.from} onChange={(from) => range(i, { from })} />
              <MonthDay label={`Periodo ${i + 1}, al`} value={b.to} onChange={(to) => range(i, { to })} />
              <div className="row"><button type="button" className="danger small" onClick={() => put('commute', { blackout: c.blackout.filter((_, j) => j !== i) })}>Togli il periodo {i + 1}</button></div>
            </div>
          ))}
          <div className="row"><button type="button" onClick={() => put('commute', { blackout: [...c.blackout, { from: '01-01', to: '01-06' }] })}>Aggiungi un periodo</button></div>
        </fieldset>
      </Panel>

      <Panel title="Mezzi">
        <Checks legend={L('commute.modes')} hint="Scegline almeno uno. Frecce e Intercity di solito vogliono un biglietto a parte: per questo all'inizio sono spenti." options={MODES.map((m) => [m, MODE_LABEL[m]] as const)} value={c.modes} onChange={(modes) => put('commute', { modes })} />
        <div className="fields">
          <LinesField label={L('commute.excludedLines')} hint="Il nome della linea come appare negli orari." value={c.excludedLines} onChange={(excludedLines) => put('commute', { excludedLines })} />
          <LinesField label={L('commute.excludedOperators')} value={c.excludedOperators} onChange={(excludedOperators) => put('commute', { excludedOperators })} />
        </div>
      </Panel>

      <Panel title="Cambi, cammino e attese">
        <div className="fields">
          <SelectField label={L('commute.preference')} hint="Quale mostrare, tra quelli che rispettano i tuoi limiti." value={c.preference} onChange={(preference) => put('commute', { preference })}
            options={[['fastest', 'Il più veloce'], ['transfers', 'Quello con meno cambi'], ['walk', 'Quello con meno cammino']]} />
          <SelectField label={L('commute.walkSpeed')} hint="Cambia i minuti calcolati a piedi." value={c.walkSpeed} onChange={(walkSpeed) => put('commute', { walkSpeed })}
            options={[['slow', 'Con calma (passo lento)'], ['normal', 'Passo normale'], ['fast', 'Passo veloce']]} />
          <NumField label={L('commute.maxTransfers')} min={0} max={10} value={c.maxTransfers} onChange={(maxTransfers) => put('commute', { maxTransfers })} />
          <NumField label={L('commute.maxWalkTotalMinutes')} min={0} max={180} value={c.maxWalkTotalMinutes} onChange={(maxWalkTotalMinutes) => put('commute', { maxWalkTotalMinutes })} />
          <NumField label={L('commute.maxWalkLegMinutes')} min={0} max={120} value={c.maxWalkLegMinutes} onChange={(maxWalkLegMinutes) => put('commute', { maxWalkLegMinutes })} />
          <NumField label={L('commute.maxTransferWaitMinutes')} hint="In minuti." min={0} max={180} value={c.maxTransferWaitMinutes} onChange={(maxTransferWaitMinutes) => put('commute', { maxTransferWaitMinutes })} />
          <NumField label={L('commute.maxInitialWaitMinutes')} hint="In minuti. Vuoto: nessun limite." min={0} max={240} nullable value={c.maxInitialWaitMinutes} onChange={(maxInitialWaitMinutes) => put('commute', { maxInitialWaitMinutes })} />
          <NumField label={L('commute.minTransferMinutes')} hint="In minuti." min={0} max={30} value={c.minTransferMinutes} onChange={(minTransferMinutes) => put('commute', { minTransferMinutes })} />
          <NumField label={L('commute.maxDailyMinutes')} hint="Andata più ritorno. Vuoto: nessun limite." min={10} max={600} nullable value={c.maxDailyMinutes} onChange={(maxDailyMinutes) => put('commute', { maxDailyMinutes })} />
        </div>
      </Panel>

      <Panel title="Cosa fare">
        <div className="fields">
          <ActionField label={L('commute.onExceed')} value={c.onExceed} onChange={(v) => set((x) => ({ ...x, commute: { ...x.commute, onExceed: v } }))} />
          <ActionField label={L('commute.onUnknown')} value={c.onUnknown} onChange={(onUnknown) => put('commute', { onUnknown })}
            note={c.onUnknown === 'exclude' ? 'Attenzione: gli annunci non ancora controllati risultano esclusi e la ricerca non ne calcola il tragitto. Meglio «Da chiarire».' : undefined} />
        </div>
      </Panel>

      <details className="panel fine">
        <summary>Regolazioni fini: sede dell'ufficio e date senza orari</summary>
        <div className="fields">
          <SelectField label={L('commute.destinationByName')} value={c.destinationByName} onChange={(destinationByName) => put('commute', { destinationByName })}
            hint={c.destinationByName === 'clarify' ? "Se la sede è stata cercata con il nome del datore, va confermata nella scheda dell'annuncio." : 'Se con quel nome risulta un solo posto, lo prendo per buono. Può non essere l\'ufficio giusto.'}
            options={[['clarify', 'La confermo io'], ['accept', "Va bene se c'è un solo posto"]]} />
          <SelectField label={L('commute.outsideCoverage')} value={c.outsideCoverage} onChange={(outsideCoverage) => put('commute', { outsideCoverage })}
            hint={c.outsideCoverage === 'nearest' ? 'Se gli orari di qualche compagnia non arrivano a quella data, ne provo una vicina e te lo scrivo.' : "Tengo la data: il risultato resta da chiarire."}
            options={[['nearest', 'Prova una data vicina'], ['keep', 'Tieni la data scelta']]} />
        </div>
      </details>
    </>
  );
}

const WEIGHTS = ['fit', 'advancement', 'organization', 'sector', 'salary', 'freshness'] as const;
function Punteggio({ s, put }: Edit) {
  const total = WEIGHTS.reduce((a, k) => a + s.ranking[k], 0);
  return (
    <Panel title="Quanto pesa ogni cosa">
      <p className="sub">Il punteggio da 0 a 100 serve a ordinare gli annunci. Non decide quali sono esclusi e non è una probabilità di assunzione. Contano le proporzioni tra i pesi, non la loro somma.</p>
      <div className="fields">
        {WEIGHTS.map((k) => (
          <NumField key={k} label={L(`ranking.${k}`)} hint={total > 0 ? `Vale il ${Math.round((s.ranking[k] / total) * 100)}% del punteggio.` : 'Con tutti i pesi a 0 il punteggio è sempre 0.'}
            min={0} max={100} step="any" value={s.ranking[k]} onChange={(v) => put('ranking', { [k]: v })} />
        ))}
      </div>
    </Panel>
  );
}

const TIMEZONES = Intl.supportedValuesOf('timeZone');
function Ricerca({ s, put }: Edit) {
  const p = s.schedule;
  return (
    <>
      <Panel title="Ricerca automatica">
        <Check label="Cerca da sola nei giorni scelti" checked={p.enabled} onChange={(enabled) => put('schedule', { enabled })} />
        <p className="hint">Funziona solo se sul server è attivo l'orologio di Vaglio. Puoi sempre avviare una ricerca a mano.</p>
        <div className="fields">
          <TextField label={L('schedule.time')} type="time" value={p.time} onChange={(time) => put('schedule', { time })} />
          <NumField label={L('schedule.leadMinutes')} hint="La ricerca comincia questi minuti prima, per finire in tempo." min={0} max={180} value={p.leadMinutes} onChange={(leadMinutes) => put('schedule', { leadMinutes })} />
          <TextField label={L('schedule.timezone')} hint="Per esempio Europe/Rome." list="fusi-orari" autoComplete="off" value={p.timezone} onChange={(timezone) => put('schedule', { timezone })} />
          <datalist id="fusi-orari">{TIMEZONES.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <Checks legend={L('schedule.weekdays')} options={WEEKDAY_OPTIONS} value={p.weekdays} onChange={(weekdays) => put('schedule', { weekdays })} />
        <Check label={L('schedule.serverReport')} checked={p.serverReport} onChange={(serverReport) => put('schedule', { serverReport })} />
        <p className="sub">Se lo accendi, alle ore scelte GitHub riceve criteri, annunci e candidature, calcola il report e lo rimanda al sito senza conservarli. Spento, il report si prepara quando apri Vaglio.</p>
        {p.enabled && p.weekdays.length === 0 && <p className="hint">Senza giorni scelti la ricerca automatica non parte mai.</p>}
      </Panel>
      <Panel title="Report e verifiche">
        <div className="fields">
          <NumField label={L('search.dailyTarget')} hint="Da 1 a 100. Se non ce ne sono abbastanza, il report lo dice." min={1} max={100} value={s.search.dailyTarget} onChange={(dailyTarget) => put('search', { dailyTarget })} />
          <NumField label={L('verification.ttlHours')} hint="Passato questo tempo, un annuncio va ricontrollato prima di dirlo aperto." min={1} max={720} value={s.verification.ttlHours} onChange={(ttlHours) => put('verification', { ttlHours })} />
        </div>
        <Check label="Se le confermate non bastano, riempi il report con quelle da chiarire" checked={s.search.includeClarification} onChange={(includeClarification) => put('search', { includeClarification })} />
      </Panel>
    </>
  );
}

/* ---------- dati: esporta, importa, cancella ---------- */

const importedApplication = z.object({
  employer: z.string().trim().min(1).max(200),
  title: z.string().trim().max(300).default(''),
  status: z.enum(APPLICATION_STATUSES),
  date: z.string().regex(/^\d{4}-\d\d-\d\d$/).or(z.literal('')).nullish(),
  note: z.string().trim().max(2000).default(''),
});
const importedSource = z.object({
  kind: z.enum([...SOURCE_KINDS, 'adzuna', 'jooble']),
  token: z.string().trim().max(600),
  name: z.string().trim().min(1).max(120),
  recruiter: z.boolean().default(false),
}).refine((s) => (isAggregator(s.kind) ? s.token.startsWith('{') : /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(s.token)), { path: ['token'] });
interface Plan {
  file: string;
  settings: Settings | null;
  applications: z.infer<typeof importedApplication>[];
  sources: z.infer<typeof importedSource>[];
}

function readImport(file: string, text: string): Plan {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('Il file non è un JSON leggibile.'); }
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!isObject(data)) throw new Error('Il file non ha la forma attesa.');
  const wrapped = 'settings' in data || 'applications' in data || 'sources' in data;
  const raw = wrapped ? data.settings : data;
  const known = Object.keys(defaultSettings()).filter((k) => k !== 'schemaVersion');
  let settings: Settings | null = null;
  // un file esportato senza criteri salvati ha un oggetto vuoto: non deve azzerare quelli attuali
  if (raw != null && !(wrapped && isObject(raw) && !Object.keys(raw).length)) {
    if (!isObject(raw) || !known.some((k) => k in raw)) throw new Error('Nel file non riconosco dei criteri di Vaglio.');
    const r = settingsSchema.safeParse(raw);
    if (!r.success) throw new Error(`Criteri non validi. ${r.error.issues.slice(0, 5).map(describe).join('. ')}.`);
    settings = r.data;
  }
  const list = <T,>(value: unknown, schema: z.ZodType<T>, what: string): T[] => {
    if (value == null) return [];
    if (!Array.isArray(value)) throw new Error(`L'elenco delle ${what} non ha la forma attesa.`);
    return value.map((v, i) => {
      const r = schema.safeParse(v);
      if (!r.success) throw new Error(`Controlla la voce ${i + 1} delle ${what}: campo ${r.error.issues[0]!.path.join('.') || 'intero'} non valido.`);
      return r.data;
    });
  };
  const plan = { file, settings, applications: wrapped ? list(data.applications, importedApplication, 'candidature') : [], sources: wrapped ? list(data.sources, importedSource, 'fonti') : [] };
  if (!plan.settings && !plan.applications.length && !plan.sources.length) throw new Error('Nel file non c\'è niente da importare.');
  return plan;
}

const changedFields = (a: Settings, b: Settings): string[] => (Object.keys(FIELDS) as FieldKey[]).filter((key) => {
  const get = (s: Settings) => JSON.stringify(key.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], s));
  return get(a) !== get(b);
}).map((key) => `${TABS.find((t) => t[0] === FIELDS[key][0])![1]}: ${L(key)}`);

function Dati({ dirty, onReplaced }: { dirty: boolean; onReplaced: () => void }) {
  const app = useApp();
  const demo = app.backend.demo;
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [confirm, setConfirm] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const forget = () => { setPlan(null); if (fileInput.current) fileInput.current.value = ''; };
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    setPlan(null); setError(''); setResult([]);
    if (!f) return;
    try {
      if (f.size > 2_000_000) throw new Error('Il file è troppo grande.');
      setPlan(readImport(f.name, await f.text()));
    } catch (err) { setError((err as Error).message); }
  };

  const apply = async () => {
    const p = plan!;
    setWorking(true); setError(''); setResult([]);
    const lines: string[] = [];
    if (p.settings) {
      if (!(await app.saveSettings(p.settings))) { setError('I criteri non sono stati salvati e non è stato importato altro.'); setWorking(false); return; }
      onReplaced();
      lines.push('Criteri importati.');
    }
    if (p.applications.length) {
      const same = (x: { employer: string; title: string; status: string; date?: string | null; note: string }) => JSON.stringify([x.employer, x.title, x.status, x.date || '', x.note]);
      const have = new Set(app.server.applications.map(same));
      let done = 0, skipped = 0;
      const failed: string[] = [];
      for (const a of p.applications) {
        if (have.has(same(a))) skipped++;
        else if (await app.act('candidatura', { ...a, date: a.date || '' })) done++;
        else failed.push(a.employer);
      }
      lines.push(`Candidature aggiunte: ${done}.${skipped ? ` Già presenti: ${skipped}.` : ''}${failed.length ? ` Non riuscite: ${failed.join(', ')}.` : ''}`);
    }
    if (p.sources.length && demo) lines.push('Le fonti non si possono importare nella demo.');
    else if (p.sources.length) {
      const have = new Set(app.server.sources.map((s) => `${s.kind}/${s.token}`));
      let done = 0, skipped = 0;
      const failed: string[] = [];
      for (const s of p.sources) {
        if (have.has(`${s.kind}/${s.token}`)) skipped++;
        else if (await app.act('fonte', s)) done++;
        else failed.push(s.name);
      }
      lines.push(`Fonti aggiunte: ${done}.${skipped ? ` Già presenti: ${skipped}.` : ''}${failed.length ? ` Non riuscite (la bacheca non risponde o il codice è sbagliato): ${failed.join(', ')}.` : ''}`);
    }
    setResult(lines); forget(); setWorking(false);
  };

  const erase = async () => {
    setWorking(true);
    if (await app.act('cancella-tutto', { confirm: 'CANCELLA' }, 'Tutti i tuoi dati di Vaglio sono stati cancellati.')) { onReplaced(); setConfirm(''); setResult([]); }
    setWorking(false);
  };

  const changes = plan?.settings ? changedFields(app.saved, plan.settings) : [];
  return (
    <>
      {error && <p className="callout is-error" role="alert">{error}</p>}
      <Panel title="Esporta">
        <p className="sub">I criteri sono quelli salvati. «Tutto» comprende anche annunci, candidature, fonti e report. I file contengono dati personali: conservali con cura.</p>
        <div className="row">
          <button type="button" onClick={() => { void app.exportData('criteri'); }}>Esporta solo i criteri</button>
          <button type="button" onClick={() => { void app.exportData('tutto'); }}>Esporta tutto</button>
        </div>
      </Panel>

      <Panel title="Importa">
        <p className="sub">Puoi caricare un file JSON di criteri, candidature e fonti, anche esportato da Vaglio. Annunci e report non si importano.</p>
        <Field label="File da importare"><input ref={fileInput} type="file" accept=".json,application/json" disabled={working} onChange={pick} /></Field>
        {plan && (
          <div className="form" role="group" aria-label="Anteprima dell'importazione">
            <h3>Cosa c'è in {plan.file}</h3>
            {plan.settings && (
              <>
                <p>Criteri: sostituiscono tutti quelli attuali; ciò che il file non indica torna al valore iniziale. {changes.length ? `Cambiano ${changes.length} campi:` : 'Sono uguali a quelli attuali.'}</p>
                {changes.length > 0 && <ul>{changes.map((c) => <li key={c}>{c}</li>)}</ul>}
                {dirty && <p className="callout">Hai modifiche non salvate: importando i criteri le perdi.</p>}
              </>
            )}
            {plan.applications.length > 0 && <p>Candidature: {plan.applications.length} ({plan.applications.slice(0, 5).map((a) => a.employer).join(', ')}{plan.applications.length > 5 ? ' e altre' : ''}). Si aggiungono a quelle che hai.</p>}
            {plan.sources.length > 0 && <p>Fonti: {plan.sources.length} ({plan.sources.slice(0, 5).map((x) => x.name).join(', ')}{plan.sources.length > 5 ? ' e altre' : ''}). {demo ? 'Nella demo non si possono importare.' : 'Si aggiungono solo quelle che rispondono.'}</p>}
            <div className="row">
              <button type="button" className="primary" disabled={working} onClick={apply}>{working ? 'Importo…' : 'Conferma e importa'}</button>
              <button type="button" disabled={working} onClick={forget}>Non importare</button>
            </div>
          </div>
        )}
        <div role="status">{result.map((r) => <p key={r}>{r}</p>)}</div>
      </Panel>

      <Panel title="Cancella tutto">
        <p className="sub">Elimina per sempre criteri, annunci, candidature, fonti, report e aspetto. Non si può annullare: se vuoi una copia, esporta prima. La password di accesso resta.</p>
        {demo && <p className="hint">Non disponibile nella demo.</p>}
        <Field label="Per confermare scrivi CANCELLA"><input value={confirm} disabled={demo} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <div className="row"><button type="button" className="danger" disabled={demo || working || confirm !== 'CANCELLA'} onClick={erase}>Cancella tutti i miei dati</button></div>
      </Panel>
    </>
  );
}

/* ---------- schermata ---------- */

interface Draft { base: string; draft: Settings }
/** La bozza non salvata sopravvive se si va in un'altra pagina e si torna. */
let kept: (Draft & { backend: Backend }) | null = null;
// vale anche se nel frattempo si è passati a un'altra pagina dell'app
if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (kept) e.preventDefault(); });

export function Criteri({ section }: { section?: string }) {
  const app = useApp();
  const ui = useUi();
  const tab: Tab = TABS.find((t) => t[0] === section)?.[0] ?? 'profilo';
  // qui si modificano i criteri salvati, non quelli eventualmente in prova
  const base = JSON.stringify(app.saved);
  const [edit, setEdit] = useState<Draft | null>(() => (kept?.backend === app.backend ? kept : null));
  const [saving, setSaving] = useState(false);
  // se i criteri salvati cambiano, la bozza nata sui vecchi non vale più
  const s = edit?.base === base ? edit.draft : app.saved;
  const dirty = JSON.stringify(s) !== base;

  const set: Edit['set'] = (fn) => setEdit((prev) => ({ base, draft: fn(prev?.base === base ? prev.draft : app.saved) }));
  const put: Edit['put'] = (k, patch) => set((x) => ({ ...x, [k]: { ...x[k], ...patch } }));
  const reset = () => { kept = null; setEdit(null); };

  useEffect(() => { kept = edit && dirty ? { ...edit, backend: app.backend } : null; }, [edit, dirty, app.backend]);
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab]);

  const parsed = settingsSchema.safeParse(clean(s));
  const issues = dirty && !parsed.success ? parsed.error.issues : [];
  const save = async () => {
    setSaving(true);
    if (await app.saveSettings(clean(s))) reset();
    setSaving(false);
  };

  const props: Edit = { s, set, put };
  const View = { profilo: Profilo, ruoli: Ruoli, datori: Datori, compenso: Compenso, lavoro: Lavoro, tragitto: Tragitto, punteggio: Punteggio, ricerca: Ricerca };
  const Current = tab === 'dati' ? null : View[tab];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Criteri</h1>
          <p className="sub">Quello che salvi qui decide cosa passa nel setaccio.</p>
        </div>
        <button type="button" onClick={() => ui.setTrialOpen(true)}><Icon name="flask" size={18} />Prova senza salvare</button>
      </div>
      <div className="settings">
      <nav className="tabs" aria-label="Gruppi di criteri" ref={tabs}>
        {TABS.map(([id, label]) => <a key={id} href={`#/criteri/${id}`} aria-current={tab === id ? 'page' : undefined}>{label}</a>)}
      </nav>
      <div className="settings-body">
      {Current ? <Current {...props} /> : <Dati dirty={dirty} onReplaced={reset} />}

      {issues.length > 0 && (
        <div className="panel" role="alert">
          <h2>Da correggere prima di salvare</h2>
          <ul>
            {issues.slice(0, 8).map((i, n) => <li key={n}><a href={`#/criteri/${where(i.path).tab}`}>{describe(i)}</a></li>)}
          </ul>
        </div>
      )}
      <div className={`savebar${dirty ? ' is-dirty' : ''}`}>
        <span role="status" style={{ marginRight: 'auto' }}>{dirty ? 'Modifiche non salvate' : 'Nessuna modifica da salvare'}</span>
        {dirty && (
          <>
            <button type="button" disabled={saving} onClick={reset}>Annulla modifiche</button>
            <button type="button" className="primary" disabled={saving || issues.length > 0} onClick={save}>{saving ? 'Salvo…' : 'Salva criteri'}</button>
          </>
        )}
      </div>
      </div>
      </div>
    </>
  );
}
