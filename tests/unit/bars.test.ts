import { describe, expect, it } from 'vitest';
import { barsUntouched, clampSize, defaultBars, defaultPrefs, nearestEdge, patchBar, prefsSchema } from '../../src/domain/prefs.ts';

describe('le barre', () => {
  it('di partenza: comandi in alto, sezioni a sinistra sul computer e in basso sul telefono', () => {
    const b = defaultBars();
    expect([b.wide.commands.edge, b.wide.sections.edge, b.phone.sections.edge]).toEqual(['top', 'left', 'bottom']);
    expect(barsUntouched(b.wide, 'wide') && barsUntouched(b.phone, 'phone')).toBe(true);
  });

  it('preferenze salvate prima, o rovinate, ripartono dalle barre di partenza', () => {
    expect(prefsSchema.parse({}).bars).toEqual(defaultBars());
    expect(prefsSchema.parse({ bars: 'boh' }).bars).toEqual(defaultBars());
    const p = prefsSchema.parse({ bars: { wide: { commands: { edge: 'storto', hidden: true, width: 9999 } } } });
    expect(p.bars.wide.commands).toEqual({ edge: 'top', hidden: true, width: null, height: null });
  });

  it('spostarne una non tocca le altre né l’altro dispositivo', () => {
    const p = patchBar(defaultPrefs(), 'wide', 'sections', { edge: 'right' });
    expect(p.bars.wide.sections.edge).toBe('right');
    expect(p.bars.wide.commands).toEqual(defaultBars().wide.commands);
    expect(p.bars.phone).toEqual(defaultBars().phone);
    expect(barsUntouched(p.bars.wide, 'wide')).toBe(false);
    expect(prefsSchema.parse(JSON.parse(JSON.stringify(p))).bars).toEqual(p.bars);
  });

  it('il bordo più vicino e le misure nei limiti', () => {
    expect(nearestEdge(700, 20, 1400, 900)).toBe('top');
    expect(nearestEdge(1390, 450, 1400, 900)).toBe('right');
    expect(nearestEdge(5, 450, 1400, 900)).toBe('left');
    expect(nearestEdge(700, 890, 1400, 900)).toBe('bottom');
    expect(clampSize('commands', 'left', 20)).toBe(200);
    expect(clampSize('sections', 'top', 500)).toBe(96);
  });
});
