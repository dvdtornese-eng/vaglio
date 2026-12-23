<?php
/**
 * Vaglio: l'archivio privato sul server. Il server conserva e va a leggere le fonti; il giudizio sugli annunci
 * (regole, punteggi, report) lo fa l'app nel browser, con un solo codice provato (src/domain).
 *   GET  api.php?azione=stato | report&id=N | storico | esporta | luoghi&q=…
 *   POST api.php?azione=…  con l'intestazione X-CSRF-Token (vedi lo switch qui sotto)
 * Sul sito viene eseguito solo dopo l'accesso; ognuno vede e tocca solo le proprie cose.
 */
declare(strict_types=1);

ini_set('display_errors', '0'); // un avviso di PHP nella risposta mostrerebbe percorsi del server e romperebbe il JSON

require_once __DIR__ . '/lib/host.php';
require_once __DIR__ . '/lib/dati.php';
require_once __DIR__ . '/lib/raccolta.php';
require_once __DIR__ . '/lib/trasporto.php';

const VG_STATI = ['saved', 'considering', 'drafting', 'ready', 'applied', 'interview', 'offer', 'rejected', 'withdrawn', 'archived', 'unknown'];

function vg_corpo(int $massimo = 600_000): array
{
    $grezzo = file_get_contents('php://input', false, null, 0, $massimo + 1);
    if (strlen((string) $grezzo) > $massimo) vg_errore('La richiesta è troppo grande.', 413);
    $d = json_decode($grezzo ?: '{}', true);
    if (!is_array($d)) vg_errore('Richiesta non valida.');
    return $d;
}
function vg_campo(array $d, string $k, int $max, bool $serve = true): string
{
    $v = trim((string) (is_scalar($d[$k] ?? '') ? ($d[$k] ?? '') : ''));
    if ($serve && $v === '') vg_errore("Manca il campo «{$k}».");
    return mb_substr($v, 0, $max);
}

/** Accesso in modalità autonoma: una password, tentativi contati. */
function vg_accesso_autonomo(string $azione): void
{
    $hash = vg_chiave(1, 'password');
    vg_sessione();
    if ($azione === 'stato' && empty($_SESSION['vg_entrato'])) vg_json(['ok' => true, 'authenticated' => false, 'setup' => $hash === null, 'csrf' => vg_csrf()]);
    if ($azione !== 'configura' && $azione !== 'entra') return;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') vg_errore('Metodo non consentito.', 405);
    vg_controlla_scrittura();
    $password = (string) (vg_corpo()['password'] ?? '');
    if ($azione === 'configura') {
        if ($hash !== null) vg_errore('La password esiste già.', 409);
        if (strlen($password) < 10) vg_errore('Usa almeno 10 caratteri.');
        // vince la prima: due richieste insieme non si sovrascrivono
        $creata = vg_q("INSERT OR IGNORE INTO vg_chiavi (utente_id, chiave, valore) VALUES (1, 'password', ?)", [password_hash($password, PASSWORD_DEFAULT)])->rowCount();
        if (!$creata) vg_errore('La password esiste già.', 409);
    } else {
        // il tentativo si conta prima di provarlo, in modo atomico: richieste in parallelo non superano il limite
        $db = vg_db();
        $db->exec('BEGIN IMMEDIATE');
        $tentativi = json_decode(vg_chiave(1, 'tentativi') ?? '', true) ?: ['n' => 0, 't' => 0];
        $n = time() - $tentativi['t'] < 900 ? $tentativi['n'] : 0;
        if ($n >= 8) { $db->exec('ROLLBACK'); vg_errore('Troppi tentativi: riprova tra un quarto d\'ora.', 429); }
        vg_chiave_scrivi(1, 'tentativi', vg_enc(['n' => $n + 1, 't' => time()]));
        $db->exec('COMMIT');
        if ($hash === null || !password_verify($password, $hash)) vg_errore('Password non corretta.', 401);
    }
    vg_chiave_scrivi(1, 'tentativi', vg_enc(['n' => 0, 't' => 0]));
    session_regenerate_id(true);
    $_SESSION['vg_entrato'] = true;
    vg_json(['ok' => true]);
}

function vg_esegui(): never
{
    if (!vg_su_sito() && !vg_autonomo()) vg_errore('Vaglio non è configurato su questo server.', 404);
    if (defined('TORNIL_APP_PUBBLICA')) vg_errore('Vaglio è privata: serve l\'accesso.', 403);
    vg_controlla_host();
    vg_db();
    $azione = (string) ($_GET['azione'] ?? 'stato');
    if (vg_autonomo()) vg_accesso_autonomo($azione);
    $u = vg_utente() ?? vg_errore('Accesso richiesto.', 401);

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
        $csrf = vg_csrf();
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        switch ($azione) {
            case 'stato':
                vg_json(['ok' => true, 'authenticated' => true, 'standalone' => vg_autonomo(), 'confined' => vg_confinato(), 'csrf' => $csrf] + vg_stato($u));
            case 'report':
                $r = vg_uno('SELECT json FROM vg_report WHERE id = ? AND utente_id = ?', [(int) ($_GET['id'] ?? 0), $u]) ?? vg_errore('Report non trovato.', 404);
                vg_json(['ok' => true, 'report' => json_decode($r['json'])]);
            case 'storico':
                vg_json(['ok' => true, 'reports' => vg_storico($u)]);
            case 'esporta':
                $tutto = vg_stato($u);
                $tutto['reports'] = array_map(static fn(array $r) => json_decode($r['json']), vg_tutti('SELECT json FROM vg_report WHERE utente_id = ? ORDER BY id', [$u]));
                $tutto['settingsHistory'] = array_map(static fn(array $r) => ['version' => (int) $r['versione'], 'createdAt' => $r['creato'], 'settings' => json_decode($r['json'])],
                    vg_tutti('SELECT * FROM vg_criteri WHERE utente_id = ? ORDER BY versione', [$u]));
                header('Content-Disposition: attachment; filename="vaglio-dati.json"');
                vg_json(['schemaVersion' => 1, 'exportedAt' => vg_ora()] + $tutto);
            default:
                vg_errore('Azione sconosciuta.', 404);
        }
    }

    vg_controlla_scrittura();
    if ($azione === 'esci') {
        if (vg_autonomo()) { $_SESSION = []; session_destroy(); }
        vg_json(['ok' => true]);
    }
    // le chiamate verso l'esterno possono durare: la sessione non deve restare bloccata
    session_write_close();
    set_time_limit(60);
    $d = vg_corpo();
    $id = (int) ($d['id'] ?? 0);

    switch ($azione) {
        case 'criteri':
            if (!is_array($d['settings'] ?? null) || array_is_list($d['settings'])) vg_errore('Criteri non validi.');
            $db = vg_db();
            $db->exec('BEGIN IMMEDIATE');
            [$versione] = vg_criteri($u);
            if ((int) ($d['version'] ?? -1) !== $versione) { $db->exec('ROLLBACK'); vg_errore('I criteri sono cambiati altrove: ricarica la pagina.', 409); }
            vg_q('INSERT INTO vg_criteri (utente_id, versione, json, creato) VALUES (?,?,?,?)', [$u, $versione + 1, vg_enc($d['settings']), vg_ora()]);
            $db->exec('COMMIT');
            vg_json(['ok' => true, 'version' => $versione + 1]);
        case 'aspetto':
            vg_chiave_scrivi($u, 'aspetto', vg_enc($d['prefs'] ?? new stdClass()));
            vg_json(['ok' => true]);

        case 'chiavi-salva':
            $tipo = vg_campo($d, 'service', 20);
            if (!vg_e_aggregatore($tipo)) vg_errore('Servizio sconosciuto.');
            $chiavi = vg_chiavi_valide($tipo, $d);
            // una chiamata di prova, da un solo risultato: si salvano solo chiavi che il servizio accetta
            vg_pagina_ricerca($tipo, $chiavi, ['q' => 'impiegato', 'dove' => 'Italia', 'km' => 0, 'paese' => 'it'], 1, 1);
            vg_chiave_scrivi($u, $tipo, vg_enc($chiavi));
            vg_json(['ok' => true]);
        case 'chiavi-togli':
            $tipo = vg_campo($d, 'service', 20);
            if (!vg_e_aggregatore($tipo)) vg_errore('Servizio sconosciuto.');
            vg_q('DELETE FROM vg_chiavi WHERE utente_id = ? AND chiave = ?', [$u, $tipo]);
            vg_json(['ok' => true]);

        case 'fonte':
            $tipo = vg_campo($d, 'kind', 20);
            $ricerca = vg_e_aggregatore($tipo);
            if (!$ricerca && !in_array($tipo, VG_TIPI_FONTE, true)) vg_errore('Tipo di fonte sconosciuto.');
            $codice = vg_campo($d, 'token', $ricerca ? 600 : 80);
            if ($ricerca) $codice = vg_enc(vg_ricerca($tipo, $codice));
            elseif (!vg_codice_valido($codice)) vg_errore('Codice non valido: è l\'ultima parte dell\'indirizzo della bacheca.');
            if ($ricerca && (int) vg_uno("SELECT COUNT(*) AS n FROM vg_fonti WHERE utente_id = ? AND tipo IN ('adzuna', 'jooble')", [$u])['n'] >= VG_MAX_RICERCHE) vg_errore('Hai già ' . VG_MAX_RICERCHE . ' ricerche: i servizi gratuiti non ne reggono di più.', 409);
            if ((int) vg_uno('SELECT COUNT(*) AS n FROM vg_fonti WHERE utente_id = ?', [$u])['n'] >= 80) vg_errore('Hai già 80 fonti.', 409);
            if (vg_uno('SELECT 1 FROM vg_fonti WHERE utente_id = ? AND tipo = ? AND codice = ?', [$u, $tipo, $codice])) vg_errore('Questa fonte c\'è già.', 409);
            $fonte = ['tipo' => $tipo, 'codice' => $codice, 'nome' => vg_campo($d, 'name', 120)];
            // si aggiunge solo se risponde davvero
            if ($ricerca) {
                $chiavi = vg_chiavi_servizio($u, $tipo) ?? vg_errore('Prima salva le chiavi di ' . VG_AGGREGATORI[$tipo] . '.', 409);
                vg_pagina_ricerca($tipo, $chiavi, vg_ricerca($tipo, $codice), 1, 1);
            } else vg_leggi_fonte($fonte, static fn() => false);
            vg_q('INSERT INTO vg_fonti (utente_id, tipo, codice, nome, recruiter) VALUES (?,?,?,?,?)', [$u, $tipo, $codice, $fonte['nome'], empty($d['recruiter']) ? 0 : 1]);
            vg_json(['ok' => true]);
        case 'fonte-modifica':
            vg_q('UPDATE vg_fonti SET attiva = ?, recruiter = ? WHERE id = ? AND utente_id = ?', [empty($d['enabled']) ? 0 : 1, empty($d['recruiter']) ? 0 : 1, $id, $u]);
            vg_json(['ok' => true]);
        case 'fonte-togli':
            vg_q('UPDATE vg_annunci SET fonte_id = NULL WHERE fonte_id = ? AND utente_id = ?', [$id, $u]);
            vg_q('DELETE FROM vg_fonti WHERE id = ? AND utente_id = ?', [$id, $u]);
            vg_json(['ok' => true]);

        case 'giro-avvia':
            $g = vg_giro_avvia($u, 'manual', 'mano:' . gmdate('Y-m-d\TH:i:s') . '-' . bin2hex(random_bytes(3)));
            vg_json(['ok' => true, 'id' => (string) $g['id'], 'continua' => $g['stato'] === 'running']);
        case 'giro-passo':
            vg_json(['ok' => true, 'continua' => vg_giro_passo($u, $id)]);
        case 'giro-annulla':
            vg_q("UPDATE vg_giri SET stato = 'cancelled', coda = '[]', finito = ? WHERE id = ? AND utente_id = ? AND stato = 'running'", [vg_ora(), $id, $u]);
            vg_json(['ok' => true]);

        case 'importa-link':
            $url = vg_campo($d, 'url', 2000);
            vg_destinazione($url);
            [$a, $stato, $nota] = vg_leggi_pagina($url);
            if ($a === null) vg_errore($nota . '. Puoi incollare il testo dell\'annuncio.', 422);
            if ($stato === 'verified_open' && vg_indirizzo_aggregatore($url)) [$stato, $nota] = ['unverifiable', 'Pagina di un aggregatore: controlla sul sito del datore che sia ancora aperto'];
            vg_json(['ok' => true, 'id' => (string) vg_salva_annuncio($u, $a, $stato, $nota, null)]);
        case 'importa-testo':
            $url = vg_campo($d, 'url', 2000, false);
            if ($url !== '' && !preg_match('#^https?://#i', $url)) vg_errore('Il link deve cominciare con http o https.');
            $a = vg_listing(['provider' => 'manual', 'url' => $url, 'title' => vg_campo($d, 'title', 300), 'employer' => vg_campo($d, 'employer', 200, false) ?: null,
                'location' => vg_campo($d, 'location', 200, false) ?: null, 'description' => vg_campo($d, 'description', 20000)]);
            vg_json(['ok' => true, 'id' => (string) vg_salva_annuncio($u, $a, 'unverifiable', 'Testo incollato a mano: conferma tu che è aperto', null)]);
        case 'riverifica':
            vg_riverifica($u, $id);
            vg_json(['ok' => true]);
        case 'correggi':
            vg_uno('SELECT 1 FROM vg_annunci WHERE id = ? AND utente_id = ?', [$id, $u]) ?? vg_errore('Annuncio non trovato.', 404);
            if (!is_array($d['overrides'] ?? null)) vg_errore('Correzione non valida.');
            vg_q('UPDATE vg_annunci SET correzioni = ? WHERE id = ? AND utente_id = ?', [vg_enc((object) $d['overrides']), $id, $u]);
            // una conferma di apertura è una verifica fatta adesso, da una persona
            if (!empty($d['verifiedNow'])) vg_q('UPDATE vg_annunci SET verifica_data = ? WHERE id = ? AND utente_id = ?', [vg_ora(), $id, $u]);
            vg_json(['ok' => true]);
        case 'percorsi':
            vg_salva_percorsi($u, $id, $d['routes'] ?? null);
            vg_json(['ok' => true]);
        case 'annuncio-togli':
            vg_q('DELETE FROM vg_annunci WHERE id = ? AND utente_id = ?', [$id, $u]);
            vg_stacca_candidature($u, $id);
            vg_json(['ok' => true]);

        case 'candidatura':
            $stato = vg_campo($d, 'status', 20);
            if (!in_array($stato, VG_STATI, true)) vg_errore('Stato sconosciuto.');
            $annuncio = (int) ($d['opportunityId'] ?? 0) ?: null;
            if ($annuncio !== null) vg_uno('SELECT 1 FROM vg_annunci WHERE id = ? AND utente_id = ?', [$annuncio, $u]) ?? vg_errore('Annuncio non trovato.', 404);
            $data = vg_campo($d, 'date', 10, false);
            if ($data !== '' && !preg_match('/^\d{4}-\d\d-\d\d$/', $data)) vg_errore('Data non valida.');
            vg_q('INSERT INTO vg_candidature (utente_id, annuncio_id, datore, titolo, stato, data, nota, creato) VALUES (?,?,?,?,?,?,?,?)',
                [$u, $annuncio, vg_campo($d, 'employer', 200), vg_campo($d, 'title', 300, false), $stato, $data ?: null, vg_campo($d, 'note', 2000, false), vg_ora()]);
            vg_json(['ok' => true]);
        case 'candidatura-togli':
            vg_q('DELETE FROM vg_candidature WHERE id = ? AND utente_id = ?', [$id, $u]);
            vg_json(['ok' => true]);

        case 'luoghi':
            vg_json(['ok' => true, 'places' => vg_luoghi($u, vg_campo($d, 'q', 200))]);
        case 'percorso':
            vg_json(['ok' => true, 'itineraries' => vg_percorso($u, $d)]);
        case 'gestori':
            vg_json(['ok' => true, 'operators' => vg_gestori($u, $d)]);

        case 'report-salva':
            vg_json(['ok' => true, 'version' => vg_salva_report($u, $d['report'] ?? null, (array) ($d['ids'] ?? []))]);

        case 'cancella-tutto':
            if (($d['confirm'] ?? '') !== 'CANCELLA') vg_errore('Scrivi CANCELLA per confermare.');
            vg_cancella_persona($u, true);
            vg_json(['ok' => true]);

        case 'seguito':
            vg_salva_seguito($u, $d['key'] ?? null, $d['data'] ?? null, $d['old'] ?? []);
            vg_json(['ok' => true]);
        default:
            vg_errore('Azione sconosciuta.', 404);
    }
}

try {
    vg_esegui();
} catch (VgErrore $e) {
    vg_json(['ok' => false, 'errore' => $e->getMessage()], $e->stato);
} catch (Throwable $e) {
    error_log('Vaglio: ' . $e);
    vg_json(['ok' => false, 'errore' => 'Errore interno di Vaglio.'], 500);
}
