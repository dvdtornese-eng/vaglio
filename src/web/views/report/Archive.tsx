// Il report del mattino in evidenza, poi tutti i giorni precedenti raggruppati per mese.
import { useMemo, useState } from 'react';
import { dailyTrend, type HistoryEntry, type TrendDay } from '../../../domain/history.ts';
import { COVERAGE_LABEL } from '../../../domain/report.ts';
import { localParts } from '../../../domain/time.ts';
import { useApp } from '../../store.tsx';
import { Empty, day, when } from '../../ui.tsx';

const month = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const short = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const news = (d: TrendDay) => d.confirmed + d.clarify + d.updates;
const signed = (n: number) => (n > 0 ? `${n} in più` : n < 0 ? `${-n} in meno` : 'come prima');

export function Archive({ history }: { history: HistoryEntry[] }) {
  const app = useApp();
  const [onlyNews, setOnlyNews] = useState(false);
  const days = useMemo(() => dailyTrend(history).reverse(), [history]);
  const versions = useMemo(() => {
    const map = new Map<string, HistoryEntry[]>();
    for (const e of [...history].sort((a, b) => b.version - a.version)) map.set(e.localDate, [...(map.get(e.localDate) ?? []), e]);
    return map;
  }, [history]);
  const latest = days[0];
  if (!latest) return <Empty title="Nessun report ancora" />;

  const tz = app.settings.schedule.timezone;
  const isToday = latest.date === localParts(new Date(), tz).date;
  const entries = versions.get(latest.date)!;
  const previous = days[1];
  const inPlay = (d: TrendDay) => (d.stats ? d.stats.groups.confirmed + d.stats.groups.clarify : null);
  const nowPlay = inPlay(latest);
  const beforePlay = previous ? inPlay(previous) : null;
  const top = latest.stats?.stops.reduce<NonNullable<TrendDay['stats']>['stops'][number] | null>((best, s) => (s.stops > (best?.stops ?? 0) ? s : best), null);

  const shown = days.slice(1).filter((d) => !onlyNews || news(d) > 0);
  const months = [...new Set(shown.map((d) => month(d.date)))];

  return (
    <>
      <section className="panel an-morning" aria-labelledby="an-morning">
        <p className="an-kicker">{isToday ? 'Il report di oggi' : `Oggi non c'è ancora un report. L'ultimo è di ${short(latest.date)}`}</p>
        <h2 id="an-morning">
          {latest.coverage === 'failed' ? 'La ricerca non è riuscita'
            : news(latest) === 0 ? 'Nessuna proposta nuova'
              : [`${latest.confirmed} ${latest.confirmed === 1 ? 'confermata' : 'confermate'}`, `${latest.clarify} da chiarire`, latest.updates > 0 && `${latest.updates} ${latest.updates === 1 ? 'aggiornata' : 'aggiornate'}`].filter(Boolean).join(', ')}
        </h2>
        {latest.coverage === 'failed' && <p>Questo non significa che non ci siano offerte.</p>}
        {latest.coverage === 'partial' && <p>Ricerca parziale: qualche fonte non è stata letta.</p>}
        {latest.stats && (
          <ul className="an-facts">
            <li>
              <strong>{nowPlay}</strong> annunci in gioco su {latest.stats.total} in archivio
              {beforePlay != null && nowPlay != null && `: ${signed(nowPlay - beforePlay)} rispetto a ${short(previous!.date)}`}.
            </li>
            {top && <li>Il criterio che ne ferma di più è «{top.label}»: {top.stops}. <a href="#/report/analisi">Vedi cosa cambia se lo allenti</a></li>}
          </ul>
        )}
        <div className="row">
          {entries.map((e, i) => (
            <a key={e.id} className={`button${i === 0 ? ' primary' : ''}`} href={`#/report/${e.id}`}>
              {entries.length === 1 ? 'Apri il report' : `Apri la versione ${e.version}`}
            </a>
          ))}
        </div>
        <p className="an-soft">Preparato il {when(entries[0]!.createdAt, tz)}.</p>
      </section>

      {days.length > 1 && (
        <section className="stack" aria-labelledby="an-archive">
          <div className="an-head">
            <h2 id="an-archive">Giorni precedenti</h2>
            <label className="check"><input type="checkbox" checked={onlyNews} onChange={(e) => setOnlyNews(e.target.checked)} />Solo giorni con proposte</label>
          </div>
          {shown.length === 0 && <p className="sub">Nessun giorno precedente con proposte.</p>}
          {months.map((m) => (
            <div key={m}>
              <h3 className="an-month">{m}</h3>
              <ul className="rows">
                {shown.filter((d) => month(d.date) === m).map((d) => (
                  <li key={d.date}>
                    {versions.get(d.date)!.map((e) => (
                      <a key={e.id} className="report-row" href={`#/report/${e.id}`}>
                        <span className="card-title">{short(e.localDate)}{versions.get(d.date)!.length > 1 ? `, versione ${e.version}` : ''}</span>
                        <span className="card-note">
                          {e.coverage === 'failed' ? 'Ricerca fallita' : `${e.counts.confirmed} ${e.counts.confirmed === 1 ? 'confermata' : 'confermate'}, ${e.counts.clarify} da chiarire${e.counts.updates ? `, ${e.counts.updates} ${e.counts.updates === 1 ? 'aggiornata' : 'aggiornate'}` : ''}`}
                          {e.coverage === 'partial' && ` (copertura ${COVERAGE_LABEL.partial})`}
                          <span className="sr-only">, report del {day(e.localDate)}</span>
                        </span>
                      </a>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {history.length >= 180 && <p className="an-soft">Qui compaiono gli ultimi 180 report. Quelli più vecchi restano nell'esportazione di tutti i dati.</p>}
        </section>
      )}
    </>
  );
}
