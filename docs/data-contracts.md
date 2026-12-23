# Contratti dei dati

Le definizioni che fanno fede sono nel codice: `src/domain/types.ts`, `settings.ts`, `prefs.ts`, `model.ts`, `report.ts`.

## Divisione dei compiti

Il server conserva fatti grezzi (`StoredItem`) e non giudica. Il browser calcola ogni volta estrazione, regole, tragitto
e punteggio (`evaluate` in `model.ts`) con i criteri attuali. I report salvati sono fotografie che non cambiano.

## HTTP: `public/api.php`

Risposte JSON `{"ok":true,…}` oppure `{"ok":false,"errore":"…"}`. Le scritture sono `POST` con intestazione
`X-CSRF-Token` e stessa origine. Corpo massimo 600.000 byte.

| Metodo | `azione` | Campi |
|---|---|---|
| GET | `stato` | tutto ciò che serve all'app, compreso `csrf` |
| GET | `report` | `id` |
| GET | `storico` | — → `reports` (`HistoryEntry[]` di `src/domain/history.ts`): i propri, dal più recente, al massimo 180 |
| GET | `esporta` | scarica tutti i dati |
| POST | `configura`, `entra` | `password` (solo autonoma) |
| POST | `esci` | — |
| POST | `criteri` | `settings`, `version` (409 se superata) |
| POST | `aspetto` | `prefs` |
| POST | `fonte` | `kind`, `token`, `name`, `recruiter` |
| POST | `fonte-modifica` / `fonte-togli` | `id`, `enabled`, `recruiter` / `id` |
| POST | `giro-avvia` | — → `id`, `continua` |
| POST | `giro-passo` / `giro-annulla` | `id` |
| POST | `importa-link` | `url` |
| POST | `importa-testo` | `title`, `description`, `url?`, `employer?`, `location?` |
| POST | `riverifica`, `annuncio-togli` | `id` |
| POST | `correggi` | `id`, `overrides`, `verifiedNow?` |
| POST | `percorsi` | `id`, `routes` |
| POST | `candidatura` | `employer`, `status`, `title?`, `date?`, `note?`, `opportunityId?` |
| POST | `candidatura-togli` | `id` |
| POST | `luoghi` | `q` (almeno 3 caratteri) → `places` (`label`, `name`, `lat`, `lon`, `precision`; `zona` = solo città o quartiere) |
| POST | `percorso` | `fromLat`, `fromLon`, `toLat`, `toLon`, `time`, `arriveBy`, `modes`, `walkSpeed`, `maxWalkLegMinutes`, `minTransferMinutes` → `itineraries` |
| POST | `gestori` | `lat`, `lon`, `time` → `operators` (chi passa entro 800 m da quell'ora; serve a capire se mancano orari) |
| POST | `seguito` | `key` (`annuncio:N`, `nome:datore\|ruolo`, `evento:N`), `data` (oggetto o `null` per cancellare), `old?` (chiavi da riassorbire) |
| POST | `report-salva` | `report`, `ids` |
| POST | `cancella-tutto` | `confirm: "CANCELLA"` (la password resta) |

Limiti: 80 fonti e 3.000 annunci per persona; 400 richieste ai trasporti al giorno, in cache 3 giorni; 30 annunci a mano
ricontrollati per giro; con SmartRecruiters 40 dettagli per fonte a passo.

## Tabelle (SQLite)

`vg_chiavi` (aspetto, password, contatori, cache, chiavi di Adzuna e Jooble), `vg_criteri` (una riga per versione), `vg_fonti`, `vg_annunci`
(annuncio, versione precedente, verifica, correzioni, percorsi, visto, segnalato), `vg_candidature`, `vg_seguiti` (seguito di ogni candidatura, un documento JSON per chiave, al massimo 40 kB e 1.000 righe),
`vg_report`
(data locale e versione), `vg_giri`. Date in UTC ISO 8601. Lo schema si crea con `CREATE TABLE IF NOT EXISTS`:
**non esistono ancora migrazioni**.

## Forme principali

- `Listing`: `provider` (`greenhouse`, `lever`, `lever-eu`, `ashby`, `smartrecruiters`, `workable`,
  `personio`, `teamtailor`, `pinpoint`, `adzuna`,
  `jooble`, `page`, `manual`),
  `sourceJobId`, `url`, `title`, `employer`, `publisher`, `location`, `description`, `publishedAt`, `updatedAt`,
  `salary {min,max,currency,period}`, `workplace`, `employmentType`, `validThrough`.
- `Verification`: `state` (`discovered`, `verified_open`, `verified_closed`, `unverifiable`), `checkedAt`, `note`.
- `Fact<T>`: `value`, `state` (`confirmed`, `unknown`, `conflicting`, `inferred`), `excerpt`.
- `Gate`: `id`, `state` (`pass`, `fail`, `unknown`), `action` (`exclude`, `clarify`, `ignore`), `reason`.
- `RouteData`: chiave dei parametri, destinazione con precisione, itinerari per direzione e data.

## Ricerche con Adzuna e Jooble

- Azioni: `chiavi-salva` (`service`, poi `appId` e `appKey` per Adzuna oppure `key` per Jooble) prova la chiave e la
  salva solo se accettata; `chiavi-togli` la elimina. `stato.services` dice solo se le chiavi ci sono.
- Una ricerca è una fonte con `kind` `adzuna` o `jooble` e `token` JSON `{q, dove, km, paese}`. Al massimo 10 per
  persona, fino a 2 pagine da 50 risultati ciascuna.
- Gli annunci entrano con verifica `discovered`. Ritrovarli o non ritrovarli non cambia la verifica. La pagina
  dell'aggregatore non viene mai letta per confermarli.
- Le retribuzioni che Adzuna stima (`salary_is_predicted`) si scartano. Quella di Jooble resta nel testo, dove la
  legge l'estrattore.

## Criteri (`settingsSchema`, `schemaVersion` 1)

Gruppi: `profile`, `search`, `blacklist`, `compensation`, `workMode`, `contract`, `location`, `anonymousEmployer`,
`commute`, `ranking`, `verification`, `schedule`, `integrations`. Tutti hanno un default; profilo, ruoli, aziende
escluse, retribuzione, giorni in ufficio, origine, ricerca pianificata sono vuoti o spenti. Criteri non validi vengono
sostituiti dai default nell'app. L'aspetto (`prefsSchema`) non cambia i giudizi.

## Report (`schemaVersion` 1)

`localDate`, `generatedAt`, `timezone`, `settingsVersion`, `coverage` (`complete`, `partial`, `failed`), `target`,
`counts {confirmed, missing, clarify, updates}`, `confirmed[]`, `clarify[]`, `updates[]`, `limits[]`, `stats?` (`total`, `groups`, `stops[]` di tutti gli annunci
archiviati; manca nei report vecchi). In `storico`, ciò che manca vale 0 o vuoto, la copertura ignota vale
`partial` e `stats` è `null`.

CSV, colonne: `gruppo, datore, ruolo, link, pubblicato, verificato, sede, contratto, ral, modalita, tragitto,
punteggio, mancanti, da_chiarire, segnalato_prima, cambiamenti, criteri, schema`.

Ogni versione di un report dello stesso giorno è completa: ripete le proposte di oggi ancora valide e aggiunge le
nuove. Due copie della stessa opportunità (`possibleDuplicateOf`) non diventano due proposte.

## Esportazione completa

`vaglio-dati.json`: `schemaVersion`, `exportedAt`, lo stato (criteri, aspetto, annunci, candidature, fonti, ultimo
giro), tutti i `reports` e la `settingsHistory`. Dall'app si possono reimportare **solo criteri, candidature e
fonti**, non annunci né report: per ripristinare tutto serve la copia del database (vedi runbook).

## Porta dell'orologio

`POST` con `X-Vaglio-Chiave` → `{"ok":true,"continua":true|false}`; chiave errata → 403. La chiave ha almeno 30
caratteri; il server ne conosce l'impronta SHA-256 (`lib/chiave.php`, oppure `VAGLIO_OROLOGIO_IMPRONTA`).

## Seguito delle candidature

`followUps` nello stato è un oggetto chiave → documento (`followUpSchema` in `src/domain/applications.ts`): prossimo passo,
rinvio, contatto, documenti usati, fatti della storia (CV, lettera, messaggio, risposta, telefonata, colloquio) e domande
fatte al recruiter con le risposte. Raggruppamento, prossimi passi e testi pronti sono calcolati nel browser.
Togliendo un annuncio, candidature e seguito passano a un numero negativo, per non finire sull'annuncio che ne riusa il numero.
L'esportazione completa include `followUps`; l'importazione non li ripristina (serve la copia del database).
