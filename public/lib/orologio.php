<?php
/**
 * La ricerca pianificata. La chiama una porta pubblica del sito (server/api/vaglio-orologio.php su tornil, oppure
 * `php public/lib/orologio.php` con cron in modalità autonoma). Fa un passo alla volta e non restituisce dati personali.
 */
declare(strict_types=1);

require_once __DIR__ . '/host.php';
require_once __DIR__ . '/dati.php';
require_once __DIR__ . '/raccolta.php';
require_once __DIR__ . '/trasporto.php';

/** La chiave è giusta? In lib/chiave.php (scritto alla pubblicazione, mai su git) c'è solo la sua impronta. */
function vg_chiave_orologio_valida(string $chiave): bool
{
    $file = __DIR__ . '/chiave.php';
    $impronta = is_file($file) ? (string) require $file : (string) getenv('VAGLIO_OROLOGIO_IMPRONTA');
    return strlen($chiave) >= 30 && $impronta !== '' && hash_equals($impronta, hash('sha256', $chiave));
}

/** La data del giro dovuto adesso per questi criteri, o null. */
function vg_dovuto(object $criteri, ?DateTimeImmutable $adesso = null): ?string
{
    $p = $criteri->schedule ?? null;
    if (!$p || empty($p->enabled)) return null;
    try { $zona = new DateTimeZone((string) ($p->timezone ?? 'Europe/Rome')); } catch (Exception) { return null; }
    $ora = ($adesso ?? new DateTimeImmutable())->setTimezone($zona);
    $giorni = (array) ($p->weekdays ?? ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']);
    if (!in_array(strtoupper(substr($ora->format('D'), 0, 2)), $giorni, true)) return null;
    [$h, $m] = array_map('intval', explode(':', (string) ($p->time ?? '08:00')));
    $anticipo = (int) ($p->leadMinutes ?? 30);
    $partenza = $ora->setTime($h, $m)->getTimestamp() - $anticipo * 60;
    return $ora->getTimestamp() >= $partenza ? $ora->format('Y-m-d') : null;
}

function vg_orologio_passo(): array
{
    vg_db();
    foreach (vg_tutti('SELECT DISTINCT utente_id FROM vg_criteri') as $r) {
        $u = (int) $r['utente_id'];
        // i criteri di una persona (o una fonte malformata) non devono fermare la ricerca delle altre
        try {
            if (!vg_persona_attiva($u)) continue;
            $data = vg_dovuto((object) vg_criteri($u)[1]);
            $giro = vg_uno("SELECT * FROM vg_giri WHERE utente_id = ? AND stato = 'running'", [$u]);
            if (!$giro && $data !== null && !vg_uno('SELECT 1 FROM vg_giri WHERE utente_id = ? AND chiave = ?', [$u, "piano:$data"])) $giro = vg_giro_avvia($u, 'schedule', "piano:$data");
            if ($giro && $giro['stato'] === 'running') {
                vg_giro_passo($u, (int) $giro['id']);
                return ['ok' => true, 'continua' => true];
            }
        } catch (Throwable $e) {
            error_log('Vaglio (orologio): ' . $e);
        }
    }
    return ['ok' => true, 'continua' => false];
}

/**
 * Il report scritto a browser chiuso. Il calcolo usa le regole in TypeScript, quindi lo fa chi chiama la porta
 * (scripts/report.ts). Vale solo per chi l'ha acceso nei criteri, e solo finché il report del giro pianificato manca.
 */
function vg_report_dovuto(int $u): bool
{
    if (!vg_persona_attiva($u)) return false;
    $p = vg_criteri($u)[1]->schedule ?? null;
    if (empty($p->enabled) || ($p->serverReport ?? false) !== true) return false;
    $g = vg_uno("SELECT * FROM vg_giri WHERE utente_id = ? AND origine = 'schedule' ORDER BY id DESC LIMIT 1", [$u]);
    // oltre sei ore il giro è vecchio: ci pensa la prima apertura dell'app, e i dati non escono più da qui
    if (!$g || !in_array($g['stato'], ['completed', 'partial', 'failed'], true) || $g['finito'] < gmdate('Y-m-d\TH:i:s\Z', time() - 6 * 3600)) return false;
    return vg_uno('SELECT 1 FROM vg_report WHERE utente_id = ? AND creato >= ?', [$u, $g['finito']]) === null;
}

/** Le richieste del calcolo pianificato. Ognuna riguarda solo una persona con un report ancora da scrivere. */
function vg_porta_report(string $azione, array $d): array
{
    if ($azione === 'lavoro') {
        $persone = [];
        foreach (vg_tutti('SELECT DISTINCT utente_id FROM vg_criteri') as $r) {
            $u = (int) $r['utente_id'];
            if (!vg_report_dovuto($u)) continue;
            // l'ultimo report: se è di oggi, chi calcola ne riporta le proposte nella nuova versione
            $ultimo = vg_uno('SELECT json FROM vg_report WHERE utente_id = ? ORDER BY id DESC LIMIT 1', [$u]);
            $persone[] = ['u' => $u, 'stato' => vg_stato($u), 'ultimo' => $ultimo === null ? null : json_decode($ultimo['json'])];
        }
        return ['ok' => true, 'persone' => $persone];
    }
    $u = (int) ($d['u'] ?? 0);
    vg_db();
    if (!vg_report_dovuto($u)) vg_errore('Niente da scrivere per questa persona.', 409);
    switch ($azione) {
        case 'luoghi':
            return ['ok' => true, 'places' => vg_luoghi($u, mb_substr((string) ($d['q'] ?? ''), 0, 200))];
        case 'percorso':
            return ['ok' => true, 'itineraries' => vg_percorso($u, $d)];
        case 'gestori':
            return ['ok' => true, 'operators' => vg_gestori($u, $d)];
        case 'percorsi':
            vg_salva_percorsi($u, (int) ($d['id'] ?? 0), $d['routes'] ?? null);
            return ['ok' => true];
        case 'report-salva':
            return ['ok' => true, 'version' => vg_salva_report($u, $d['report'] ?? null, (array) ($d['ids'] ?? []))];
        default:
            vg_errore('Azione sconosciuta.', 404);
    }
}

/** La porta dell'orologio: metodo, chiave e risposta. Il sito ospite la richiama e basta. */
function vg_porta(): never
{
    ini_set('display_errors', '0');
    try {
        vg_controlla_host();
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !vg_chiave_orologio_valida((string) ($_SERVER['HTTP_X_VAGLIO_CHIAVE'] ?? ''))) vg_json(['ok' => false], 403);
        $grezzo = (string) file_get_contents('php://input', false, null, 0, 600_001);
        $d = strlen($grezzo) <= 600_000 ? json_decode($grezzo ?: '{}', true) : null;
        if (!is_array($d)) vg_errore('Richiesta non valida.');
        set_time_limit(60);
        $azione = (string) ($d['azione'] ?? 'passo');
        if ($azione !== 'passo') vg_json(vg_porta_report($azione, $d));
        $esito = vg_orologio_passo();
        // solo un sì o no: chi bussa prepara il calcolo soltanto se c'è un report da scrivere
        if (!$esito['continua']) $esito['report'] = array_filter(array_column(vg_tutti('SELECT DISTINCT utente_id FROM vg_criteri'), 'utente_id'), static fn($u) => vg_report_dovuto((int) $u)) !== [];
        vg_json($esito);
    } catch (VgErrore $e) {
        vg_json(['ok' => false, 'errore' => $e->getMessage()], $e->stato);
    } catch (Throwable $e) {
        error_log('Vaglio (porta): ' . $e);
        vg_json(['ok' => false], 500);
    }
}

if (PHP_SAPI === 'cli' && realpath($_SERVER['argv'][0] ?? '') === __FILE__) {
    putenv('VAGLIO_AUTONOMO=1');
    for ($i = 0; $i < 200 && vg_orologio_passo()['continua']; $i++);
}
