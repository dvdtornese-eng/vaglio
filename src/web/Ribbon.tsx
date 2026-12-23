// La barra dei comandi: schede, gruppi con nome, un solo tasto Tab per entrare e le frecce per muoversi.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ribbonTabs, useCommands, type Command, type Group, type TabId } from './commands.ts';
import { Icon } from './icons.tsx';
import { useUi } from './ui-state.tsx';

export function CommandButton({ c, className = '', iconSize = 18 }: { c: Command; className?: string; iconSize?: number }) {
  return (
    <button
      type="button" className={`cmd ${className}${c.danger ? ' is-danger' : ''}`} data-cmd={c.id}
      aria-pressed={c.pressed} aria-disabled={c.off ? true : undefined} title={c.off ?? (c.keys ? `${c.long ?? c.label} (${c.keys})` : c.long)}
      onClick={() => { if (!c.off) c.run(); }}
    >
      <Icon name={c.icon} size={iconSize} />
      <span>{c.label}</span>
    </button>
  );
}

export function Swatch({ c }: { c: Command }) {
  return (
    <button type="button" className="swatch" aria-pressed={c.pressed} aria-label={c.long} title={c.long} style={{ background: c.swatch }} onClick={c.run}>
      {c.pressed && <Icon name="check" size={16} />}
    </button>
  );
}

function RibbonGroup({ g, commands, id }: { g: Group; commands: Map<string, Command>; id: string }) {
  return (
    <div className="rgroup" role="group" aria-labelledby={id}>
      <div className={`rgroup-items is-${g.layout}`}>
        {g.ids.map((key) => {
          const c = commands.get(key);
          if (!c) return null;
          return g.layout === 'swatches' ? <Swatch key={key} c={c} /> : <CommandButton key={key} c={c} iconSize={g.layout === 'big' ? 26 : 16} />;
        })}
      </div>
      <span className="rgroup-label" id={id}>{g.label}</span>
    </div>
  );
}

/** Frecce, Inizio e Fine dentro una barra; con Tab si entra e si esce in un colpo solo. */
function useRoving(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const items = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  useEffect(() => { at.current = 0; }, [dep]);
  useLayoutEffect(() => {
    const list = items();
    if (at.current >= list.length) at.current = 0;
    list.forEach((el, i) => { el.tabIndex = i === at.current ? 0 : -1; });
  });
  const focus = (i: number) => {
    const list = items();
    at.current = (i + list.length) % list.length;
    list.forEach((el, n) => { el.tabIndex = n === at.current ? 0 : -1; });
    list[at.current]?.focus();
  };
  return {
    ref,
    focusFirst: () => focus(at.current),
    onFocus: () => { const i = items().indexOf(document.activeElement as HTMLButtonElement); if (i >= 0) { at.current = i; items().forEach((el, n) => { el.tabIndex = n === i ? 0 : -1; }); } },
    onKeyDown: (e: KeyboardEvent) => {
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (by) focus(at.current + by);
      else if (e.key === 'Home') focus(0);
      else if (e.key === 'End') focus(items().length - 1);
      else return;
      e.preventDefault();
    },
  };
}

export function Ribbon() {
  const ui = useUi();
  const commands = useCommands();
  const tabs = ribbonTabs(commands);
  const [chosen, setChosen] = useState<TabId>('home');
  const hasListing = commands.has('annuncio-scheda');
  const before = useRef<TabId>('home');
  // la scheda contestuale si apre quando scegli un annuncio e si richiude quando lo lasci
  useEffect(() => {
    if (hasListing) setChosen((c) => { if (c !== 'annuncio') before.current = c; return 'annuncio'; });
    else setChosen((c) => (c === 'annuncio' ? before.current : c));
  }, [hasListing]);
  const current = tabs.find((t) => t.id === chosen) ?? tabs[0]!;
  const bar = useRoving(current.id);

  const tabKeys = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === current.id);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (next != null) {
      e.preventDefault();
      const t = tabs[(next + tabs.length) % tabs.length]!;
      setChosen(t.id);
      document.getElementById(`tab-${t.id}`)?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      ui.setCollapsed(false);
      requestAnimationFrame(() => bar.focusFirst());
    }
  };

  return (
    <header className="ribbon">
      <div className="titlebar">
        <a className="brand" href="#/oggi"><Icon name="sieve" size={24} />Vaglio</a>
        <div className="rtabs" role="tablist" aria-label="Schede dei comandi" onKeyDown={tabKeys}>
          {tabs.map((t) => (
            <button
              key={t.id} type="button" role="tab" id={`tab-${t.id}`} className={t.id === 'annuncio' ? 'contextual' : undefined}
              aria-selected={t.id === current.id} aria-controls="ribbon-panel" tabIndex={t.id === current.id ? 0 : -1}
              onClick={() => { setChosen(t.id); ui.setCollapsed(false); }}
              onDoubleClick={() => ui.setCollapsed(!ui.collapsed)}
            >{t.label}</button>
          ))}
        </div>
        <button type="button" className="finder" onClick={() => ui.open('palette')}>
          <Icon name="search" size={16} /><span>Cerca comandi e annunci</span><kbd>Ctrl K</kbd>
        </button>
        <button type="button" className="icon-button" aria-expanded={!ui.collapsed} aria-controls="ribbon-panel" aria-label="Barra dei comandi aperta" title={ui.collapsed ? 'Apri la barra (Ctrl F1)' : 'Riduci la barra (Ctrl F1)'} onClick={() => ui.setCollapsed(!ui.collapsed)}>
          <Icon name={ui.collapsed ? 'chevronDown' : 'chevronUp'} />
        </button>
      </div>
      <div id="ribbon-panel" role="tabpanel" aria-labelledby={`tab-${current.id}`} hidden={ui.collapsed}>
        <div className="rbar" role="toolbar" aria-label={`Comandi: ${current.label}`} ref={bar.ref} onKeyDown={bar.onKeyDown} onFocus={bar.onFocus}>
          {current.groups.map((g, i) => <RibbonGroup key={`${current.id}-${g.label}`} g={g} commands={commands} id={`rg-${current.id}-${i}`} />)}
        </div>
      </div>
    </header>
  );
}
