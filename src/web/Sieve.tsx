// Il setaccio. Ogni annuncio è un chicco che cade e si ferma sulla prima maglia che non supera.
// Le maglie si stringono scendendo. Toccando una maglia si vede chi ha fermato e perché.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Opportunity } from '../domain/types.ts';
import { BIN_LABEL, MESHES, binOf, byScore, employerName, initials, meshRule, meshShort, stopOf, tidy, type BinId, type MeshId } from './sieve.ts';
import { useApp } from './store.tsx';
import { useUi } from './ui-state.tsx';
import { Grain, SourceBadge } from './ui.tsx';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Sieve() {
  const app = useApp();
  const ui = useUi();
  const [ref, width] = useWidth();
  const [fallen, setFallen] = useState(false);
  const [lit, setLit] = useState<string | null>(null);
  const inspector = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setFallen(true), 60);
    return () => clearTimeout(t);
  }, []);

  const all = [...app.opportunities].sort(byScore);
  const bins = new Map<BinId, Opportunity[]>();
  for (const o of all) bins.set(binOf(o), [...(bins.get(binOf(o)) ?? []), o]);
  const meshes = MESHES.filter((m) => m.id !== 'altro' || bins.has('altro'));
  const at = (id: BinId) => bins.get(id) ?? [];

  const narrow = width < 500;
  // mentre provi dal telefono il setaccio si stringe, per restare tutto visibile sopra il foglio
  const tight = narrow && ui.trialOpen;
  const G = tight ? 23 : narrow ? 28 : 38, GAP = narrow ? 4 : 8, ROW = tight ? 34 : narrow ? 48 : 52, LABEL = tight ? 120 : narrow ? 136 : 214;
  const shelf = Math.max(0, width - LABEL);
  const inset = (i: number) => (shelf * (narrow ? 0.11 : 0.17) * i) / meshes.length;
  const trayTop = meshes.length * ROW + 10;
  const half = width / 2;
  const perTray = Math.max(1, Math.floor((half - 20 + GAP) / (G + GAP)));
  const trayRows = Math.max(1, Math.min(tight ? 1 : 3, Math.ceil(Math.max(at('confermate').length, at('chiarire').length) / perTray)));
  const head = tight ? 28 : 34;
  const trayH = head + trayRows * (G + GAP) + 8;

  // dove sta ogni chicco; quelli che non ci stanno finiscono in un «+N»
  const spots = new Map<string, { x: number; y: number }>();
  const more: { bin: BinId; n: number; x: number; y: number }[] = [];
  meshes.forEach((m, i) => {
    const items = at(m.id);
    const room = shelf - 2 * inset(i + 1) - 8;
    const fit = Math.max(1, Math.floor((room + GAP) / (G + GAP)));
    const shown = items.length > fit ? fit - 1 : items.length;
    const slots = shown + (items.length > shown ? 1 : 0);
    const left = LABEL + (shelf - slots * (G + GAP) + GAP) / 2;
    const y = i * ROW + ROW - G - (tight ? 7 : 8);
    items.slice(0, shown).forEach((o, k) => spots.set(o.id, { x: left + k * (G + GAP), y }));
    if (items.length > shown) more.push({ bin: m.id, n: items.length - shown, x: left + shown * (G + GAP), y });
  });
  (['confermate', 'chiarire'] as const).forEach((bin, col) => {
    const items = at(bin);
    const max = perTray * trayRows;
    const shown = items.length > max ? max - 1 : items.length;
    const spot = (k: number) => ({ x: col * half + 10 + (k % perTray) * (G + GAP), y: trayTop + head + Math.floor(k / perTray) * (G + GAP) });
    items.slice(0, shown).forEach((o, k) => spots.set(o.id, spot(k)));
    if (items.length > shown) more.push({ bin, n: items.length - shown, ...spot(shown) });
  });

  // all'apertura si legge la maglia che ferma di più: chi è passato è già elencato sotto
  const busiest = [...meshes].sort((a, b) => at(b.id).length - at(a.id).length)[0]!.id;
  const fallback: BinId = at(busiest).length ? busiest : at('confermate').length ? 'confermate' : 'chiarire';
  const chosen: BinId = ui.bin && (ui.bin === 'confermate' || ui.bin === 'chiarire' || meshes.some((m) => m.id === ui.bin)) ? ui.bin : fallback;
  const pick = (bin: BinId, listing: string | null = null) => {
    ui.setBin(bin);
    setLit(listing);
    requestAnimationFrame(() => {
      const el = inspector.current;
      if (el && el.getBoundingClientRect().top > innerHeight - 140) el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  };
  const ways = (n: number) => `${n} ${n === 1 ? 'annuncio' : 'annunci'}`;

  return (
    <div className={`sieve-wrap${narrow ? ' is-narrow' : ''}${tight ? ' is-tight' : ''}`}>
      <div className="sieve">
        <div className="sieve-top"><span>{ways(all.length)} nel setaccio</span></div>
        <div className="sieve-stage" ref={ref} style={{ height: trayTop + trayH }}>
          <svg className="sieve-art" width={width} height={trayTop} aria-hidden="true">
            <defs>
              {meshes.map((m, i) => {
                const cell = Math.max(5, 13 - i * 1.4);
                return (
                  <pattern key={m.id} id={`maglia-${i}`} width={cell} height={cell} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <path d={`M0 0H${cell}M0 0V${cell}`} className="wire" />
                  </pattern>
                );
              })}
            </defs>
            <path className="vessel" d={`M${LABEL} 0H${width}L${width - inset(meshes.length)} ${meshes.length * ROW}H${LABEL + inset(meshes.length)}Z`} />
            {meshes.map((m, i) => {
              const x = LABEL + inset(i + 1), w = shelf - 2 * inset(i + 1), y = (i + 1) * ROW - 7;
              return (
                <g key={m.id} className={chosen === m.id ? 'net is-chosen' : 'net'}>
                  <rect x={x} y={y} width={Math.max(0, w)} height={7} fill={`url(#maglia-${i})`} />
                  <path d={`M${x} ${y}h${Math.max(0, w)}`} className="rim" />
                </g>
              );
            })}
          </svg>

          <ol className="meshes" aria-label="Maglie del setaccio, dall'alto">
            {meshes.map((m) => (
              <li key={m.id} style={{ height: ROW }}>
                <button type="button" className="mesh" aria-pressed={chosen === m.id} onClick={() => pick(m.id)}>
                  <span className="mesh-text" style={{ width: LABEL - 12 }}>
                    <span className="mesh-name">{m.label}<span className="sr-only">,</span></span>
                    <span className="mesh-rule">{narrow ? meshShort(m.id, app.settings) : meshRule(m.id, app.settings)}</span>
                  </span>
                  <span className="mesh-count" style={{ left: LABEL - 34 }}><span className="sr-only">ne ferma </span>{at(m.id).length}</span>
                </button>
              </li>
            ))}
          </ol>

          <div className="trays" style={{ top: trayTop, height: trayH }}>
            {(['confermate', 'chiarire'] as const).map((bin) => (
              <button key={bin} type="button" className={`tray tray-${bin}`} aria-pressed={chosen === bin} onClick={() => pick(bin)}>
                <span className="tray-name">{BIN_LABEL[bin]}<span className="sr-only">: </span></span>
                <strong>{at(bin).length}</strong>
              </button>
            ))}
          </div>

          {width > 0 && [...all].sort((a, b) => a.id.localeCompare(b.id)).map((o, i) => {
            const spot = spots.get(o.id);
            const to = fallen && spot ? spot : { x: LABEL + shelf / 2 - G / 2 + ((i % 5) - 2) * 14, y: -G };
            return (
              <span
                key={o.id} className={`bead bead-${o.assessment.group}${lit === o.id ? ' is-lit' : ''}`} aria-hidden="true" title={`${o.listing.title}, ${employerName(o)}`}
                style={{ width: G, height: G, transform: `translate(${to.x}px, ${to.y}px)`, opacity: fallen && spot ? 1 : 0, visibility: spot ? undefined : 'hidden', transitionDelay: `${i * 35}ms` }}
                onClick={() => pick(binOf(o), o.id)}
              >{initials(o)}</span>
            );
          })}
          {more.map((m) => (
            <span key={m.bin} className="bead bead-more" aria-hidden="true" style={{ width: G, height: G, transform: `translate(${m.x}px, ${m.y}px)` }} onClick={() => pick(m.bin)}>+{m.n}</span>
          ))}
        </div>
      </div>

      <div className="inspector" ref={inspector}>
        <Caught bin={chosen} items={at(chosen)} lit={lit} />
      </div>
    </div>
  );
}

function Caught({ bin, items, lit }: { bin: BinId; items: Opportunity[]; lit: string | null }) {
  const app = useApp();
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [bin]);
  const trayed = bin === 'confermate' || bin === 'chiarire';
  const mesh = trayed ? null : MESHES.find((m) => m.id === bin)!;
  const ordered = lit ? [...items].sort((a, b) => Number(b.id === lit) - Number(a.id === lit)) : items;
  const shown = all ? ordered : ordered.slice(0, 5);
  return (
    <>
      <div aria-live="polite">
        <h3>{trayed ? `${BIN_LABEL[bin]}: ${items.length}` : `${mesh!.label}: ne ferma ${items.length}`}</h3>
        <p className="hint">
          {bin === 'confermate' ? 'Hanno superato tutte le maglie.' : bin === 'chiarire' ? 'Sono passate, ma manca ancora una risposta.' : `La maglia chiede: ${meshRule(bin as MeshId, app.settings)}.`}
        </p>
      </div>
      {items.length === 0 && <p className="inspector-none">{trayed ? (bin === 'confermate' ? 'Nessuna per ora. Succede: tocca le maglie per vedere cosa ferma di più.' : 'Niente da chiarire.') : 'Qui non si ferma nessun annuncio.'}</p>}
      <ul className="caught">
        {shown.map((o) => (
          <li key={o.id} className={lit === o.id ? 'is-lit' : undefined}>
            <Grain o={o} size={30} />
            <div>
              <a href={`#/annuncio/${o.id}`}>{o.listing.title}</a>
              <p className="caught-who">{employerName(o)} <SourceBadge provider={o.listing.provider} /></p>
              {(trayed ? o.assessment.reasons.slice(0, 2) : stopOf(o)!.gates.map((g) => g.reason)).map((r, i) => <p key={i} className="caught-why">{tidy(r)}</p>)}
              {!trayed && stopOf(o)!.gates[0]?.excerpt && <blockquote>{stopOf(o)!.gates[0]!.excerpt}</blockquote>}
              {bin === 'confermate' && <p className="caught-why">Coerenza {o.assessment.score} su 100{o.assessment.matched.length ? `. Citano: ${o.assessment.matched.join(', ')}` : ''}</p>}
            </div>
          </li>
        ))}
      </ul>
      {items.length > shown.length && <button type="button" className="link" onClick={() => setAll(true)}>Mostra tutti i {items.length}</button>}
    </>
  );
}
