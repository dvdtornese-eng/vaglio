<?php
/**
 * Uscite verso Internet. Gli indirizzi scelti da una persona passano solo da qui: niente reti interne (SSRF),
 * indirizzo IP fissato dopo il controllo, rimandi seguiti uno alla volta e ricontrollati, peso e tempo limitati.
 */
declare(strict_types=1);

function vg_ip_pubblico(string $ip): bool
{
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) return false;
    $b = inet_pton($ip);
    if (strlen($b) === 4) {
        $n = ip2long($ip);
        foreach ([['100.64.0.0', 10], ['192.0.0.0', 24], ['198.18.0.0', 15], ['224.0.0.0', 4]] as [$rete, $bit]) {
            if (($n >> (32 - $bit)) === (ip2long($rete) >> (32 - $bit))) return false;
        }
        return true;
    }
    // IPv6: solo indirizzi globali (2000::/3), senza tunnel che possono contenere un IPv4 interno
    if ((ord($b[0]) & 0xE0) !== 0x20) return false;
    return !str_starts_with($b, "\x20\x02") && !str_starts_with($b, "\x20\x01\x00\x00");
}

/** [host, porta, ip] di un indirizzo ammesso, oppure errore. */
function vg_destinazione(string $url): array
{
    $p = parse_url($url);
    $schema = strtolower($p['scheme'] ?? '');
    if (!in_array($schema, ['http', 'https'], true) || empty($p['host']) || isset($p['user'])) vg_errore('Indirizzo non valido: serve un link http o https.');
    $porta = $p['port'] ?? ($schema === 'https' ? 443 : 80);
    if (!in_array($porta, [80, 443], true)) vg_errore('Porta non ammessa.');
    $host = trim(strtolower($p['host']), '[]');
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $ip = [$host];
    } else {
        // cURL decodifica «%6c» e traduce i nomi non ASCII: con un nome scritto diversamente l'IP fissato non varrebbe più
        if (!preg_match('/^[a-z0-9_](?:[a-z0-9._-]*[a-z0-9])?$/D', $host)) vg_errore('Nome del sito non valido: usa solo lettere senza accenti, cifre, punti e trattini.');
        $ip = gethostbynamel($host) ?: [];
        foreach (@dns_get_record($host, DNS_AAAA) ?: [] as $r) if (isset($r['ipv6'])) $ip[] = $r['ipv6'];
    }
    if (!$ip) vg_errore('Il nome del sito non esiste.');
    foreach ($ip as $i) if (!vg_ip_pubblico($i)) vg_errore('Indirizzo di rete interna: bloccato.');
    return [$host, $porta, $ip[0]];
}

/**
 * GET (o POST, se c'è $invio) con limiti. Restituisce ['stato' => int, 'corpo' => string, 'url' => string]. Stato 0: non raggiungibile.
 * Le prove sostituiscono questa funzione con VAGLIO_PROVA_RETE (una cartella con risposte finte).
 */
function vg_scarica(#[\SensitiveParameter] string $url, array $intestazioni = [], int $massimo = 4_000_000, int $secondi = 15, #[\SensitiveParameter] ?string $invio = null): array
{
    $finta = getenv('VAGLIO_PROVA_RETE');
    if ($finta && vg_autonomo()) {
        $mappa = json_decode((string) file_get_contents("$finta/mappa.json"), true) ?: [];
        file_put_contents("$finta/richieste.log", vg_enc([$url, $invio]) . "\n", FILE_APPEND);
        foreach ($mappa as $inizio => $file) {
            if (str_starts_with($url, $inizio) && str_starts_with($file, 'stato:')) return ['stato' => (int) substr($file, 6), 'corpo' => '', 'url' => $url];
            if (str_starts_with($url, $inizio)) {
                $corpo = (string) file_get_contents("$finta/$file");
                return strlen($corpo) > $massimo ? ['stato' => 413, 'corpo' => '', 'url' => $url] : ['stato' => 200, 'corpo' => $corpo, 'url' => $url];
            }
        }
        return ['stato' => 404, 'corpo' => '', 'url' => $url];
    }
    for ($salto = 0; $salto <= 4; $salto++) {
        [$host, $porta, $ip] = vg_destinazione($url);
        $corpo = '';
        $dove = null;
        $c = curl_init($url);
        curl_setopt_array($c, [
            CURLOPT_RESOLVE => ["$host:$porta:" . (str_contains($ip, ':') ? "[$ip]" : $ip)],
            CURLOPT_PROXY => '',
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_TIMEOUT => $secondi,
            CURLOPT_ENCODING => '',
            CURLOPT_USERAGENT => 'Vaglio/0.1',
            CURLOPT_HTTPHEADER => $intestazioni,
            CURLOPT_HEADERFUNCTION => static function ($c, string $riga) use (&$dove): int {
                if (stripos($riga, 'Location:') === 0) $dove = trim(substr($riga, 9));
                return strlen($riga);
            },
            CURLOPT_WRITEFUNCTION => static function ($c, string $pezzo) use (&$corpo, $massimo): int {
                $corpo .= $pezzo;
                return strlen($corpo) > $massimo ? 0 : strlen($pezzo);
            },
        ]);
        // i dati inviati contengono la richiesta di una persona: non si ripetono verso un altro indirizzo
        if ($invio !== null) curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $invio]);
        // dietro un proxy (ambienti di sviluppo) il nome lo risolve il proxy: si dichiara con VAGLIO_PROXY
        if ($proxy = getenv('VAGLIO_PROXY')) curl_setopt($c, CURLOPT_PROXY, $proxy);
        $bene = curl_exec($c);
        $stato = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        curl_close($c);
        if ($bene === false) return ['stato' => strlen($corpo) > $massimo ? 413 : 0, 'corpo' => '', 'url' => $url];
        if ($stato >= 300 && $stato < 400 && $dove !== null && $invio === null) {
            if (!preg_match('#^https?://#i', $dove)) {
                $p = parse_url($url);
                $base = $p['scheme'] . '://' . $p['host'];
                $dove = str_starts_with($dove, '//') ? $p['scheme'] . ':' . $dove : (str_starts_with($dove, '/') ? $base . $dove : $base . rtrim(dirname($p['path'] ?? '/'), '/') . '/' . $dove);
            }
            $url = $dove;
            continue;
        }
        return ['stato' => $stato, 'corpo' => $corpo, 'url' => $url];
    }
    return ['stato' => 0, 'corpo' => '', 'url' => $url];
}
