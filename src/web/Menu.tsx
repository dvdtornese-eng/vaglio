// I menu a tendina del nastro: popover nativi (stanno sopra a tutto, Esc e un tocco fuori li chiudono),
// messi al loro posto da qui, percorribili con le frecce. Mostrano sempre la scelta in uso.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { hueColor, type Command } from './commands.ts';
import { Icon, type IconName } from './icons.tsx';
import { useApp } from './store.tsx';

export interface MenuSection { label?: string; items: Command[]; swatches?: boolean; extra?: ReactNode }

/** Tiene un popover dentro la finestra, sotto il punto indicato (o sopra, se sotto non ci sta). */
export function placePopover(el: HTMLElement, at: { left: number; top: number; bottom: number }): void {
  el.style.maxHeight = '';
  const width = el.offsetWidth, height = el.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const below = vh - at.bottom - 10;
  const above = at.top - 10;
  const up = height > below && above > below;
  el.style.left = `${Math.max(6, Math.min(at.left, vw - width - 6))}px`;
  el.style.top = `${up ? Math.max(6, at.top - Math.min(height, above) - 2) : at.bottom + 2}px`;
  el.style.maxHeight = `${Math.max(120, up ? above : below)}px`;
}

const itemsOf = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLElement>('button')];

/** Frecce, Inizio e Fine tra le voci; il cursore della tinta si tiene le sue frecce. */
export function menuKeys(e: KeyboardEvent<HTMLElement>, asMenu: boolean): void {
  const panel = e.currentTarget;
  if (e.key === 'Tab') { if (asMenu) panel.hidePopover(); return; }
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const list = itemsOf(panel);
  const at = list.indexOf(document.activeElement as HTMLElement);
  const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  const next = by ? (at + by + list.length) % list.length : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
  if (next == null) return;
  e.preventDefault();
  e.stopPropagation();
  list[next]?.focus();
}

export function MenuItem({ c, asMenu, onDone }: { c: Command; asMenu: boolean; onDone: () => void }) {
  const role = !asMenu ? undefined : c.check === 'radio' ? 'menuitemradio' : c.check === 'box' ? 'menuitemcheckbox' : 'menuitem';
  const on = c.check ? !!c.pressed : undefined;
  return (
    <button
      type="button" className={`mi${c.danger ? ' is-danger' : ''}`} data-cmd={c.id} role={role} tabIndex={asMenu ? -1 : undefined}
      aria-checked={asMenu ? on : undefined} aria-pressed={asMenu ? undefined : c.pressed} aria-disabled={c.off ? true : undefined}
      title={c.off ?? c.long ?? c.label}
      onClick={() => { if (c.off) return; if (c.check !== 'box') onDone(); c.run(); }}
    >
      <span className="mi-mark">
        {c.check === 'box' ? <span className="mi-box">{on && <Icon name="check" size={13} />}</span>
          : on ? <Icon name="check" size={16} />
            : c.swatch ? <Dot color={c.swatch} /> : <Icon name={c.icon} size={16} />}
      </span>
      <span className="mi-text">{c.label}{c.off && <small>{c.off}</small>}</span>
      {c.keys && <kbd>{c.keys}</kbd>}
    </button>
  );
}

export const Dot = ({ color }: { color: string }) => <span className="dot-colour" aria-hidden="true" style={{ background: color }} />;

export function Swatch({ c, onDone }: { c: Command; onDone?: () => void }) {
  return (
    <button type="button" className="swatch" data-cmd={c.id} aria-pressed={!!c.pressed} aria-label={c.long ?? c.label} title={c.long ?? c.label} style={{ background: c.swatch }} onClick={() => { onDone?.(); c.run(); }}>
      {c.pressed && <Icon name="check" size={16} />}
    </button>
  );
}

/** La tinta del «mio colore»: mentre trascini vedi il risultato, al rilascio si salva. */
export function HueSlider() {
  const app = useApp();
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef(app);
  latest.current = app;
  const saved = app.prefs.hue;
  const [shown, setShown] = useState(saved);
  useEffect(() => { setShown(saved); if (ref.current) ref.current.value = String(saved); }, [saved]);
  useEffect(() => {
    const el = ref.current!;
    const commit = () => {
      const a = latest.current;
      a.savePrefs({ ...a.currentPrefs(), accent: 'mio', hue: Number(el.value) }, undefined, 'tinta');
    };
    el.addEventListener('change', commit);
    return () => el.removeEventListener('change', commit);
  }, []);
  return (
    <div className="hue">
      <label htmlFor={id}>Il mio colore: scegli la tinta <span className="dot-colour" aria-hidden="true" style={{ background: hueColor(shown) }} /></label>
      <input
        id={id} ref={ref} type="range" min={0} max={359} step={1} defaultValue={saved} aria-valuetext={`${shown} gradi`}
        onInput={(e) => {
          const v = Number(e.currentTarget.value);
          setShown(v);
          document.documentElement.dataset.accent = 'mio';
          document.documentElement.style.setProperty('--hue', String(v));
        }}
      />
    </div>
  );
}

interface Props {
  /** Nome del menu. */
  label: string;
  icon: IconName;
  sections: MenuSection[];
  /** Scelta in uso, scritta sul pulsante. */
  value?: string;
  swatch?: string;
  /** Scrive il nome (o la scelta) accanto al segno. */
  named?: boolean;
  caret?: boolean;
  className?: string;
  title?: string;
  /** Il pulsante fa parte di una barra con le frecce. */
  roving?: boolean;
}

export function MenuButton({ label, icon, sections, value, swatch, named, caret = true, className = '', title, roving }: Props) {
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // il cursore della tinta non è una voce di menu: in quel caso il pannello è una finestrella
  const asMenu = !sections.some((s) => s.swatches || s.extra);
  const name = value ? `${label}: ${value}` : label;

  const done = () => { panel.current?.hidePopover(); };
  const focusIn = () => {
    const el = panel.current!;
    (el.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]') ?? el.querySelector<HTMLElement>('button, input'))?.focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={button} type="button" className={`rbtn ${className}`} popoverTarget={panelId} aria-haspopup={asMenu ? 'menu' : 'dialog'} aria-expanded={open} aria-controls={panelId}
        aria-label={name} title={title ?? name} data-rv={roving || undefined}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown') return;
          e.preventDefault();
          e.stopPropagation();
          if (!panel.current!.matches(':popover-open')) button.current!.click(); else focusIn();
        }}
      >
        {swatch ? <Dot color={swatch} /> : <Icon name={icon} size={18} />}
        {named && <span className="rbtn-text">{value ?? label}</span>}
        {caret && <span className="caret"><Icon name="chevronDown" size={12} /></span>}
      </button>
      <div
        ref={panel} id={panelId} popover="auto" className="menu" role={asMenu ? 'menu' : 'dialog'} aria-label={label}
        onBeforeToggle={(e) => {
          if (e.newState !== 'open') return;
          flushSync(() => setOpen(true));
          const r = button.current!.getBoundingClientRect();
          e.currentTarget.style.left = `${r.left}px`;
          e.currentTarget.style.top = `${r.bottom + 2}px`;
        }}
        onToggle={(e) => {
          if (e.newState !== 'open') { setOpen(false); return; }
          placePopover(e.currentTarget, button.current!.getBoundingClientRect());
          focusIn();
        }}
        onKeyDown={(e) => menuKeys(e, asMenu)}
      >
        {open && sections.map((s, i) => (
          <div key={s.label ?? i} role="group" aria-label={s.label ?? label} className="menu-section">
            {s.label && <p className="menu-title" aria-hidden="true">{s.label}</p>}
            {s.swatches
              ? <div className="menu-swatches">{s.items.map((c) => <Swatch key={c.id} c={c} />)}</div>
              : s.items.map((c) => <MenuItem key={c.id} c={c} asMenu={asMenu} onDone={done} />)}
            {s.extra}
          </div>
        ))}
      </div>
    </>
  );
}
