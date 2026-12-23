# Vaglio

Webapp per cercare lavoro con **prove, vincoli e storico**: raccoglie annunci, li giudica secondo criteri che imposti tu
e prepara un report in italiano. Si usa dal browser, anche da telefono.

## Cosa fa

- Legge le bacheche di lavoro pubbliche che scegli (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Personio, Teamtailor, Pinpoint) e gli annunci che
  aggiungi tu, come link o come testo incollato.
- Se vuoi, cerca anche con **Adzuna** e **Jooble**, con le tue chiavi gratuite. Ciò che trovano è una pista da
  verificare: conta solo dopo che hai controllato la pagina del datore.
- Applica i tuoi criteri: ruoli, aziende escluse, retribuzione, giorni in ufficio, contratto, sede, tragitto con i mezzi
  pubblici. Ogni regola dice se è superata, mancata o da chiarire, e con quale estratto dell'annuncio.
- Distingue gli annunci confermati da quelli da chiarire, segnala gli aggiornamenti e tiene le candidature.
- Prepara il report del giorno, scaricabile in Markdown, CSV e JSON. Tutti i dati si esportano in JSON; criteri,
  candidature e fonti si possono anche reimportare.
- Criteri, aspetto e composizione della dashboard sono impostazioni: nel codice non c'è il profilo di nessuno.

## Cosa non fa

- **Non invia candidature**, CV o messaggi a nessuno.
- **Non cerca in tutto il web**: guarda solo le bacheche e le ricerche che aggiungi e gli annunci che inserisci. Zero
  risultati non significa che non esistano offerte.
- Non usa modelli di intelligenza artificiale: le regole sono codice e girano **nel browser** (`src/domain/`).
  Il server conserva i dati e legge le fonti.
- La ricerca pianificata **raccoglie soltanto**, a meno che tu non accenda il report a browser chiuso (calcolato su
  GitHub): altrimenti tragitti e report si preparano alla prima apertura dello stesso giorno. Non arrivano email né
  notifiche.
- Non promette che un annuncio sia ancora aperto: dice quando è stato verificato e come.

## Demo

Aggiungi `?demo` all'indirizzo: aziende, annunci e tragitti sono inventati, resta tutto in memoria e non partono
richieste verso server o servizi.

## Usarla sul proprio computer

Servono **Node 22.18 o successivo** e **PHP 8.1 o successivo** (con `curl`, `mbstring`, `pdo_sqlite`; `intl` consigliata).

```sh
npm start
```

Compila e apre il server su `http://127.0.0.1:8787`. Al primo accesso scegli una password. I dati stanno in
`~/.vaglio` (si cambia con `VAGLIO_DATI`; la porta con `PORTA`).

Per la ricerca pianificata in locale, chiama ogni mezz'ora (per esempio con cron) `php public/lib/orologio.php`,
con lo stesso `VAGLIO_DATI` se lo hai cambiato. Giorni e ora si scelgono nei criteri.

## Sviluppare

In due terminali:

```sh
VAGLIO_AUTONOMO=1 php -S 127.0.0.1:8787 -t public dev/router.php
npm run dev
```

## Verifiche

```sh
npm run typecheck
npm test
npm run build
find public dev -name '*.php' -print0 | xargs -0 -n1 php -l
npm run check:privacy
npx playwright install chromium   # la prima volta
npm run test:e2e
```

`check:privacy` cerca segreti ed email. Se crei `private/denylist.txt` (ignorato da git, un termine per riga) o indichi
un file con `VAGLIO_DENYLIST_FILE`, cerca anche i tuoi termini riservati. In GitHub Actions la lista non c'è: esegui il
controllo **sul tuo computer prima di ogni commit**.

## Pubblicare su un hosting PHP con accesso

Vaglio si installa dentro un sito PHP che gestisce già accesso, utenti e CSRF (lo schema usato da tornil.it). Non si
pubblica da sola su un indirizzo aperto. I file vanno in `_privato/apps/vaglio/`.

Nel repository GitHub, in *Settings → Secrets and variables → Actions*:

| Tipo | Nome | A cosa serve |
|---|---|---|
| Secret | `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD` | accesso FTPS all'hosting |
| Secret | `VAGLIO_OROLOGIO_CHIAVE` | almeno 30 caratteri casuali, per la ricerca pianificata |
| Variabile | `VAGLIO_PUBBLICA` | deve valere `si`, altrimenti non si carica niente |
| Variabile | `VAGLIO_OROLOGIO_URL` | indirizzo `https://` della porta dell'orologio |
| Variabile | `FTP_CARTELLA` | cartella del sito; se manca vale `/www.tornil.it/` |
| Variabile | `FTP_CERTIFICATO` | di norma assente. Il certificato FTPS si controlla sempre; se è intestato ad Aruba e non al tuo dominio si accetta solo la sua chiave. `ignora` spegne il controllo (password esposta a chi intercetta): ultima risorsa |

Un push su `main` esegue le verifiche e poi pubblica (`.github/workflows/pubblica.yml`). Sul server arriva solo
l'impronta SHA-256 della chiave, in `lib/chiave.php`.

**Due cose stanno nel sito ospite, non in questo repository**, e senza di esse l'app non si apre o non si aggiorna da
sola: la registrazione dell'app `vaglio` fra quelle visibili dopo l'accesso, e la porta pubblica dell'orologio. Il testo
della porta è in [docs/runbook.md](docs/runbook.md#porta-dellorologio-nel-sito-ospite).

## Servizi di terzi

| Servizio | Quando | Cosa riceve |
|---|---|---|
| API e flussi pubblici delle bacheche (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Personio, Teamtailor, Pinpoint) | a ogni ricerca | il codice della bacheca |
| [Adzuna](https://developer.adzuna.com/docs/terms_of_service) e [Jooble](https://it.jooble.org/api/about) | solo se salvi la chiave | parole cercate, luogo, raggio, Paese e la tua chiave |
| Siti degli annunci che inserisci | quando li importi o ricontrolli | una normale richiesta della pagina |
| [Transitous](https://transitous.org/api/) | solo se attivi il tragitto | il testo degli indirizzi da cercare (la partenza come la scrivi; per la sede, datore e città o l'indirizzo), coordinate, orari, mezzi |

Transitous è un servizio gratuito per usi **non commerciali**, per progetti con il codice pubblicato; chiede un
contatto (indirizzo web o email) in ogni richiesta, che scrivi nei criteri. Va citato con un collegamento visibile a
<https://transitous.org/sources/> e l'attribuzione a [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Documenti

[Requisiti](docs/product-spec.md) · [Contratti dei dati](docs/data-contracts.md) · [Runbook](docs/runbook.md) ·
[Matrice delle prove](docs/test-matrix.md) · [Dipendenze](docs/dependencies.md) · [Decisioni](docs/adr/) ·
[Skill](docs/skills-lock.md)

Adzuna chiede che ogni suo annuncio mostrato porti il nome con un collegamento al sito, e ammette la ricerca di lavoro
personale: leggi le sue condizioni prima di usare la chiave per altro. Le chiavi restano sul server, nell'archivio di
chi le ha inserite, e non tornano al browser né finiscono nell'esportazione.

Licenza [MIT](LICENSE).
