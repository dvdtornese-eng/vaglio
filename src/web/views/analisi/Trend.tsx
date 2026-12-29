import { useMemo, useState } from 'react';
import type { Analysis } from '../../../domain/analytics.ts';
import { dailyTrend, type HistoryEntry, type TrendDay } from '../../../domain/history.ts';
import { COVERAGE_LABEL } from '../../../domain/report.ts';
import { addDays, localParts } from '../../../domain/time.ts';
import { useApp } from '../../store.tsx';
import { Empty } from '../../ui.tsx';
import { Columns, FLAG } from './Columns.tsx';
import { count, longDate, tickDate } from './format.ts';

const PERIODS = [['7', '7 giorni'], ['30', '30 giorni'], ['all', 'Tutto']] as const;
type Period = (typeof PERIODS)[number][0];

const proposed = (d: TrendDay) => `${count(d.confirmed, 'confermata', 'confermate')}, ${d.clarify} da chiarire`;
const archive = (d: TrendDay) => (d.stats
  ? `${d.stats.total}, di cui ${d.stats.groups.confirmed + d.stats.groups.clarify} confermati o da chiarire`
  : 'non registrato');

/** Cosa è successo nel tempo: proposte dei report salvati e annunci visti per la prima volta. */
export function Trend({ history, arrivals }: { history: HistoryEntry[] | null; arrivals: Analysis['arrivals'] }) {
  const app = useApp();
  const [period, setPeriod] = useState<Period>('30');
  const days = useMemo(() => history && dailyTrend(history), [history]);
  const from = period === 'all' ? '' : addDays(localParts(new Date(), app.saved.schedule.timezone).date, 1 - Number(period));
  const shown = days?.filter((d) => d.date >= from) ?? [];
  const seen = arrivals.filter((a) => a.date >= from);
  const total = seen.reduce((n, a) => n + a.count, 0);
  const span = period === 'all' ? 'nello storico' : `negli ultimi ${period} giorni`;
  const only = days?.length === 1 ? days[0]! : null;

  return (
    <section className="panel" aria-labelledby="an-trend">
      <div className="an-head">
        <h2 id="an-trend">Andamento</h2>
        <div className="segmented" role="group" aria-label="Periodo dei grafici">
          {PERIODS.map(([id, text]) => <button key={id} type="button" aria-pressed={period === id} onClick={() => setPeriod(id)}>{text}</button>)}
        </div>
      </div>

      <h3>Proposte nuove nei report, per giorno</h3>
      {!days ? <p role="status">Carico lo storico dei report…</p>
        : days.length < 2 ? (
          <Empty title="Servono almeno due giorni con un report per vedere un andamento">
            <p>{only ? `Per ora c'è solo ${longDate(only.date)}: ${proposed(only)}.` : 'Il primo report nasce alla fine di una ricerca.'}</p>
          </Empty>
        ) : shown.length === 0 ? <Empty title={`Nessun report ${span}`} />
        : (
          <>
            <p className="an-legend">
              <span><i className="an-key is-confirmed" aria-hidden="true" />Confermate</span>
              <span><i className="an-key is-clarify" aria-hidden="true" />Da chiarire</span>
              <span><i className="an-key is-target" aria-hidden="true" />Obiettivo di confermate: {shown[shown.length - 1]!.target}</span>
              <span><b aria-hidden="true">{FLAG.partial}</b> ricerca parziale</span>
              <span><b aria-hidden="true">{FLAG.failed}</b> ricerca fallita</span>
            </p>
            <Columns label="Proposte nuove per giorno" series={['confirmed', 'clarify']} target={shown[shown.length - 1]!.target}
              columns={shown.map((d) => ({
                key: d.date, tick: tickDate(d.date), values: [d.confirmed, d.clarify],
                ...(d.coverage === 'complete' ? {} : { flag: d.coverage }),
                text: `${longDate(d.date)}: ${proposed(d)}. Copertura ${COVERAGE_LABEL[d.coverage]}. Annunci in archivio: ${archive(d)}.`,
              }))} />
            <p className="an-soft">Una colonna per ogni giorno con un report.</p>
            <details>
              <summary>Tabella dei numeri</summary>
              <div className="scroll" tabIndex={0} role="region" aria-label="Tabella delle proposte per giorno">
                <table className="an-table">
                  <thead><tr><th scope="col">Giorno</th><th scope="col">Confermate</th><th scope="col">Da chiarire</th><th scope="col">Aggiornamenti</th><th scope="col">Copertura</th><th scope="col">Annunci in archivio</th></tr></thead>
                  <tbody>
                    {[...shown].reverse().map((d) => (
                      <tr key={d.date}><th scope="row">{longDate(d.date)}</th><td>{d.confirmed}</td><td>{d.clarify}</td><td>{d.updates}</td><td>{COVERAGE_LABEL[d.coverage]}</td><td>{archive(d)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}

      {arrivals.length > 0 && (
        <>
          <h3>Annunci visti per la prima volta, per giorno</h3>
          {total === 0 ? <p className="an-soft">Nessun annuncio nuovo {span}.</p> : (
            <>
              <p className="an-soft">{count(total, 'annuncio', 'annunci')} {period === 'all' ? 'negli ultimi 30 giorni al massimo' : span}.</p>
              <Columns label="Annunci visti per la prima volta, per giorno" series={['single']}
                columns={seen.map((a) => ({ key: a.date, tick: tickDate(a.date), values: [a.count], text: `${longDate(a.date)}: ${count(a.count, 'annuncio nuovo', 'annunci nuovi')}.` }))} />
              <details>
                <summary>Tabella dei numeri</summary>
                <table className="an-table">
                  <thead><tr><th scope="col">Giorno</th><th scope="col">Annunci nuovi</th></tr></thead>
                  <tbody>{[...seen].reverse().filter((a) => a.count > 0).map((a) => <tr key={a.date}><th scope="row">{longDate(a.date)}</th><td>{a.count}</td></tr>)}</tbody>
                </table>
                <p className="an-soft">I giorni senza annunci nuovi non sono in tabella.</p>
              </details>
            </>
          )}
        </>
      )}
    </section>
  );
}
