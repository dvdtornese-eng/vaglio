// Il comportamento da telefono: gesti, passaggio tra le pagine, tastiera, ritorno nell'app.
// Tutto ciò che qui si fa con un gesto ha anche un comando visibile.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { App } from './store.tsx';

const root = () => document.documentElement;
const matches = (q: string) => matchMedia(q).matches;
const still = () => matches('(prefers-reduced-motion: reduce)');
/** Aperta dalla schermata Home: mancano la barra del browser, «ricarica» e il trascina per aggiornare. */
export const installed = () => matches('(display-mode: standalone)') || (navigator as { standalone?: boolean }).standalone === true;
const TEXT_FIELD = 'textarea, select, input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=file])';

/* ---------- passaggio tra le pagine ---------- */

export interface Route { page: string; arg: string | undefined }
const ORDER = ['oggi', 'annunci', 'candidature', 'report', 'criteri', 'fonti'];
const LISTS = ['oggi', 'annunci', 'candidature', 'report'];
const key = (r: Route) => `${r.page}/${r.arg ?? ''}`;
// le parti del report («Analisi», «Già proposte») sono sorelle, non un livello più sotto
export const deep = (r: Route) => r.page === 'annuncio' || (r.page === 'candidature' && !!r.arg) || (r.page === 'report' && !!r.arg && !['analisi', 'proposte'].includes(r.arg));
const places = new Map<string, number>();

/** Cambia pagina ricordando dove eri negli elenchi; sul telefono la nuova entra scorrendo. */
export function changePage(from: Route, to: Route, apply: () => void, browserAnimated: boolean) {
  places.set(key(from), window.scrollY);
  const back = deep(from) && !deep(to) && LISTS.includes(to.page);
  const run = () => {
    flushSync(apply);
    window.scrollTo(0, back ? places.get(key(to)) ?? 0 : 0);
    // il comando che aveva il fuoco è sparito con la pagina: chi usa tastiera o lettore riparte dal contenuto
    if (document.activeElement === document.body) document.getElementById('contenuto')?.focus({ preventScroll: true });
  };
  const way = deep(to) && !deep(from) ? 'push' : deep(from) && !deep(to) ? 'pop'
    : from.page === to.page ? null : ORDER.indexOf(to.page) > ORDER.indexOf(from.page) ? 'left' : 'right';
  // con il gesto «indietro» il browser ha già mosso la pagina: non si anima due volte
  if (!way || browserAnimated || still() || !matches('(max-width: 899px)') || !document.startViewTransition) { run(); return; }
  root().dataset.nav = way;
  const t = document.startViewTransition(run);
  void t.ready.catch(() => {});
  void t.finished.catch(() => {}).then(() => { if (root().dataset.nav === way) delete root().dataset.nav; });
}

/* ---------- trascina per chiudere ---------- */

/** Sul telefono le finestre salgono dal basso e si chiudono tirandole giù. */
export function useDragToClose(ref: RefObject<HTMLDialogElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });
  useEffect(() => {
    const el = ref.current;
    if (!el || el.classList.contains('palette')) return;
    const box = el.firstElementChild as HTMLElement;
    let from: { x: number; y: number; at: number } | null = null;
    let dy = 0, dragging = false, written = false, timer = 0;
    const input = () => { written = true; };
    const start = (e: TouchEvent) => {
      from = null; dy = 0; dragging = false;
      if (e.touches.length !== 1 || !matches('(max-width: 599px)')) return;
      const target = e.target as HTMLElement;
      if (!target.closest('.dialog-head')) {
        // dal contenuto si trascina solo se è già in cima, non da un campo, e se non si perderebbe ciò che hai scritto
        if (written || target.closest(TEXT_FIELD) || target.matches('input')) return;
        for (let n: HTMLElement | null = target; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return;
      }
      from = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, at: e.timeStamp };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const x = e.touches[0]!.clientX - from.x;
      dy = e.touches[0]!.clientY - from.y;
      if (!dragging) {
        if (Math.hypot(x, dy) < 8) return;
        if (dy <= Math.abs(x)) { from = null; return; }
        dragging = true;
      }
      e.preventDefault();
      box.style.transition = 'none';
      box.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const end = (e: TouchEvent) => {
      if (!from || !dragging) { from = null; return; }
      const fast = dy > 40 && dy / Math.max(1, e.timeStamp - from.at) > 0.5;
      from = null;
      box.style.transition = '';
      if (e.type === 'touchend' && (dy > 110 || fast)) {
        box.style.transform = 'translateY(105%)';
        timer = window.setTimeout(() => close.current(), still() ? 0 : 180);
      } else box.style.transform = '';
    };
    el.addEventListener('input', input);
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('input', input);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);
}

/* ---------- gesti sulle pagine ---------- */

const FAR = 88;   // quanto trascinare una riga perché l'azione parta
const PULL = 72;  // quanto tirare la pagina per aggiornarla

/** Riga di annuncio: verso destra salva, verso sinistra segna inviata. Avviso: verso un lato o l'altro, si chiude. */
function swipes(): () => void {
  let item: HTMLElement | null = null;
  let button: HTMLButtonElement | null = null;
  let from = { x: 0, y: 0 }, dx = 0, on = false;
  const reset = () => {
    if (!item) return;
    item.style.removeProperty('--dx');
    delete item.dataset.swipe;
    delete item.dataset.ready;
    item = null;
  };
  const start = (e: TouchEvent) => {
    reset();
    const target = e.target as HTMLElement;
    const found = target.closest<HTMLElement>('.lrow, .toast:not(.is-busy)');
    const x = e.touches[0]!.clientX;
    // i bordi dello schermo restano al gesto «indietro» del telefono
    if (!found || found.closest('.widget.editing') || e.touches.length !== 1 || x < 24 || x > innerWidth - 24) return;
    item = found; from = { x, y: e.touches[0]!.clientY }; dx = 0; on = false; button = null;
  };
  const move = (e: TouchEvent) => {
    if (!item) return;
    dx = e.touches[0]!.clientX - from.x;
    const dy = e.touches[0]!.clientY - from.y;
    if (!on) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.5) { item = null; return; }
      on = true;
    }
    if (e.cancelable) e.preventDefault();
    if (item.classList.contains('lrow')) {
      const action = dx > 0 ? 'save' : 'sent';
      button = item.querySelector<HTMLButtonElement>(`[data-swipe-action="${action}"]`);
      item.dataset.swipe = !button || button.disabled ? `${action}-off` : action;
      if (button && !button.disabled && Math.abs(dx) >= FAR) item.dataset.ready = ''; else delete item.dataset.ready;
      item.style.setProperty('--dx', `${Math.max(-140, Math.min(140, button?.disabled ? dx / 4 : dx))}px`);
    } else {
      item.dataset.swipe = 'toast';
      item.style.setProperty('--dx', `${dx}px`);
    }
  };
  const end = (e: TouchEvent) => {
    if (item && on && e.type === 'touchend') {
      // prima l'azione, poi lo scudo: il tocco che chiude il gesto non deve anche aprire l'annuncio
      if (Math.abs(dx) >= FAR) {
        if (item.classList.contains('lrow')) { if (button && !button.disabled) button.click(); }
        else item.querySelector<HTMLButtonElement>('[aria-label="Chiudi l\'avviso"]')?.click();
      }
      const eat = (c: Event) => { c.preventDefault(); c.stopPropagation(); };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 350);
    }
    reset();
  };
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
  return () => {
    reset();
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
  };
}

/** Dalla schermata Home non c'è «ricarica»: tirando giù in cima alla pagina si rileggono i dati. */
function pullToRefresh(refresh: () => Promise<void>): () => void {
  if (!installed()) return () => {};
  const mark = document.createElement('div');
  mark.className = 'pull';
  mark.setAttribute('aria-hidden', 'true');
  document.body.append(mark);
  let from: { x: number; y: number } | null = null;
  let dy = 0, loading = false;
  const hide = () => { from = null; dy = 0; mark.style.transform = ''; mark.className = 'pull'; };
  const start = (e: TouchEvent) => {
    from = null; dy = 0;
    const target = e.target as HTMLElement;
    if (loading || window.scrollY > 0 || e.touches.length !== 1 || target.closest(`dialog, [popover], .trial, .handle, .widget.editing, ${TEXT_FIELD}`)) return;
    for (let n: HTMLElement | null = target; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return;
    from = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
  };
  const move = (e: TouchEvent) => {
    if (!from) return;
    dy = e.touches[0]!.clientY - from.y;
    if (dy < 10 || Math.abs(e.touches[0]!.clientX - from.x) > dy || window.scrollY > 0) { mark.style.transform = ''; mark.className = 'pull'; return; }
    if (e.cancelable) e.preventDefault();
    mark.className = dy / 2 >= PULL ? 'pull is-ready' : 'pull is-on';
    mark.style.transform = `translate(-50%, ${Math.min(PULL + 16, dy / 2)}px) rotate(${dy * 2}deg)`;
  };
  const end = async (e: TouchEvent) => {
    const go = from && e.type === 'touchend' && mark.classList.contains('is-ready');
    from = null;
    if (!go) { hide(); return; }
    loading = true;
    mark.className = 'pull is-loading';
    mark.style.transform = `translate(-50%, ${PULL}px)`;
    await refresh();
    loading = false;
    hide();
  };
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
  return () => {
    mark.remove();
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
  };
}

/** Con la tastiera aperta le barre in basso si tolgono di mezzo. */
function keyboard(): () => void {
  if (!matches('(pointer: coarse)')) return () => {};
  const check = () => root().toggleAttribute('data-typing', !!document.activeElement?.matches(TEXT_FIELD) && !document.activeElement.matches('select'));
  const later = () => setTimeout(check, 50);
  document.addEventListener('focusin', check);
  document.addEventListener('focusout', later);
  return () => { document.removeEventListener('focusin', check); document.removeEventListener('focusout', later); root().removeAttribute('data-typing'); };
}

export function usePhone(app: App, title: string) {
  const latest = useRef(app);
  latest.current = app;

  useEffect(() => {
    const stop = [swipes(), pullToRefresh(() => latest.current.reload()), keyboard()];
    // senza un ascoltatore del tocco, iOS non applica lo stile «premuto»
    const touched = () => {};
    document.addEventListener('touchstart', touched, { passive: true });
    // toccare la sezione in cui sei già riporta in cima
    const top = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('.nav a, .topbar .brand');
      if (!a || e.defaultPrevented || a.hash !== location.hash) return;
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
    };
    document.addEventListener('click', top);
    // tornando nell'app dopo un po', i dati si rileggono: la ricerca può essere girata nel frattempo
    let away = 0;
    const seen = () => {
      if (document.hidden) { away = Date.now(); return; }
      if (away && Date.now() - away > 120_000 && !latest.current.busy) void latest.current.reload();
      away = 0;
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      stop.forEach((s) => s());
      document.removeEventListener('touchstart', touched);
      document.removeEventListener('click', top);
      document.removeEventListener('visibilitychange', seen);
    };
  }, []);

  useEffect(() => { document.title = title; }, [title]);

  // la barra di stato del telefono prende il colore scelto
  useEffect(() => {
    const deepColor = getComputedStyle(root()).getPropertyValue('--deep').trim();
    // il «mio colore» è scritto in oklch: un punto disegnato lo traduce in un colore che ogni telefono capisce
    const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    if (!deepColor || !dot) return;
    dot.fillStyle = deepColor;
    dot.fillRect(0, 0, 1, 1);
    const hex = [...dot.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', `#${hex}`);
  }, [app.prefs]);
}
