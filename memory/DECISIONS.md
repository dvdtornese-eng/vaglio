# Decisioni

- 2026-12-23 — Hosting PHP, regole nel browser (ADR 0001).
- 2026-12-23 — Nome «Vaglio»; repository pubblico, licenza MIT.
- 2026-12-23 — Nessun dato personale nel repository; criteri come impostazioni con default neutri.
- 2026-12-23 — Nessun modello di IA a runtime.
- 2026-12-23 — Pubblicazione solo con la variabile `VAGLIO_PUBBLICA=si`.

## 2026-12-23: report a browser chiuso calcolato su GitHub

L'hosting non ha Node: il calcolo gira in `orologio.yml` con le regole di `src/domain`, solo per chi lo accende.
Scartato: riscrivere le regole in PHP (due verità). Costo: i dati di chi lo accende passano da GitHub.

## 2026-12-23: Adzuna e Jooble come ricerca oltre le bacheche

Scelta dell'utente del progetto. Sono fonti con la chiave di ognuno, senza costi. Un estratto non prova che il posto sia
aperto: esito `discovered`, mai promosso in automatico. Scartati Brave Search (a pagamento) e la lettura di LinkedIn o
Indeed (esclusa).

## 2026-12-23: solo bacheche con accesso pubblico documentato

Aggiunte Workable, Personio, Teamtailor (RSS) e Pinpoint, ognuna con la documentazione del fornitore. Lasciate fuori:
Recruitee (dal 10 febbraio 2027 vuole una chiave che ha solo il datore), Rippling (chiede un piano a pagamento del datore
e non documenta il titolo), BambooHR, Breezy, JOIN, Homerun, Jobylon, Comeet, Zoho, Factorial (chiave del datore),
Workday e InRecruiting (nessun accesso documentato: restano l'aggiunta con link). InPA è riusabile (CC-BY) ma va letto
dalla pagina: da valutare a parte.
## 2026-12-23: seguito delle candidature in una tabella a parte

`vg_seguiti` tiene un documento per candidatura: non ci sono migrazioni, quindi niente colonne nuove in `vg_candidature`.
I messaggi si preparano e si copiano: Vaglio non spedisce e non apre programmi di posta.
