import type { ApplicationEvent } from '../domain/types.ts';
import type { StoredItem } from '../domain/model.ts';
import type { Report } from '../domain/report.ts';
import type { HistoryEntry } from '../domain/history.ts';
import type { Aggregator } from '../domain/aggregators.ts';

export interface Source { id: string; kind: string; token: string; name: string; recruiter: boolean; enabled: boolean; checkedAt: string | null; result: 'ok' | 'errore' | null; message: string | null }
export interface Run { id: string; status: 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'; trigger: string; startedAt: string; finishedAt: string | null; results: { name: string; ok: boolean; message: string }[]; pending: number }
export interface ReportRef { id: string; localDate: string; version: number; createdAt: string }
export interface ServerState {
  ok: boolean; authenticated: boolean; setup?: boolean; standalone?: boolean; csrf: string;
  /** L'account apre solo questa app: il resto del sito non lo riguarda. */
  confined?: boolean;
  settingsVersion: number; settings: unknown; prefs: unknown;
  items: StoredItem[]; applications: ApplicationEvent[];
  /** Seguito di ogni candidatura, per chiave: si legge con parseFollowUp. */
  followUps: Record<string, unknown>; sources: Source[]; services?: Record<Aggregator, boolean>; reports: ReportRef[]; run: Run | null;
}

/** Il contratto con il server (public/api.php). La demo ne ha uno in memoria con le stesse azioni. */
export interface Backend {
  readonly demo: boolean;
  state(): Promise<ServerState>;
  report(id: string): Promise<Report>;
  /** I report salvati in forma breve, dal più recente. */
  history(): Promise<HistoryEntry[]>;
  post<T = Record<string, unknown>>(action: string, body?: unknown): Promise<T>;
  exportAll(): Promise<Blob>;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export function httpBackend(): Backend {
  let csrf = '';
  // sul sito il gettone è quello del sito; in autonomia lo dà «stato»
  async function call<T>(query: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try { res = await fetch(`api.php?${query}`, { credentials: 'same-origin', cache: 'no-store', ...init }); }
    catch { throw new ApiError('Server non raggiungibile: controlla la connessione.', 0); }
    const data = await res.json().catch(() => null);
    if (!data) throw new ApiError(res.redirected || res.status === 200 ? 'La sessione è scaduta: ricarica la pagina per entrare.' : `Errore del server (${res.status}).`, res.status);
    if (!res.ok || data.ok === false) throw new ApiError(data.errore ?? `Errore del server (${res.status}).`, res.status);
    return data as T;
  }
  return {
    demo: false,
    async state() { const s = await call<ServerState>('azione=stato'); csrf = s.csrf; return s; },
    async report(id) { return (await call<{ report: Report }>(`azione=report&id=${encodeURIComponent(id)}`)).report; },
    async history() { return (await call<{ reports: HistoryEntry[] }>('azione=storico')).reports; },
    post(action, body = {}) { return call(`azione=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body) }); },
    async exportAll() {
      const res = await fetch('api.php?azione=esporta', { credentials: 'same-origin' });
      if (!res.ok) throw new ApiError('Esportazione non riuscita.', res.status);
      return res.blob();
    },
  };
}
