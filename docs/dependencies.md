# Dipendenze

Versioni e licenze lette da `node_modules` il 2026-12-23. Il blocco è in `package-lock.json`.

## In esecuzione (finiscono nel pacchetto compilato)

| Pacchetto | Versione | Licenza |
|---|---|---|
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| zod | 4.6.7 | MIT |
| @fontsource-variable/atkinson-hyperlegible-next | 5.3.1 | OFL-1.1 |
| @fontsource-variable/bricolage-grotesque | 5.3.2 | OFL-1.1 |

## Sviluppo

| Pacchetto | Versione | Licenza |
|---|---|---|
| @axe-core/playwright | 4.14.1 | MPL-2.0 |
| @playwright/test | 1.66.1 | Apache-2.0 |
| @types/node | 22.20.8 | MIT |
| @types/react | 19.3.4 | MIT |
| @types/react-dom | 19.3.0 | MIT |
| @vitejs/plugin-react | 6.4.0 | MIT |
| typescript | 7.1.2 | Apache-2.0 |
| vite | 8.4.5 | MIT |
| vitest | 5.1.2 | MIT |

Fra le dipendenze indirette ci sono anche MPL-2.0 (`axe-core`, `lightningcss`), ISC (`picocolors`) e BSD-3-Clause
(`source-map-js`), oltre a MIT e Apache-2.0.

## Ambiente

Node ≥ 22.18; PHP ≥ 8.1 con `curl`, `mbstring`, `pdo_sqlite` (`intl` consigliata). La CI usa Node 22 e PHP 8.3.

## Azioni GitHub

`actions/checkout@v5`, `actions/setup-node@v5`, `shivammathur/setup-php@v2`; il caricamento FTPS è `.github/carica-ftp.sh` (curl e openssl del runner)
(fissate per etichetta, non per commit).

## Servizi esterni

Vedi README, «Servizi di terzi». Nessuno richiede chiavi o pagamenti.
