# Modifiche

## 0.1.0 (in lavorazione)

- 2026-12-23 — Primo impianto: dominio, server PHP, interfaccia, skill.
- 2026-12-23 — Documentazione, flussi CI, controllo di riservatezza.
- 2026-12-23 — Corrette 23 regole trovate dalle prove; nuova interfaccia con barra a schede, setaccio e prova dei
  criteri; prove nel browser; licenze dei caratteri nel pacchetto.
- 2026-12-23 — Revisione di sicurezza: nomi di sito ambigui rifiutati (l'IP fissato si poteva aggirare), tentativi di
  password contati in modo atomico, orologio che non si ferma per i criteri di una persona, campi degli annunci solo
  testuali, certificato FTPS controllato (`FTP_CERTIFICATO=ignora` per spegnerlo), azione FTP fissata al commit.
- 2026-12-23 — Dalla prova dentro il sito: barra laterale fissa su schermo largo; "Don't see what you're looking
  for?" riconosciuta come candidatura spontanea; ricerca reale da una bacheca pubblica provata in locale.
- 2026-12-23 — Report pronto anche a browser chiuso (opzionale, spento di partenza); orologio limitato al mattino.
- 2026-12-23 — Ricerca con Adzuna e Jooble (chiavi personali, risultati come piste da verificare, etichetta della
  fonte). Le piste di un datore escluso o con dati dichiarati fuori criterio risultano escluse.
- 2026-12-23 — Pubblicazione: il caricamento FTPS verifica anche il certificato di Aruba intestato all'hosting e ne fissa la
  chiave; tolta l'azione di terzi. L'interruttore accetta «SI» maiuscolo.
- 2026-12-23 — Tragitti: corretti gli errori trovati con ricerche vere (orari di alcuni gestori che finiscono prima della
  data di prova, sede presa a caso cercando il nome del datore, cammino fermato a 15 minuti, «treno» che comprendeva la
  metropolitana, 390 px con la tabella schiacciata). Nuove regolazioni: orari per giorno, flessibilità, non prima di /
  a casa entro, passo, minuti aggiunti, preferenza del percorso, lunga percorrenza, sede da confermare.
- 2026-12-23 — Revisione indipendente: sul sito ospite un id riusato non eredita i dati di un account eliminato;
  retribuzioni non più confuse con budget e bonus; giorni in ufficio contraddittori o full remote negato non più
  confermati; datore anonimo sugli aggregatori; candidatura senza ruolo da riconciliare
  (`tests/unit/review.test.ts`).
