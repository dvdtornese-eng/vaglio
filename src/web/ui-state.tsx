// Stato dell'interfaccia: pagina, annuncio selezionato, finestre aperte. Niente di questo tocca i dati.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { changePage } from './phone.ts';
import type { BinId } from './sieve.ts';

export type Dialog = null | 'palette' | 'help' | 'add' | 'delete' | 'sheet' | 'gallery' | 'widget';

export interface Ui {
  page: string;
  arg: string | undefined;
  selectedId: string | null;
  select(id: string | null): void;
  dialog: Dialog;
  open(d: Dialog): void;
  trialOpen: boolean;
  setTrialOpen(v: boolean): void;
  editing: boolean;
  setEditing(v: boolean): void;
  /** Riquadro scelto sulla pagina Oggi: apre la scheda contestuale «Riquadro» nel nastro. */
  widgetId: string | null;
  /** Vista di cui si sta cambiando il nome, nella riga delle viste della pagina Oggi. */
  renaming: string | null;
  setRenaming(id: string | null): void;
  selectWidget(id: string | null): void;
  collapsed: boolean;
  setCollapsed(v: boolean): void;
  singleKeys: boolean;
  setSingleKeys(v: boolean): void;
  bin: BinId | null;
  setBin(v: BinId | null): void;
  announce(text: string): void;
  said: string;
}

const Ctx = createContext<Ui | null>(null);
export const useUi = (): Ui => useContext(Ctx)!;

const PAGES = ['oggi', 'annunci', 'annuncio', 'candidature', 'report', 'criteri', 'fonti'];
const read = () => {
  const [page = '', arg] = location.hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  return { page: PAGES.includes(page) ? page : 'oggi', arg };
};
export const go = (path: string) => { location.hash = `#/${path}`; };

// comodità di interfaccia che restano su questo dispositivo: se il browser non le concede, valgono i default
const load = (key: string, fallback: boolean) => { try { const v = localStorage.getItem(key); return v == null ? fallback : v === '1'; } catch { return fallback; } };
const store = (key: string, v: boolean) => { try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* memoria non disponibile */ } };

export function UiProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState(read);
  const [picked, setPicked] = useState<string | null>(null);
  const [dialog, open] = useState<Dialog>(null);
  const [trialOpen, setTrialOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [widgetId, selectWidget] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [collapsed, setCollapsedState] = useState(() => load('vaglio.barra-chiusa', false));
  const [singleKeys, setSingleKeysState] = useState(() => load('vaglio.tasti-singoli', true));
  const [bin, setBin] = useState<BinId | null>(null);
  const [said, setSaid] = useState('');

  useEffect(() => {
    let current = read(), browserAnimated = false;
    const before = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const pop = (e: PopStateEvent) => { browserAnimated = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition; };
    const on = () => {
      const from = current, next = (current = read());
      changePage(from, next, () => {
        setRoute(next); setPicked(null); open(null);
        if (next.page !== 'oggi') { setEditing(false); selectWidget(null); setRenaming(null); }
        // sul telefono il foglio di prova coprirebbe le pagine che non giudicano annunci; la prova resta attiva
        if (!matchMedia('(min-width: 900px)').matches && !['oggi', 'annunci', 'annuncio'].includes(next.page)) setTrialOpen(false);
      }, browserAnimated);
      browserAnimated = false;
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('hashchange', on);
    return () => { history.scrollRestoration = before; window.removeEventListener('popstate', pop); window.removeEventListener('hashchange', on); };
  }, []);

  const setCollapsed = useCallback((v: boolean) => { setCollapsedState(v); store('vaglio.barra-chiusa', v); }, []);
  const setSingleKeys = useCallback((v: boolean) => { setSingleKeysState(v); store('vaglio.tasti-singoli', v); }, []);

  const value: Ui = {
    ...route,
    selectedId: route.page === 'annuncio' ? route.arg ?? null : picked,
    select: setPicked,
    dialog, open, trialOpen, setTrialOpen, editing, setEditing, widgetId, selectWidget, renaming, setRenaming, collapsed, setCollapsed, singleKeys, setSingleKeys, bin, setBin,
    announce: setSaid, said,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
