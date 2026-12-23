# Stato del progetto

Aggiornato: 2026-12-23, 15:20. Versione 0.1.0, non pubblicata.

- **Implementato**: regole, server PHP, interfaccia (barra a schede, setaccio, prova dei criteri, ricerca comandi), demo,
  report a browser chiuso, ricerche con Adzuna e Jooble.
- **Provato**: `npm test` 165 su 165; prove nel browser 14 superate (2 saltate di proposito); typecheck, build, `php -l`,
  controllo di riservatezza.
- **Verificato**: demo in Chromium a 390 e 1440 px; ciclo dell'orologio contro una porta locale; accesso, ricerca su una
  bacheca vera e dashboard dentro una copia locale del sito ospite; chiave, ricerca salvata e piste a 390 e 1280 px con
  risposte di Adzuna finte.
- **Non verificato**: Adzuna e Jooble con chiavi vere, Transitous dentro l'app, pubblicazione sul sito vero,
  Safari, telefono vero, ripristino di una copia.

Prossimi passi in `TASKS.md`.
