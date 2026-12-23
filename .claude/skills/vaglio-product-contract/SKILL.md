---
name: vaglio-product-contract
description: Mantieni requisiti e criteri di Vaglio quando cambiano criteri, ambito o dati professionali.
---
Leggi docs/product-spec.md e docs/data-contracts.md.
Separa requisiti dichiarati, default tecnici e informazioni mancanti.
Ogni criterio personale è un'impostazione (src/domain/settings.ts), mai una costante nel codice.
Preserva prove primarie, blacklist e divieto di invii automatici.
Non creare competenze dal testo di un CV generato o da un requisito dell'annuncio.
Per una modifica elenca campi, migrazioni, report e test impattati.
Versiona i criteri; non riscrivere valutazioni storiche senza creare una revisione.
Se manca un'informazione non bloccante, trattala come sconosciuta e prosegui.
