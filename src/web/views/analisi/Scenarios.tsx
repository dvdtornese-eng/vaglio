import { useMemo, useState } from 'react';
import { inPlay, scenarios, type Scenario } from '../../../domain/analytics.ts';
import { useApp } from '../../store.tsx';
import type { Trial } from '../../trial.ts';
import { go } from '../../ui-state.tsx';
import { Empty } from '../../ui.tsx';
import { AdList } from './AdList.tsx';
import { count } from './format.ts';

// la prova parte pulita: ciò che si vede negli annunci è proprio il cambio scelto qui
const CLEAN: Trial = {
  outMax: undefined, inMax: undefined, walk: undefined, onExceed: undefined, targetMin: undefined, belowTarget: undefined, officeDays: undefined, match: undefined,
};

/** Cosa si recupera allargando un criterio alla volta. */
export function Scenarios() {
  const app = useApp();
  const list = useMemo(
    () => scenarios({ items: app.server.items, settings: app.saved, settingsVersion: app.server.settingsVersion, applications: app.server.applications, sources: app.server.sources }),
    [app.server, app.saved],
  );
  const live = app.baseline.filter(inPlay);
  const confirmed = live.filter((o) => o.assessment.group === 'confirmed').length;

  return (
    <section className="panel" aria-labelledby="an-scenarios">
      <h2 id="an-scenarios">Cosa cambia se allenti un criterio</h2>
      {list.length === 0 ? (
        <Empty title="Nessun cambio singolo da proporre"><p>Con gli annunci archiviati, allargare un criterio alla volta non recupera niente.</p></Empty>
      ) : (
        <>
          <p className="an-soft">Un criterio alla volta, a partire da quelli salvati (ora in gioco: {count(confirmed, 'confermato', 'confermati')} e {live.length - confirmed} da chiarire). Provare non salva niente.</p>
          <ul className="an-list">
            {list.map((s) => <Row key={s.id} s={s} />)}
          </ul>
        </>
      )}
    </section>
  );
}

function Row({ s }: { s: Scenario }) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const find = (ids: string[], note: string) => ids.flatMap((id) => { const o = app.baseline.find((x) => x.id === id); return o ? [{ o, note }] : []; });
  const tryIt = () => {
    if (!s.trial) return;
    app.setTrial({ ...CLEAN, ...s.trial });
    go('annunci');
  };
  return (
    <li className="an-scenario">
      <div>
        <h3>{s.label}</h3>
        <p className="an-soft">{s.detail}</p>
      </div>
      <p className="an-gain">
        {s.gained.length > 0 && <><strong>+{s.gained.length}</strong> {s.gained.length === 1 ? 'annuncio recuperato' : 'annunci recuperati'}</>}
        {s.gained.length > 0 && s.promoted.length > 0 && ', '}
        {s.promoted.length > 0 && <><strong>{s.promoted.length}</strong> {s.promoted.length === 1 ? 'diventa confermato' : 'diventano confermati'}</>}
      </p>
      <p className="an-soft">Dopo il cambio: {count(s.confirmed, 'confermato', 'confermati')} e {s.clarify} da chiarire.</p>
      <div className="row">
        {(s.gained.length > 0 || s.promoted.length > 0) && (
          <button type="button" className="small" aria-expanded={open} aria-label={`Quali annunci: ${s.label}, ${s.detail}`} onClick={() => setOpen(!open)}>Quali annunci</button>
        )}
        {s.trial
          ? <button type="button" className="small primary" aria-label={`Provalo: ${s.label}, ${s.detail}`} onClick={tryIt}>Provalo</button>
          : <a className="an-link" href="#/criteri">Si cambia nei Criteri</a>}
      </div>
      {open && <AdList ads={[...find(s.gained, 'Recuperato'), ...find(s.promoted, 'Diventa confermato')]} />}
    </li>
  );
}
