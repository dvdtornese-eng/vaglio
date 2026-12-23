# Runbook

## Errori delle fonti

L'esito di ogni fonte è nella pagina delle fonti e nei limiti del report. Una fonte in errore non ferma le altre
(giro «parziale»).

| Messaggio | Che fare |
|---|---|
| Bacheca non trovata | controlla il codice: è l'ultima parte dell'indirizzo della bacheca |
| La bacheca non risponde | riprova più tardi; se persiste, verifica l'indirizzo nel browser |
| Risposta della bacheca non leggibile | il formato del servizio può essere cambiato: `public/lib/fonti.php` |
| Aggiungi almeno una fonte o un annuncio | non c'è niente da controllare |
| La pagina ha risposto 403 / non raggiungibile | non significa chiuso: apri il link e, se è aperto, confermalo o incolla il testo |
| Non è più nell'elenco della bacheca | l'annuncio diventa «non verificabile» |
| Indirizzo di rete interna: bloccato | protezione voluta, non aggirarla |
| Trasporto pubblico non configurato | scrivi il contatto nei criteri, sezione del tragitto |
| Raggiunto il limite di richieste di percorso | riprende il giorno dopo |

Un giro rimasto «in corso» per più di un'ora viene chiuso come fallito al successivo avvio.

## Report mancato

1. Il report nasce **quando apri l'app** dopo una ricerca finita lo stesso giorno. Se non l'hai aperta, quel giorno non
   c'è un report: gli annunci non segnalati entrano nel prossimo. Puoi avviare una ricerca a mano.
2. Se la ricerca pianificata non è partita: nei criteri è attiva, con quel giorno della settimana e il fuso giusto?
3. Sul sito, in GitHub → Actions → **Orologio**:
   - job saltato: manca la variabile `VAGLIO_OROLOGIO_URL`;
   - «Secret assente»: manca `VAGLIO_OROLOGIO_CHIAVE`;
   - HTTP 403: chiave cambiata dopo l'ultima pubblicazione (rilancia **Pubblica**) o porta non aggiornata;
   - HTTP 404: porta mancante nel sito ospite;
   - HTTP 500: guarda il registro errori di PHP (righe `Vaglio:`).
4. GitHub può ritardare i flussi pianificati e, nei repository pubblici senza attività per 60 giorni, li **disattiva**:
   riattivali da Actions.
5. Parte al massimo un giro pianificato per data; uno fallito non si ripete lo stesso giorno (avvialo a mano).

## Accesso (solo autonoma)

Dopo 8 password sbagliate, attendi 15 minuti. Password dimenticata, a server fermo:

```sh
sqlite3 ~/.vaglio/vaglio.sqlite "DELETE FROM vg_chiavi WHERE utente_id=1 AND chiave='password'"
```

Al riavvio ne scegli una nuova; i dati restano.

## Copia di sicurezza

- **Autonoma**: `sqlite3 ~/.vaglio/vaglio.sqlite ".backup 'vaglio-copia.sqlite'"` (va bene anche a server acceso).
  Senza `sqlite3`: ferma il server e copia l'intera cartella dei dati.
- **Sul sito**: i dati sono nelle tabelle `vg_*` del database del sito ospite; vale la sua copia di sicurezza.
- L'esportazione JSON dall'app permette di reimportare **solo criteri, candidature e fonti**: non annunci né report.
- Le copie contengono dati personali: mai nel repository.

## Ripristino

Autonoma: ferma il server, sposta la cartella attuale (non cancellarla), rimetti `vaglio.sqlite` copiato, senza vecchi
file `-wal` e `-shm`, riavvia e controlla criteri, annunci e report. Sul sito: ripristina il database del sito ospite;
ripristinare tutto il database riporta indietro anche gli altri dati del sito.

**Procedura descritta, non ancora provata.**

## Rollback

1. `git revert` del commit difettoso e push su `main`: le verifiche girano e ripubblicano la versione corretta.
2. Per fermare solo le pubblicazioni: togli `VAGLIO_PUBBLICA` (l'app già online resta).
3. Per togliere l'app: nascondila nel sito ospite.
4. Per fermare la ricerca pianificata: spegnila nei criteri o togli `VAGLIO_OROLOGIO_URL`.

Lo schema del database non ha migrazioni: prima di una modifica alle tabelle, aggiungile e fai una copia.

## Porta dell'orologio nel sito ospite

Va nel repository del sito, come `api/vaglio-orologio.php` (percorsi secondo lo schema di tornil.it). Metodo, chiave e
azioni stanno nell'app: la porta del sito carica il nucleo e richiama `vg_porta()`.

```php
<?php
declare(strict_types=1);
require dirname(__DIR__) . '/_privato/nucleo.php';
require TORNIL_PRIVATO . '/apps/vaglio/lib/orologio.php';
vg_porta();
```

Poi la variabile `VAGLIO_OROLOGIO_URL` è `https://<sito>/api/vaglio-orologio.php`. La porta risponde solo dopo la
prima pubblicazione di Vaglio. La logica è stata provata in locale; **non sul sito**.

## Report a browser chiuso

Spento di partenza; ogni persona lo accende in Criteri, scheda Ricerca. Il giro di `orologio.yml` raccoglie gli annunci,
poi `scripts/report.ts` chiede alla porta i dati di chi lo ha acceso, calcola tragitti e report con le stesse regole
del browser e li rimanda. I dati passano dalla macchina di GitHub e non vengono conservati; nei registri vanno solo
conteggi. La porta li dà soltanto finché il report di quel giro manca, al massimo per sei ore.

Limiti: GitHub può ritardare i lanci programmati, e nei repository pubblici li sospende dopo 60 giorni senza attività.
In locale: `VAGLIO_OROLOGIO_URL=http://127.0.0.1:<porta>/orologio` con `node scripts/report.ts`.
