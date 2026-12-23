import { useEffect, useState, type CSSProperties, type MouseEvent } from 'react';
import { effectiveSalary, formatSalary, workModeLabel } from '../../domain/assess.ts';
import type { Group, Opportunity } from '../../domain/types.ts';
import { useCommands } from '../commands.ts';
import { useContextMenu } from '../ContextMenu.tsx';
import { Icon } from '../icons.tsx';
import { BulkBar, Splitter, listingMenu, useSplit } from '../listing-tools.tsx';
import { CommandButton } from '../Ribbon.tsx';
import { employerName, placeName, tidy, worstMinutes } from '../sieve.ts';
import { useApp } from '../store.tsx';
import { Empty, ListingRow, Mark, MeshPath, SourceBadge, commuteShort } from '../ui.tsx';
import { useUi } from '../ui-state.tsx';

type Filter = Group | 'all';
type Sort = 'score' | 'newest' | 'commute';
const FILTERS: [Filter, string][] = [['all', 'Tutte'], ['confirmed', 'Confermate'], ['clarify', 'Da chiarire'], ['unverifiable', 'Non verificabili'], ['excluded', 'Escluse']];
const ORDER: Record<Group, number> = { confirmed: 0, clarify: 1, unverifiable: 2, excluded: 3 };

// Le scelte restano quando si torna indietro da un annuncio; filtro e ordine anche alla prossima apertura.
const CHOICES = 'vaglio.elenco';
const SORTS: Sort[] = ['score', 'newest', 'commute'];
const memory: { filter: Filter; q: string; sort: Sort } = { filter: 'all', q: '', sort: 'score' };
try {
  const saved = JSON.parse(localStorage.getItem(CHOICES) ?? '{}') as { filter?: Filter; sort?: Sort };
  if (FILTERS.some(([f]) => f === saved.filter)) memory.filter = saved.filter!;
  if (SORTS.includes(saved.sort!)) memory.sort = saved.sort!;
} catch { /* memoria non disponibile */ }
const remember = () => { try { localStorage.setItem(CHOICES, JSON.stringify({ filter: memory.filter, sort: memory.sort })); } catch { /* memoria non disponibile */ } };

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function commuteMinutes(o: Opportunity): number {
  if (!o.commute) return Infinity;
  const total = (worstMinutes(o, 'outbound') ?? 0) + (worstMinutes(o, 'inbound') ?? 0);
  return total || Infinity;
}

const published = (o: Opportunity) => Date.parse(o.listing.publishedAt ?? o.firstSeenAt) || 0;

/** Su schermi larghi l'annuncio scelto si legge accanto all'elenco. */
function useWide() {
  const query = '(min-width: 1180px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

export function Opportunita() {
  const app = useApp();
  const ui = useUi();
  const wide = useWide();
  const [filter, setFilterState] = useState<Filter>(() => {
    const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('gruppo');
    return FILTERS.find(([f]) => f === asked)?.[0] ?? memory.filter;
  });
  const [q, setQState] = useState(memory.q);
  const [sort, setSortState] = useState<Sort>(memory.sort);
  const setFilter = (f: Filter) => { memory.filter = f; remember(); setFilterState(f); };
  const setQ = (v: string) => { memory.q = v; setQState(v); };
  const setSort = (v: Sort) => { memory.sort = v; remember(); setSortState(v); };
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const context = useContextMenu('Azioni sull’annuncio');
  const split = useSplit();

  const needle = plain(q.trim());
  const found = app.opportunities.filter((o) => !needle
    || plain([o.listing.title, employerName(o), o.overrides.location ?? o.listing.location ?? ''].join(' ')).includes(needle));
  const count = (f: Filter) => (f === 'all' ? found.length : found.filter((o) => o.assessment.group === f).length);
  const list = found.filter((o) => filter === 'all' || o.assessment.group === filter).sort((a, b) => {
    const byScore = b.assessment.score - a.assessment.score || a.id.localeCompare(b.id);
    if (sort === 'newest') return published(b) - published(a) || byScore;
    if (sort === 'commute') {
      const x = commuteMinutes(a), y = commuteMinutes(b);
      return x === y ? byScore : x - y;
    }
    return ORDER[a.assessment.group] - ORDER[b.assessment.group] || byScore;
  });
  const picked = wide ? list.find((o) => o.id === ui.selectedId) ?? null : null;
  // contano solo gli annunci che si vedono: non si elimina niente di nascosto da un filtro
  const chosen = list.filter((o) => selection.has(o.id));
  const stop = () => { setSelecting(false); setSelection(new Set()); setAnchor(null); };
  const toggle = (id: string, range: boolean) => {
    const next = new Set(selection);
    const from = list.findIndex((o) => o.id === anchor), to = list.findIndex((o) => o.id === id);
    if (range && from >= 0 && to >= 0) list.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((o) => next.add(o.id));
    else if (!next.delete(id)) next.add(id);
    setSelecting(true);
    setSelection(next);
    setAnchor(id);
  };
  const onMenu = (e: MouseEvent, o: Opportunity) => context.show(e, listingMenu(app, ui, o, () => toggle(o.id, false), selection.has(o.id)));

  // j e k scorrono l'elenco, x seleziona, Canc elimina l'annuncio scelto
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (ui.dialog || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, dialog, [popover]')) return;
      const focused = (e.target as HTMLElement).closest<HTMLElement>('[data-listing]')?.dataset.listing ?? ui.selectedId;
      const here = list.find((o) => o.id === focused);
      if (e.key === 'Escape' && selecting) { stop(); return; }
      if (e.key === 'Delete' && here && !chosen.length) { e.preventDefault(); ui.select(here.id); ui.open('delete'); return; }
      if (!ui.singleKeys) return;
      if (e.key === 'x' && here) { e.preventDefault(); toggle(here.id, false); return; }
      if (e.key !== 'j' && e.key !== 'k') return;
      const at = list.findIndex((o) => o.id === ui.selectedId);
      const next = list[Math.max(0, Math.min(list.length - 1, at + (e.key === 'j' ? 1 : -1)))];
      if (!next) return;
      e.preventDefault();
      if (wide) ui.select(next.id);
      const row = document.querySelector<HTMLElement>(`[data-listing="${CSS.escape(next.id)}"]`);
      row?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest' });
      if (!wide) ui.select(next.id);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Annunci</h1>
          <p className="sub">Tutto quello che hai raccolto, giudicato con {app.trying ? 'i criteri che stai provando' : 'i criteri di adesso'}.</p>
        </div>
        <button type="button" className="primary" onClick={() => ui.open('add')}><Icon name="plus" size={18} />Aggiungi un annuncio</button>
      </header>

      <div className="filterbar">
        <div className="segmented" role="group" aria-label="Filtra per gruppo">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label} <span className="n">{count(f)}</span></button>
          ))}
        </div>
        <label className="searchbox">
          <Icon name="search" size={18} />
          <span className="sr-only">Cerca per ruolo, datore o sede</span>
          <input type="search" placeholder="Ruolo, datore o sede" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button type="button" aria-pressed={selecting} disabled={!list.length} onClick={() => (selecting ? stop() : setSelecting(true))}><Icon name="check" size={18} />Seleziona</button>
        <label className="inline">
          <span>Ordina per</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="score">Coerenza con i criteri</option>
            <option value="newest">Più recenti</option>
            <option value="commute">Tragitto più breve</option>
          </select>
        </label>
      </div>
      <p className="sr-only" role="status">{list.length} annunci mostrati</p>

      {selecting && <BulkBar picked={chosen} all={list.length} onAll={() => setSelection(new Set(list.map((o) => o.id)))} onDone={stop} />}

      <div ref={split.box} className={wide && list.length ? 'split is-resizable' : undefined} style={{ '--list': `${split.share}%` } as CSSProperties}>
        {list.length > 0 ? (
          <section className="listbox" aria-labelledby="elenco">
            <h2 id="elenco" className="sr-only">Elenco</h2>
            <div className="rows">{list.map((o) => (
              <ListingRow key={o.id} o={o} picked={picked?.id === o.id} onPick={wide ? ui.select : undefined} selecting={selecting} selected={selection.has(o.id)} onToggle={toggle} onMenu={onMenu} />
            ))}</div>
          </section>
        ) : app.opportunities.length === 0 ? (
          <Empty title="Non c'è ancora nessun annuncio">
            {app.server.run?.status === 'failed' && <p>L'ultima ricerca non è riuscita: non significa che non ci siano annunci.</p>}
            <p><a href="#/fonti">Aggiungi una fonte</a> e cerca dalla pagina <a href="#/oggi">Oggi</a>, oppure aggiungi un annuncio a mano.</p>
          </Empty>
        ) : (
          <Empty title="Nessun annuncio con questi filtri">
            {filter === 'confirmed' && <p>Nessuna confermata è un risultato normale: controlla quelle da chiarire.</p>}
            <button type="button" onClick={() => { setFilter('all'); setQ(''); }}>Mostra tutti gli annunci</button>
          </Empty>
        )}
        {wide && list.length > 0 && <><Splitter box={split.box} share={split.share} set={split.set} /><Preview o={picked} /></>}
      </div>
      {context.menu}
    </>
  );
}

function Preview({ o }: { o: Opportunity | null }) {
  const commands = useCommands();
  if (!o) {
    return (
      <aside className="preview is-empty" aria-label="Anteprima">
        <Icon name="list" size={28} />
        <p>Scegli un annuncio per leggerlo qui, accanto all'elenco.</p>
        <p className="hint"><kbd>j</kbd> e <kbd>k</kbd> scorrono l'elenco.</p>
      </aside>
    );
  }
  const a = o.assessment;
  return (
    <aside className="preview" aria-label="Anteprima">
      <h2>{o.listing.title}</h2>
      <p className="sub">{employerName(o)}, {placeName(o)}</p>
      <div className="tags"><Mark group={a.group} /><SourceBadge provider={o.listing.provider} /><span className="tag">Coerenza {a.score} su 100</span></div>
      <div className="preview-actions">
        {['annuncio-scheda', 'annuncio-apri', 'annuncio-salva', 'annuncio-inviata'].map((id) => commands.get(id) && <CommandButton key={id} c={commands.get(id)!} />)}
      </div>
      <dl className="facts">
        <div><dt>RAL</dt><dd>{formatSalary(effectiveSalary(o))}</dd></div>
        <div><dt>Lavoro</dt><dd>{workModeLabel(o)}</dd></div>
        <div><dt>Andata e ritorno</dt><dd>{commuteShort(o)}</dd></div>
      </dl>
      <h3>Nel setaccio</h3>
      <MeshPath o={o} />
      {a.reasons.length > 0 && (
        <>
          <h3>{a.group === 'excluded' ? 'Perché è scartata' : 'Da chiarire'}</h3>
          <ul>{a.reasons.map((r, i) => <li key={i}>{tidy(r)}</li>)}</ul>
        </>
      )}
      {a.missing.length > 0 && <p><strong>Ti manca:</strong> {a.missing.join(', ')}</p>}
      {a.matched.length > 0 && <p><strong>Citano competenze che hai:</strong> {a.matched.join(', ')}</p>}
      <h3>Testo</h3>
      <p className="excerpt">{o.listing.description || 'Testo non disponibile.'}</p>
    </aside>
  );
}
