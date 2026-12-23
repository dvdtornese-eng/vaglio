// Il nastro dei comandi, come nei programmi di ufficio nel browser: di partenza una riga sola (il nome scritto solo sui
// comandi principali), il «nastro classico» a scelta, le scelte multiple in menu a tendina, ciò che non sta nella riga
// sotto «…», le schede di ciò che è selezionato accanto alle altre, Annulla e Ripeti di fianco alle schede.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { MAX_QUICK, quickChoices, quickCommands, ribbonTabs, toggleQuick, useCommands, type Command, type Group, type RibbonItem, type Tab, type TabId } from './commands.ts';
import { Icon } from './icons.tsx';
import { Dot, HueSlider, MenuButton, menuKeys, placePopover, type MenuSection } from './Menu.tsx';
import { useApp } from './store.tsx';
import { useUi } from './ui-state.tsx';

const tip = (c: Command) => c.off ?? (c.keys ? `${c.long ?? c.label} (${c.keys})` : c.long ?? c.label);

/** Il pulsante di un comando dentro una pagina (schede degli annunci, foglio e striscia del telefono). */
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

function RibbonButton({ c, named, big }: { c: Command; named: boolean; big?: boolean }) {
  return (
    <button
      type="button" className={`rbtn${c.danger ? ' is-danger' : ''}`} data-cmd={c.id} data-rv
      aria-pressed={c.pressed} aria-disabled={c.off ? true : undefined} title={tip(c)}
      onClick={() => { if (!c.off) c.run(); }}
    >
      <Icon name={c.icon} size={big ? 26 : 18} />
      <span className={named ? 'rbtn-text' : 'sr-only'}>{c.label}</span>
    </button>
  );
}

const found = (commands: Map<string, Command>, ids: string[]) => ids.map((id) => commands.get(id)).filter((c): c is Command => !!c);

/** Le parti di un menu del nastro, con i comandi veri al posto dei nomi. */
export function menuSections(item: Extract<RibbonItem, { kind: 'menu' }>, commands: Map<string, Command>, prefix?: string): MenuSection[] {
  return item.sections.map((s, i) => ({
    // fuori dal loro menu, anche le parti senza titolo dicono di che cosa sono
    label: s.label ?? prefix,
    swatches: s.swatches,
    items: found(commands, s.ids),
    extra: item.hue && i === item.sections.length - 1 ? <HueSlider /> : undefined,
  }));
}

/** Frecce, Inizio e Fine dentro una barra; con Tab si entra e si esce in un colpo solo. */
function useRoving(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const items = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('[data-rv]') ?? [])].filter((el) => !el.closest('[hidden]'));
  const mark = (list: HTMLButtonElement[]) => list.forEach((el, i) => { el.tabIndex = i === at.current ? 0 : -1; });
  useEffect(() => { at.current = 0; }, [dep]);
  useLayoutEffect(() => {
    const list = items();
    if (at.current >= list.length) at.current = 0;
    mark(list);
  });
  const focus = (i: number) => {
    const list = items();
    if (!list.length) return;
    at.current = (i + list.length) % list.length;
    mark(list);
    list[at.current]?.focus();
  };
  return {
    ref,
    focusFirst: () => focus(at.current),
    onFocus: () => { const list = items(); const i = list.indexOf(document.activeElement as HTMLButtonElement); if (i >= 0) { at.current = i; mark(list); } },
    onKeyDown: (e: KeyboardEvent) => {
      // le frecce dentro un menu aperto sono del menu
      if ((e.target as HTMLElement).closest('[popover]')) return;
      if (e.key === 'ArrowRight') focus(at.current + 1);
      else if (e.key === 'ArrowLeft') focus(at.current - 1);
      else if (e.key === 'Home') focus(0);
      else if (e.key === 'End') focus(items().length - 1);
      else return;
      e.preventDefault();
    },
  };
}

/**
 * Ciò che non sta nella riga passa sotto «…», partendo da destra: un comando alla volta sulla riga sola,
 * un gruppo intero nel nastro classico. Restituisce i nomi di ciò che è rimasto fuori.
 */
function useFit(bar: RefObject<HTMLDivElement | null>, byGroup: boolean): string[] {
  const [out, setOut] = useState<string[]>([]);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    let frame = 0;
    const fit = () => {
      // con un menu aperto non si sposta niente sotto le mani
      if (!el.clientWidth || el.querySelector(':popover-open')) return;
      const groups = [...el.querySelectorAll<HTMLElement>(':scope > .rgroup')];
      const items = [...el.querySelectorAll<HTMLElement>('.ritem')];
      const more = el.querySelector<HTMLElement>(':scope > .rmore')!;
      for (const x of [...groups, ...items]) x.hidden = false;
      more.hidden = true;
      const over = () => el.scrollWidth > el.clientWidth + 1;
      const units = byGroup ? groups : items;
      const gone: HTMLElement[] = [];
      if (over()) {
        more.hidden = false;
        for (let i = units.length - 1; i >= 0 && over(); i--) {
          const unit = units[i]!;
          unit.hidden = true;
          gone.unshift(unit);
          const group = unit.closest<HTMLElement>('.rgroup')!;
          if (!group.querySelector('.ritem:not([hidden])')) group.hidden = true;
        }
      }
      const keys = gone.flatMap((u) => (byGroup ? [...u.querySelectorAll<HTMLElement>('.ritem')] : [u])).map((u) => u.dataset.key!);
      setOut((prev) => (prev.join() === keys.join() ? prev : keys));
    };
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    fit();
    // cambiano la finestra, il carattere o la grandezza del testo: si rimisura
    const watch = new ResizeObserver(later);
    watch.observe(el);
    el.querySelectorAll(':scope > .rgroup').forEach((g) => watch.observe(g));
    el.addEventListener('toggle', later, true);
    void document.fonts?.ready.then(later);
    return () => { watch.disconnect(); el.removeEventListener('toggle', later, true); cancelAnimationFrame(frame); };
  });
  return out;
}

/** L'altezza del nastro serve a chi gli si appoggia sotto (barra laterale, avvisi, pannello di prova). */
function useRibbonHeight() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const root = document.documentElement;
    const set = () => { if (el.offsetHeight) root.style.setProperty('--rh', `${el.offsetHeight}px`); else root.style.removeProperty('--rh'); };
    const watch = new ResizeObserver(set);
    watch.observe(el);
    set();
    return () => { watch.disconnect(); root.style.removeProperty('--rh'); };
  }, []);
  return ref;
}

/** Annulla, Ripeti e i comandi che si tengono a portata, accanto alle schede. */
function QuickBar({ commands }: { commands: Map<string, Command> }) {
  const app = useApp();
  const quick = app.prefs.quick;
  const pinned = quickCommands(commands, quick);
  const bar = useRoving(quick.join());

  const full = quick.length >= MAX_QUICK;
  const sections: MenuSection[] = quickChoices(commands).map((s) => ({
    label: s.label,
    items: s.commands.map((c): Command => {
      const on = quick.includes(c.id);
      return { ...c, label: c.long ?? c.label, keys: undefined, check: 'box', pressed: on, off: full && !on ? 'La barra rapida è piena' : undefined, run: () => toggleQuick(app, c.id) };
    }),
  }));

  return (
    <div className="qat" role="toolbar" aria-label="Barra di accesso rapido" ref={bar.ref} onKeyDown={bar.onKeyDown} onFocus={bar.onFocus}>
      <div className="qat-pins">
        {pinned.map((c) => (
          <button
            key={c.id} type="button" className="qbtn" data-cmd={c.id} data-rv aria-pressed={c.pressed} aria-disabled={c.off ? true : undefined}
            title={tip(c)} onClick={() => { if (!c.off) c.run(); }}
          >
            {c.swatch ? <Dot color={c.swatch} /> : <Icon name={c.icon} size={17} />}<span className="sr-only">{c.long ?? c.label}</span>
          </button>
        ))}
      </div>
      <MenuButton className="qbtn" roving caret={false} icon="chevronDown" label="Scegli i comandi della barra rapida" sections={sections} />
    </div>
  );
}

/** Tasto destro (o il tasto Menu) su un comando: fissalo nella barra rapida o toglilo. */
function usePinMenu(commands: Map<string, Command>) {
  const app = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [id, setId] = useState<string | null>(null);
  const c = id ? commands.get(id) : undefined;
  const on = !!id && app.prefs.quick.includes(id);
  const onContextMenu = (e: MouseEvent) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd]');
    const cmd = target?.dataset.cmd;
    if (!target || !cmd || cmd === 'annulla' || cmd === 'ripeti') return;
    e.preventDefault();
    const box = target.getBoundingClientRect();
    const x = e.clientX || box.left + 8, y = e.clientY || box.bottom;
    flushSync(() => setId(cmd));
    const menu = ref.current!;
    if (menu.matches(':popover-open')) menu.hidePopover();
    menu.showPopover();
    // il puntatore resta dentro il menu, così il rilascio del tasto non lo richiude
    placePopover(menu, { left: x - 6, top: y - 6, bottom: y - 8 });
    menu.querySelector('button')?.focus({ preventScroll: true });
  };
  const menu = (
    <div ref={ref} popover="auto" className="menu pinmenu" role="menu" aria-label="Barra rapida" onKeyDown={(e) => menuKeys(e, true)}>
      {c && (
        <button type="button" role="menuitem" tabIndex={-1} className="mi" onClick={() => { ref.current!.hidePopover(); toggleQuick(app, c.id); }}>
          <span className="mi-mark"><Icon name="tack" size={16} /></span>
          <span className="mi-text">{on ? 'Togli dalla barra rapida' : 'Aggiungi alla barra rapida'}<small>{c.long ?? c.label}</small></span>
        </button>
      )}
    </div>
  );
  return { onContextMenu, menu };
}

function RibbonGroup({ g, commands, classic, id }: { g: Group; commands: Map<string, Command>; classic: boolean; id: string }) {
  return (
    <div className="rgroup" role="group" aria-labelledby={id}>
      <div className="rgroup-items">
        {g.items.map((item) => {
          if (item.kind === 'menu') {
            return (
              <div key={item.id} className={`ritem is-menu${item.named ? ' is-main' : ''}`} data-key={item.id}>
                <MenuButton roving label={item.label} icon={item.icon} value={item.value} swatch={item.swatch} named={item.named || classic} sections={menuSections(item, commands)} />
              </div>
            );
          }
          const c = commands.get(item.id);
          if (!c) return null;
          return (
            <div key={item.id} className={`ritem${item.named ? ' is-main' : ''}`} data-key={item.id}>
              <RibbonButton c={c} named={item.named || classic} big={classic && item.named} />
            </div>
          );
        })}
      </div>
      <span className="rgroup-label" id={id}>{g.label}</span>
    </div>
  );
}

function CommandRow({ tab, commands, classic }: { tab: Tab; commands: Map<string, Command>; classic: boolean }) {
  const bar = useRoving(tab.id);
  const out = useFit(bar.ref, classic);

  const hidden = new Set(out);
  const sections: MenuSection[] = [];
  for (const g of tab.groups) {
    let plain: MenuSection | null = null;
    for (const item of g.items) {
      if (!hidden.has(item.id)) continue;
      if (item.kind === 'menu') { sections.push(...menuSections(item, commands, item.label)); plain = null; continue; }
      const c = commands.get(item.id);
      if (!c) continue;
      if (!plain) { plain = { label: g.label, items: [] }; sections.push(plain); }
      plain.items.push(c);
    }
  }

  return (
    <div className="rbar" role="toolbar" aria-label={`Comandi: ${tab.label}`} ref={bar.ref} onKeyDown={bar.onKeyDown} onFocus={bar.onFocus}>
      {tab.groups.map((g, i) => <RibbonGroup key={`${tab.id}-${g.label}`} g={g} commands={commands} classic={classic} id={`rg-${tab.id}-${i}`} />)}
      <div className="rmore" hidden>
        <MenuButton roving caret={false} className="more" icon="dots" label="Altri comandi" sections={sections} />
      </div>
    </div>
  );
}

export function Ribbon() {
  const app = useApp();
  const ui = useUi();
  const commands = useCommands();
  const tabs = ribbonTabs(commands);
  const full = commands.get('schermo-intero')!;
  const [chosen, setChosen] = useState<TabId>('home');
  const context = tabs.find((t) => t.contextual)?.id ?? null;
  const before = useRef<TabId>('home');
  const height = useRibbonHeight();
  const pin = usePinMenu(commands);
  const classic = app.prefs.ribbon === 'classico';
  // la scheda contestuale si apre quando scegli un annuncio o un riquadro e si richiude quando lo lasci
  useEffect(() => {
    setChosen((c) => {
      const onContext = c === 'annuncio' || c === 'riquadro';
      if (!context) return onContext ? before.current : c;
      if (!onContext) before.current = c;
      return context;
    });
  }, [context]);
  const current = tabs.find((t) => t.id === chosen) ?? tabs.find((t) => t.id === before.current) ?? tabs[1]!;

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
      flushSync(() => ui.setCollapsed(false));
      document.querySelector<HTMLElement>('.rbar [data-rv][tabindex="0"]')?.focus();
    }
  };

  return (
    <header className={`ribbon${classic ? ' is-classico' : ''}`} ref={height} onContextMenu={pin.onContextMenu}>
      <div className="titlebar">
        <a className="brand" href="#/oggi" title="Vaglio: vai a Oggi"><Icon name="sieve" size={22} /><span>Vaglio</span></a>
        <QuickBar commands={commands} />
        <div className="rtabs" role="tablist" aria-label="Schede dei comandi" onKeyDown={tabKeys}>
          {tabs.map((t) => (
            <button
              key={t.id} type="button" role="tab" id={`tab-${t.id}`} className={t.contextual ? 'contextual' : undefined}
              aria-selected={t.id === current.id} aria-controls="ribbon-panel" tabIndex={t.id === current.id ? 0 : -1}
              onClick={() => { setChosen(t.id); ui.setCollapsed(false); }}
              onDoubleClick={() => ui.setCollapsed(!ui.collapsed)}
            >{t.label}</button>
          ))}
        </div>
        <button type="button" className="finder" title="Cerca comandi e annunci (Ctrl K)" onClick={() => ui.open('palette')}>
          <Icon name="search" size={16} /><span>Cerca comandi e annunci</span><kbd aria-hidden="true">Ctrl K</kbd>
        </button>
        <button type="button" className="qbtn screen" data-cmd="schermo-intero" aria-pressed={full.pressed} title={tip(full)} onClick={() => full.run()}>
          <Icon name={full.icon} size={18} /><span>{full.label}</span>
        </button>
        <button type="button" className="qbtn fold" aria-expanded={!ui.collapsed} aria-controls="ribbon-panel" aria-label="Barra dei comandi aperta" title={ui.collapsed ? 'Apri la barra (Ctrl F1)' : 'Riduci la barra (Ctrl F1)'} onClick={() => ui.setCollapsed(!ui.collapsed)}>
          <Icon name={ui.collapsed ? 'chevronDown' : 'chevronUp'} size={18} />
        </button>
      </div>
      <div id="ribbon-panel" role="tabpanel" aria-labelledby={`tab-${current.id}`} hidden={ui.collapsed}>
        <CommandRow key={current.id} tab={current} commands={commands} classic={classic} />
      </div>
      {pin.menu}
    </header>
  );
}
