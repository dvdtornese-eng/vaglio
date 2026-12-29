// Il report pronto anche a browser chiuso: chiede alla porta dell'orologio chi aspetta, calcola tragitti e report
// con le stesse regole del browser e li rimanda. Lo lancia .github/workflows/orologio.yml.
// I registri possono essere pubblici: qui si stampano solo conteggi e codici di errore, mai dati o messaggi.
import { computeCommutes, saveDailyReport, type PipelineState, type Post } from '../src/pipeline.ts';
import type { Report } from '../src/domain/report.ts';
import { settingsSchema } from '../src/domain/settings.ts';

const url = process.env.VAGLIO_OROLOGIO_URL ?? '';
const key = process.env.VAGLIO_OROLOGIO_CHIAVE ?? '';
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
if (!key || !(url.startsWith('https://') || local)) {
  console.error('Servono VAGLIO_OROLOGIO_URL (https) e VAGLIO_OROLOGIO_CHIAVE.');
  process.exit(2);
}

async function door<T>(body: Record<string, unknown>): Promise<T> {
  // un reindirizzamento non deve portare la chiave altrove
  const res = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000),
    headers: { 'Content-Type': 'application/json', 'X-Vaglio-Chiave': key }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json() as T;
}

const { persone } = await door<{ persone: { u: number; stato: PipelineState & { settings: unknown }; ultimo?: Report | null }[] }>({ azione: 'lavoro' });
let written = 0;
let failed = 0;
for (const { u, stato, ultimo } of persone) {
  try {
    const cfg = settingsSchema.parse(stato.settings);
    let state: PipelineState = stato;
    const routes = new Map<string, unknown>();
    const post: Post = async <T>(action: string, body: Record<string, unknown> = {}) => {
      if (action === 'percorsi') routes.set(String(body.id), body.routes);
      return await door<T>({ ...body, azione: action, u });
    };
    // senza tragitti il report esce comunque: quegli annunci restano da chiarire
    await computeCommutes(post, cfg, state).catch(() => console.log('Tragitti non calcolati per intero.'));
    state = { ...state, items: state.items.map((i) => (routes.has(i.id) ? { ...i, routes: routes.get(i.id) as typeof i.routes } : i)) };
    await saveDailyReport(post, cfg, state, ultimo ?? null);
    written++;
  } catch (e) {
    failed++;
    console.log(`Report non scritto (${e instanceof Error && /^HTTP \d+$/.test(e.message) ? e.message : 'dati o rete'}).`);
  }
}
console.log(`Report scritti: ${written}. Non riusciti: ${failed}.`);
if (failed) process.exit(1);
