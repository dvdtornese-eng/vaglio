// Il setaccio: a quale maglia si ferma ogni annuncio. Legge solo gli esiti già decisi dalle regole in src/domain.
import { effectiveEmployer, effectiveSalary } from '../domain/assess.ts';
import type { Settings } from '../domain/settings.ts';
import { SENT_STATUSES, type Gate, type Opportunity } from '../domain/types.ts';

/** Ancora in gioco: confermata o da chiarire, non inviata e non messa da parte. */
export const isLive = (o: Opportunity): boolean =>
  (o.assessment.group === 'confirmed' || o.assessment.group === 'clarify')
  && o.applicationStatus !== 'archived'
  && !(o.applicationStatus && SENT_STATUSES.includes(o.applicationStatus));

export const byScore = (a: Opportunity, b: Opportunity): number => b.assessment.score - a.assessment.score || a.id.localeCompare(b.id);

export const MESHES = [
  { id: 'aperti', label: 'Ancora aperti', gates: ['vacancy', 'open'] },
  { id: 'datore', label: 'Datore', gates: ['blacklist'] },
  { id: 'inviate', label: 'Non inviati', gates: ['applied'] },
  { id: 'ruolo', label: 'Ruolo', gates: ['role', 'advancement'] },
  { id: 'ral', label: 'Stipendio', gates: ['salary'] },
  { id: 'lavoro', label: 'Ufficio e sede', gates: ['workMode', 'contract', 'location'] },
  { id: 'tragitto', label: 'Tragitto', gates: ['commute'] },
  { id: 'altro', label: 'Altri criteri', gates: [] },
] as const;
export type MeshId = (typeof MESHES)[number]['id'];
export type BinId = MeshId | 'confermate' | 'chiarire';

/** I criteri che da soli fermano l'annuncio. */
export const blockers = (o: Opportunity): Gate[] => o.assessment.gates.filter((g) =>
  ((g.id === 'vacancy' || g.id === 'open') && g.state === 'fail') || (g.state !== 'pass' && g.action === 'exclude'));

const meshOf = (g: Gate): MeshId => MESHES.find((m) => (m.gates as readonly string[]).includes(g.id))?.id ?? 'altro';

export interface Stop { mesh: MeshId; gates: { label: string; reason: string; excerpt: string | null }[] }

/** La prima maglia che ferma l'annuncio, oppure null se arriva in fondo. */
export function stopOf(o: Opportunity): Stop | null {
  const stopping = blockers(o);
  if (stopping.length) {
    const mesh = MESHES.find((m) => stopping.some((g) => meshOf(g) === m.id))!.id;
    return { mesh, gates: stopping.filter((g) => meshOf(g) === mesh).map((g) => ({ label: g.label, reason: g.reason, excerpt: g.excerpt ?? null })) };
  }
  if (!isLive(o)) {
    const reason = o.applicationStatus === 'archived' ? "L'hai archiviato" : 'Candidatura già inviata';
    return { mesh: 'inviate', gates: [{ label: 'Candidature', reason, excerpt: null }] };
  }
  return null;
}

export const binOf = (o: Opportunity): BinId => stopOf(o)?.mesh ?? (o.assessment.group === 'confirmed' ? 'confermate' : 'chiarire');

export const BIN_LABEL: Record<BinId, string> = {
  ...(Object.fromEntries(MESHES.map((m) => [m.id, `Fermato: ${m.label.toLowerCase()}`])) as Record<MeshId, string>),
  confermate: 'Confermate', chiarire: 'Da chiarire',
};

const thousands = (n: number) => n.toLocaleString('it-IT', { useGrouping: 'always' });
const list = (items: string[]) => (items.length > 2 ? `${items.slice(0, 2).join(', ')} e altre` : items.join(' o '));

/** I riepiloghi dei tragitti arrivano separati da punti mediani: in pagina diventano frasi. */
export const tidy = (text: string): string => text.replaceAll(' · ', '; ');

/** La regola in due parole, per le maglie sul telefono. */
export function meshShort(id: MeshId, s: Settings): string {
  switch (id) {
    case 'aperti': return `entro ${s.verification.ttlHours} ore`;
    case 'datore': return s.blacklist.length ? `${s.blacklist.length} ${s.blacklist.length === 1 ? 'escluso' : 'esclusi'}` : 'tutti';
    case 'inviate': return 'mai inviati';
    case 'ruolo': return s.search.roleKeywords.length ? `${s.search.roleKeywords.length} parole` : 'qualsiasi';
    case 'ral': {
      const min = s.compensation.targetMin ?? s.compensation.hardFloor;
      return min == null ? 'non conta' : `da ${thousands(min)}`;
    }
    case 'lavoro': return s.workMode.officeDays == null ? (s.location.accepted.length ? 'solo sede' : 'qualsiasi') : s.workMode.officeDays === 0 ? 'da remoto' : `${s.workMode.officeDays} in ufficio`;
    case 'tragitto': return s.commute.enabled ? `${s.commute.outbound.maxMinutes} e ${s.commute.inbound.maxMinutes} min` : 'spento';
    case 'altro': return '';
  }
}

/** Cosa chiede ogni maglia, con i tuoi criteri di adesso. */
export function meshRule(id: MeshId, s: Settings): string {
  switch (id) {
    case 'aperti': return `verificati da meno di ${s.verification.ttlHours} ore`;
    case 'datore': return s.blacklist.length ? `${s.blacklist.length} ${s.blacklist.length === 1 ? 'datore escluso' : 'datori esclusi'}` : 'nessun datore escluso';
    case 'inviate': return 'nessuna candidatura inviata';
    case 'ruolo': return s.search.roleKeywords.length ? list(s.search.roleKeywords) : 'qualsiasi titolo';
    case 'ral': {
      const c = s.compensation;
      if (c.targetMin != null) return `da ${thousands(c.targetMin)} ${c.currency}`;
      return c.hardFloor != null ? `almeno ${thousands(c.hardFloor)} ${c.currency}` : 'non giudicato';
    }
    case 'lavoro': {
      const days = s.workMode.officeDays;
      const office = days == null ? null : days === 0 ? 'solo da remoto' : `${s.workMode.match === 'exact' ? '' : 'massimo '}${days} in ufficio`;
      const where = s.location.accepted.length ? list(s.location.accepted) : null;
      return [office, where].filter(Boolean).join(', ') || 'qualsiasi';
    }
    case 'tragitto': {
      const c = s.commute;
      if (!c.enabled) return 'controllo spento';
      return [c.outbound.enabled && `andata ${c.outbound.maxMinutes} min`, c.inbound.enabled && `ritorno ${c.inbound.maxMinutes}`].filter(Boolean).join(', ') || 'nessun verso';
    }
    case 'altro': return '';
  }
}

export const employerName = (o: Opportunity): string => effectiveEmployer(o) ?? 'Datore anonimo';
export const placeName = (o: Opportunity): string => o.overrides.location ?? o.listing.location ?? 'sede da confermare';
export const initials = (o: Opportunity): string => {
  const words = (effectiveEmployer(o) ?? '?').replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};

/** Minuti del giorno peggiore per verso, null se non calcolati. */
export function worstMinutes(o: Opportunity, direction: 'outbound' | 'inbound'): number | null {
  const minutes = o.commute?.checks.flatMap((c) => (c.direction === direction && c.totalMinutes != null ? [c.totalMinutes] : [])) ?? [];
  return minutes.length ? Math.max(...minutes) : null;
}

export const salaryTop = (o: Opportunity): number | null => { const s = effectiveSalary(o); return s?.max ?? s?.min ?? null; };
