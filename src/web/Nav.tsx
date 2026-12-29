// Navigazione tra le pagine. Su schermi larghi è la colonna a sinistra, sul telefono la barra in basso,
// con «Comandi» al centro al posto del nastro: stesse schede e stessi comandi, i menu diventano file di tasti.
import { useEffect, useState } from 'react';
import { BarGrip } from './Bars.tsx';
import { useDevice } from './bars.ts';
import { MAX_QUICK, PAGES, quickChoices, quickCommands, ribbonTabs, toggleQuick, useCommands, type Command, type Group, type TabId } from './commands.ts';
import { Dialog } from './Dialog.tsx';
import { Icon } from './icons.tsx';
import { HueSlider, Swatch } from './Menu.tsx';
import { CommandButton } from './Ribbon.tsx';
import { deep } from './phone.ts';
import { setFullScreen, useSoftFullScreen } from './screen.ts';
import { useApp } from './store.tsx';
import { useUi } from './ui-state.tsx';

export function Nav() {
  const ui = useUi();
  const device = useDevice();
  const current = ui.page === 'annuncio' ? 'annunci' : ui.page;
  const link = (p: (typeof PAGES)[number]) => (
    <a key={p.path} href={`#/${p.path}`} className={p.path === 'report' || p.path === 'fonti' ? 'wide-only' : undefined} aria-current={current === p.path ? 'page' : undefined} draggable={false}>
      <Icon name={p.icon} size={22} /><span>{p.label}</span>
    </a>
  );
  return (
    <nav className="nav" aria-label="Sezioni" data-bar="sections">
      {device === 'wide' && <BarGrip id="sections" />}
      {PAGES.slice(0, 2).map(link)}
      <button type="button" className="nav-commands" aria-haspopup="dialog" onClick={() => ui.open('sheet')}>
        <span className="nav-orb"><Icon name="command" size={22} /></span><span>Comandi</span>
      </button>
      {PAGES.slice(2).map(link)}
    </nav>
  );
}

export function TopBar() {
  const ui = useUi();
  const app = useApp();
  const full = useCommands().get('schermo-intero')!;
  const parent = deep(ui) ? PAGES.find((p) => p.path === (ui.page === 'annuncio' ? 'annunci' : ui.page)) : undefined;
  return (
    <header className="topbar" data-bar="commands">
      {/* dalla schermata Home non c'è il tasto «indietro» del browser: dentro una scheda sta sempre in alto */}
      {parent
        ? <a className="brand topbar-back" href={`#/${parent.path}`}><Icon name="chevronLeft" size={24} />{parent.label}</a>
        : <a className="brand" href="#/oggi"><Icon name="sieve" size={24} />Vaglio</a>}
      <button type="button" className="topbar-try" aria-pressed={ui.trialOpen} onClick={() => ui.setTrialOpen(!ui.trialOpen)}>
        <Icon name="flask" size={18} />Prova{app.trying && <span className="dot" aria-label="(prova in corso)" />}
      </button>
      <button type="button" className="icon-button" aria-label={full.label} aria-pressed={full.pressed} onClick={() => full.run()}><Icon name={full.icon} size={22} /></button>
      <button type="button" className="icon-button" aria-label="Cerca comandi e annunci" onClick={() => ui.open('palette')}><Icon name="search" size={22} /></button>
    </header>
  );
}

/** Senza barre in alto serve un modo per tornare indietro che si veda sempre. */
export function FullScreenExit() {
  const soft = useSoftFullScreen();
  if (!soft) return null;
  return (
    <button type="button" className="full-exit" onClick={() => void setFullScreen(false)}>
      <Icon name="compress" size={20} />Esci da tutto schermo
    </button>
  );
}

/** Con un annuncio aperto, le azioni più usate stanno sotto il pollice. */
export function ListingStrip() {
  const ui = useUi();
  const commands = useCommands();
  if (ui.page !== 'annuncio' || !commands.has('annuncio-scheda')) return null;
  return (
    <div className="strip" role="region" aria-label="Azioni rapide sull'annuncio">
      {['annuncio-apri', 'annuncio-salva', 'annuncio-inviata'].map((id) => <CommandButton key={id} c={{ ...commands.get(id)!, label: id === 'annuncio-apri' ? 'Apri annuncio' : commands.get(id)!.label }} iconSize={20} />)}
      <button type="button" className="cmd" aria-haspopup="dialog" onClick={() => ui.open('sheet')}><Icon name="dots" size={20} /><span>Altro</span></button>
    </div>
  );
}

/** Le azioni chiudono il foglio; le regolazioni lo lasciano aperto, così si vede l'effetto. */
function useSheetCommand() {
  const ui = useUi();
  return (c: Command): Command => (c.live ? c : { ...c, run: () => { ui.open(null); c.run(); } });
}

interface Block { label: string; commands: Command[]; swatches?: boolean; hue?: boolean }

/** Un gruppo del nastro diventa: i comandi sciolti insieme, poi ogni menu con le sue scelte. */
function blocks(g: Group, commands: Map<string, Command>): Block[] {
  const found = (ids: string[]) => ids.map((id) => commands.get(id)).filter((c): c is Command => !!c);
  const out: Block[] = [];
  let plain: Block | null = null;
  for (const item of g.items) {
    if (item.kind === 'cmd') {
      if (item.id === 'barra') continue; // il nastro sul telefono non c'è
      if (!plain) { plain = { label: g.label, commands: [] }; out.push(plain); }
      plain.commands.push(...found([item.id]));
      continue;
    }
    plain = null;
    item.sections.forEach((s, i) => out.push({
      label: s.label ?? item.label, commands: found(s.ids), swatches: s.swatches, hue: item.hue && i === item.sections.length - 1,
    }));
  }
  return out;
}

export function CommandSheet() {
  const ui = useUi();
  const app = useApp();
  const commands = useCommands();
  const inSheet = useSheetCommand();
  const tabs = ribbonTabs(commands);
  const [chosen, setChosen] = useState<TabId>(() => tabs.find((t) => t.contextual)?.id ?? 'home');
  const [choosing, setChoosing] = useState(false);
  const current = tabs.find((t) => t.id === chosen) ?? tabs[1]!;
  const quick = app.prefs.quick;
  useEffect(() => { document.querySelector('.sheet .segmented [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [chosen, choosing]);

  return (
    <Dialog title="Comandi" className="sheet" onClose={() => ui.open(null)}>
      <div className="sheet-quick" role="group" aria-label="Comandi rapidi">
        <div className="sheet-pins">
          {quickCommands(commands, quick).map((c) => <CommandButton key={c.id} iconSize={20} c={inSheet(c)} />)}
        </div>
        <button type="button" className="cmd sheet-choose" aria-pressed={choosing} onClick={() => setChoosing(!choosing)}>
          <Icon name={choosing ? 'check' : 'tack'} size={20} /><span>{choosing ? 'Fine' : 'Scegli'}</span>
        </button>
      </div>

      {choosing ? (
        <div className="sheet-scroll">
          <p className="hint">Spunta i comandi da tenere qui e nella barra rapida del computer, al massimo {MAX_QUICK}.</p>
          {quickChoices(commands).map((s) => (
            <fieldset key={s.label} className="sheet-group">
              <legend>{s.label}</legend>
              {s.commands.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={quick.includes(c.id)} disabled={!quick.includes(c.id) && quick.length >= MAX_QUICK} onChange={() => toggleQuick(app, c.id)} />
                  <span>{c.long ?? c.label}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      ) : (
        <>
          <div className="segmented" role="group" aria-label="Gruppi di comandi">
            {tabs.map((t) => <button key={t.id} type="button" className={t.contextual ? 'contextual' : undefined} aria-pressed={t.id === current.id} onClick={() => setChosen(t.id)}>{t.label}</button>)}
          </div>
          <div className="sheet-scroll">
            {current.groups.flatMap((g) => blocks(g, commands).map((b, i) => (
              <div key={`${current.id}-${g.label}-${i}`} className="sheet-group" role="group" aria-label={b.label}>
                <h3>{b.label}</h3>
                <div className={`tiles${b.swatches ? ' is-swatches' : ''}`}>
                  {b.commands.map((c) => (b.swatches ? <Swatch key={c.id} c={c} /> : <CommandButton key={c.id} iconSize={20} c={inSheet(c)} />))}
                </div>
                {b.hue && <HueSlider />}
                {b.commands.filter((c) => c.off).slice(0, 2).map((c) => <p key={c.id} className="hint">{c.label}: {c.off}.</p>)}
              </div>
            )))}
            <div className="sheet-group" role="group" aria-label="Altre pagine">
              <h3>Altre pagine</h3>
              <div className="tiles">
                {['vai-report', 'vai-fonti'].map((id) => <CommandButton key={id} iconSize={20} c={commands.get(id)!} />)}
              </div>
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
}
