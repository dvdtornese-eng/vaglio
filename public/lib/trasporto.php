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

// Sotto le 720 richieste al giorno oltre le quali Transitous chiede di accordarsi prima.
const VG_PERCORSI_AL_GIORNO = 400;
// Per il pianificatore "RAIL" comprende anche la metropolitana: i treni si elencano uno per uno.
const VG_MODI = [
    'rail' => 'REGIONAL_RAIL,SUBURBAN', 'longdistance' => 'LONG_DISTANCE,HIGHSPEED_RAIL,NIGHT_RAIL', 'subway' => 'SUBWAY',
    'tram' => 'TRAM,FUNICULAR,AERIAL_LIFT', 'bus' => 'BUS', 'ferry' => 'FERRY', 'coach' => 'COACH',
];

function vg_modo(string $m): string
{
    if ($m === 'WALK') return 'walk';
    if (in_array($m, ['LONG_DISTANCE', 'HIGHSPEED_RAIL', 'NIGHT_RAIL'], true)) return 'longdistance';
    if (str_contains($m, 'RAIL') || $m === 'SUBURBAN') return 'rail';
    return ['SUBWAY' => 'subway', 'METRO' => 'subway', 'TRAM' => 'tram', 'FUNICULAR' => 'tram', 'AERIAL_LIFT' => 'tram',
        'BUS' => 'bus', 'COACH' => 'coach', 'FERRY' => 'ferry'][$m] ?? strtolower($m);
}

/** Una chiamata al servizio, con cache di 3 giorni e tetto giornaliero per persona. */
function vg_transitous(int $u, string $percorso, array $query): array
{
    $contatto = trim((string) (vg_criteri($u)[1]->integrations->transitContact ?? ''));
    if ($contatto === '' || !preg_match('/^[\x20-\x7e]{5,200}$/', $contatto)) {
        vg_errore('Trasporto pubblico non configurato: in Criteri → Tragitto inserisci un contatto (un indirizzo web o email).', 409);
    }
    $url = "https://api.transitous.org/api/$percorso?" . http_build_query($query);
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
    if ($percorso === 'v6/plan') $d = vg_itinerari($d);
    if ($percorso === 'v6/stoptimes') $d = vg_nomi_gestori($d);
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

/** Chi passa e con che mezzo, senza ripetizioni: gli orari di metro e tram di uno stesso gestore possono finire in date diverse. */
function vg_nomi_gestori(array $d): array
{
    $mezzi = ['rail' => 'treno', 'longdistance' => 'lunga percorrenza', 'subway' => 'metro', 'ferry' => 'traghetto', 'coach' => 'pullman'];
    $nomi = [];
    foreach ($d['stopTimes'] ?? [] as $p) {
        $nome = $p['agencyName'] ?? null;
        if (!is_string($nome) || $nome === '') continue;
        $mezzo = vg_modo((string) ($p['mode'] ?? ''));
        $nomi[$nome . ' (' . ($mezzi[$mezzo] ?? $mezzo) . ')'] = true;
    }
    return array_keys($nomi);
}

/** Indirizzo, fermata, luogo preciso; "zona" è una città o un quartiere, che non prova nessun tragitto. */
function vg_precisione(array $l): string
{
    $tipo = $l['type'] ?? '';
    if ($tipo === 'PLACE' && preg_match('/^(place|neighbourhood|suburb|quarter|village|town|city|hamlet|locality|municipality|county|state|country)(_|$)/', (string) ($l['category'] ?? ''))) return 'zona';
    return ['ADDRESS' => 'indirizzo', 'STOP' => 'fermata', 'PLACE' => 'luogo'][$tipo] ?? 'approssimata';
}

function vg_luoghi(int $u, string $testo): array
{
    $testo = trim(mb_substr($testo, 0, 200));
    if (mb_strlen($testo) < 3) vg_errore('Scrivi almeno tre caratteri.');
    $out = [];
    foreach (array_slice(vg_transitous($u, 'v1/geocode', ['text' => $testo, 'language' => 'it']), 0, 8) as $l) {
        $zona = null;
        foreach ($l['areas'] ?? [] as $a) if (!empty($a['default'])) $zona = $a['name'];
        $via = (string) ($l['name'] ?? '');
        $civico = (string) ($l['houseNumber'] ?? '');
        if ($civico !== '' && !str_ends_with($via, " $civico")) $via .= " $civico";
        $out[] = ['label' => implode(', ', array_filter([$via, $zona, $l['country'] ?? null])),
            'name' => (string) ($l['name'] ?? ''), 'lat' => (float) $l['lat'], 'lon' => (float) $l['lon'], 'precision' => vg_precisione($l)];
    }
    return $out;
}

function vg_punto(mixed $lat, mixed $lon): string
{
    if (!is_numeric($lat) || !is_numeric($lon) || abs((float) $lat) > 90 || abs((float) $lon) > 180) vg_errore('Coordinate non valide.');
    return round((float) $lat, 5) . ',' . round((float) $lon, 5);
}

function vg_istante(mixed $t): string
{
    $quando = strtotime(is_string($t) ? $t : '');
    if ($quando === false) vg_errore('Orario non valido.');
    return gmdate('Y-m-d\TH:i:s\Z', $quando);
}

/** Chi passa vicino a un punto a quell'ora, entro 800 metri. */
function vg_gestori(int $u, array $d): array
{
    return vg_transitous($u, 'v6/stoptimes', [
        'center' => vg_punto($d['lat'] ?? null, $d['lon'] ?? null),
        'radius' => 800,
        'exactRadius' => 'false',
        'time' => vg_istante($d['time'] ?? null),
        'n' => 200,
        'realtimeMode' => 'OFF',
    ]);
}

/** La richiesta di percorso, con le scelte che cambiano gli itinerari proposti. Orari programmati, senza ritardi del momento. */
function vg_domanda_percorso(array $d): array
{
    $modi = array_values(array_intersect_key(VG_MODI, array_flip(array_filter((array) ($d['modes'] ?? []), 'is_string')))) ?: array_values(VG_MODI);
    // Di suo il pianificatore ferma il cammino fino alla fermata a 15 minuti. Se il limite è più basso si chiede
    // comunque così, per mostrare di quanto si sfora.
    $cammino = 60 * max(15, min(60, (int) ($d['maxWalkLegMinutes'] ?? 15)));
    $q = [
        'fromPlace' => vg_punto($d['fromLat'] ?? null, $d['fromLon'] ?? null),
        'toPlace' => vg_punto($d['toLat'] ?? null, $d['toLon'] ?? null),
        'time' => vg_istante($d['time'] ?? null),
        'arriveBy' => !empty($d['arriveBy']) ? 'true' : 'false',
        'numItineraries' => 5,
        'transitModes' => implode(',', $modi),
        'maxTransfers' => 6,
        'maxPreTransitTime' => $cammino,
        'maxPostTransitTime' => $cammino,
        'realtimeMode' => 'OFF',
    ];
    $passo = $d['walkSpeed'] ?? null;
    if (is_numeric($passo)) $q['pedestrianSpeed'] = max(0.5, min(2.0, (float) $passo));
    $margine = (int) ($d['minTransferMinutes'] ?? 0);
    if ($margine > 0) $q['minTransferTime'] = min(30, $margine);
    return $q;
}

function vg_percorso(int $u, array $d): array
{
    return vg_transitous($u, 'v6/plan', vg_domanda_percorso($d));
}
