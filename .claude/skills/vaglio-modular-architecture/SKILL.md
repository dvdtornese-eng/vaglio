---
name: vaglio-modular-architecture
description: Progetta confini modulari e decisioni tecniche di Vaglio prima di introdurre dipendenze o servizi.
---
Ispeziona il repository e riusa i moduli esistenti.
src/domain non importa UI, rete, database o LLM.
Per una nuova dipendenza confronta necessità, manutenzione, licenza e costo operativo.
Verifica la documentazione ufficiale e fissa le versioni nel lockfile.
Scrivi un ADR breve in docs/adr/: problema, scelta, alternative, conseguenze, reversibilità.
Nessun servizio o infrastruttura aggiuntiva senza un bisogno concreto.
Definisci interfaccia ed errori prima di implementare un adapter.
