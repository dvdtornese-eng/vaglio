// Pezzi comuni. Le schermate usano questi e le classi di styles.css.
import type { MouseEvent, ReactNode } from 'react';
import { effectiveSalary, formatSalary, workModeLabel } from '../domain/assess.ts';
import { AGGREGATORS, isAggregator } from '../domain/aggregators.ts';
import { GROUP_LABEL, STATUS_LABEL, type Group, type Opportunity } from '../domain/types.ts';
import { Icon } from './icons.tsx';
import { employerName, initials, MESHES, blockers, placeName, tidy, worstMinutes } from './sieve.ts';
import { useApp } from './store.tsx';
import { go } from './ui-state.tsx';
export { download } from './files.ts';

const MARK: Record<Group, string> = { confirmed: '✓', clarify: '?', excluded: '✕', unverifiable: '…' };
export const Mark = ({ group }: { group: Group }) => (
  <span className={`mark mark-${group}`}><span aria-hidden="true">{MARK[group]}</span> {GROUP_LABEL[group]}</span>
);

export const when = (iso: string | null, timeZone = 'Europe/Rome'): string =>
  iso ? new Date(iso).toLocaleString('it-IT', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'mai';
export const day = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : 'data non disponibile');

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><p className="empty-title">{title}</p>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <span className="hint">{hint}</span>}</label>;
}

/** Il chicco: le iniziali del datore, pieno se confermata, con anello se da chiarire, vuoto se fermata. */
export const Grain = ({ o, size }: { o: Opportunity; size?: number }) => (
  <span className={`grain grain-${o.assessment.group}`} aria-hidden="true" style={size ? { width: size, height: size } : undefined}>{initials(o)}</span>
);

export function commuteShort(o: Opportunity): string {
  if ((o.overrides.officeDays ?? o.extraction.officeDays.value) === 0) return 'non serve';
  const out = worstMinutes(o, 'outbound'), back = worstMinutes(o, 'inbound');
  if (out == null && back == null) return 'non verificato';
  return [out != null && `${out}`, back != null && `${back}`].filter(Boolean).join(' e ') + ' min';
}

/** Il nome dell'aggregatore accanto ai suoi annunci: Adzuna lo richiede, con un collegamento al sito. */
export function SourceBadge({ provider }: { provider: string }) {
  if (!isAggregator(provider)) return null;
  const s = AGGREGATORS[provider];
  return <a className="source-badge" href={s.url} target="_blank" rel="noopener noreferrer">Annuncio da {s.name}</a>;
}

/** Riga di un annuncio. I campi mostrati li sceglie la persona; le azioni rapide stanno sulla riga. */
export function ListingRow({ o, onPick, picked, level = 3, selecting, selected, onToggle, onMenu }: {
  o: Opportunity; onPick?: (id: string) => void; picked?: boolean; level?: 3 | 4;
  /** Selezione di più annunci: la casella, e il clic con Ctrl, ⌘ o Maiusc. */
  selecting?: boolean; selected?: boolean; onToggle?: (id: string, range: boolean) => void;
  onMenu?: (e: MouseEvent, o: Opportunity) => void;
}) {
  const app = useApp();
  const show = (f: (typeof app.prefs.cardFields)[number]) => app.prefs.cardFields.includes(f);
  const a = o.assessment;
  const Title = `h${level}` as const;
  const url = /^https?:\/\//i.test(o.listing.url) ? o.listing.url : null;
  const sent = a.gates.some((g) => g.id === 'applied' && g.state === 'fail');
  const pick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button, label, input')) return;
    if (onToggle && (selecting || e.ctrlKey || e.metaKey || e.shiftKey)) { window.getSelection()?.removeAllRanges(); onToggle(o.id, e.shiftKey); return; }
    if (window.getSelection()?.toString()) return;
    if (onPick) onPick(o.id); else go(`annuncio/${o.id}`);
  };
  return (
    <article className={`lrow is-${a.group}`} data-picked={picked || undefined} data-selected={selected || undefined} data-listing={o.id} onClick={pick} onContextMenu={onMenu && ((e) => onMenu(e, o))}>
      {selecting && onToggle ? (
        <label className="lrow-pick">
          <input type="checkbox" checked={!!selected} aria-label={`Seleziona: ${o.listing.title}`} onChange={(e) => onToggle(o.id, (e.nativeEvent as unknown as { shiftKey?: boolean }).shiftKey === true)} />
        </label>
      ) : <Grain o={o} />}
      <div className="lrow-main">
        <Title className="lrow-title"><a href={`#/annuncio/${o.id}`} aria-current={picked ? 'true' : undefined} onClick={onPick ? (e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); onPick(o.id); } } : undefined}>{o.listing.title}</a></Title>
        <p className="lrow-who">{employerName(o)}, {placeName(o)}</p>
        <div className="tags">
          <Mark group={a.group} />
          <SourceBadge provider={o.listing.provider} />
          {o.applicationStatus && <span className="tag">{STATUS_LABEL[o.applicationStatus]}</span>}
          {o.reportedAt && o.changes.length > 0 && <span className="tag">Condizioni aggiornate</span>}
          {o.demo && <span className="tag">Demo</span>}
        </div>
        {show('motivi') && a.reasons.length > 0 && <p className="lrow-note">{tidy(a.reasons.slice(0, 3).join('; '))}</p>}
        {show('mancanti') && a.missing.length > 0 && <p className="lrow-note">Ti manca: {a.missing.join(', ')}</p>}
      </div>
      {show('punteggio') && <p className="lrow-score" title="Coerenza con i tuoi criteri, non probabilità di assunzione"><strong>{a.score}</strong><span>/100</span></p>}
      <div className="lrow-foot">
        {(show('ral') || show('modalita') || show('tragitto')) && (
          <dl className="lrow-facts">
            {show('ral') && <div><dt>RAL</dt><dd>{formatSalary(effectiveSalary(o))}</dd></div>}
            {show('modalita') && <div><dt>Lavoro</dt><dd>{workModeLabel(o)}</dd></div>}
            {show('tragitto') && <div title={o.commute?.summary}><dt>Andata e ritorno</dt><dd>{commuteShort(o)}</dd></div>}
          </dl>
        )}
        <div className="lrow-actions">
          <button type="button" className="icon-button" data-swipe-action="save" aria-label={`Salva: ${o.listing.title}`} title="Salva" disabled={!!o.applicationStatus} onClick={() => { void app.setStatusFor(o, 'saved'); }}><Icon name="bookmark" size={18} /></button>
          <button type="button" className="icon-button" data-swipe-action="sent" aria-label={`Segna inviata: ${o.listing.title}`} title="Segna inviata" disabled={sent} onClick={() => { void app.setStatusFor(o, 'applied'); }}><Icon name="send" size={18} /></button>
          {url && <a className="icon-button" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Apri l'annuncio originale: ${o.listing.title} (nuova scheda)`} title="Apri l'annuncio originale"><Icon name="open" size={18} /></a>}
        </div>
      </div>
    </article>
  );
}

/** Il percorso di un annuncio dentro il setaccio, maglia per maglia. */
export function MeshPath({ o }: { o: Opportunity }) {
  const stopping = new Set(blockers(o));
  const steps = MESHES.map((m) => {
    const gates = o.assessment.gates.filter((g) => (m.gates as readonly string[]).includes(g.id));
    const state: 'pass' | 'ask' | 'stop' | 'none' = gates.some((g) => stopping.has(g)) ? 'stop' : gates.some((g) => g.state !== 'pass' && g.action !== 'ignore') ? 'ask' : gates.length ? 'pass' : 'none';
    return { id: m.id, label: m.label, state, why: tidy(gates.filter((g) => g.state !== 'pass').map((g) => g.reason).join('; ')) };
  }).filter((s) => s.id !== 'altro' && !(s.state === 'none' && s.id !== 'inviate'));
  const WORD = { pass: 'passa', ask: 'da chiarire', stop: 'si ferma', none: 'passa' } as const;
  const SIGN = { pass: 'check', ask: 'question', stop: 'cross', none: 'check' } as const;
  return (
    <ol className="meshpath" aria-label="Percorso nel setaccio">
      {steps.map((s) => (
        <li key={s.id} className={`is-${s.state}`} title={s.why || undefined}>
          <span className="meshpath-dot"><Icon name={SIGN[s.state]} size={13} /></span>
          <span>{s.label}<span className="sr-only">: {WORD[s.state]}</span></span>
        </li>
      ))}
    </ol>
  );
}
