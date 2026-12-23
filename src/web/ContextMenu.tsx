// Il menu del tasto destro (o del tasto Menu, o Maiusc F10) sugli elementi di un elenco.
import { useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Command } from './commands.ts';
import { MenuItem, menuKeys, placePopover } from './Menu.tsx';

export interface ContextSection { label?: string; items: Command[] }
export type ShowMenu = (e: MouseEvent, sections: ContextSection[]) => void;

export function useContextMenu(label: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [sections, setSections] = useState<ContextSection[]>([]);
  const show: ShowMenu = (e, next) => {
    // nei campi e sul testo selezionato resta il menu del browser
    if ((e.target as HTMLElement).closest('input, textarea, select') || String(window.getSelection())) return;
    e.preventDefault();
    const box = (e.target as HTMLElement).getBoundingClientRect();
    const x = e.clientX || box.left + 8, y = e.clientY || box.bottom;
    flushSync(() => setSections(next));
    const menu = ref.current!;
    if (menu.matches(':popover-open')) menu.hidePopover();
    menu.showPopover();
    // il puntatore resta dentro il menu, così il rilascio del tasto non lo richiude
    placePopover(menu, { left: x - 6, top: y - 6, bottom: y - 8 });
    menu.querySelector('button')?.focus({ preventScroll: true });
  };
  const menu = (
    <div ref={ref} popover="auto" className="menu" role="menu" aria-label={label} onKeyDown={(e) => menuKeys(e, true)}>
      {sections.map((s, i) => (
        <div key={s.label ?? i} role="group" aria-label={s.label ?? label} className="menu-section">
          {s.label && <p className="menu-title" aria-hidden="true">{s.label}</p>}
          {s.items.map((c) => <MenuItem key={c.id} c={c} asMenu onDone={() => ref.current?.hidePopover()} />)}
        </div>
      ))}
    </div>
  );
  return { show, menu };
}
