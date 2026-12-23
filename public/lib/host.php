<?php
/**
 * Chi ospita Vaglio. Due casi, stessa app:
 *  - dentro un sito che ha già l'accesso (tornil.it): utente, database e CSRF sono quelli del sito;
 *  - da solo (VAGLIO_AUTONOMO=1, per chi lo usa sul proprio computer): una sola persona, con la sua password.
 * Senza nessuno dei due, l'app non risponde.
 */
declare(strict_types=1);

final class VgErrore extends RuntimeException
{
    public function __construct(string $messaggio, public readonly int $stato = 400) { parent::__construct($messaggio); }
}
function vg_errore(string $messaggio, int $stato = 400): never { throw new VgErrore($messaggio, $stato); }

function vg_su_sito(): bool { return defined('TORNIL_PRIVATO'); }
function vg_autonomo(): bool { return !vg_su_sito() && getenv('VAGLIO_AUTONOMO') === '1'; }

/** La cartella dei dati in modalità autonoma: fuori dal repository e fuori dalla radice del server. */
function vg_cartella_dati(): string
{
    $casa = getenv('HOME');
    // mai nella cartella temporanea: è condivisa con gli altri utenti del computer
    $d = getenv('VAGLIO_DATI') ?: ($casa ? $casa . '/.vaglio' : vg_errore('Indica la cartella dei dati con VAGLIO_DATI.', 500));
    if (!is_dir($d) && !mkdir($d, 0700, true) && !is_dir($d)) vg_errore('Non riesco a creare la cartella dei dati.', 500);
    return $d;
}

function vg_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    if (vg_su_sito()) {
        require_once TORNIL_PRIVATO . '/db.php';
        $pdo = db();
    } else {
        $pdo = new PDO('sqlite:' . vg_cartella_dati() . '/vaglio.sqlite', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
        $pdo->exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
    }
    require_once __DIR__ . '/dati.php';
    vg_schema($pdo);
    return $pdo;
}

function vg_sessione(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('vaglio');
    session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS']), 'path' => '/']);
    session_start();
}

/** L'id della persona entrata, o null. */
function vg_utente(): ?int
{
    if (vg_su_sito()) {
        if (utente_autenticato() === null) return null;
        require_once TORNIL_PRIVATO . '/db.php';
        $u = utente_corrente();
        if ($u === null) return null;
        vg_db();
        vg_intesta((int) $u['id'], (string) $u['creato']);
        return (int) $u['id'];
    }
    vg_sessione();
    return empty($_SESSION['vg_entrato']) ? null : 1;
}

/** Vero se l'account del sito apre solo questa app. */
function vg_confinato(): bool
{
    return vg_su_sito() && function_exists('utente_db_solo_app') && utente_db_solo_app((string) utente_autenticato()) !== null;
}

function vg_csrf(): string
{
    if (vg_su_sito()) return token_csrf();
    vg_sessione();
    return $_SESSION['vg_csrf'] ??= bin2hex(random_bytes(32));
}

/** Ogni scrittura: stessa origine e gettone della sessione. */
function vg_controlla_scrittura(): void
{
    $origine = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    $host = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
    if ($origine !== '') {
        $p = parse_url($origine);
        $o = strtolower(($p['host'] ?? '') . (isset($p['port']) ? ':' . $p['port'] : ''));
        if ($o !== $host) vg_errore('Richiesta da un altro sito: rifiutata.', 403);
    }
    $gettone = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($gettone === '' || !hash_equals(vg_csrf(), $gettone)) vg_errore('Sessione cambiata: ricarica la pagina.', 403);
    // «Guarda il sito come…» del sito ospite è in sola lettura
    if (vg_su_sito() && !empty($_SESSION['guarda_come'])) vg_errore('In anteprima il sito è in sola lettura.', 403);
}

function vg_json(array $dati, int $codice = 200): never
{
    http_response_code($codice);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($dati, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

/** Contro i nomi di dominio puntati sul computer (DNS rebinding) quando Vaglio gira da solo. */
function vg_controlla_host(): void
{
    if (!vg_autonomo()) return;
    $host = strtolower(preg_replace('/:\d+$/', '', (string) ($_SERVER['HTTP_HOST'] ?? '')) ?? '');
    $ammessi = array_filter(array_merge(['localhost', '127.0.0.1', '[::1]'], explode(',', (string) getenv('VAGLIO_HOST_AMMESSI'))));
    if (!in_array($host, $ammessi, true)) vg_errore('Indirizzo non ammesso.', 421);
}
