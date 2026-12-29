import { describe, expect, it } from 'vitest';
import { defaultPrefs, prefsSchema } from '../../src/domain/prefs.ts';
import { activeView, addView, addWidget, duplicateWidget, exportLayout, importLayout, moveWidget, preset, removeView, removeWidget } from '../../src/web/dashboard.ts';

const ids = (p = defaultPrefs()) => activeView(p).widgets.map((w) => w.id);

describe('disposizione', () => {
  it('parte con tre viste e apre la prima', () => {
    const p = defaultPrefs();
    expect(p.views.map((v) => v.id)).toEqual(['oggi', 'analisi', 'candidature']);
    expect(p.activeView).toBe('oggi');
  });

  it('porta nella prima vista la disposizione salvata dalla versione precedente, con aspetto e misure', () => {
    const p = prefsSchema.parse({ theme: 'dark', accent: 'bosco', cardFields: ['ral'], widgets: [
      { id: 'confermate', visible: true, wide: false, limit: 3 }, { id: 'riepilogo', visible: true, wide: true, limit: 5 }, { id: 'ricerca', visible: false, wide: false, limit: 5 },
    ] });
    expect(p.theme).toBe('dark');
    expect(p.accent).toBe('bosco');
    expect(p.cardFields).toEqual(['ral']);
    expect(activeView(p).widgets.map((w) => [w.id, w.type, w.span, w.limit])).toEqual([['confermate', 'confermate', 3, 3], ['riepilogo', 'riepilogo', 6, 5]]);
    expect(p.views).toHaveLength(3);
  });

  it('un valore sconosciuto non fa perdere il resto', () => {
    const base = defaultPrefs();
    const p = prefsSchema.parse({ ...base, theme: 'seppia', views: [{ id: 'a', name: 'A', widgets: [{ id: '1', type: 'meteo' }, { id: '2', type: 'nota', config: { note: 'ciao' } }] }], activeView: 'sparita' });
    expect(p.theme).toBe('auto');
    expect(activeView(p).widgets.map((w) => w.id)).toEqual(['2']);
    expect(p.activeView).toBe('a');
  });

  it('aggiunge, sposta, duplica e toglie solo nella vista aperta', () => {
    let p = addWidget(defaultPrefs(), 'nota', 'n1');
    expect(ids(p).at(-1)).toBe('n1');
    p = moveWidget(p, 'n1', 0);
    expect(ids(p)[0]).toBe('n1');
    p = duplicateWidget(p, 'n1', 'n2');
    expect(ids(p).slice(0, 2)).toEqual(['n1', 'n2']);
    p = removeWidget(p, 'n1');
    expect(ids(p)).not.toContain('n1');
    expect(p.views[1]).toEqual(defaultPrefs().views[1]);
  });

  it('non mette due volte un riquadro unico', () => {
    const p = defaultPrefs();
    expect(addWidget(p, 'riepilogo', 'x')).toBe(p);
    expect(duplicateWidget(p, 'riepilogo', 'x')).toBe(p);
  });

  it('le viste: nuova, copia e ultima che non si può eliminare', () => {
    let p = addView(defaultPrefs(), 'oggi', 'copia');
    expect(activeView(p).name).toBe('La mia giornata (copia)');
    expect(ids(p)).toEqual(ids());
    for (const id of ['copia', 'analisi', 'candidature']) p = removeView(p, id);
    expect(removeView(p, 'oggi')).toBe(p);
  });

  it('una disposizione pronta conserva la nota già scritta', () => {
    let p = addWidget(defaultPrefs(), 'nota', 'n1');
    p = prefsSchema.parse({ ...p, views: p.views.map((v) => ({ ...v, widgets: v.widgets.map((w) => (w.id === 'n1' ? { ...w, config: { ...w.config, note: 'richiamare' } } : w)) })) });
    expect(activeView(preset(p, 'tutto')).widgets.find((w) => w.type === 'nota')?.config.note).toBe('richiamare');
  });

  it('il file della disposizione si rilegge; un file qualsiasi no', () => {
    const p = addView(defaultPrefs(), undefined, 'nuova');
    expect(importLayout(exportLayout(p))).toEqual(p);
    expect(importLayout('{"prefs":{}}')).toBeNull();
    expect(importLayout('non è json')).toBeNull();
  });
});
