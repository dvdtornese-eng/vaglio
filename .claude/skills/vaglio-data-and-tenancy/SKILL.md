---
name: vaglio-data-and-tenancy
description: Progetta e modifica schema, migrazioni e protezione dei dati privati di Vaglio.
---
Leggi public/lib/dati.php. Definisci invarianti e query prima di modificare.
Un'istanza serve una sola persona: i dati stanno nella cartella dati, mai nel repository.
Ogni modifica di schema è una migrazione numerata e ripetibile.
Conserva report e versioni storiche; le correzioni appendono una revisione.
Prevedi copia di sicurezza, esportazione e ripristino.
Se servirà il multiutente, apri un ADR prima di condividere un database.
Testa integrità e import/export versionato.
