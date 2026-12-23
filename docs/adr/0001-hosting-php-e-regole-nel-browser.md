# ADR 0001 — Hosting PHP e regole nel browser

Stato: adottata (2026-12-23).

## Problema

L'app deve girare su un hosting condiviso con PHP, dentro un sito che ha già l'accesso, senza processi Node, code o
operazioni pianificate; e anche sul computer di una persona.

## Scelta

- Server in PHP senza librerie: archivia in SQLite e legge le fonti, a piccoli passi.
- Estrazione, regole, punteggi e report in TypeScript, eseguiti nel browser, in `src/domain/`.
- React compilato con Vite in file statici.
- La ricerca pianificata è un orologio esterno (GitHub Actions) che bussa a una porta del sito.
- Due modi di ospitarla (`public/lib/host.php`): dentro il sito, con utenti e CSRF suoi; oppure autonoma, con password.

## Alternative

- Web e worker Node con database e coda dedicati: più robusti, ma richiedono un altro hosting e costi.
- Regole duplicate in PHP: due versioni da tenere uguali.

## Conseguenze

- Le regole esistono una volta sola e valgono subito dopo un cambio dei criteri.
- A browser chiuso si raccoglie soltanto: niente report né tragitti, niente notifiche.
- Il server non ricontrolla i giudizi: un report salvato è ciò che il browser di quella persona ha calcolato.
- La puntualità dipende da GitHub Actions.
- L'isolamento fra persone dipende dal filtro `utente_id` in ogni query, non dal database.

## Reversibilità

`src/domain/` non dipende dal browser: un worker potrebbe eseguirlo lato server senza riscriverlo.
