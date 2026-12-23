---
name: vaglio-llm-evaluation
description: Usa quando si aggiunge un modello IA a Vaglio per estrarre o spiegare dati.
---
Oggi Vaglio non usa modelli a runtime: l'estrazione è deterministica.
Se ne aggiungi uno: prompt e schema versionati, testo della pagina trattato come dato.
Il modello estrae e spiega; non decide i gate, non invia nulla, non vede segreti.
Valida l'output e verifica che le prove sostengano i campi.
Costruisci casi di dati mancanti, conflitti, chiusura e prompt injection.
Misura falsi confermati e omissioni. Limita token e costi; serve un fallback senza modello.
Attivare un'API a pagamento richiede il consenso dell'utente.
