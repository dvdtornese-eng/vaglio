// Cosa dicono (e non dicono) gli annunci: dati mancanti, retribuzioni, resa delle fonti.
import { Fragment } from 'react';
import type { Missing, SalaryView, SourceYield } from '../../../domain/analytics.ts';
import { Empty } from '../../ui.tsx';
import { count, money } from './format.ts';

export function Gaps({ missing }: { missing: Missing[] }) {
  const rows = missing.filter((m) => m.of > 0).sort((a, b) => b.count / b.of - a.count / a.of);
  return (
    <section className="panel" aria-labelledby="an-gaps">
      <h2 id="an-gaps">Cosa non dicono gli annunci</h2>
      {rows.length === 0 ? <Empty title="Non ci sono ancora annunci da controllare" /> : (
        <ul className="an-meters">
          {rows.map((m) => (
            <li key={m.id}>
              <span>{m.label}</span>
              <span className="an-num">{m.count} su {m.of}</span>
              <span className="an-track" aria-hidden="true">{m.count > 0 && <span className="an-fill is-single" style={{ width: `${(m.count / m.of) * 100}%` }} />}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Salaries({ salary }: { salary: SalaryView }) {
  const { bins, currency, target, floor } = salary;
  const max = Math.max(1, ...bins.map((b) => b.count));
  const charted = bins.some((b) => b.count > 0);
  // ogni riferimento sta prima della prima fascia che lo contiene o lo supera
  const marks = [{ name: 'Il tuo minimo assoluto', at: floor }, { name: 'Il tuo obiettivo', at: target }]
    .flatMap((m) => (m.at == null ? [] : [{ name: m.name, at: m.at, row: bins.findIndex((b) => b.to > m.at!) }]));
  const line = (row: number) => marks.filter((m) => m.row === row).map((m) => (
    <li key={m.name} className="an-mark">
      {m.name}: {money(m.at)} {currency}
      {row >= 0 && bins[row]!.from < m.at && ', dentro la fascia qui sotto'}
      {row < 0 && ', sopra tutte le fasce'}
    </li>
  ));
  return (
    <section className="panel" aria-labelledby="an-salary">
      <h2 id="an-salary">Retribuzioni dichiarate</h2>
      <p className="an-soft">
        {count(salary.declared, 'annuncio la dichiara', 'annunci la dichiarano')}, {salary.undeclared} no.
        {salary.notComparable > 0 && ` Tra quelli che la dichiarano, ${salary.notComparable} non ${salary.notComparable === 1 ? 'ha' : 'hanno'} una cifra annua in ${currency}: fuori dal grafico.`}
      </p>
      {!charted ? <Empty title={salary.declared === 0 ? 'Nessun annuncio dichiara la retribuzione' : 'Nessuna retribuzione confrontabile'} /> : (
        <>
          <p className="an-soft">Cifre annue in {currency}. Di ogni annuncio conta la più alta dichiarata.</p>
          <ul className="an-hist">
            {bins.map((b, i) => (
              <Fragment key={b.from}>
                {line(i)}
                <li>
                  <span>{money(b.from)}–{money(b.to - 1)}</span>
                  <span className="an-track" aria-hidden="true">{b.count > 0 && <span className="an-fill is-single" style={{ width: `${(b.count / max) * 100}%` }} />}</span>
                  <span className="an-num">{b.count}<span className="sr-only"> {b.count === 1 ? 'annuncio' : 'annunci'}</span></span>
                </li>
              </Fragment>
            ))}
            {line(-1)}
          </ul>
        </>
      )}
    </section>
  );
}

export function Sources({ sources }: { sources: SourceYield[] }) {
  const rows = sources.filter((s) => s.total > 0).sort((a, b) => b.confirmed - a.confirmed || b.clarify - a.clarify || b.total - a.total);
  return (
    <section className="panel" aria-labelledby="an-sources">
      <h2 id="an-sources">Fonti</h2>
      {rows.length === 0 ? <Empty title="Nessuna fonte ha ancora portato annunci"><p><a href="#/fonti">Vai alle fonti</a></p></Empty> : (
        <div className="scroll" tabIndex={0} role="region" aria-label="Tabella della resa delle fonti">
          <table className="an-table">
            <thead><tr><th scope="col">Fonte</th><th scope="col">Annunci</th><th scope="col">Confermati</th><th scope="col">Da chiarire</th><th scope="col">Esclusi</th><th scope="col">Non verificabili</th></tr></thead>
            <tbody>
              {rows.map((s) => <tr key={s.id}><th scope="row">{s.label}</th><td>{s.total}</td><td>{s.confirmed}</td><td>{s.clarify}</td><td>{s.excluded}</td><td>{s.unverifiable}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
