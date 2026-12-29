import { useState, type FormEvent, type MouseEvent } from 'react';
import { agenda, applicationStats, isClosed, nextSteps, type Application, type Step } from '../../domain/applications.ts';
import { APPLICATION_STATUSES, SENT_STATUSES, STATUS_LABEL, type ApplicationStatus } from '../../domain/types.ts';
import { useContextMenu } from '../ContextMenu.tsx';
import { usePointerDrag } from '../drag.tsx';
import { ago, newId, useApplications } from '../followup.ts';
import { Icon } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { Empty, Field, day } from '../ui.tsx';
import { go, useUi } from '../ui-state.tsx';
import { Candidatura } from './Candidatura.tsx';
import '../candidature.css';

/** Le colonne sempre in vista; le altre compaiono solo se hanno qualcosa. */
const PIPELINE: ApplicationStatus[] = ['saved', 'ready', 'applied', 'interview', 'offer', 'rejected'];

export const StatusSelect = ({ value, onChange }: { value: ApplicationStatus; onChange: (v: ApplicationStatus) => void }) => (
  <select value={value} onChange={(e) => onChange(e.target.value as ApplicationStatus)}>
    {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
  </select>
);

export const URGENCY_LABEL = { late: 'In ritardo', today: 'Oggi', soon: 'In programma', later: 'Più avanti' } as const;
export const StepChip = ({ step }: { step: Step }) => (
  <span className={`step-chip is-${step.urgency}`}>
    <span className="sr-only">Prossimo passo ({URGENCY_LABEL[step.urgency]}): </span>
    {step.urgency === 'late' && <strong>In ritardo: </strong>}{step.urgency === 'today' && <strong>Oggi: </strong>}
    {step.text}{step.due && step.urgency !== 'late' && step.urgency !== 'today' && step.kind !== 'interview' ? `, ${day(step.due)}` : ''}
  </span>
);

export function Candidature({ id }: { id?: string }) {
  return id ? <Candidatura key={id} id={id} /> : <Elenco />;
}

const readView = () => { try { return localStorage.getItem('vaglio.candidature') === 'elenco' ? 'elenco' : 'bacheca'; } catch { return 'bacheca'; } };

function Elenco() {
  const app = useApp();
  const ui = useUi();
  const data = useApplications();
  const { applications, context, employerOf } = data;
  const [view, setView] = useState<'bacheca' | 'elenco'>(readView);
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useState(false);
  const choose = (v: 'bacheca' | 'elenco') => { setView(v); try { localStorage.setItem('vaglio.candidature', v); } catch { /* memoria non disponibile */ } };

  const q = search.trim().toLowerCase();
  const shown = applications.filter((a) => !q || `${a.title} ${employerOf(a)} ${a.followUp.contact}`.toLowerCase().includes(q));
  const stats = applicationStats(applications);

  const moveTo = (a: Application, status: ApplicationStatus) => {
    if (a.status === status) return;
    void app.logStatus({ opportunityId: data.listingOf(a)?.id ?? null, employer: a.employer, title: a.title }, status, `${a.title || employerOf(a)}: ora in «${STATUS_LABEL[status]}».`);
  };
  const drag = usePointerDrag('data-column', (key, column) => {
    const a = applications.find((x) => x.id === key);
    if (a) moveTo(a, column as ApplicationStatus);
  });
  const actions = useContextMenu('Azioni sulla candidatura');
  const onMenu = (e: MouseEvent, a: Application) => actions.show(e, [
    { items: [{ id: 'candidatura-apri', label: 'Apri la scheda', icon: 'report', run: () => go(`candidature/${a.id}`) }] },
    { label: 'Sposta in', items: APPLICATION_STATUSES.map((s) => ({ id: `candidatura-${s}`, label: STATUS_LABEL[s], icon: 'board' as const, check: 'radio' as const, pressed: a.status === s, run: () => moveTo(a, s) })) },
  ]);
  const columns = APPLICATION_STATUSES.filter((s) => PIPELINE.includes(s) || shown.some((a) => a.status === s));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Candidature</h1>
          <p className="sub">È il tuo registro: Vaglio non invia candidature e non contatta nessuno. Quello che segni qui lo hai fatto tu.</p>
        </div>
      </div>

      {applications.length > 0 && (
        <dl className="app-stats">
          <div><dt>Aperte</dt><dd>{stats.open}</dd></div>
          <div><dt>Inviate</dt><dd>{stats.sent}</dd></div>
          <div><dt>Con risposta</dt><dd>{stats.answered}<small> su {stats.sent}</small></dd></div>
          <div><dt>Colloqui</dt><dd>{stats.interviews}</dd></div>
          <div><dt>Offerte</dt><dd>{stats.offers}</dd></div>
        </dl>
      )}

      {applications.length > 0 && <Agenda />}

      <AddForm />

      {applications.length === 0 ? (
        <Empty title="Nessuna candidatura segnata"><p>Aggiungine una qui sopra, oppure segnala dalla scheda di un annuncio.</p></Empty>
      ) : (
        <>
          <div className="row app-toolbar">
            <div className="segmented" role="group" aria-label="Come vederle">
              <button type="button" aria-pressed={view === 'bacheca'} onClick={() => choose('bacheca')}>Bacheca</button>
              <button type="button" aria-pressed={view === 'elenco'} onClick={() => choose('elenco')}>Elenco</button>
            </div>
            <input type="search" aria-label="Cerca tra le candidature" placeholder="Cerca ruolo, datore, contatto" value={search} onChange={(e) => setSearch(e.target.value)} />
            {view === 'elenco' && (
              <label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /><span>Mostra anche le chiuse</span></label>
            )}
          </div>

          {shown.length === 0 ? <Empty title="Nessuna candidatura con queste parole" /> : view === 'bacheca' ? (
            <>
              <p className="hint">Trascina una candidatura dalla maniglia in un'altra colonna, oppure usa «Sposta in».</p>
              <div className={`board${drag.dragging ? ' is-dragging' : ''}`} data-autoscroll tabIndex={0} role="region" aria-label="Candidature per stato">
                {columns.map((status) => {
                  const mine = shown.filter((a) => a.status === status);
                  return (
                    <section key={status} className={`column${mine.length ? '' : ' is-empty'}${drag.dragging && drag.over === status ? ' target' : ''}`} data-column={status} aria-labelledby={`stato-${status}`}>
                      <h2 id={`stato-${status}`}>{STATUS_LABEL[status]} <span>{mine.length}</span></h2>
                      {mine.map((a) => (
                        <Ticket
                          key={a.id} a={a} dragging={drag.dragging === a.id}
                          onHandle={(e) => drag.start(e, a.id, a.title || employerOf(a))}
                          onMove={(s) => { moveTo(a, s); ui.announce(`Spostata in ${STATUS_LABEL[s]}`); }}
                          onMenu={onMenu}
                        />
                      ))}
                      {!mine.length && <p className="column-none">Vuota</p>}
                    </section>
                  );
                })}
              </div>
            </>
          ) : (
            <Rows list={shown.filter((a) => closed || q || !isClosed(a.status))} context={context} onMenu={onMenu} />
          )}
        </>
      )}
      {drag.ghost}
      {actions.menu}
    </>
  );
}

/** Ciò che chiede attenzione adesso: ogni voce si può aprire, chiudere o rimandare senza cambiare pagina. */
function Agenda() {
  const app = useApp();
  const { applications, context, employerOf, today } = useApplications();
  const [saving, setSaving] = useState(false);
  const [all, setAll] = useState(false);
  const items = agenda(applications, context);
  const shown = all ? items : items.slice(0, 5);
  const days = app.saved.applications.followUpDays;

  const write = async (a: Application, patch: Partial<Application['followUp']>, ok: string) => {
    setSaving(true);
    await app.act('seguito', { key: a.keys[0], data: { ...a.followUp, ...patch }, old: a.keys.slice(1) }, ok);
    setSaving(false);
  };
  const later = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);

  return (
    <section className="panel" aria-labelledby="da-fare">
      <div className="agenda-head">
        <h2 id="da-fare">Da fare <span className="count">{items.length}</span></h2>
        <label className="inline">
          Sollecito dopo
          <select value={days} onChange={(e) => { void app.saveSettings({ ...app.saved, applications: { ...app.saved.applications, followUpDays: Number(e.target.value) } }); }}>
            {[...new Set([5, 7, 10, 14, 21, 30, days])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} giorni</option>)}
          </select>
        </label>
      </div>
      {items.length === 0 ? <p className="hint">Niente che chieda attenzione adesso.</p> : (
        <ul className="agenda">
          {shown.map(({ app: a, step }) => (
            <li key={`${a.id}-${step.kind}`}>
              <div>
                <StepChip step={step} />
                <p><a href={`#/candidature/${a.id}`}>{a.title || 'Ruolo non indicato'}<span className="hint">, {employerOf(a)}</span></a></p>
              </div>
              <div className="row">
                {step.kind === 'mine' ? (
                  <button type="button" className="small" disabled={saving} onClick={() => {
                    void write(a, { nextStep: null, activities: [...a.followUp.activities, { id: newId(), kind: 'note' as const, date: today, text: `Fatto: ${step.text}` }].slice(-200) }, 'Segnato come fatto.');
                  }}><Icon name="check" size={16} />Fatto<span className="sr-only">: {step.text}</span></button>
                ) : step.kind !== 'interview' && step.kind !== 'closed' && step.kind !== 'changed' && (
                  <button type="button" className="small" disabled={saving} onClick={() => { void write(a, { snoozedUntil: later(today) }, 'Rimandato di 3 giorni.'); }}>
                    Fra 3 giorni<span className="sr-only">: {step.text}, {a.title}</span>
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > 5 && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Mostra meno' : `Mostra tutte (${items.length})`}</button>}
    </section>
  );
}

function since(a: Application, today: string): string {
  if (a.status === 'applied' && a.sentOn) return `Inviata ${ago(a.sentOn, today)}`;
  return a.statusSince ? `${STATUS_LABEL[a.status]}: ${ago(a.statusSince, today)}` : STATUS_LABEL[a.status];
}

function Ticket({ a, dragging, onHandle, onMove, onMenu }: { a: Application; dragging: boolean; onHandle: (e: React.PointerEvent) => void; onMove: (s: ApplicationStatus) => void; onMenu: (e: MouseEvent, a: Application) => void }) {
  const { context, employerOf, openQuestions, today } = useApplications();
  const employer = employerOf(a);
  const name = `${a.title || 'ruolo non indicato'}, ${employer}`;
  const step = nextSteps(a, context(a))[0];
  const open = openQuestions(a);
  return (
    <article className={`ticket${dragging ? ' dragging' : ''}`} onContextMenu={(e) => onMenu(e, a)}>
      <div className="ticket-head">
        <div>
          <h3><a href={`#/candidature/${a.id}`}>{a.title || 'Ruolo non indicato'}</a></h3>
          <p>{employer}</p>
        </div>
        <span className="handle icon-button" aria-hidden="true" title="Trascina" onPointerDown={onHandle}><Icon name="grip" size={18} /></span>
      </div>
      <p className="hint">{since(a, today)}</p>
      {step && <StepChip step={step} />}
      {open > 0 && step?.kind !== 'questions' && !isClosed(a.status) && !SENT_STATUSES.includes(a.status) && <p className="hint">{open} da chiarire</p>}
      <label className="pick">
        <span>Sposta in<span className="sr-only">: {name}</span></span>
        <StatusSelect value={a.status} onChange={onMove} />
      </label>
    </article>
  );
}

function Rows({ list, context, onMenu }: { list: Application[]; context: ReturnType<typeof useApplications>['context']; onMenu: (e: MouseEvent, a: Application) => void }) {
  const { employerOf, today } = useApplications();
  if (!list.length) return <Empty title="Nessuna candidatura aperta" />;
  // prima quelle con qualcosa da fare, poi le più recenti
  const rank = { late: 0, today: 1, soon: 2, later: 3 };
  const rows = list.map((a) => ({ a, step: nextSteps(a, context(a))[0] }))
    .sort((x, y) => (x.step ? rank[x.step.urgency] : 4) - (y.step ? rank[y.step.urgency] : 4));
  return (
    <ul className="app-rows">
      {rows.map(({ a, step }) => (
        <li key={a.id} onContextMenu={(e) => onMenu(e, a)}>
          <a href={`#/candidature/${a.id}`}>
            <span className="app-row-main"><strong>{a.title || 'Ruolo non indicato'}</strong><span className="hint">{employerOf(a)}</span></span>
            <span className="app-row-state"><span className="tag">{STATUS_LABEL[a.status]}</span><span className="hint">{since(a, today)}</span></span>
            <span className="app-row-step">{step && <StepChip step={step} />}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function AddForm() {
  const app = useApp();
  const empty = { employer: '', title: '', status: 'applied' as ApplicationStatus, date: '', note: '' };
  const [v, setV] = useState(empty);
  const [saving, setSaving] = useState(false);
  const put = (patch: Partial<typeof empty>) => setV((x) => ({ ...x, ...patch }));
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const ok = await app.act('candidatura', { ...v, employer: v.employer.trim(), title: v.title.trim() }, 'Candidatura aggiunta.');
    setSaving(false);
    if (ok) setV(empty);
  };
  return (
    <details className="panel">
      <summary>Aggiungi una candidatura fatta altrove o passata</summary>
      <form className="form" onSubmit={add}>
        <div className="fields">
          <Field label="Datore"><input required maxLength={200} value={v.employer} onChange={(e) => put({ employer: e.target.value })} /></Field>
          <Field label="Ruolo" hint="Facoltativo. Senza ruolo, uno stato da riconciliare vale per tutti gli annunci di quel datore."><input maxLength={300} value={v.title} onChange={(e) => put({ title: e.target.value })} /></Field>
          <Field label="Stato" hint="Se non ricordi com'è andata, scegli «Stato da riconciliare»."><StatusSelect value={v.status} onChange={(status) => put({ status })} /></Field>
          <Field label="Data" hint="Puoi lasciarla vuota se non la ricordi."><input type="date" value={v.date} onChange={(e) => put({ date: e.target.value })} /></Field>
        </div>
        <Field label="Nota"><textarea maxLength={2000} value={v.note} onChange={(e) => put({ note: e.target.value })} /></Field>
        <div className="row"><button className="primary" disabled={saving}>Aggiungi</button></div>
      </form>
    </details>
  );
}
