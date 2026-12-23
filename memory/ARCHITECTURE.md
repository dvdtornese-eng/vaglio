# Architettura

```
src/web (React) ──api.php──> public/lib (PHP) ──> SQLite
      │                            └──> bacheche, pagine, Transitous
      └──> src/domain (regole, tragitti, dedup, report)
```

- `src/domain/`: `extract` → `assess` (regole e punteggio) → `report`; `commute`, `dedupe`, `employer`; `model.evaluate`
  ricompone tutto da `StoredItem`.
- `src/web/`: `store.tsx` (stato, ricerca, report), `backend.ts` (HTTP), `demo.ts` (in memoria), `views/`.
- `public/`: `api.php`; `lib/host` (sito o autonoma), `dati`, `raccolta`, `fonti`, `pagina`, `rete` (SSRF),
  `trasporto`, `orologio`.
- `dev/`: router e avvio locale. `scripts/check-privacy.ts`. `.github/workflows/`: verifica, pubblica, orologio.

Vedi `docs/data-contracts.md` e `docs/adr/`.
