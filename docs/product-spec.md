# Requisiti di Vaglio

Specifica generica: nessun dato di persone reali. Ogni valore personale è un'impostazione.

## Scopo

Aiutare chi cerca lavoro a trovare annunci reali, capire perché meritano attenzione, sapere cosa resta da chiarire e
non perdere lo storico. L'app prepara proposte; decide e invia sempre la persona.

Non è: una bacheca di annunci, uno strumento per recruiter, un sistema di candidatura automatica, un calcolatore del
netto in busta, un raccoglitore indiscriminato di pagine.

## Requisiti

| ID | Requisito | Si osserva così |
|---|---|---|
| R01 | Profilo e criteri modificabili e versionati | ogni report indica la versione usata |
| R02 | Aziende escluse con alias, applicate al datore effettivo | con datore anonimo la regola non risulta superata |
| R03 | Fonti, link e testo incollato passano dagli stessi giudizi | stessa scheda per le tre provenienze |
| R04 | Apertura verificata sulla pagina o bacheca primaria | senza verifica recente l'annuncio non è una proposta |
| R05 | Dati estratti con prova | RAL, giorni, contratto mostrano l'estratto |
| R06 | Regole deterministiche con azione scelta (escludi, chiarisci, ignora) | stessi dati e criteri, stesso esito |
| R07 | Tragitti con mezzi pubblici: andata, ritorno, cammino, attese, limiti scelti | minuti separati dal totale alla porta |
| R08 | Duplicati riconosciuti con identificativo o indirizzo canonico | il titolo uguale non basta |
| R09 | Storico delle candidature | una candidatura inviata non torna fra le novità |
| R10 | Report in italiano fino all'obiettivo scelto | mancanti e motivi sempre visibili, mai riempitivi |
| R11 | Aggiornamenti a ciò che era già stato segnalato | prima e dopo |
| R12 | Ricerca pianificata con fuso orario | una per data locale |
| R13 | Zero risultati, ricerca parziale e ricerca fallita sono diversi | copertura scritta nel report |
| R14 | Esportazione in Markdown, CSV, JSON con versione dello schema | formule neutralizzate nel CSV |
| R15 | Correzioni manuali | prevalgono sull'estrazione |
| R16 | Ogni persona vede solo i propri dati | nessuna query senza utente |
| R17 | Stato reale delle integrazioni | «non configurato» invece di risultati simulati |
| R18 | Nessun invio a terzi | non esiste un percorso di candidatura |
| R19 | Personalizzazione fine di criteri, tragitto e dashboard | riquadri, campi delle schede, tema, densità |

## Stati di un annuncio

- **Apertura**: trovato, verificato aperto, verificato chiuso, non verificabile. Un blocco o un errore di rete non
  significa chiuso.
- **Gruppo**: confermata, da chiarire, esclusa, non verificabile.
- **Ordine delle regole**: prima le esclusioni certe, poi la verifica dell'apertura, poi i chiarimenti; il punteggio
  ordina solo gli ammessi e non è una probabilità di assunzione.

## Onestà dei dati

- Retribuzione assente: «non dichiarata», nessuna stima. Un intervallo che tocca l'obiettivo non lo garantisce.
- «Ibrido» non dice quanti giorni.
- La sede del ruolo conta più della sede legale; con la sola città i minuti di viaggio non sono provati.
- Un titolo di studio richiesto e mancante è un requisito mancante, non un'esclusione automatica.

## Qualità

Uso da telefono, tastiera e lettore di schermo (obiettivo WCAG 2.2 AA, da verificare); stati non affidati al solo colore;
testi senza gergo tecnico. Pagine e risposte esterne sono dati non fidati.

## Esempio inventato

Chi cerca ruoli di «analista dati» può accettare al massimo 2 giorni in ufficio, fissare 45 minuti di viaggio con un
solo cambio, escludere «Officine Prova» e chiedere un report di 5 proposte. Un'altra persona cambia tutto senza toccare
il codice.
