// Gli strumenti dell'elenco degli annunci: menu del tasto destro, azioni su più annunci insieme, divisorio con l'anteprima.
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { effectiveSalary, formatSalary, workModeLabel } from '../domain/assess.ts';
import { cell } from '../domain/report.ts';
import { localParts } from '../domain/time.ts';
import { STATUS_LABEL, type ApplicationStatus, type Opportunity } from '../domain/types.ts';
import type { ContextSection } from './ContextMenu.tsx';
import { Dialog } from './Dialog.tsx';
import { download } from './files.ts';
import { Icon } from './icons.tsx';
import { employerName, placeName } from './sieve.ts';
import { useApp, type App } from './store.tsx';
import { commuteShort } from './ui.tsx';
import { go, type Ui } from './ui-state.tsx';

const webUrl = (o: Opportunity) => (/^https?:\/\//i.test(o.listing.url) ? o.listing.url : null);
export const isSent = (o: Opportunity) => o.assessment.gates.some((g) => g.id === 'applied' && g.state === 'fail');
const target = (o: Opportunity) => ({ opportunityId: o.id, employer: employerName(o), title: o.listing.title });
const count = (n: number) => (n === 1 ? '1 annuncio' : `${n} annunci`);

function copyLink(app: App, url: string): void {
  const failed = () => app.notify({ kind: 'error', text: 'Il browser non permette di copiare il link.' });
  if (!navigator.clipboard) { failed(); return; }
  void navigator.clipboard.writeText(url).then(() => app.notify({ kind: 'ok', text: 'Link copiato.' }), failed);
}

export function listingMenu(app: App, ui: Ui, o: Opportunity, select: () => void, selected: boolean): ContextSection[] {
  const url = webUrl(o);
  return [
    { items: [
      { id: 'riga-scheda', label: 'Apri la scheda', icon: 'report', run: () => go(`annuncio/${o.id}`) },
      { id: 'riga-originale', label: 'Annuncio originale', icon: 'open', off: url ? undefined : 'Nessun link disponibile', run: () => { window.open(url!, '_blank', 'noopener,noreferrer'); } },
      { id: 'riga-copia', label: 'Copia link', icon: 'copy', off: url ? undefined : 'Nessun link disponibile', run: () => copyLink(app, url!) },
    ] },
    { items: [
      { id: 'riga-salva', label: 'Salva', icon: 'bookmark', off: o.applicationStatus ? `Stato: ${STATUS_LABEL[o.applicationStatus]}` : undefined, run: () => { void app.setStatusFor(o, 'saved'); } },
      { id: 'riga-inviata', label: 'Segna inviata', icon: 'send', off: isSent(o) ? 'Risulta già inviata' : undefined, run: () => { void app.setStatusFor(o, 'applied'); } },
    ] },
    { items: [
      { id: 'riga-seleziona', label: selected ? 'Togli dalla selezione' : 'Seleziona', icon: 'check', run: select },
      { id: 'riga-elimina', label: 'Elimina', icon: 'trash', danger: true, run: () => { ui.select(o.id); ui.open('delete'); } },
    ] },
  ];
}

export function listCsv(list: Opportunity[]): string {
  const head = ['gruppo', 'datore', 'ruolo', 'sede', 'punteggio', 'ral', 'modalita', 'andata_e_ritorno', 'stato', 'link'];
  const group = { confirmed: 'confermata', clarify: 'da_chiarire', unverifiable: 'non_verificabile', excluded: 'esclusa' } as const;
  const rows = list.map((o) => [group[o.assessment.group], employerName(o), o.listing.title, placeName(o), o.assessment.score, formatSalary(effectiveSalary(o)),
    workModeLabel(o), commuteShort(o), o.applicationStatus ? STATUS_LABEL[o.applicationStatus] : '', o.listing.url]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** La barra che compare quando si selezionano più annunci. */
export function BulkBar({ picked, all, onAll, onDone }: { picked: Opportunity[]; all: number; onAll: () => void; onDone: () => void }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const toSave = picked.filter((o) => !o.applicationStatus);
  const toSend = picked.filter((o) => !isSent(o));
  const mark = async (list: Opportunity[], status: ApplicationStatus, ok: string) => {
    setBusy(true);
    if (await app.logStatusMany(list.map(target), status, ok)) onDone();
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    const ok = await app.actMany(picked.map((o) => ['annuncio-togli', { id: o.id }]), `Tolti: ${count(picked.length)}.`);
    setBusy(false);
    setAsking(false);
    if (ok) onDone();
  };
  const csv = () => download(`vaglio-annunci-${localParts(new Date(), app.saved.schedule.timezone).date}.csv`, `\uFEFF${listCsv(picked)}`, 'text/csv');
  return (
    <div className="bulkbar" role="toolbar" aria-label="Azioni sugli annunci selezionati">
      <strong role="status">{picked.length} selezionati</strong>
      <button type="button" className="small" onClick={onDone}><Icon name="cross" size={16} />Fine</button>
      <button type="button" className="small" disabled={picked.length === all} onClick={onAll}>Tutti ({all})</button>
      <button type="button" className="small" disabled={busy || !toSave.length} onClick={() => { void mark(toSave, 'saved', `Salvati: ${count(toSave.length)}.`); }}><Icon name="bookmark" size={16} />Salva</button>
      <button type="button" className="small" disabled={busy || !toSend.length} onClick={() => { void mark(toSend, 'applied', `Segnati come inviati: ${count(toSend.length)}.`); }}><Icon name="send" size={16} />Segna inviate</button>
      <button type="button" className="small" disabled={!picked.length} onClick={csv}><Icon name="download" size={16} />CSV</button>
      <button type="button" className="small danger" disabled={busy || !picked.length} onClick={() => setAsking(true)}><Icon name="trash" size={16} />Elimina</button>
      {asking && (
        <Dialog title={`Eliminare ${count(picked.length)}?`} alert onClose={() => setAsking(false)}>
          <p>Perdi anche le correzioni. Se la fonte li pubblica ancora, una nuova ricerca può riportarli.</p>
          <div className="row">
            <button type="button" className="danger" disabled={busy} onClick={() => { void remove(); }}>Sì, elimina</button>
            <button type="button" data-autofocus onClick={() => setAsking(false)}>Tienili</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

const SPLIT_KEY = 'vaglio.anteprima';
const SPLIT = { min: 35, max: 72, base: 58 };
const clamp = (v: number) => Math.round(Math.min(SPLIT.max, Math.max(SPLIT.min, v)));
const savedSplit = (): number => {
  try { const v = Number(localStorage.getItem(SPLIT_KEY)); return v ? clamp(v) : SPLIT.base; } catch { return SPLIT.base; }
};

/** Il divisorio tra elenco e anteprima: si trascina, si sposta con le frecce, con un doppio clic torna com'era. */
export function useSplit() {
  const box = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(savedSplit);
  const set = (v: number) => {
    const next = clamp(v);
    setShare(next);
    try { localStorage.setItem(SPLIT_KEY, String(next)); } catch { /* memoria non disponibile */ }
  };
  return { box, share, set };
}

export function Splitter({ box, share, set }: { box: RefObject<HTMLDivElement | null>; share: number; set: (v: number) => void }) {
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = box.current!.getBoundingClientRect();
      set(((ev.clientX - r.left) / r.width) * 100);
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('lostpointercapture', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', up);
  };
  const keys = (e: KeyboardEvent) => {
    const next = e.key === 'ArrowLeft' ? share - 3 : e.key === 'ArrowRight' ? share + 3 : e.key === 'Home' ? SPLIT.min : e.key === 'End' ? SPLIT.max : null;
    if (next == null) return;
    e.preventDefault();
    set(next);
  };
  return (
    <div
      className="splitter" role="separator" aria-orientation="vertical" aria-label="Larghezza dell'elenco" tabIndex={0}
      aria-valuenow={share} aria-valuemin={SPLIT.min} aria-valuemax={SPLIT.max} title="Trascina per cambiare le misure; doppio clic per ripristinare"
      onPointerDown={down} onKeyDown={keys} onDoubleClick={() => set(SPLIT.base)}
    />
  );
}
