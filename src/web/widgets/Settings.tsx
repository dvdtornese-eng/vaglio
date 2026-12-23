// Le impostazioni proprie di un tipo di riquadro. Titolo e misure li gestisce la pagina.
import { useEffect, useState } from 'react';
import { DIMENSIONS, LIST_GROUPS, LIST_SORTS, METRICS, WIDGETS, type Dimension, type ListGroup, type ListSort, type Metric, type Widget, type WidgetConfig } from '../../domain/prefs.ts';
import { Icon } from '../icons.tsx';
import { Field } from '../ui.tsx';

export interface SettingsPatch { limit?: number; config?: Partial<WidgetConfig> }
type OnChange = (patch: SettingsPatch) => void;

const LIMITS = [3, 5, 8, 10, 15, 20, 30, 50];
const LIMIT_LABEL: Partial<Record<Widget['type'], string>> = { grafico: 'Quante barre al massimo', scarti: 'Quanti motivi al massimo', daFare: 'Quante mosse mostrare' };

/** Un numero facoltativo: si salva solo quando è valido, così la disposizione resta leggibile. */
function OptionalNumber({ label, hint, value, min, max, step, onChange }: {
  label: string; hint: string; value: number | null; min: number; max: number; step: number; onChange(v: number | null): void;
}) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  useEffect(() => { setDraft((d) => ((d === '' ? null : Number(d)) === value ? d : value == null ? '' : String(value))); }, [value]);
  const valid = (text: string) => { const n = Number(text); return Number.isInteger(n) && n >= min && n <= max; };
  const wrong = draft !== '' && !valid(draft);
  return (
    <Field label={label} hint={wrong ? `Scrivi un numero intero da ${min} a ${max.toLocaleString('it-IT')}.` : hint}>
      <input
        type="number" inputMode="numeric" min={min} max={max} step={step} value={draft} aria-invalid={wrong || undefined}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          if (text === '') onChange(null);
          else if (valid(text)) onChange(Number(text));
        }}
      />
    </Field>
  );
}

function Filters({ config, onChange }: { config: WidgetConfig; onChange: OnChange }) {
  const set = (patch: Partial<WidgetConfig>) => onChange({ config: patch });
  return (
    <>
      <div className="fields">
        <Field label="Contiene le parole" hint="Cerca in titolo, datore e sede.">
          <input type="search" value={config.text} maxLength={60} onChange={(e) => set({ text: e.target.value.slice(0, 60) })} />
        </Field>
        <OptionalNumber label="RAL almeno" hint="Gli annunci senza una cifra annua restano fuori." value={config.minSalary} min={0} max={10_000_000} step={1000} onChange={(minSalary) => set({ minSalary })} />
        <OptionalNumber label="Tragitto massimo, in minuti" hint="Per ogni verso. Chi non ha il tragitto calcolato resta fuori." value={config.maxMinutes} min={1} max={600} step={5} onChange={(maxMinutes) => set({ maxMinutes })} />
      </div>
      <label className="check"><input type="checkbox" checked={config.remoteOnly} onChange={(e) => set({ remoteOnly: e.target.checked })} /> Solo lavoro da remoto</label>
    </>
  );
}

function MetricPicker({ chosen, onChange }: { chosen: Metric[]; onChange(metrics: Metric[]): void }) {
  const picked = [...new Set(chosen)];
  const rest = (Object.keys(METRICS) as Metric[]).filter((m) => !picked.includes(m));
  const move = (at: number, by: -1 | 1) => {
    const next = [...picked];
    if (at + by < 0 || at + by >= next.length) return;
    [next[at], next[at + by]] = [next[at + by]!, next[at]!];
    onChange(next);
  };
  return (
    <fieldset>
      <legend>Cosa contare, nell'ordine in cui compare</legend>
      <ul className="w-picker">
        {[...picked, ...rest].map((m) => {
          const at = picked.indexOf(m);
          return (
            <li key={m}>
              <label className="check">
                <input type="checkbox" checked={at >= 0} onChange={() => onChange(at >= 0 ? picked.filter((x) => x !== m) : [...picked, m])} /> {METRICS[m]}
              </label>
              {at >= 0 && (
                <span className="w-picker-move">
                  <button type="button" className="icon-button" aria-disabled={at === 0 || undefined} aria-label={`Prima: ${METRICS[m]}`} onClick={() => move(at, -1)}><Icon name="up" size={18} /></button>
                  <button type="button" className="icon-button" aria-disabled={at === picked.length - 1 || undefined} aria-label={`Dopo: ${METRICS[m]}`} onClick={() => move(at, 1)}><Icon name="down" size={18} /></button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

export function WidgetSettings({ widget, onChange }: { widget: Widget; onChange: OnChange }) {
  const { type, config } = widget;
  const set = (patch: Partial<WidgetConfig>) => onChange({ config: patch });
  const rows = WIDGETS[type].rows;
  return (
    <div className="form w-settings" key={widget.id}>
      {type === 'numeri' && <MetricPicker chosen={config.metrics} onChange={(metrics) => set({ metrics })} />}

      {type === 'elenco' && (
        <div className="fields">
          <Field label="Quali annunci">
            <select value={config.group} onChange={(e) => set({ group: e.target.value as ListGroup })}>
              {Object.entries(LIST_GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Ordina per">
            <select value={config.sort} onChange={(e) => set({ sort: e.target.value as ListSort })}>
              {Object.entries(LIST_SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
      )}

      {type === 'grafico' && (
        <Field label="Raggruppa per">
          <select value={config.dimension} onChange={(e) => set({ dimension: e.target.value as Dimension })}>
            {Object.entries(DIMENSIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      )}

      {(type === 'elenco' || type === 'grafico') && <Filters config={config} onChange={onChange} />}

      {rows && (
        <Field label={LIMIT_LABEL[type] ?? 'Quanti mostrare'}>
          <select value={widget.limit} onChange={(e) => onChange({ limit: Number(e.target.value) })}>
            {[...new Set([...LIMITS, widget.limit])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      )}

      {type === 'nota' && <p className="sub">Il testo si scrive direttamente nel riquadro e si salva da solo.</p>}
      {type === 'riepilogo' && <p className="sub">Il setaccio non ha impostazioni proprie: segue i tuoi criteri e la prova in corso.</p>}
    </div>
  );
}
