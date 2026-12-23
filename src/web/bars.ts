// Le barre mobili: nastro (sul telefono la barra in alto) e sezioni. Si trascinano su un altro bordo, si allargano,
// si nascondono e si rimettono a posto. La scelta sta nelle preferenze, separata tra computer e telefono.
// Finché nessuno tocca niente vale l'impaginazione di sempre: le regole di bars.css si accendono solo con `data-bars`.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import {
  BAR_LABEL, BAR_SIZE, barsUntouched, clampSize, defaultBars, EDGE_LABEL, nearestEdge, patchBar, vertical,
  type BarId, type BarPlace, type Bars, type Device, type Edge, type Prefs,
} from '../domain/prefs.ts';
import { useApp, type App } from './store.tsx';

const WIDE = '(min-width: 900px)';
const watchWide = (changed: () => void) => { const m = matchMedia(WIDE); m.addEventListener('change', changed); return () => m.removeEventListener('change', changed); };
export const useDevice = (): Device => (useSyncExternalStore(watchWide, () => matchMedia(WIDE).matches) ? 'wide' : 'phone');

export function useBars(): Bars[Device] {
  const app = useApp();
  return app.prefs.bars[useDevice()];
}

/** La misura scelta, o quella di partenza per il verso in cui sta la barra. */
export const sizeOf = (id: BarId, b: BarPlace): number => {
  const side = vertical(b.edge) ? 'width' : 'height';
  return b[side] ?? BAR_SIZE[id][side].base;
};

/** Le modifiche passano dalle preferenze: si salvano e si annullano come il resto. */
export function barActions(app: App, device: Device) {
  const change = (id: BarId, patch: Partial<BarPlace>, said?: string, merge?: string) =>
    app.savePrefs(patchBar<Prefs>(app.currentPrefs(), device, id, patch), said, merge);
  const now = (id: BarId) => app.currentPrefs().bars[device][id];
  return {
    move(id: BarId, edge: Edge) {
      const b = now(id);
      if (b.edge === edge && !b.hidden) return;
      change(id, { edge, hidden: false }, `${BAR_LABEL[id]} ${EDGE_LABEL[edge].toLowerCase()}.`);
    },
    hide(id: BarId, hidden: boolean) {
      change(id, { hidden }, hidden ? `${BAR_LABEL[id]} nascosta.` : undefined);
    },
    resize(id: BarId, size: number) {
      const b = now(id);
      change(id, { [vertical(b.edge) ? 'width' : 'height']: clampSize(id, b.edge, size) }, undefined, `misura-${id}`);
    },
    reset() {
      app.savePrefs({ ...app.currentPrefs(), bars: { ...app.currentPrefs().bars, [device]: defaultBars()[device] } }, 'Barre rimesse a posto.');
    },
  };
}

const ELEMENTS: Record<BarId, string> = { commands: '.shell > .ribbon, .shell > .topbar', sections: '.shell > .nav' };
const SIDE: Record<Edge, string> = { top: 'top', bottom: 'bottom', left: 'left', right: 'right' };

/** Scrive sulla radice dove stanno le barre e quanto posto occupano davvero. */
export function useBarLayout() {
  const app = useApp();
  const device = useDevice();
  const bars = app.prefs.bars[device];
  useLayoutEffect(() => {
    const root = document.documentElement;
    const custom = !barsUntouched(bars, device);
    if (custom) root.dataset.bars = device; else delete root.dataset.bars;
    for (const id of ['commands', 'sections'] as const) {
      const b = bars[id];
      root.dataset[id] = b.hidden ? 'hidden' : b.edge;
      root.style.setProperty(`--${id}-size`, `${sizeOf(id, b)}px`);
      // misure strette: restano le icone
      root.toggleAttribute(`data-${id}-icons`, vertical(b.edge) ? sizeOf(id, b) < 76 : sizeOf(id, b) < 54);
      root.toggleAttribute(`data-${id}-rows`, vertical(b.edge) && sizeOf(id, b) >= 150);
    }
    const measure = () => {
      const inset: Record<string, number> = {};
      const set = (name: string, v: number) => root.style.setProperty(name, `${v}px`);
      for (const id of ['commands', 'sections'] as const) {
        const el = document.querySelector<HTMLElement>(ELEMENTS[id].split(', ').find((s) => { const x = document.querySelector<HTMLElement>(s); return !!x && x.offsetHeight > 0; }) ?? 'none');
        const edge = bars[id].edge;
        for (const side of Object.values(SIDE)) {
          const v = el && side === edge ? (vertical(edge) ? el.offsetWidth : el.offsetHeight) : 0;
          set(`--${id}-${side}`, v);
          inset[side] = (inset[side] ?? 0) + v;
        }
      }
      if (custom) { set('--rh', inset.top!); set('--nav-h', inset.bottom!); set('--li', inset.left!); set('--ri', inset.right!); return; }
      for (const name of ['--nav-h', '--li', '--ri']) root.style.removeProperty(name);
      // di partenza, a chi si appoggia sotto serve solo l'altezza del nastro
      const ribbon = document.querySelector<HTMLElement>('.shell > .ribbon');
      if (ribbon?.offsetHeight) set('--rh', ribbon.offsetHeight); else root.style.removeProperty('--rh');
    };
    const watch = new ResizeObserver(measure);
    const elements = document.querySelectorAll('.shell > .ribbon, .shell > .topbar, .shell > .nav');
    elements.forEach((el) => watch.observe(el));
    measure();
    return () => watch.disconnect();
  }, [bars, device]);
}

/* ---------- trascinare una barra ---------- */

const NOT_A_HANDLE = 'input, textarea, select, .menu, dialog';
const THRESHOLD = 12;

/**
 * Si prende una barra (dal suo fondo o da un suo tasto) e la si porta verso un altro bordo. Un clic senza movimento
 * resta un clic. Restituisce la barra in mano e il bordo su cui cadrebbe, per disegnare il bersaglio.
 */
export function useBarDrag(): { id: BarId; edge: Edge } | null {
  const app = useApp();
  const device = useDevice();
  const [drag, setDrag] = useState<{ id: BarId; edge: Edge } | null>(null);
  useEffect(() => {
    let start: { id: BarId; x: number; y: number; pointer: number } | null = null;
    let over: Edge | null = null;
    const stop = () => { start = null; over = null; setDrag(null); delete document.documentElement.dataset.dragging; };
    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      const bar = target.closest<HTMLElement>('[data-bar]');
      if (!bar || e.button !== 0 || target.closest(NOT_A_HANDLE)) return;
      // un nastro verticale scorre con il dito: lì si prende solo dalla sua testata
      if (e.pointerType !== 'mouse' && bar.matches('.ribbon') && !target.closest('.titlebar')) return;
      start = { id: bar.dataset.bar as BarId, x: e.clientX, y: e.clientY, pointer: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.pointer) return;
      if (!over && Math.hypot(e.clientX - start.x, e.clientY - start.y) < THRESHOLD) return;
      over = nearestEdge(e.clientX, e.clientY, document.documentElement.clientWidth, window.innerHeight);
      document.documentElement.dataset.dragging = '';
      setDrag({ id: start.id, edge: over });
    };
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.pointer) return;
      if (over) {
        barActions(app, device).move(start.id, over);
        // il rilascio sopra un tasto della barra non deve anche premerlo
        const swallow = (c: Event) => { c.preventDefault(); c.stopPropagation(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      }
      stop();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && over) { e.preventDefault(); e.stopPropagation(); stop(); } };
    // il browser non deve mettersi a trascinare un collegamento per conto suo
    const native = (e: DragEvent) => { if (start) e.preventDefault(); };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', key, true);
    window.addEventListener('dragstart', native);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('dragstart', native);
    };
  }, [app, device]);
  return drag;
}
