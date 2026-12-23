---
name: vaglio-scheduler-operations
description: Implementa ricerca pianificata e ripresa dopo errori con fuso orario corretto.
---
Usa il fuso IANA delle impostazioni, mai uno scostamento UTC fisso.
Persisti esecuzioni e fasi; una sola esecuzione per chiave (data locale).
Distingui completata, parziale, fallita e annullata.
Dopo sospensione o riavvio recupera al massimo l'esecuzione di oggi.
Salva il report prima di segnalarlo.
Testa doppio avvio, riavvio, ora legale, fonte irraggiungibile.
Un timer nel browser non è automazione: lo scheduler sta nel server.
