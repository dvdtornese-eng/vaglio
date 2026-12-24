# Modifiche

## 23/12/2026 – Basi dell'elenco
- Menu del tasto destro su annunci e candidature; selezione di più annunci (salva, segna inviate, CSV, elimina, un solo «Annulla»).
- In File (e nel foglio Comandi): «Installa app», «Torna al sito» (non per gli account limitati a Vaglio) ed «Esci».
- Divisorio elenco/anteprima regolabile e ricordato; filtro e ordine ricordati; tasti Canc e x; avviso quando manca la connessione.

## 0.1.0 (in lavorazione)

- 2026-12-23 — Barre mobili: nastro e sezioni si trascinano su ognuno dei quattro bordi, si allargano tirando il bordo,
  si nascondono e si ripristinano; le stesse scelte stanno nel menu della maniglia, in Aspetto e nella ricerca comandi.
  Posizioni salvate nelle preferenze, separate tra computer e telefono.
- 2026-12-23 — Tutto schermo: pulsante nel nastro e nella barra del telefono, tasto `f`. Dove il browser non lo concede
  (iPhone) spariscono le barre in alto e si chiede al sito di togliere le sue.
- 2026-12-23 — Corretti: una pagina con «Application is now closed for this role» risultava aperta; le bacheche oltre 12 MB
  non si leggevano (ora fino a 32 MB, provate tre vere da 12-15 MB).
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
- 2026-12-23 — Report: analisi nel tempo (cosa ferma gli annunci, cosa cambia allentando un criterio), archivio, proposte già
  fatte, stampa. Ogni versione dello stesso giorno è completa; le copie da fonti diverse non si ripetono; la versione dei
  criteri è in Markdown e CSV.
- 2026-12-23 — Ricerca con Adzuna e Jooble (chiavi personali, risultati come piste da verificare, etichetta della
  fonte). Le piste di un datore escluso o con dati dichiarati fuori criterio risultano escluse.
- 2026-12-23 — Pubblicazione: il caricamento FTPS verifica anche il certificato di Aruba intestato all'hosting e ne fissa la
  chiave; tolta l'azione di terzi. L'interruttore accetta «SI» maiuscolo.
- 2026-12-23 — Telefono: gesti (riga, foglio, trascina per aggiornare), passaggio animato tra le pagine, posto
  ritrovato negli elenchi, icone per la schermata Home, bersagli da 44 px, niente zoom sui campi.
- 2026-12-23 — Tragitti: corretti gli errori trovati con ricerche vere (orari di alcuni gestori che finiscono prima della
  data di prova, sede presa a caso cercando il nome del datore, cammino fermato a 15 minuti, «treno» che comprendeva la
  metropolitana, 390 px con la tabella schiacciata). Nuove regolazioni: orari per giorno, flessibilità, non prima di /
  a casa entro, passo, minuti aggiunti, preferenza del percorso, lunga percorrenza, sede da confermare.
- 2026-12-23 — Fonti e verifica: bacheche Workable, Personio, Teamtailor e Pinpoint; chi è ancora in elenco resta
  verificato e un elenco parziale non toglie nulla; SmartRecruiters legge gli altri annunci ai giri successivi; chiusure
  e scadenze scritte nel testo, parti nascoste della pagina escluse; contratto, laurea e candidature spontanee corretti;
  doppioni tra fonti riconosciuti senza sovrascrivere annunci diversi.
- 2026-12-23 — Pagina Oggi componibile: fino a 12 viste salvate, 13 tipi di riquadro con impostazioni proprie,
  trascinamento con anteprima, misure dall'angolo, galleria, annulla e ripeti, disposizione esportabile. Nastro su una
  riga con menu, barra rapida e schede contestuali (stile classico a scelta). Più opzioni di aspetto. La disposizione
  salvata dalla versione precedente viene portata nella prima vista.
- 2026-12-23 — Candidature: scheda con fasi, prossimo passo (proprio o suggerito), storia, contatto e documenti, agenda
  «Da fare», vista a elenco e ricerca; domande al recruiter per i dati mancanti, con la risposta che corregge l'annuncio e
  lo fa rigiudicare; testi pronti da copiare. Corretto: un annuncio tolto lasciava la candidatura al numero poi riusato;
  due datori anonimi con lo stesso titolo si fondevano in bacheca.
- 2026-12-23 — Revisione indipendente: sul sito ospite un id riusato non eredita i dati di un account eliminato;
  retribuzioni non più confuse con budget e bonus; giorni in ufficio contraddittori o full remote negato non più
  confermati; datore anonimo sugli aggregatori; candidatura senza ruolo da riconciliare
  (`tests/unit/review.test.ts`).
- 2026-12-23 — Dal link pubblico del sito ospite (/p/…) si apre la demo invece di un errore di accesso.
- 2026-12-23 — Telefono, secondo giro: pagine secondarie scaricate dopo l'apertura, file dell'app tenuti sul telefono
  (`public/sw.js`, solo `assets/`), «indietro» nella barra in alto dentro le schede, collegamenti più larghi.
