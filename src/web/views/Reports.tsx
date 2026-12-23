// La pagina Report: il report del mattino e l'archivio, l'analisi nel tempo, le proposte già fatte.
// I report salvati sono fotografie: qui si leggono e si confrontano, non si cambiano.
import { useEffect, useState } from 'react';
import type { HistoryEntry } from '../../domain/history.ts';
import { COVERAGE_LABEL, toCsv, toMarkdown, type Card, type Coverage, type Report } from '../../domain/report.ts';
import { download } from '../files.ts';
import { Icon } from '../icons.tsx';
import { useApp } from '../store.tsx';
import { Empty, day, when } from '../ui.tsx';
import '../report.css';
import { Analisi } from './analisi/Analisi.tsx';
import { Archive } from './report/Archive.tsx';
import { Proposals } from './report/Proposals.tsx';

const FAILED = 'La ricerca è fallita: questo non significa che non ci siano offerte.';
const WARNING: Record<Coverage, string | null> = {
  complete: null,
  partial: 'La ricerca è parziale: qualche fonte non è stata letta, quindi possono mancare offerte.',
  failed: FAILED,
};

const TABS = [['', 'Report'], ['analisi', 'Analisi'], ['proposte', 'Già proposte']] as const;

export function Reports({ id }: { id?: string }) {
  if (id && !TABS.some(([t]) => t === id)) return <Detail key={id} id={id} />;
  return <Home tab={id ?? ''} />;
}

/** Lo storico si rilegge quando cambia l'elenco dei report. null finché non arriva. */
function useHistory() {
  const app = useApp();
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const stamp = `${app.server.reports.length}:${app.server.reports[0]?.id ?? ''}`;
  useEffect(() => {
    let alive = true;
    setError('');
    app.backend.history().then(
      (h) => { if (alive) setHistory(h); },
      (e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'Non riesco a leggere lo storico.'); },
    );
    return () => { alive = false; };
  }, [app.backend, stamp, attempt]);
  return { history, error, retry: () => setAttempt((n) => n + 1) };
}

function Home({ tab }: { tab: string }) {
  const app = useApp();
  const { history, error, retry } = useHistory();
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Report</h1>
          <p className="sub">Cosa è passato ogni giorno, che cosa ferma gli annunci e che fine hanno fatto le proposte.</p>
        </div>
        <button type="button" className="primary" disabled={!!app.busy} onClick={() => { void app.prepareReport(); }}><Icon name="report" size={18} />Prepara report</button>
      </div>
      <nav className="segmented an-tabs" aria-label="Parti del report">
        {TABS.map(([t, label]) => <a key={t} href={t ? `#/report/${t}` : '#/report'} aria-current={tab === t ? 'page' : undefined}>{label}</a>)}
      </nav>
      {app.server.run?.status === 'failed' && <p className="callout is-error" role="status">L'ultima ricerca è fallita: questo non significa che non ci siano offerte.</p>}
      {error && (
        <div className="callout is-error" role="alert">
          <p>{error}</p>
          <button type="button" className="small" onClick={retry}>Riprova</button>
        </div>
      )}
      {tab === 'analisi' ? <Analisi history={history} />
        : app.server.reports.length === 0 ? (
          <Empty title="Nessun report ancora"><p>Il report si prepara alla fine di una ricerca. Puoi avviarla dalla pagina <a href="#/oggi">Oggi</a>.</p></Empty>
        ) : !history ? (!error && <p role="status">Carico lo storico…</p>)
          : tab === 'proposte' ? <Proposals history={history} />
            : <Archive history={history} />}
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

  const back = <p className="no-print"><a href="#/report">Tutti i report</a></p>;
  if (error) return (
    <>
      {back}<h1>Report</h1>
      <p className="callout is-error" role="alert">{error}</p>
      <div className="row"><button type="button" onClick={() => setAttempt((n) => n + 1)}>Riprova</button></div>
    </>
  );
  if (!report) return <>{back}<p role="status">Apro il report…</p></>;

  // l'elenco va dal più recente: il precedente sta dopo, il successivo prima
  const list = app.server.reports;
  const at = list.findIndex((r) => r.id === id);
  const version = list[at]?.version;
  const older = at >= 0 ? list[at + 1] : undefined;
  const newer = at > 0 ? list[at - 1] : undefined;
  const file = `vaglio-report-${report.localDate}${version ? `-v${version}` : ''}`;
  const none = report.coverage === 'failed' ? FAILED : 'Nessuna in questo report.';
  const c = report.counts;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toMarkdown(report));
      app.notify({ kind: 'ok', text: 'Testo del report copiato.' });
    } catch { app.notify({ kind: 'error', text: 'Il browser non permette di copiare: usa Scarica Markdown.' }); }
  };

  return (
    <>
      {back}
      <div className="page-head"><h1>Report del {day(report.localDate)}{version && version > 1 ? `, versione ${version}` : ''}</h1></div>
      <p className="sub">Preparato il {when(report.generatedAt, report.timezone)}. Copertura {COVERAGE_LABEL[report.coverage]}.</p>
      {(older || newer) && (
        <p className="row no-print">
          {older && <a href={`#/report/${older.id}`}>← Precedente, {day(older.localDate)}</a>}
          {newer && <a href={`#/report/${newer.id}`}>Successivo, {day(newer.localDate)} →</a>}
        </p>
      )}
      {WARNING[report.coverage] && <p className={`callout${report.coverage === 'failed' ? ' is-error' : ''}`} role="status">{WARNING[report.coverage]}</p>}

      <div className="stats">
        <div className="stat"><strong>{c.confirmed}/{report.target}</strong><span>Confermate sull'obiettivo</span></div>
        <div className="stat"><strong>{c.missing}</strong><span>Mancanti all'obiettivo</span></div>
        <div className="stat"><strong>{c.clarify}</strong><span>Da chiarire</span></div>
        <div className="stat"><strong>{c.updates}</strong><span>Aggiornamenti</span></div>
      </div>

      <div className="row no-print" role="group" aria-label="Porta via il report">
        <button type="button" onClick={() => window.print()}>Stampa o salva PDF</button>
        <button type="button" onClick={() => { void copy(); }}>Copia il testo</button>
        <button type="button" onClick={() => download(`${file}.md`, toMarkdown(report), 'text/markdown')}>Scarica Markdown</button>
        {/* il segno iniziale fa leggere gli accenti a Excel */}
        <button type="button" onClick={() => download(`${file}.csv`, `\uFEFF${toCsv(report)}`, 'text/csv')}>Scarica CSV</button>
        <button type="button" onClick={() => download(`${file}.json`, JSON.stringify(report, null, 2), 'application/json')}>Scarica JSON</button>
      </div>

      <Section title="Nuove opportunità confermate" cards={report.confirmed} empty={none} timezone={report.timezone} />
      <Section title="Annunci aperti da chiarire" cards={report.clarify} empty={none} timezone={report.timezone} />
      <Section title="Aggiornamenti a opportunità già viste" cards={report.updates} empty={report.coverage === 'failed' ? FAILED : 'Nessun aggiornamento.'} timezone={report.timezone} />

      {report.stats && report.stats.total > 0 && (
        <section className="panel">
          <h2>L'archivio quel giorno</h2>
          <p>{report.stats.total} annunci: {report.stats.groups.confirmed} confermati, {report.stats.groups.clarify} da chiarire, {report.stats.groups.excluded} esclusi, {report.stats.groups.unverifiable} non verificabili.</p>
          {report.stats.stops.some((s) => s.stops > 0) && (
            <ul>
              {report.stats.stops.filter((s) => s.stops > 0).map((s) => <li key={s.id}>{s.label}: {s.stops === 1 ? '1 fermato' : `${s.stops} fermati`}, {s.only} solo per questo</li>)}
            </ul>
          )}
        </section>
      )}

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
              {c.previouslyReportedAt && <p className="card-note">Già segnalato il {day(c.previouslyReportedAt)}.</p>}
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
          <p className="print-only card-note">{c.url}</p>
          <div className="row no-print">
            {c.source && <a className="source-badge" href={c.source.url} target="_blank" rel="noopener noreferrer">Annuncio da {c.source.name}</a>}
            {/^https?:\/\//i.test(c.url) && <a href={c.url} target="_blank" rel="noreferrer">Annuncio originale<span className="sr-only">: {c.title}, {c.employer} (si apre in una nuova scheda)</span></a>}
            {app.opportunities.some((o) => o.id === c.id && o.listing.url === c.url) && <a href={`#/annuncio/${c.id}`}>Scheda in Vaglio<span className="sr-only">: {c.title}, {c.employer}</span></a>}
          </div>
        </article>
      ))}
    </section>
  );
}
