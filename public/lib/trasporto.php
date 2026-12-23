<?php
/**
 * Trasporto pubblico tramite Transitous (https://transitous.org/api/): servizio gratuito per progetti non commerciali
 * e aperti, che chiede un contatto nello User-Agent (quello scritto nei Criteri).
 * Per cercare un luogo (geocode) si manda il testo: un indirizzo scritto dall'utente, anche quello di partenza,
 * oppure nome del datore e città. Per i percorsi solo coordinate, orari e mezzi.
 * Mai il nome della persona né il suo profilo.
 */
declare(strict_types=1);

require_once __DIR__ . '/rete.php';

const VG_PERCORSI_AL_GIORNO = 150;
const VG_MODI = ['rail' => 'RAIL', 'subway' => 'SUBWAY', 'tram' => 'TRAM', 'bus' => 'BUS', 'ferry' => 'FERRY', 'coach' => 'COACH'];

function vg_modo(string $m): string
{
    if ($m === 'WALK') return 'walk';
    if (str_contains($m, 'RAIL') || in_array($m, ['SUBURBAN', 'LONG_DISTANCE'], true)) return 'rail';
    return ['SUBWAY' => 'subway', 'METRO' => 'subway', 'TRAM' => 'tram', 'BUS' => 'bus', 'COACH' => 'coach', 'FERRY' => 'ferry'][$m] ?? strtolower($m);
}

/** Una chiamata al servizio, con cache di 3 giorni e tetto giornaliero per persona. */
function vg_transitous(int $u, string $percorso, array $query): array
{
    $contatto = trim((string) (vg_criteri($u)[1]->integrations->transitContact ?? ''));
    if ($contatto === '' || !preg_match('/^[\x20-\x7e]{5,200}$/', $contatto)) {
        vg_errore('Trasporto pubblico non configurato: in Criteri → Tragitto inserisci un contatto (un indirizzo web o email).', 409);
    }
    $url = "https://api.transitous.org/api/v1/$percorso?" . http_build_query($query);
    $chiave = 'cache:' . hash('sha256', $url);
    $vecchia = json_decode(vg_chiave($u, $chiave) ?? '', true);
    if ($vecchia && time() - $vecchia['t'] < 3 * 86400) return $vecchia['v'];
    $conta = json_decode(vg_chiave($u, 'percorsi-oggi') ?? '', true) ?: [];
    $oggi = gmdate('Y-m-d');
    $n = ($conta['g'] ?? '') === $oggi ? (int) $conta['n'] : 0;
    if ($n >= VG_PERCORSI_AL_GIORNO) vg_errore('Raggiunto il limite di richieste di percorso per oggi.', 429);
    vg_chiave_scrivi($u, 'percorsi-oggi', vg_enc(['g' => $oggi, 'n' => $n + 1]));
    $r = vg_scarica($url, ['Accept: application/json', 'User-Agent: Vaglio/0.1 (' . $contatto . ')'], 4_000_000, 25);
    if ($r['stato'] !== 200) vg_errore('Il servizio dei trasporti non risponde (' . ($r['stato'] ?: 'nessuna connessione') . ').', 502);
    $d = json_decode($r['corpo'], true);
    if (!is_array($d)) vg_errore('Risposta del servizio dei trasporti non leggibile.', 502);
    if ($percorso === 'plan') $d = vg_itinerari($d);
    vg_q("DELETE FROM vg_chiavi WHERE utente_id = ? AND chiave LIKE 'cache:%' AND (SELECT COUNT(*) FROM vg_chiavi WHERE utente_id = ? AND chiave LIKE 'cache:%') > 300", [$u, $u]);
    vg_chiave_scrivi($u, $chiave, vg_enc(['t' => time(), 'v' => $d]));
    return $d;
}

/** La risposta ridotta al necessario, nella forma di src/domain/types.ts (Itinerary). */
function vg_itinerari(array $d): array
{
    $out = [];
    foreach (array_merge($d['itineraries'] ?? [], $d['direct'] ?? []) as $it) {
        $legs = [];
        $fine = null;
        foreach ($it['legs'] ?? [] as $l) {
            $legs[] = [
                'mode' => vg_modo((string) $l['mode']),
                'minutes' => (int) round(($l['duration'] ?? 0) / 60),
                'waitBefore' => $fine === null ? 0 : max(0, (int) round((strtotime($l['startTime']) - $fine) / 60)),
                'line' => $l['routeShortName'] ?? null,
                'operator' => $l['agencyName'] ?? null,
                'from' => (string) ($l['from']['name'] ?? ''),
                'to' => (string) ($l['to']['name'] ?? ''),
            ];
            $fine = strtotime($l['endTime']);
        }
        $out[] = ['start' => $it['startTime'], 'end' => $it['endTime'], 'transfers' => (int) ($it['transfers'] ?? 0), 'legs' => $legs];
    }
    return $out;
}

function vg_luoghi(int $u, string $testo): array
{
    $testo = trim(mb_substr($testo, 0, 200));
    if (mb_strlen($testo) < 3) vg_errore('Scrivi almeno tre caratteri.');
    $out = [];
    foreach (array_slice(vg_transitous($u, 'geocode', ['text' => $testo, 'language' => 'it']), 0, 6) as $l) {
        $zona = null;
        foreach ($l['areas'] ?? [] as $a) if (!empty($a['default'])) $zona = $a['name'];
        $out[] = ['label' => implode(', ', array_filter([trim(($l['name'] ?? '') . ' ' . ($l['houseNumber'] ?? '')), $zona, $l['country'] ?? null])),
            'lat' => (float) $l['lat'], 'lon' => (float) $l['lon'], 'precision' => ['ADDRESS' => 'indirizzo', 'STOP' => 'fermata', 'PLACE' => 'luogo'][$l['type'] ?? ''] ?? 'approssimata'];
    }
    return $out;
}

function vg_percorso(int $u, array $d): array
{
    $punto = static function (mixed $lat, mixed $lon): string {
        if (!is_numeric($lat) || !is_numeric($lon) || abs((float) $lat) > 90 || abs((float) $lon) > 180) vg_errore('Coordinate non valide.');
        return round((float) $lat, 5) . ',' . round((float) $lon, 5);
    };
    $quando = strtotime((string) ($d['time'] ?? ''));
    if ($quando === false) vg_errore('Orario non valido.');
    $modi = array_values(array_intersect_key(VG_MODI, array_flip(array_filter((array) ($d['modes'] ?? []), 'is_string')))) ?: array_values(VG_MODI);
    return vg_transitous($u, 'plan', [
        'fromPlace' => $punto($d['fromLat'] ?? null, $d['fromLon'] ?? null),
        'toPlace' => $punto($d['toLat'] ?? null, $d['toLon'] ?? null),
        'time' => gmdate('Y-m-d\TH:i:s\Z', $quando),
        'arriveBy' => !empty($d['arriveBy']) ? 'true' : 'false',
        'numItineraries' => 5,
        'transitModes' => implode(',', $modi),
        'maxTransfers' => 6,
    ]);
}
