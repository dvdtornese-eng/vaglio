// Analisi: cosa cambiare nei criteri, detto con i numeri degli annunci archiviati.
import { useMemo } from 'react';
import { analyze, type Analysis } from '../../../domain/analytics.ts';
import type { HistoryEntry } from '../../../domain/history.ts';
import { useApp } from '../../store.tsx';
import { Empty } from '../../ui.tsx';
import '../../report.css';
import { Gaps, Salaries, Sources } from './Facts.tsx';
import { count } from './format.ts';
import { Scenarios } from './Scenarios.tsx';
import { Stops } from './Stops.tsx';
import { Trend } from './Trend.tsx';

/** `history` è null finché lo storico dei report non è arrivato. */
export function Analisi({ history }: { history: HistoryEntry[] | null }) {
  const app = useApp();
  const a = useMemo(
    () => analyze({ items: app.server.items, settings: app.saved, settingsVersion: app.server.settingsVersion, applications: app.server.applications, sources: app.server.sources }),
    [app.server, app.saved],
  );

  if (a.overview.total === 0) return (
    <div className="stack an">
      <Empty title="Ancora nessun annuncio da analizzare">
        <p>Avvia una ricerca da <a href="#/oggi">Oggi</a> o controlla le <a href="#/fonti">fonti</a>.</p>
      </Empty>
      {history && history.length > 0 && <Trend history={history} arrivals={[]} />}
    </div>
  );

  return (
    <div className="stack an">
      <Headline a={a} trying={app.trying} />
      <Stops stops={a.stops} />
      <Scenarios />
      <Trend history={history} arrivals={a.arrivals} />
      <div className="an-pair">
        <Gaps missing={a.missing} />
        <Salaries salary={a.salary} />
      </div>
      <Sources sources={a.sources} />
    </div>
  );
}

function Headline({ a, trying }: { a: Analysis; trying: boolean }) {
  const o = a.overview;
  const top = a.stops.reduce<Analysis['stops'][number] | null>((best, s) => (s.stops > (best?.stops ?? 0) ? s : best), null);
  return (
    <section className="an-headline" aria-labelledby="an-headline">
      <h2 id="an-headline">
        Di {count(o.total, 'annuncio', 'annunci')}, {count(o.confirmed, 'confermato', 'confermati')} e {o.clarify} da chiarire.
      </h2>
      <p>
        {top
          ? <>A fermarne di più è il criterio «{top.label}»: {top.stops}, di cui {top.only} solo per quello.</>
          : <>Nessun criterio ne ferma.</>}
      </p>
      <div className="stats">
        <div className="stat"><strong>{o.confirmed}</strong><span>Confermati</span></div>
        <div className="stat"><strong>{o.clarify}</strong><span>Da chiarire</span></div>
        <div className="stat"><strong>{o.excluded}</strong><span>Esclusi</span></div>
        <div className="stat"><strong>{o.unverifiable}</strong><span>Non verificabili</span></div>
        <div className="stat"><strong>{o.sent}</strong><span>Già inviati</span></div>
      </div>
      <p className="an-soft">Conti sui criteri salvati{trying ? ': la prova in corso non è compresa' : ''}.</p>
    </section>
  );
}
