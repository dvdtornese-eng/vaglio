// Candidature, ricerca con le sue fonti, tragitti a confronto.
import { useId, useState } from 'react';
import type { Widget } from '../../domain/prefs.ts';
import { APPLICATION_STATUSES, STATUS_LABEL, type ApplicationStatus } from '../../domain/types.ts';
import { Icon } from '../icons.tsx';
import { employerName, isLive, worstMinutes } from '../sieve.ts';
import { useApp } from '../store.tsx';
import { Empty, SourceBadge, day, when } from '../ui.tsx';
import { applicationRows, officeDaysOf, type ApplicationRow } from './data.ts';
import { Chips, nothingYet } from './parts.tsx';

const RUN_LABEL = {
  running: 'in corso',
  completed: 'completata',
  partial: 'completata in parte: qualcosa non ha risposto',
  failed: 'non riuscita: non significa che non ci siano annunci',
  cancelled: 'interrotta prima della fine',
} as const;
const DAY_LABEL = { MO: 'lunedì', TU: 'martedì', WE: 'mercoledì', TH: 'giovedì', FR: 'venerdì', SA: 'sabato', SU: 'domenica' } as const;
const STAGES: ApplicationStatus[] = ['saved', 'ready', 'applied', 'interview', 'offer'];

export function Applications({ widget }: { widget: Widget }) {
  const app = useApp();
  const id = useId();
  const [wanted, setStage] = useState<ApplicationStatus | ''>('');
  const [open, setOpen] = useState(false);
  const rows = applicationRows(app.server.applications);
  if (!rows.length) {
    return <Empty title="Nessuna candidatura"><p>Apri un annuncio per annotare a che punto sei, oppure vai alle <a href="#/candidature">candidature</a>.</p></Empty>;
  }
  const count = (s: ApplicationStatus) => rows.filter((r) => r.current.status === s).length;
  // le colonne principali ci sono sempre, le altre solo se hanno qualcosa
  const stages = APPLICATION_STATUSES.filter((s) => STAGES.includes(s) || count(s));
  const stage = wanted && count(wanted) ? wanted : '';
  const list = stage ? rows.filter((r) => r.current.status === stage) : rows;
  const move = (r: ApplicationRow, status: ApplicationStatus) => {
    const a = r.current;
    const opportunityId = r.opportunityId && app.opportunities.some((o) => o.id === r.opportunityId) ? r.opportunityId : null;
    void app.logStatus({ opportunityId, employer: a.employer, title: a.title }, status, `${a.title || a.employer}: ora in «${STATUS_LABEL[status]}».`);
  };
  return (
    <>
      <div className="w-stages" role="group" aria-label="Filtra per stato">
        {stages.map((s) => (
          <button key={s} type="button" className={count(s) ? 'has' : undefined} aria-pressed={stage === s} aria-disabled={!count(s) || undefined} aria-controls={id} onClick={() => { if (count(s)) setStage(stage === s ? '' : s); }}>
            <strong>{count(s)}</strong><span>{STATUS_LABEL[s]}</span>
          </button>
        ))}
      </div>
      <ul className="plain w-apps" id={id}>
        {list.slice(0, open ? list.length : widget.limit).map((r) => {
          const a = r.current;
          return (
            <li key={r.key}>
              <div>
                {r.opportunityId && app.opportunities.some((o) => o.id === r.opportunityId)
                  ? <a href={`#/annuncio/${r.opportunityId}`}>{a.title || a.employer}</a>
                  : <strong>{a.title || a.employer}</strong>}
                <p className="hint">{a.employer}, {a.date ? day(a.date) : 'data non indicata'}</p>
                <SourceBadge provider={app.opportunities.find((o) => o.id === r.opportunityId)?.listing.provider ?? ''} />
                {a.note && <p className="hint">{a.note}</p>}
              </div>
              <select aria-label={`Stato: ${a.title || a.employer}, ${a.employer}`} value={a.status} onChange={(e) => move(r, e.target.value as ApplicationStatus)}>
                {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </li>
          );
        })}
      </ul>
      <div className="w-foot">
        {list.length > widget.limit && <button type="button" className="small" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? `Solo le prime ${widget.limit}` : `Mostra tutte (${list.length})`}</button>}
        <a href="#/candidature">Tutte le candidature</a>
      </div>
    </>
  );
}

export function SearchStatus({ widget }: { widget: Widget }) {
  const app = useApp();
  const { server, settings, backend, busy } = app;
  const id = useId();
  const plan = settings.schedule;
  const run = server.run;
  const rank = (s: (typeof server.sources)[number]) => (s.enabled && s.result === 'errore' ? 0 : s.enabled ? 1 : 2);
  const sources = [...server.sources].sort((a, b) => rank(a) - rank(b));
  const otherProblems = (run?.results ?? []).filter((r) => !r.ok && !server.sources.some((s) => s.name === r.name));
  return (
    <>
      <p>
        {plan.enabled && plan.weekdays.length
          ? `Ricerca automatica attiva alle ${plan.time} (${plan.timezone}): ${plan.weekdays.length === 7 ? 'tutti i giorni' : plan.weekdays.map((d) => DAY_LABEL[d]).join(', ')}.`
          : 'Ricerca automatica spenta: parte solo quando premi «Cerca adesso».'}
        {' '}<a href="#/criteri/ricerca">Cambia orari</a>
      </p>
      <p className="hint">{run ? `Ultima ricerca ${when(run.finishedAt ?? run.startedAt, plan.timezone)}, ${RUN_LABEL[run.status]}.` : 'Non hai ancora fatto nessuna ricerca.'}</p>
      {sources.length > 0 && (
        <div className="w-foot">
          <button type="button" className="small primary" disabled={backend.demo || !!busy} aria-describedby={`${id}-stato`} onClick={() => { void app.runSearch(); }}><Icon name="refresh" size={16} />Cerca adesso</button>
          {busy && <button type="button" className="small" onClick={() => app.cancelSearch()}>Interrompi</button>}
          <p className="hint" id={`${id}-stato`} role="status">{backend.demo ? 'Nella demo la ricerca è disattivata.' : busy ?? ''}</p>
        </div>
      )}
      {otherProblems.map((r, i) => <p key={i} className="callout is-error">{r.name}: {r.message}</p>)}
      {sources.length === 0 ? (
        <Empty title="Nessuna fonte"><p><a href="#/fonti">Aggiungi la prima fonte</a> per raccogliere annunci.</p></Empty>
      ) : (
        <>
          <ul className="plain w-sources">
            {sources.slice(0, widget.limit).map((s) => {
              const state = !s.enabled ? ['tag', 'In pausa'] : s.result === 'errore' ? ['mark mark-excluded', 'Non ha risposto'] : s.result === 'ok' ? ['mark mark-confirmed', 'Letta'] : ['mark mark-clarify', 'Non ancora letta'];
              return (
                <li key={s.id}>
                  <div>
                    <strong>{s.name}</strong>
                    <p className="hint">{s.message ? `${s.message}. ` : ''}Controllo: {when(s.checkedAt, plan.timezone)}</p>
                  </div>
                  <div className="w-source-end">
                    <span className={state[0]}>{state[1]}</span>
                    <button type="button" className="small" onClick={() => { void app.act('fonte-modifica', { id: s.id, enabled: !s.enabled, recruiter: s.recruiter }, `${s.name}: ${s.enabled ? 'messa in pausa' : 'riattivata'}.`); }}>
                      {s.enabled ? 'Pausa' : 'Riattiva'}<span className="sr-only">: {s.name}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p><a href="#/fonti">{sources.length > widget.limit ? `Tutte le ${sources.length} fonti` : 'Gestisci le fonti'}</a></p>
        </>
      )}
    </>
  );
}

type RideSort = 'totale' | 'andata' | 'ritorno';

/** Andata e ritorno di ogni annuncio, con la tacca del tuo limite. */
export function Commutes({ widget }: { widget: Widget }) {
  const app = useApp();
  const id = useId();
  const [sort, setSort] = useState<RideSort>('totale');
  const [within, setWithin] = useState(false);
  const c = app.settings.commute;
  if (!c.enabled) {
    return <Empty title="Il tragitto è spento"><p><a href="#/criteri/tragitto">Attivalo nei criteri</a> per confrontare andata e ritorno.</p></Empty>;
  }
  const live = app.opportunities.filter(isLive);
  const rows = live.filter((o) => o.commute).map((o) => ({ o, out: worstMinutes(o, 'outbound'), back: worstMinutes(o, 'inbound') }));
  const missing = live.filter((o) => !o.commute && officeDaysOf(o) !== 0);
  const key = (r: (typeof rows)[number]) => (sort === 'andata' ? r.out ?? 9999 : sort === 'ritorno' ? r.back ?? 9999 : (r.out ?? 9999) + (r.back ?? 9999));
  const fits = (r: (typeof rows)[number]) => (!c.outbound.enabled || (r.out != null && r.out <= c.outbound.maxMinutes)) && (!c.inbound.enabled || (r.back != null && r.back <= c.inbound.maxMinutes));
  const shown = rows.filter((r) => !within || fits(r)).sort((a, b) => key(a) - key(b));
  const scale = Math.max(c.outbound.maxMinutes, c.inbound.maxMinutes, ...rows.flatMap((r) => [r.out ?? 0, r.back ?? 0])) * 1.08;
  const bar = (label: string, minutes: number | null, max: number) => (
    <div className="w-ride">
      <span>{label}</span>
      <span className="w-ride-track" aria-hidden="true">
        {minutes != null && <span className={minutes > max ? 'over' : undefined} style={{ width: `${(minutes / scale) * 100}%` }} />}
        <i style={{ left: `${(max / scale) * 100}%` }} />
      </span>
      <strong>{minutes == null ? 'non verificato' : `${minutes} min`}{minutes != null && minutes > max && <span className="over-text">, oltre</span>}</strong>
    </div>
  );
  const calcOff = app.backend.demo ? 'Nella demo i tragitti sono inventati e non se ne calcolano altri.' : c.originLat == null ? 'Imposta prima la partenza nei criteri.' : '';
  return (
    <>
      {!rows.length ? (
        nothingYet(app) ?? <Empty title="Nessun tragitto da confrontare"><p>Controlla la partenza nei <a href="#/criteri/tragitto">criteri</a> e calcola i tragitti qui sotto o dalla scheda di un annuncio.</p></Empty>
      ) : (
        <>
          <p className="sub">Il giorno peggiore tra quelli controllati. La tacca è il tuo limite: {c.outbound.maxMinutes} min all'andata, {c.inbound.maxMinutes} al ritorno.</p>
          <div className="w-controls">
            <Chips<RideSort> label="Ordina per" value={sort} onChange={setSort} options={[{ value: 'totale', label: 'Totale' }, { value: 'andata', label: 'Andata' }, { value: 'ritorno', label: 'Ritorno' }]} />
            <label className="check"><input type="checkbox" checked={within} onChange={(e) => setWithin(e.target.checked)} /> Solo entro il limite</label>
          </div>
          <p className="sr-only" role="status">{shown.length} di {rows.length} tragitti</p>
          {shown.length ? (
            <ul className="w-rides">
              {shown.slice(0, widget.limit).map(({ o, out, back }) => (
                <li key={o.id}>
                  <p><a href={`#/annuncio/${o.id}`}>{o.listing.title}</a> <span className="hint">{employerName(o)}</span> <SourceBadge provider={o.listing.provider} /></p>
                  {c.outbound.enabled && bar('Andata', out, c.outbound.maxMinutes)}
                  {c.inbound.enabled && bar('Ritorno', back, c.inbound.maxMinutes)}
                </li>
              ))}
            </ul>
          ) : <Empty title="Nessuno entro il limite"><p><button type="button" className="link" onClick={() => setWithin(false)}>Mostrali tutti</button></p></Empty>}
          {shown.length > widget.limit && <p className="hint">Mostrati {widget.limit} di {shown.length}.</p>}
        </>
      )}
      {missing.length > 0 && (
        <details className="w-missing">
          <summary>Senza tragitto: {missing.length}</summary>
          {calcOff && <p className="hint" id={`${id}-perche`}>{calcOff}</p>}
          <ul className="plain">
            {missing.slice(0, widget.limit).map((o) => (
              <li key={o.id}>
                <div><a href={`#/annuncio/${o.id}`}>{o.listing.title}</a><p className="hint">{employerName(o)}</p> <SourceBadge provider={o.listing.provider} /></div>
                <button type="button" className="small" disabled={!!calcOff || !!app.busy} aria-describedby={calcOff ? `${id}-perche` : undefined} onClick={() => { void app.checkCommute(o.id); }}>
                  Calcola<span className="sr-only"> il tragitto: {o.listing.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
