---
name: vaglio-provider-adapters
description: Integra fonti di annunci, pagine e servizi esterni in Vaglio tramite adapter sostituibili.
---
Verifica endpoint, autorizzazioni, limiti, licenza d'uso e costi nelle fonti ufficiali.
Implementa l'adapter in public/lib (fonti.php), con timeout ed errori chiari; ogni uscita passa da vg_scarica, sostituibile nelle prove.
Gli URL scelti dall'utente passano solo da public/lib/rete.php.
Rispetta limiti e accessi; niente aggiramento di CAPTCHA o login.
Aggiungi test con risposte sintetiche, mai dati reali di persone.
Se mancano credenziali o configurazione, mostra "non configurato", non simulare.
Documenta le capacità effettive, non quelle desiderate.
