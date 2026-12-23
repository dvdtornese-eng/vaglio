import { useEffect, useState, type KeyboardEvent } from 'react';
import { fold } from '../domain/text.ts';
import { GROUP_LABEL } from '../domain/types.ts';
import { AGGREGATORS, isAggregator } from '../domain/aggregators.ts';
import { PAGES, useCommands } from './commands.ts';
import { Dialog } from './Dialog.tsx';
import { Icon, type IconName } from './icons.tsx';
import { employerName } from './sieve.ts';
import { useApp } from './store.tsx';
import { go, useUi } from './ui-state.tsx';

interface Item { key: string; label: string; detail: string; words?: string; icon: IconName; off?: string; run(): void }

export function Palette() {
  const app = useApp();
  const ui = useUi();
  const commands = useCommands();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);

  const needle = fold(q.trim());
  const match = (text: string) => needle.split(/\s+/).every((w) => fold(text).includes(w));
  const cmds: Item[] = [...commands.values()].map((c) => ({
    key: c.id, label: c.long ?? c.label, words: c.tags ?? '', detail: c.off ?? (c.pressed ? 'attivo' : c.keys ?? ''), icon: c.icon, off: c.off,
    run: () => { ui.open(null); c.run(); },
  }));
  const listings: Item[] = app.opportunities.map((o) => ({
    key: `o-${o.id}`, label: o.listing.title, detail: `${employerName(o)}, ${GROUP_LABEL[o.assessment.group].toLowerCase()}${isAggregator(o.listing.provider) ? `, da ${AGGREGATORS[o.listing.provider].name}` : ''}`, icon: 'report',
    run: () => { ui.open(null); go(`annuncio/${o.id}`); },
  }));
  const pages = PAGES.map((p) => cmds.find((c) => c.key === `vai-${p.path}`)!);
  const rest = cmds.filter((c) => !c.key.startsWith('vai-') && c.key !== 'comandi');
  const starters = ['cerca', 'aggiungi', 'prova', 'report', 'personalizza', 'aiuto'].map((id) => rest.find((c) => c.key === id)!);
  const sections: { title: string; items: Item[] }[] = (needle
    ? [
      { title: 'Annunci', items: listings.filter((i) => match(`${i.label} ${i.detail}`)).slice(0, 8) },
      // prima quelli che lo dicono nel nome, poi quelli trovati per parole vicine
      { title: 'Comandi', items: [...rest.filter((i) => match(i.label)), ...rest.filter((i) => !match(i.label) && match(`${i.label} ${i.words}`))].slice(0, 30) },
      { title: 'Pagine', items: pages.filter((i) => match(i.label)) },
    ]
    : [{ title: 'Comandi', items: starters }, { title: 'Pagine', items: pages }, { title: 'Annunci', items: listings.slice(0, 4) }]
  ).filter((s) => s.items.length);
  const flat = sections.flatMap((s) => s.items);
  const at = Math.min(active, Math.max(0, flat.length - 1));

  useEffect(() => { document.getElementById(`pal-${flat[at]?.key}`)?.scrollIntoView({ block: 'nearest' }); }, [at, q]);

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((at + 1) % flat.length);
    else if (e.key === 'ArrowUp') setActive((at - 1 + flat.length) % flat.length);
    else if (e.key === 'Enter') { const item = flat[at]; if (item && !item.off) item.run(); }
    else return;
    e.preventDefault();
  };

  return (
    <Dialog title="Cerca comandi e annunci" className="palette" onClose={() => ui.open(null)}>
      <input
        data-autofocus type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list"
        aria-activedescendant={flat[at] ? `pal-${flat[at]!.key}` : undefined} aria-label="Scrivi un comando, una pagina o un annuncio"
        placeholder="Scrivi un comando, una pagina o un annuncio" autoComplete="off" value={q}
        onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={keys}
      />
      <div id="pal-list" role="listbox" aria-label="Risultati" className="pal-list">
        {sections.map((s) => (
          <div key={s.title} role="group" aria-labelledby={`pal-g-${s.title}`}>
            <div className="pal-title" role="presentation" id={`pal-g-${s.title}`}>{s.title}</div>
            {s.items.map((item) => (
              <div
                key={item.key} id={`pal-${item.key}`} role="option" aria-selected={flat[at] === item} aria-disabled={item.off ? true : undefined}
                className="pal-item" onMouseMove={() => setActive(flat.indexOf(item))} onClick={() => { if (!item.off) item.run(); }}
              >
                <Icon name={item.icon} size={18} />
                <span className="pal-label">{item.label}</span>
                <span className="pal-detail">{item.detail}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p role="status" className={flat.length ? 'sr-only' : 'pal-none'}>{flat.length ? `${flat.length} risultati` : 'Niente con queste parole. Prova con il nome di un datore o di un comando.'}</p>
    </Dialog>
  );
}
