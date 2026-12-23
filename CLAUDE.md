# Vaglio — regole di progetto

Webapp generica per cercare lavoro, in italiano. Repository **pubblico**. Requisiti: `docs/product-spec.md`.
Stato: `memory/PROJECT_STATE.md`.

## Invarianti

- Nessuna offerta inventata. I dati finti esistono solo nella demo (`?demo`), dichiarati tali, e nelle prove.
- Sconosciuto non è confermato: ogni fatto decisivo ha un estratto, una fonte e una data.
- Ogni criterio personale è un'impostazione (`src/domain/settings.ts`) con default neutro.
- Gli esiti si decidono con codice deterministico e provato.
- Nessun invio di candidature, CV o messaggi.
- Ogni riga di dati ha `utente_id` e ogni query lo usa.
- Senza sito ospite o `VAGLIO_AUTONOMO=1` l'app non risponde.

## Architettura

- `src/domain/`: regole, punteggi, report. Non importa UI, rete o database.
- `src/web/`: React. Parla con il server solo tramite `backend.ts` (la demo ne ha uno in memoria).
- `public/api.php` e `public/lib/`: archivio e lettura delle fonti. Le uscite verso indirizzi scelti dall'utente
  passano solo da `vg_scarica` (`lib/rete.php`).
- Dettagli: `memory/ARCHITECTURE.md`, `docs/data-contracts.md`, `docs/adr/`.

## Regole di esecuzione

- Ispeziona prima di modificare; non sovrascrivere il lavoro altrui.
- Usa le skill di `.claude/skills/` pertinenti (elenco in `docs/skills-lock.md`).
- Verifica API e comandi nella documentazione ufficiale; non inventarli.
- Nuove dipendenze o servizi: ADR in `docs/adr/`. Niente servizi a pagamento senza consenso.
- Niente commit, push o pubblicazione se non richiesti.

## Regole di correzione

1. Riproduci il problema.
2. Trova la causa.
3. Fai la correzione più piccola che la risolve.
4. Aggiungi una prova di regressione.
5. Registra in `memory/CHANGELOG.md` (e in `DECISIONS.md` se cambia una scelta).

## Regole di verifica

Comandi: `npm run typecheck`, `npm test`, `npm run build`, `php -l`, `npm run test:e2e`, `npm run check:privacy`.
Nei rapporti distingui sempre:

- **implementato**: il codice c'è;
- **provato**: un test automatico lo copre ed è passato in questa esecuzione;
- **verificato**: l'ho visto funzionare davvero (indica dove e come);
- **non verificato**: tutto il resto, con il motivo.

## Riservatezza (assoluta)

Nel repository non entrano dati di persone reali: nomi, indirizzi o luoghi di casa, datori di lavoro, aziende escluse,
desideri economici, candidature, nomi di CV, orari o tragitti personali. Vale anche per prove, esempi, demo, commit e
log. Il materiale privato resta fuori dal repository o in `private/` (ignorata). Prima di ogni commit esegui
`npm run check:privacy` con la lista dei termini riservati. Esempi sempre inventati.
