// Ogni annuncio proposto almeno una volta dai report, e che fine ha fatto.
import { useMemo, useState } from 'react';
import { inPlay } from '../../../domain/analytics.ts';
import { outcomes, proposalEvents, proposalStatus, proposals, proposalsCsv, type HistoryEntry, type Proposal } from '../../../domain/history.ts';
import { blockers } from '../../../domain/model.ts';
import { localParts } from '../../../domain/time.ts';
import { SENT_STATUSES, STATUS_LABEL, type ApplicationStatus, type Opportunity } from '../../../domain/types.ts';
import { download } from '../../files.ts';
import { useApp } from '../../store.tsx';
import { Empty, day } from '../../ui.tsx';

interface Row { p: Proposal; events: ReturnType<typeof proposalEvents>; status: ApplicationStatus | null; o: Opportunity | null; state: 'open' | 'sent' | 'gone' }

const FILTERS = [['all', 'Tutte'], ['open', 'Da decidere'], ['sent', 'Inviate'], ['gone', 'Non più valide']] as const;
type Filter = (typeof FILTERS)[number][0];

function now(row: Row): string {
  if (!row.o) return "Non è più nell'archivio.";
  if (row.status && SENT_STATUSES.includes(row.status)) return 'Candidatura inviata.';
  if (row.status === 'archived') return "L'hai archiviato.";
  if (inPlay(row.o)) return row.o.assessment.group === 'confirmed' ? 'Ancora confermato.' : `Ancora da chiarire: ${row.o.assessment.reasons.slice(0, 2).join('; ')}.`;
  return `Oggi non passa: ${blockers(row.o).map((g) => g.reason).slice(0, 2).join('; ') || 'non verificabile'}.`;
}

export function Proposals({ history }: { history: HistoryEntry[] }) {
  const app = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const rows = useMemo<Row[]>(() => proposals(history).map((p) => {
    // il numero di un annuncio eliminato può essere riusato: deve coincidere anche il link
    const o = app.baseline.find((x) => x.id === p.id && x.listing.url === p.url) ?? null;
    const events = proposalEvents(p, app.server.applications);
    const status = proposalStatus(events);
    const sent = !!status && SENT_STATUSES.includes(status);
    return { p, events, status, o, state: sent ? 'sent' : o && status !== 'archived' && inPlay(o) ? 'open' : 'gone' };
  }), [history, app.baseline, app.server.applications]);

  if (rows.length === 0) return <Empty title="Nessuna proposta ancora"><p>Qui compaiono gli annunci che un report ti ha segnalato almeno una volta.</p></Empty>;

  const total = outcomes(rows.map((r) => r.events));
  const steps = [['Proposte', total.proposed], ['Salvate o oltre', total.kept], ['Inviate', total.sent], ['Arrivate al colloquio', total.interview], ['Con un\'offerta', total.offer]] as const;
  const shown = filter === 'all' ? rows : rows.filter((r) => r.state === filter);
  const csv = () => {
    const status = (p: Proposal) => { const s = proposalStatus(proposalEvents(p, app.server.applications)); return s ? STATUS_LABEL[s] : ''; };
    download(`vaglio-proposte-${localParts(new Date(), app.saved.schedule.timezone).date}.csv`, `\uFEFF${proposalsCsv(shown.map((r) => r.p), status)}`, 'text/csv');
  };

  return (
    <>
      <section className="panel" aria-labelledby="an-outcomes">
        <h2 id="an-outcomes">Che fine hanno fatto</h2>
        <ol className="an-funnel">
          {steps.map(([label, n]) => (
            <li key={label}>
              <span>{label}</span><strong>{n}</strong>
              <span className="an-track" aria-hidden="true">{n > 0 && <span className="an-fill is-single" style={{ width: `${(n / total.proposed) * 100}%` }} />}</span>
            </li>
          ))}
        </ol>
        <p className="an-soft">Contano i passi che hai segnato tu nelle candidature.</p>
      </section>

      <div className="an-head">
        <div className="segmented" role="group" aria-label="Quali proposte">
          {FILTERS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label} <span className="n">{id === 'all' ? rows.length : rows.filter((r) => r.state === id).length}</span>
            </button>
          ))}
        </div>
        <button type="button" disabled={shown.length === 0} onClick={csv}>Scarica CSV</button>
      </div>

      {shown.length === 0 ? <Empty title="Nessuna proposta in questo gruppo" /> : (
        <ul className="an-proposals">
          {shown.map((row) => {
            const { p, o, status } = row;
            return (
              <li key={`${p.id}-${p.firstReportId}`} className="panel">
                <div>
                  <h3 className="card-title">{o ? <a href={`#/annuncio/${p.id}`}>{p.title}</a> : p.title}</h3>
                  <p className="card-employer">{p.employer}</p>
                </div>
                <p className="card-note">
                  Proposto il {day(p.firstReportedAt)} come {p.group === 'confirmed' ? 'confermata' : 'da chiarire'}
                  {p.updates > 0 && `, poi ${p.updates === 1 ? 'aggiornato una volta' : `aggiornato ${p.updates} volte`}`}.
                </p>
                <p className="card-note">{now(row)}{status && !SENT_STATUSES.includes(status) && status !== 'archived' && ` Stato: ${STATUS_LABEL[status]}.`}</p>
                <div className="row">
                  <a href={`#/report/${p.firstReportId}`}>Il report di quel giorno<span className="sr-only">: {p.title}</span></a>
                  {/^https?:\/\//i.test(p.url) && <a href={p.url} target="_blank" rel="noopener noreferrer">Annuncio originale<span className="sr-only">: {p.title} (nuova scheda)</span></a>}
                  {o && !status && <button type="button" className="small" onClick={() => { void app.setStatusFor(o, 'saved'); }}>Salva</button>}
                  {o && row.state !== 'sent' && <button type="button" className="small" onClick={() => { void app.setStatusFor(o, 'applied'); }}>Segna inviata</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
