<?php
/**
 * La ricerca pianificata. La chiama una porta pubblica del sito (server/api/vaglio-orologio.php su tornil, oppure
 * `php public/lib/orologio.php` con cron in modalità autonoma). Fa un passo alla volta e non restituisce dati personali.
 */
declare(strict_types=1);

require_once __DIR__ . '/host.php';
require_once __DIR__ . '/dati.php';
require_once __DIR__ . '/raccolta.php';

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

if (PHP_SAPI === 'cli' && realpath($_SERVER['argv'][0] ?? '') === __FILE__) {
    putenv('VAGLIO_AUTONOMO=1');
    for ($i = 0; $i < 200 && vg_orologio_passo()['continua']; $i++);
}
