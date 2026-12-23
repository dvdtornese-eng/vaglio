// «Prova i criteri»: muovi i valori, il setaccio si aggiorna subito. Niente è salvato finché non applichi.
import { SourceBadge } from './ui.tsx';
import { useEffect, useId, useState } from 'react';
import type { Action } from '../domain/settings.ts';
import { Icon } from './icons.tsx';
import { BIN_LABEL, binOf } from './sieve.ts';
import { useApp } from './store.tsx';
import { trialChanges } from './trial.ts';
import { go, useUi } from './ui-state.tsx';

const ACTIONS: [Action, string][] = [['exclude', 'Escludi'], ['clarify', 'Da chiarire'], ['ignore', 'Ignora']];
const money = (n: number) => n.toLocaleString('it-IT', { useGrouping: 'always' });

function Slider({ label, value, shown, min, max, step, changed, disabled, onChange }: { label: string; value: number; shown: string; min: number; max: number; step: number; changed: boolean; disabled?: boolean; onChange: (v: number) => void }) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  const id = useId();
  return (
    <div className={`slider${changed ? ' is-changed' : ''}`}>
      <div className="slider-head"><label htmlFor={id}>{label}</label><output htmlFor={id}>{shown}</output></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={shown} style={{ ['--fill' as string]: fill }} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label className="pick">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </label>
  );
}

export function TrialPanel() {
  const app = useApp();
  const ui = useUi();
  const [small, setSmall] = useState(false);
  // sul telefono il foglio sta sotto: porto il setaccio in cima, così lo vedi cambiare mentre muovi i cursori
  useEffect(() => {
    if (matchMedia('(min-width: 900px)').matches) return;
    // un attimo di attesa: il setaccio prima si stringe
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('.sieve')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })));
  }, [ui.page]);
  const { settings: s, trial } = app;
  const c = s.commute;
  const off = !c.enabled;
  const days = s.workMode.officeDays;

  const before = new Map(app.baseline.map((o) => [o.id, binOf(o)]));
  const moved = app.opportunities.filter((o) => before.get(o.id) !== binOf(o));
  const count = (list: typeof app.opportunities, bin: string) => list.filter((o) => (bin === 'stop' ? !['confermate', 'chiarire'].includes(binOf(o)) : binOf(o) === bin)).length;
  const totals = [['confermate', 'Confermate'], ['chiarire', 'Da chiarire'], ['stop', 'Fermate']] as const;
  const uncomputed = c.enabled ? app.opportunities.filter((o) => !o.commute && (o.overrides.officeDays ?? o.extraction.officeDays.value) !== 0).length : 0;

  const step = (by: 1 | -1) => app.setTrial({ officeDays: days == null ? (by > 0 ? 1 : 5) : Math.max(0, Math.min(7, days + by)) });

  return (
    <aside className={`trial${small ? ' is-small' : ''}`} aria-label="Prova i criteri">
      <div className="trial-head">
        <h2>Prova i criteri</h2>
        <button type="button" className="icon-button phone-only" aria-expanded={!small} aria-label="Cursori visibili" onClick={() => setSmall(!small)}><Icon name={small ? 'chevronUp' : 'chevronDown'} /></button>
        <button type="button" className="icon-button" aria-label="Chiudi il pannello di prova" onClick={() => ui.setTrialOpen(false)}><Icon name="cross" /></button>
      </div>

      <div className="trial-totals" role="status">
        {totals.map(([bin, label]) => {
          const now = count(app.opportunities, bin), diff = now - count(app.baseline, bin);
          return (
            <p key={bin} className={`total is-${bin}`}>
              <strong>{now}</strong>
              <span>{label}</span>
              {diff !== 0 && <em>{diff > 0 ? `+${diff}` : `−${-diff}`}</em>}
            </p>
          );
        })}
      </div>

      <div className="trial-body">
        <p className="hint">Il setaccio si aggiorna mentre muovi i valori. Niente è salvato finché non applichi.</p>

        <fieldset>
          <legend>Tragitto</legend>
          {off && <p className="hint">Il controllo del tragitto è spento nei criteri.</p>}
          <Slider label="Andata al massimo" min={5} max={Math.max(120, c.outbound.maxMinutes)} step={1} value={c.outbound.maxMinutes} shown={`${c.outbound.maxMinutes} min`} changed={trial.outMax !== undefined} disabled={off || !c.outbound.enabled} onChange={(outMax) => app.setTrial({ outMax })} />
          <Slider label="Ritorno al massimo" min={5} max={Math.max(120, c.inbound.maxMinutes)} step={1} value={c.inbound.maxMinutes} shown={`${c.inbound.maxMinutes} min`} changed={trial.inMax !== undefined} disabled={off || !c.inbound.enabled} onChange={(inMax) => app.setTrial({ inMax })} />
          <Slider label="A piedi in tutto, al massimo" min={0} max={Math.max(60, c.maxWalkTotalMinutes)} step={1} value={c.maxWalkTotalMinutes} shown={`${c.maxWalkTotalMinutes} min`} changed={trial.walk !== undefined} disabled={off} onChange={(walk) => app.setTrial({ walk })} />
          <Pick label="Se supera i limiti" value={c.onExceed} options={ACTIONS} onChange={(onExceed) => app.setTrial({ onExceed })} />
          {uncomputed > 0 && <p className="hint">{uncomputed} {uncomputed === 1 ? 'annuncio non ha' : 'annunci non hanno'} ancora un tragitto: questi minuti non {uncomputed === 1 ? 'lo' : 'li'} cambiano.</p>}
        </fieldset>

        <fieldset>
          <legend>Stipendio</legend>
          <Slider label="RAL minima" min={0} max={Math.max(100000, (s.compensation.targetMin ?? 0) + 20000)} step={1000} value={s.compensation.targetMin ?? 0} shown={s.compensation.targetMin == null ? 'non importa' : `${money(s.compensation.targetMin)} ${s.compensation.currency}`} changed={trial.targetMin !== undefined} onChange={(v) => app.setTrial({ targetMin: v === 0 ? null : v })} />
          <Pick label="Se è sotto" value={s.compensation.belowTarget} options={ACTIONS} onChange={(belowTarget) => app.setTrial({ belowTarget })} />
        </fieldset>

        <fieldset>
          <legend>Ufficio</legend>
          <div className={`stepper${trial.officeDays !== undefined ? ' is-changed' : ''}`}>
            <span id="giorni-prova">Giorni a settimana</span>
            <div role="group" aria-labelledby="giorni-prova">
              <button type="button" aria-label="Un giorno in meno" disabled={days === 0} onClick={() => step(-1)}>−</button>
              <output aria-live="polite">{days == null ? 'non importa' : days === 0 ? '0, da remoto' : days}</output>
              <button type="button" aria-label="Un giorno in più" disabled={days === 7} onClick={() => step(1)}>+</button>
            </div>
          </div>
          {days != null && <button type="button" className="link" onClick={() => app.setTrial({ officeDays: null })}>I giorni non importano</button>}
          <Pick label="Come contarli" value={s.workMode.match} options={[['exact', 'Esattamente questi'], ['at_most', 'Al massimo questi']]} onChange={(match) => app.setTrial({ match })} />
        </fieldset>

        {app.trying && (
          <div className="moved">
            <h3>Cosa cambia</h3>
            {moved.length === 0 ? <p className="hint">Con questi valori nessun annuncio si sposta.</p> : (
              <ul>
                {moved.map((o) => (
                  <li key={o.id}>
                    <button type="button" className="link" onClick={() => go(`annuncio/${o.id}`)}>{o.listing.title}</button>
                    <SourceBadge provider={o.listing.provider} />
                    <span>{BIN_LABEL[before.get(o.id)!]}, ora {BIN_LABEL[binOf(o)].toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="trial-foot">
        <button type="button" className="primary" disabled={!app.trying} onClick={() => { void app.applyTrialToCriteria(); }}>Applica ai criteri</button>
        <button type="button" disabled={!app.trying} onClick={app.clearTrial}>Annulla</button>
      </div>
    </aside>
  );
}

/** Finché provi, lo si legge in cima a ogni pagina. */
export function TrialBar() {
  const app = useApp();
  const ui = useUi();
  if (!app.trying) return null;
  return (
    <div className="trialbar" role="region" aria-label="Prova in corso">
      <Icon name="flask" />
      <p><strong>Stai provando criteri diversi.</strong> <span className="trial-changes">{trialChanges(app.saved, app.trial).join('; ')}. </span>Ricerca e report usano quelli salvati.</p>
      <div className="row">
        {!ui.trialOpen && <button type="button" className="small" onClick={() => ui.setTrialOpen(true)}>Modifica</button>}
        <button type="button" className="small solid" onClick={() => { void app.applyTrialToCriteria(); }}>Applica ai criteri</button>
        <button type="button" className="small" onClick={app.clearTrial}>Annulla</button>
      </div>
    </div>
  );
}
