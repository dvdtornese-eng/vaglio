// Trascinamento con i puntatori: funziona con il mouse e con il dito. Accanto c'è sempre un comando equivalente.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

interface Drag { id: string; label: string; x: number; y: number; over: string | null }

/** `onOver` segue il bersaglio mentre trascini (per mostrare subito il risultato); `onEnd` dice se è stato lasciato o annullato. */
export function usePointerDrag(attr: string, onDrop: (id: string, over: string) => void, live?: { onOver?(id: string, over: string | null): void; onEnd?(id: string, committed: boolean): void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const watch = useRef(live);
  watch.current = live;
  useEffect(() => () => stop.current?.(), []);

  const start = (e: ReactPointerEvent, id: string, label: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stop.current?.();
    const from = { x: e.clientX, y: e.clientY };
    let at = from, over: string | null = null, moving = false, frame = 0;
    const scroller = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-autoscroll]');
    const look = () => {
      over = document.elementFromPoint(at.x, at.y)?.closest(`[${attr}]`)?.getAttribute(attr) ?? null;
      setDrag({ id, label, x: at.x, y: at.y, over });
      watch.current?.onOver?.(id, over);
    };
    // vicino ai bordi la pagina (o la riga delle colonne) scorre da sola
    const tick = () => {
      if (moving) {
        const dy = at.y < 80 ? -10 : at.y > innerHeight - 90 ? 10 : 0;
        const box = scroller?.getBoundingClientRect();
        const dx = !box ? 0 : at.x < box.left + 40 ? -10 : at.x > box.right - 40 ? 10 : 0;
        if (dy) window.scrollBy(0, dy);
        if (dx) scroller!.scrollLeft += dx;
        if (dy || dx) look();
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY };
      moving ||= Math.hypot(at.x - from.x, at.y - from.y) > 5;
      if (moving) look();
    };
    const end = (commit: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      stop.current = null;
      setDrag(null);
      if (commit && moving && over) drop.current(id, over);
      if (moving) watch.current?.onEnd?.(id, commit && !!over);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    stop.current = () => end(false);
    frame = requestAnimationFrame(tick);
  };

  const ghost: ReactNode = drag && <div className="ghost" aria-hidden="true" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>{drag.label}</div>;
  return { dragging: drag?.id ?? null, over: drag?.over ?? null, start, ghost };
}
