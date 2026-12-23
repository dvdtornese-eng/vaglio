# Matrice delle prove

Ultima esecuzione registrata: 2026-12-23, 14:29: `npm test` 154 su 154; `npm run test:e2e` 13 superate, 1 saltata di
proposito (Ctrl+K sul telefono). `typecheck`, `build`, `php -l` e `check:privacy` riusciti.

«In prova» = esiste un test automatico; non vuol dire che passi: vedi la riga sopra e riesegui.

| Requisito | Casi | Dove | Stato |
|---|---|---|---|
| R02 aziende escluse | cliente anonimo, controllata da rivedere, nome solo nel testo, forme societarie | `tests/unit/assess.test.ts`, `report.test.ts` | superata |
| R04 apertura | pagina chiusa, scadenza, verifica vecchia, candidatura spontanea | `assess.test.ts`, `tests/integration/api.test.ts` | superata |
| R05–R06 dati e regole | giorni in ufficio, contratto, retribuzione, titolo di studio | `assess.test.ts` | superata |
| R07 tragitti | totale e viaggio, limiti, date campione, ricalcolo | `commute.test.ts`, `commute-precision.test.ts`, `time.test.ts` | superata |
| R08 duplicati | identificativo, indirizzo canonico, possibile doppione | `dedupe.test.ts` | in prova |
| R09–R11 storico e report | candidature inviate, aggiornamenti, obiettivo, CSV | `report.test.ts`, `api.test.ts` | superata |
| R12 ricerca pianificata | orario, anticipo, giorni, fuso, un giro al giorno | `api.test.ts` | in prova |
| R14 versioni e conflitti | criteri superati | `api.test.ts` | in prova |
| R16–R18 accesso e uscite | password, tentativi, CSRF, origine, host, `lib/`, SSRF | `api.test.ts` | superata |
| R19 dashboard personalizzabile | viste, riquadri, migrazione, file di disposizione, trascinamento, misure, annulla, nastro, aspetto | `tests/unit/prefs.test.ts`, `widgets.test.ts`, `tests/e2e/dashboard.spec.ts` | superata (Chromium, solo demo) |
| R01 criteri | modifica | — | senza prove |
| R10 telefono, tastiera, accessibilità | 360 px, axe, setaccio, prova dei criteri, ricerca comandi | `tests/e2e/demo.spec.ts` | superata (Chromium, solo demo); Safari e lettori di schermo non verificati |
| Ricerche Adzuna e Jooble | chiavi mai restituite, piste da verificare, stime scartate, richieste inviate | `api.test.ts`, `assess.test.ts` | superata (risposte sintetiche); **non verificate con chiavi vere** |
| Trasporto pubblico reale | risposta di Transitous dentro l'app, con luoghi pubblici | prova manuale del 2026-12-23 su server locale | verificato; non ancora sul sito vero |
| Bacheche reali | formati dei quattro servizi | — | **non verificato** (solo risposte sintetiche) |
| Pubblicazione e orologio sul sito | FTPS, porta, accesso | — | **non verificato**; ciclo dell'orologio provato a mano in locale |
| Copia e ripristino | runbook | — | **non verificato** |
| Riservatezza | segreti, email, termini riservati | `npm run check:privacy` | provato a mano con casi finti |
