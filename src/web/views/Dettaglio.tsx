import { useState, type FormEvent } from 'react';
import { effectiveEmployer, effectiveSalary, formatSalary, workModeLabel } from '../../domain/assess.ts';
import { operatorList } from '../../domain/commute.ts';
import { destinationText } from '../../domain/model.ts';
import {
  APPLICATION_STATUSES, SENT_STATUSES, STATUS_LABEL,
  type ApplicationStatus, type ContractKind, type Destination, type DirectionCheck, type Gate, type Opportunity, type Overrides,
} from '../../domain/types.ts';
import { useCommands } from '../commands.ts';
import { useListingFollowUp } from '../followup.ts';
import { Icon } from '../icons.tsx';
import { RecruiterQuestions } from '../RecruiterQuestions.tsx';
import { CommandButton } from '../Ribbon.tsx';
import { tidy } from '../sieve.ts';
import { useApp, type Place } from '../store.tsx';
import { Empty, Field, Grain, Mark, MeshPath, SourceBadge, commuteShort, day, when } from '../ui.tsx';

const CONTRACT: Record<ContractKind, string> = { permanent: 'Tempo indeterminato', fixed_term: 'Tempo determinato', freelance: 'Partita IVA', internship: 'Stage' };
const GATE_STATE: Record<Gate['state'], [string, string]> = { pass: ['✓', 'Superato'], fail: ['✕', 'Non superato'], unknown: ['?', 'Da chiarire'] };
const VERDICT: Record<DirectionCheck['verdict'], string> = { pass: '✓ Nei limiti', borderline: '≈ Al limite', fail: '✕ Oltre i limiti', unknown: '? Non verificato' };
const MODE: Record<string, string> = { rail: 'treno', longdistance: 'Frecce/Intercity', subway: 'metro', tram: 'tram', bus: 'autobus', ferry: 'traghetto', coach: 'pullman' };

export function Dettaglio({ id }: { id: string }) {
  const app = useApp();
  const o = app.opportunities.find((x) => x.id === id);
  if (!o) {
    return (
      <Empty title="Annuncio non trovato">
        <p>Forse è stato tolto. <a href="#/annunci">Torna agli annunci</a>.</p>
      </Empty>
    );
  }
  return <Sheet key={o.id} o={o} />;
}

function Sheet({ o }: { o: Opportunity }) {
  const app = useApp();
  const tz = app.settings.schedule.timezone;
  const a = o.assessment;
  const employer = effectiveEmployer(o);
  const duplicate = o.possibleDuplicateOf ? app.opportunities.find((x) => x.id === o.possibleDuplicateOf) : null;
  const passed = a.gates.filter((g) => g.state === 'pass');

  return (
    <>
      <p className="back"><a href="#/annunci">Torna agli annunci</a></p>
      <header className="sheet-head">
        <Grain o={o} size={64} />
        <div className="sheet-title">
          <h1>{o.listing.title}</h1>
          <p className="sheet-who">{employer ?? 'Datore anonimo'}, {o.overrides.location ?? o.listing.location ?? 'sede da confermare'}</p>
          <div className="tags">
            <Mark group={a.group} />
            <SourceBadge provider={o.listing.provider} />
            {o.applicationStatus && <span className="tag">{STATUS_LABEL[o.applicationStatus]}</span>}
            <span className="tag">Coerenza {a.score} su 100</span>
          </div>
        </div>
        <Actions />
      </header>
      <p className="hint">{o.verification.note || 'Nessuna nota di verifica'} (verifica: {when(o.verification.checkedAt, tz)})</p>

      {duplicate && (
        <p className="callout">
          Forse è un doppione di <a href={`#/annuncio/${duplicate.id}`}>{duplicate.listing.title}</a>: controlla prima di candidarti.
        </p>
      )}

      <dl className="keyfacts">
        <div><dt>RAL</dt><dd>{formatSalary(effectiveSalary(o))}</dd></div>
        <div><dt>Lavoro</dt><dd>{workModeLabel(o)}</dd></div>
        <div><dt>Andata e ritorno</dt><dd>{commuteShort(o)}</dd></div>
        <div><dt>Pubblicato</dt><dd>{o.listing.publishedAt ? day(o.listing.publishedAt) : 'data non disponibile'}</dd></div>
      </dl>

      <section className="path-block" aria-labelledby="percorso">
        <h2 id="percorso">Il suo percorso nel setaccio</h2>
        <MeshPath o={o} />
      </section>

      <div className="detail">
        <div className="stack">
          <section className="panel" aria-labelledby="in-breve">
            <h2 id="in-breve">In breve</h2>
            <div className="pros-cons">
              <div>
                <h3>Perché considerarlo</h3>
                <ul>
                  <li>Coerenza con i tuoi criteri: {a.score} su 100 (non è la probabilità di essere assunti)</li>
                  {a.matched.length > 0 && <li>Competenze che hai e che l'annuncio cita: {a.matched.join(', ')}</li>}
                  {passed.length > 0 && <li>Criteri superati: {passed.map((g) => g.label).join(', ')}</li>}
                </ul>
              </div>
              <div>
                <h3>Cosa manca o non torna</h3>
                {a.missing.length + a.reasons.length === 0 ? <p>Niente di rilevante rispetto ai tuoi criteri.</p> : (
                  <ul>
                    {a.missing.length > 0 && <li>Ti manca: {a.missing.join(', ')}</li>}
                    {a.reasons.map((r, i) => <li key={i}>{tidy(r)}</li>)}
                  </ul>
                )}
              </div>
            </div>
            <h3>Come è stato verificato</h3>
            <ul>
              <li>{o.verification.note || 'Apertura non verificata'}, il {when(o.verification.checkedAt, tz)}</li>
              <li>Pubblicato: {o.listing.publishedAt ? day(o.listing.publishedAt) : 'data non disponibile'}; visto per la prima volta: {day(o.firstSeenAt)}</li>
              {o.overrides.history?.length ? <li>Contiene correzioni fatte a mano</li> : null}
            </ul>
          </section>
          <Gates gates={a.gates} />
          <RecruiterQuestions o={o} />
          <Commute o={o} />
          <Changes o={o} />
          <section className="panel" aria-labelledby="testo">
            <h2 id="testo">Testo dell'annuncio</h2>
            <div className="text" tabIndex={0} role="region" aria-label="Testo completo dell'annuncio">{o.listing.description || 'Testo non disponibile.'}</div>
          </section>
        </div>
        <div className="stack">
          <Application key={o.applicationStatus ?? ''} o={o} />
          <Corrections key={o.overrides.history?.length ?? 0} o={o} />
        </div>
      </div>
    </>
  );
}

/** Le stesse azioni della barra dei comandi, accanto al titolo. */
function Actions() {
  const commands = useCommands();
  const off = ['annuncio-riverifica', 'annuncio-tragitto'].map((id) => commands.get(id)).filter((c) => c?.off);
  return (
    <div className="sheet-actions" role="group" aria-label="Azioni">
      <div className="row">
        {['annuncio-apri', 'annuncio-salva', 'annuncio-inviata', 'annuncio-riverifica', 'annuncio-elimina'].map((id) => commands.get(id) && <CommandButton key={id} c={commands.get(id)!} className={id === 'annuncio-apri' ? 'primary in-strip' : id === 'annuncio-salva' || id === 'annuncio-inviata' ? 'in-strip' : ''} />)}
      </div>
      {off.length > 0 && <p className="hint">{off.map((c) => `${c!.label}: ${c!.off!.toLowerCase()}.`).join(' ')}</p>}
    </div>
  );
}

function Gates({ gates }: { gates: Gate[] }) {
  const effect = (g: Gate) => (g.action === 'ignore' ? 'non conta per il giudizio' : g.state === 'pass' ? '' : g.action === 'exclude' ? "esclude l'annuncio" : 'da controllare');
  return (
    <section className="panel" aria-labelledby="criteri-annuncio">
      <h2 id="criteri-annuncio">Criterio per criterio</h2>
      <ul className="gates">
        {gates.map((g, i) => (
          <li key={`${g.id}-${i}`} className={`gate-${g.state}`}>
            <span aria-hidden="true">{GATE_STATE[g.state][0]}</span>
            <div>
              <strong>{g.label}</strong>: {GATE_STATE[g.state][1].toLowerCase()}{effect(g) && `, ${effect(g)}`}
              <p>{tidy(g.reason)}</p>
              {g.excerpt && <blockquote>{g.excerpt}</blockquote>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Commute({ o }: { o: Opportunity }) {
  const app = useApp();
  const { commute: cfg, schedule } = app.settings;
  const k = o.commute;
  const remote = (o.overrides.officeDays ?? o.extraction.officeDays.value) === 0;
  const ready = cfg.enabled && cfg.originLat != null && cfg.originLon != null;
  const time = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { timeZone: schedule.timezone, hour: '2-digit', minute: '2-digit' });
  const date = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  const minutes = (n: number | null) => (n == null ? '—' : `${n} min`);
  const lines = (c: DirectionCheck) => c.itinerary?.legs.filter((l) => l.mode !== 'walk')
    .map((l) => [MODE[l.mode] ?? l.mode, l.line, l.operator && `(${l.operator})`].filter(Boolean).join(' ')).join(', ') || '—';
  const checks = k ? [...k.checks].sort((x, y) => x.date.localeCompare(y.date) || (x.direction === y.direction ? 0 : x.direction === 'outbound' ? -1 : 1)) : [];

  return (
    <section className="panel" aria-labelledby="tragitto">
      <h2 id="tragitto">Tragitto</h2>
      {!ready ? (
        <Empty title={cfg.enabled ? 'Manca il punto di partenza' : 'Il tragitto è spento'}>
          <p><a href="#/criteri/tragitto">Impostalo nei criteri</a> per calcolare andata e ritorno.</p>
        </Empty>
      ) : (
        <>
          {k ? (
            <>
              <p>{tidy(k.summary)}</p>
              {k.destination && <p className="hint">Destinazione: {k.destination.label} (precisione: {k.destination.precision}). Fonte: {k.source}, calcolato il {when(k.checkedAt, schedule.timezone)}. Orari nel fuso {schedule.timezone}.</p>}
              {k.destination?.byName && !remote && <OfficePicker o={o} found={k.destination} />}
              <div className="scroll" tabIndex={0} role="region" aria-label="Tabella degli orari">
                <table className="times">
                  <thead>
                    <tr>
                      {['Giorno', 'Verso', 'Esito', 'Partenza', 'Arrivo', 'Totale', 'Viaggio', 'Attesa o anticipo', 'A piedi', 'Linee', 'Motivi'].map((h) => <th key={h} scope="col">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((c) => (
                      <tr key={`${c.date}-${c.direction}-${c.insteadOf ?? ''}`}>
                        <th scope="row">{date(c.date)}{c.insteadOf && <span className="cell-note">invece di {date(c.insteadOf)}</span>}</th>
                        <td>{c.direction === 'outbound' ? 'Andata' : 'Ritorno'}</td>
                        <td>{VERDICT[c.verdict]}{!!c.missing?.length && <span className="cell-note">mancano orari: {operatorList(c.missing)}</span>}</td>
                        <td>{c.itinerary ? time(c.itinerary.start) : '—'}</td>
                        <td>{c.itinerary ? time(c.itinerary.end) : '—'}</td>
                        <td>{minutes(c.totalMinutes)}{!!c.extraMinutes && c.totalMinutes != null && <span className="cell-note">{c.extraMinutes} aggiunti da te</span>}</td>
                        <td>{minutes(c.journeyMinutes)}</td>
                        <td>{minutes(c.waitMinutes)}</td>
                        <td>{minutes(c.walkMinutes)}</td>
                        <td className="long">{lines(c)}</td>
                        <td className="long">{c.reasons.join('; ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <p>{remote ? 'Lavoro da remoto: il tragitto non serve.' : 'Tragitto non ancora verificato.'}</p>
              {!remote && <OfficePicker o={o} />}
            </>
          )}
          {!remote && (
            <div className="row">
              <button type="button" disabled={!!app.busy || app.backend.demo} onClick={() => { void app.checkCommute(o.id); }}>{k ? 'Ricalcola il tragitto' : 'Calcola il tragitto'}</button>
              {app.backend.demo && <span className="hint">Nella demo i tragitti sono inventati.</span>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Sceglie il posto dell'ufficio cercandolo per nome o indirizzo, poi ricalcola il tragitto.
 * Con `found` (sede trovata dal nome del datore) chiede anche di controllarla.
 */
/** Una città o un quartiere non sono la sede: da lì non si misura nessun tragitto. */
const withoutAreas = <T extends { precision: string } | null>(found: T[] | null) => found && found.filter((p) => p?.precision !== 'zona');

function OfficePicker({ o, found }: { o: Opportunity; found?: Destination }) {
  const app = useApp();
  const [q, setQ] = useState(() => destinationText(o).slice(0, 200));
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  // il server usa il contatto salvato nei criteri
  const ready = app.saved.integrations.transitContact.trim().length >= 5;
  const off = app.backend.demo || !ready;
  const search = async () => {
    if (off || searching || q.trim().length < 3) return;
    setSearching(true);
    setPlaces(withoutAreas(await app.searchPlaces(q.trim())));
    setSearching(false);
  };
  const choose = async (p: { label: string; lat: number; lon: number }) => {
    const patch = { officeAddress: p.label.slice(0, 200), officeLat: p.lat, officeLon: p.lon };
    const at = new Date().toISOString();
    const history = [...(o.overrides.history ?? []), ...Object.entries(patch).map(([field, value]) => ({ at, field, value, note: 'Sede scelta dalla sezione Tragitto' }))];
    setPlaces(null);
    if (await app.act('correggi', { id: o.id, overrides: { ...o.overrides, ...patch, history } as Overrides, verifiedNow: false }, 'Sede salvata.')) await app.checkCommute(o.id);
  };
  const why = app.backend.demo ? 'La ricerca non è disponibile nella demo.'
    : !ready ? 'Per cercare serve il contatto per il servizio dei trasporti: scrivilo nei criteri, alla voce Tragitto.'
    : 'Scrivi il nome con la città, oppure un indirizzo.';

  return (
    <div className="form">
      {found && (
        <div className="callout">
          <p><strong>Controlla la sede.</strong> L'ho trovata cercando il nome del datore, non un indirizzo: potrebbe non essere l'ufficio di questo lavoro.{found.ambiguous && ' Con questo nome ci sono più posti.'}</p>
          <div className="row">
            <button type="button" disabled={!!app.busy || app.backend.demo} onClick={() => { void choose(found); }}>Sì, è questa</button>
          </div>
        </div>
      )}
      <Field label={found ? "Cerca il posto giusto" : "Dove si trova l'ufficio?"} hint={why}>
        <input type="search" value={q} maxLength={200} disabled={off} onChange={(e) => { setQ(e.target.value); setPlaces(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} />
      </Field>
      <div className="row">
        <button type="button" disabled={off || searching || q.trim().length < 3} onClick={() => { void search(); }}>{searching ? 'Cerco…' : 'Cerca la sede'}</button>
      </div>
      <p role="status" className="hint">{places ? (places.length ? 'Scegli il posto: il tragitto viene ricalcolato.' : 'Nessun posto preciso trovato: scrivi la via o il nome del palazzo, non solo la città.') : ''}</p>
      {places && places.length > 0 && (
        <div className="stack" role="group" aria-label="Posti trovati">
          {places.map((p, i) => <button key={i} type="button" disabled={!!app.busy} onClick={() => { void choose(p); }}>{p.label} ({p.precision})</button>)}
        </div>
      )}
    </div>
  );
}

function Changes({ o }: { o: Opportunity }) {
  if (!o.changes.length) return null;
  const value = (field: string, v: string) => (field === 'Contratto' ? CONTRACT[v as ContractKind] ?? v : v);
  return (
    <section className="panel" aria-labelledby="cambiamenti">
      <h2 id="cambiamenti">Cosa è cambiato</h2>
      <div className="scroll">
        <table>
          <thead><tr><th scope="col">Voce</th><th scope="col">Prima</th><th scope="col">Adesso</th><th scope="col">Quando</th></tr></thead>
          <tbody>
            {o.changes.map((c, i) => (
              <tr key={i}><th scope="row">{c.field}</th><td>{value(c.field, c.before)}</td><td>{value(c.field, c.after)}</td><td>{day(c.at)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

function Application({ o }: { o: Opportunity }) {
  const app = useApp();
  const [status, setStatus] = useState<ApplicationStatus>(o.applicationStatus ?? 'saved');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const history = app.server.applications.filter((x) => x.opportunityId === o.id).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  const { application } = useListingFollowUp(o);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    const ok = await app.act('candidatura', {
      opportunityId: o.id, employer: effectiveEmployer(o) ?? 'Datore anonimo', title: o.listing.title, status, date: date || null, note: note.trim(),
    }, 'Stato annotato.');
    setSending(false);
    setFailed(!ok);
    if (ok) setNote('');
  };

  return (
    <section className="panel" aria-labelledby="candidatura">
      <h2 id="candidatura">La tua candidatura</h2>
      <p className="sub">Vaglio non invia niente a nessuno: qui annoti solo a che punto sei.</p>
      {application && <p><a href={`#/candidature/${application.id}`}>Apri la scheda della candidatura</a></p>}
      <form className="form" onSubmit={submit}>
        <Field
          label="Stato"
          hint={SENT_STATUSES.includes(status) ? "Registra che hai già inviato tu la candidatura: l'annuncio non ti verrà più proposto." : undefined}
        >
          <select value={status} onChange={(e) => setStatus(e.target.value as ApplicationStatus)}>
            {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </Field>
        <Field label="Data"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Nota (facoltativa)"><textarea value={note} maxLength={2000} rows={3} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="row"><button type="submit" className="primary" disabled={sending}>Annota lo stato</button></div>
        {failed && <p role="alert">Non salvato: il motivo è nell'avviso in basso.</p>}
      </form>
      {history.length > 0 && (
        <ul>
          {history.map((x) => <li key={x.id}>{STATUS_LABEL[x.status]}, {x.date ? day(x.date) : 'data non indicata'}{x.note && `: ${x.note}`}</li>)}
        </ul>
      )}
    </section>
  );
}

const TEXT_FIELDS = { employer: 'Datore', location: 'Sede', officeAddress: "Indirizzo dell'ufficio" } as const;
const NUMBER_FIELDS = { salaryMin: 'RAL minima', salaryMax: 'RAL massima', officeDays: 'Giorni in ufficio', officeLat: 'Latitudine', officeLon: 'Longitudine' } as const;
const FIELD_LABEL: Record<string, string> = { ...TEXT_FIELDS, ...NUMBER_FIELDS, contract: 'Contratto', openConfirmed: 'Apertura confermata' };
type FieldName = keyof typeof TEXT_FIELDS | keyof typeof NUMBER_FIELDS | 'contract';
const FIELDS = [...Object.keys(TEXT_FIELDS), ...Object.keys(NUMBER_FIELDS), 'contract'] as FieldName[];

function Corrections({ o }: { o: Opportunity }) {
  const app = useApp();
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f, String(o.overrides[f] ?? '')])) as Record<FieldName, string>);
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const set = (f: FieldName, v: string) => setForm((x) => ({ ...x, [f]: v }));
  const bind = (f: FieldName) => ({ value: form[f], onChange: (e: { target: { value: string } }) => set(f, e.target.value) });

  const search = async () => {
    const q = form.officeAddress.trim();
    if (q.length < 3) { setError('Per cercare scrivi almeno tre caratteri di indirizzo.'); return; }
    setError('');
    setSearching(true);
    setPlaces(withoutAreas(await app.searchPlaces(q)));
    setSearching(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const why = note.trim();
    if (!why) { setError('Scrivi una nota: serve a ricordare perché hai corretto.'); return; }
    const next: Record<string, unknown> = { ...o.overrides };
    const changed: { field: string; value: unknown }[] = [];
    for (const f of FIELDS) {
      const raw = form[f].trim();
      let value: string | number | undefined;
      if (raw !== '') {
        if (f in NUMBER_FIELDS) {
          value = Number(raw.replace(',', '.'));
          if (!Number.isFinite(value)) { setError(`${FIELD_LABEL[f]}: scrivi un numero.`); return; }
          if (f === 'officeDays' && (!Number.isInteger(value) || value < 0 || value > 7)) { setError('Giorni in ufficio: un numero intero da 0 a 7.'); return; }
          if ((f === 'salaryMin' || f === 'salaryMax') && value < 0) { setError('La RAL non può essere negativa.'); return; }
          if (f === 'officeLat' && Math.abs(value) > 90) { setError('La latitudine va da -90 a 90.'); return; }
          if (f === 'officeLon' && Math.abs(value) > 180) { setError('La longitudine va da -180 a 180.'); return; }
        } else value = raw;
      }
      if (value === (o.overrides[f] ?? undefined)) continue;
      if (value === undefined) delete next[f]; else next[f] = value;
      changed.push({ field: f, value: value ?? null });
    }
    if ((next.officeLat == null) !== (next.officeLon == null)) { setError('Latitudine e longitudine vanno compilate insieme.'); return; }
    if (typeof next.salaryMin === 'number' && typeof next.salaryMax === 'number' && next.salaryMin > next.salaryMax) { setError('La RAL minima supera la massima.'); return; }
    if (checked) { next.openConfirmed = true; changed.push({ field: 'openConfirmed', value: true }); }
    if (!changed.length) { setError('Non hai cambiato niente.'); return; }
    const at = new Date().toISOString();
    next.history = [...(o.overrides.history ?? []), ...changed.map((c) => ({ at, ...c, note: why }))];
    setSending(true);
    const ok = await app.act('correggi', { id: o.id, overrides: next as Overrides, verifiedNow: checked }, 'Correzione salvata.');
    setSending(false);
    if (!ok) setError("Non salvata: il motivo è nell'avviso in basso.");
  };

  return (
    <section className="panel" aria-labelledby="correzioni">
      <h2 id="correzioni">Correggi i dati</h2>
      <p className="sub">Quello che scrivi qui vale più di ciò che è stato letto dall'annuncio. Svuota un campo per tornare al valore letto.</p>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Datore"><input {...bind('employer')} maxLength={200} /></Field>
        <Field label="Sede"><input {...bind('location')} maxLength={200} /></Field>
        <div className="fields">
          <Field label="RAL minima, lorda annua"><input type="number" min={0} step={500} {...bind('salaryMin')} /></Field>
          <Field label="RAL massima, lorda annua"><input type="number" min={0} step={500} {...bind('salaryMax')} /></Field>
          <Field label="Giorni in ufficio a settimana"><input type="number" min={0} max={7} step={1} {...bind('officeDays')} /></Field>
          <Field label="Contratto">
            <select {...bind('contract')}>
              <option value="">Come da annuncio</option>
              {Object.entries(CONTRACT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Indirizzo dell'ufficio" hint="Se cambi indirizzo, cercalo: così anche le coordinate si aggiornano.">
          <input value={form.officeAddress} maxLength={200} onChange={(e) => { setForm((x) => ({ ...x, officeAddress: e.target.value, officeLat: '', officeLon: '' })); setPlaces(null); }} />
        </Field>
        <div className="row">
          <button type="button" disabled={searching} onClick={() => { void search(); }}>{searching ? 'Cerco…' : "Cerca l'indirizzo"}</button>
        </div>
        {places && (places.length === 0
          ? <p role="status">Nessun indirizzo trovato.</p>
          : (
            <div className="stack" role="group" aria-label="Indirizzi trovati">
              {places.map((p, i) => (
                <button
                  key={i} type="button"
                  onClick={() => { setForm((x) => ({ ...x, officeAddress: p.label, officeLat: String(p.lat), officeLon: String(p.lon) })); setPlaces(null); }}
                >{p.label} ({p.precision})</button>
              ))}
            </div>
          ))}
        <div className="fields">
          <Field label="Latitudine"><input inputMode="decimal" {...bind('officeLat')} /></Field>
          <Field label="Longitudine"><input inputMode="decimal" {...bind('officeLon')} /></Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>Ho controllato adesso: l'annuncio è aperto</span>
        </label>
        <Field label="Nota: da dove viene la correzione"><textarea value={note} required rows={3} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
        {error && <p className="callout is-error" role="alert">{error}</p>}
        <div className="row"><button type="submit" className="primary" disabled={sending}>Salva la correzione</button></div>
      </form>
      {o.overrides.history?.length ? (
        <>
          <h3>Correzioni fatte</h3>
          <ul>
            {[...o.overrides.history].reverse().map((h, i) => (
              <li key={i}>
                {day(h.at)}, {FIELD_LABEL[h.field] ?? h.field}: {h.value === null || h.value === '' ? 'correzione rimossa' : h.value === true ? 'sì' : CONTRACT[h.value as ContractKind] ?? String(h.value)}. {h.note}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
