import { useEffect, useState } from 'react';
import { COVERAGE_LABEL, toCsv, toMarkdown, type Card, type Coverage, type Report } from '../../domain/report.ts';
import { Icon } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { Empty, day, download, when } from '../ui.tsx';

const FAILED = 'La ricerca è fallita: questo non significa che non ci siano offerte.';
const WARNING: Record<Coverage, string | null> = {
  complete: null,
  partial: 'La ricerca è parziale: qualche fonte non è stata letta, quindi possono mancare offerte.',
  failed: FAILED,
};

export function Reports({ id }: { id?: string }) {
  return id ? <Detail key={id} id={id} /> : <Archive />;
}

function Archive() {
  const app = useApp();
  const tz = app.settings.schedule.timezone;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Report</h1>
          <p className="sub">Ogni report è la fotografia di un giorno: cosa è passato, cosa resta da chiarire.</p>
        </div>
        <button type="button" className="primary" disabled={!!app.busy} onClick={() => { void app.prepareReport(); }}><Icon name="report" size={18} />Prepara report</button>
      </div>
      {app.server.run?.status === 'failed' && <p className="callout is-error" role="status">L'ultima ricerca è fallita: questo non significa che non ci siano offerte.</p>}
      {app.server.reports.length === 0 ? (
        <Empty title="Nessun report ancora"><p>Il report si prepara alla fine di una ricerca. Puoi avviarla dalla pagina <a href="#/oggi">Oggi</a>.</p></Empty>
      ) : (
        <ul className="rows">
          {app.server.reports.map((r) => (
            <li key={r.id}>
              <a className="report-row" href={`#/report/${r.id}`}>
                <h2 className="card-title">Report del {day(r.localDate)}</h2>
                <p className="card-note">Preparato il {when(r.createdAt, tz)}{r.version > 1 ? `, versione ${r.version}` : ''}</p>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Detail({ id }: { id: string }) {
  const app = useApp();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError('');
    app.backend.report(id).then(
      (r) => { if (alive) setReport(r); },
      (e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'Non riesco ad aprire il report.'); },
    );
    return () => { alive = false; };
  }, [app.backend, id, attempt]);

  const back = <p><a href="#/report">Tutti i report</a></p>;
  if (error) return (
    <>
      {back}<h1>Report</h1>
      <p className="callout is-error" role="alert">{error}</p>
      <div className="row"><button type="button" onClick={() => setAttempt((n) => n + 1)}>Riprova</button></div>
    </>
  );
  if (!report) return <>{back}<p role="status">Apro il report…</p></>;

  const version = app.server.reports.find((r) => r.id === id)?.version;
  const file = `vaglio-report-${report.localDate}${version ? `-v${version}` : ''}`;
  const none = report.coverage === 'failed' ? FAILED : 'Nessuna in questo report.';
  const c = report.counts;
  return (
    <>
      {back}
      <div className="page-head"><h1>Report del {day(report.localDate)}</h1></div>
      <p className="sub">Preparato il {when(report.generatedAt, report.timezone)}. Copertura {COVERAGE_LABEL[report.coverage]}.</p>
      {WARNING[report.coverage] && <p className={`callout${report.coverage === 'failed' ? ' is-error' : ''}`} role="status">{WARNING[report.coverage]}</p>}

      <div className="stats">
        <div className="stat"><strong>{c.confirmed}/{report.target}</strong><span>Confermate sull'obiettivo</span></div>
        <div className="stat"><strong>{c.missing}</strong><span>Mancanti all'obiettivo</span></div>
        <div className="stat"><strong>{c.clarify}</strong><span>Da chiarire</span></div>
        <div className="stat"><strong>{c.updates}</strong><span>Aggiornamenti</span></div>
      </div>

      <div className="row" role="group" aria-label="Scarica il report">
        <button type="button" onClick={() => download(`${file}.md`, toMarkdown(report), 'text/markdown')}>Scarica Markdown</button>
        <button type="button" onClick={() => download(`${file}.csv`, toCsv(report), 'text/csv')}>Scarica CSV</button>
        <button type="button" onClick={() => download(`${file}.json`, JSON.stringify(report, null, 2), 'application/json')}>Scarica JSON</button>
      </div>

      <Section title="Nuove opportunità confermate" cards={report.confirmed} empty={none} timezone={report.timezone} />
      <Section title="Annunci aperti da chiarire" cards={report.clarify} empty={none} timezone={report.timezone} />
      <Section title="Aggiornamenti a opportunità già viste" cards={report.updates} empty={report.coverage === 'failed' ? FAILED : 'Nessun aggiornamento.'} timezone={report.timezone} />

      <section className="panel">
        <h2>Limiti di questa ricerca</h2>
        <ul>
          {(report.limits.length ? report.limits : ['La copertura riguarda solo le fonti configurate, non tutto il mercato.']).map((l, i) => <li key={i}>{l}</li>)}
        </ul>
      </section>
    </>
  );
}

function Section({ title, cards, empty, timezone }: { title: string; cards: Card[]; empty: string; timezone: string }) {
  const app = useApp();
  return (
    <section className="stack">
      <h2>{title}</h2>
      {cards.length === 0 && <p className="sub">{empty}</p>}
      {cards.map((c) => (
        <article className="panel" key={c.id}>
          <div className="card-head">
            <div>
              <h3 className="card-title">{c.title}</h3>
              <p className="card-employer">{c.employer}, {c.location}</p>
            </div>
            <span className="score" title="Coerenza con i tuoi criteri, non probabilità di assunzione"><strong>{c.score}</strong><span>/100</span></span>
          </div>
          <dl className="facts">
            <div><dt>RAL</dt><dd>{c.salary}</dd></div>
            <div><dt>Lavoro</dt><dd>{c.workMode}</dd></div>
            <div><dt>Contratto</dt><dd>{c.contract}</dd></div>
            <div><dt>Verificato</dt><dd>{when(c.verifiedAt, timezone)}</dd></div>
            <div><dt>Pubblicato</dt><dd>{day(c.publishedAt)}</dd></div>
            <div className="wide"><dt>Tragitto</dt><dd>{c.commute}</dd></div>
          </dl>
          {c.matched.length > 0 && <p className="card-note">Competenze trovate: {c.matched.join(', ')}</p>}
          {c.missing.length > 0 && <p className="card-note">Ti manca: {c.missing.join(', ')}</p>}
          {c.reasons.length > 0 && <p className="card-note">Da chiarire: {c.reasons.join('; ')}</p>}
          {c.changes.map((x, i) => <p className="card-note" key={i}>Cambiato {x.field}: {x.before} → {x.after}</p>)}
          <div className="row">
            {c.source && <a className="source-badge" href={c.source.url} target="_blank" rel="noopener noreferrer">Annuncio da {c.source.name}</a>}
            {/^https?:\/\//i.test(c.url) && <a href={c.url} target="_blank" rel="noreferrer">Annuncio originale<span className="sr-only">: {c.title}, {c.employer} (si apre in una nuova scheda)</span></a>}
            {app.opportunities.some((o) => o.id === c.id) && <a href={`#/annuncio/${c.id}`}>Scheda in Vaglio<span className="sr-only">: {c.title}, {c.employer}</span></a>}
          </div>
        </article>
      ))}
    </section>
  );
}
