---
name: vaglio-quality-release
description: Verifica funzioni e rilasci di Vaglio con test, evidenze e documentazione operativa.
---
Mappa la modifica a docs/test-matrix.md.
Esegui npm run typecheck, npm test, npm run build, npm run test:e2e e npm run check:privacy.
Non scrivere test che ripetono l'implementazione senza una regola di prodotto.
Nessuna offerta fittizia fuori dalla modalità demo, che resta etichettata.
Controlla l'avvio pulito e il ripristino da copia.
Se una verifica è bloccata, dichiaralo e completa le altre.
Riporta risultati eseguiti e problemi residui, aggiorna README e memory/.
