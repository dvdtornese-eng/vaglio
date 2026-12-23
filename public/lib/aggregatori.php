<?php
/**
 * Le ricerche oltre le bacheche, con due servizi che vogliono una chiave gratuita della persona: Adzuna e Jooble.
 * Ciò che restituiscono è una pista, non una prova: il testo è un estratto e l'annuncio può essere già chiuso.
 * Le chiavi stanno nell'archivio della persona e non tornano mai al browser.
 */
declare(strict_types=1);

require_once __DIR__ . '/dati.php';
require_once __DIR__ . '/fonti.php';

const VG_AGGREGATORI = ['adzuna' => 'Adzuna', 'jooble' => 'Jooble'];
const VG_MAX_RICERCHE = 10;      // ricerche salvate per persona: le quote gratuite sono piccole
const VG_PAGINE_RICERCA = 2;     // fino a 100 risultati per ricerca
const VG_PER_PAGINA = 50;
const VG_RAGGI = [4, 8, 16, 26, 40, 80]; // chilometri che capiscono entrambi i servizi
const VG_ADZUNA_PAESI = ['it' => 'EUR', 'at' => 'EUR', 'au' => 'AUD', 'be' => 'EUR', 'br' => 'BRL', 'ca' => 'CAD', 'ch' => 'CHF', 'de' => 'EUR',
    'es' => 'EUR', 'fr' => 'EUR', 'gb' => 'GBP', 'in' => 'INR', 'mx' => 'MXN', 'nl' => 'EUR', 'nz' => 'NZD', 'pl' => 'PLN', 'sg' => 'SGD', 'us' => 'USD', 'za' => 'ZAR'];

function vg_e_aggregatore(string $tipo): bool { return isset(VG_AGGREGATORI[$tipo]); }

/** Una pagina che sta sul sito di un aggregatore non prova che il datore stia ancora cercando. */
function vg_indirizzo_aggregatore(string $url): bool
{
    return (bool) preg_match('/(^|\.)(adzuna|jooble)\.[a-z]{2,3}(\.[a-z]{2})?$/', strtolower((string) parse_url($url, PHP_URL_HOST)));
}

/** La ricerca salvata, controllata e riscritta sempre nello stesso ordine (così i doppioni si riconoscono). */
function vg_ricerca(string $tipo, string $json): array
{
    $d = json_decode($json, true);
    if (!is_array($d)) vg_errore('Ricerca non valida.');
    $testo = static fn(string $k): string => mb_substr(trim((string) preg_replace('/\s+/u', ' ', is_string($d[$k] ?? null) ? $d[$k] : '')), 0, 120);
    $r = ['q' => $testo('q'), 'dove' => $testo('dove'), 'km' => (int) ($d['km'] ?? 0), 'paese' => $testo('paese') ?: 'it'];
    if ($r['q'] === '') vg_errore('Scrivi le parole da cercare.');
    if ($r['km'] !== 0 && !in_array($r['km'], VG_RAGGI, true)) vg_errore('Raggio non ammesso.');
    if ($r['dove'] === '') $r['km'] = 0;
    if ($tipo === 'jooble') {
        $r['paese'] = 'it'; // la chiave di Jooble vale per un Paese: per ora l'Italia
        if ($r['dove'] === '') vg_errore('Jooble chiede anche il luogo della ricerca.');
    } elseif (!isset(VG_ADZUNA_PAESI[$r['paese']])) vg_errore('Adzuna non copre questo Paese.');
    return $r;
}

function vg_chiavi_servizio(int $u, string $tipo): ?array
{
    $k = json_decode(vg_chiave($u, $tipo) ?? '', true);
    return is_array($k) ? $k : null;
}

/** Controlla la forma delle chiavi: finiscono dentro un indirizzo, quindi solo lettere, cifre e trattini. */
function vg_chiavi_valide(string $tipo, array $d): array
{
    $campi = $tipo === 'adzuna' ? ['appId', 'appKey'] : ['key'];
    $k = [];
    foreach ($campi as $c) {
        $v = trim(is_string($d[$c] ?? null) ? $d[$c] : '');
        if (!preg_match('/^[A-Za-z0-9-]{6,80}$/D', $v)) vg_errore('Chiave non valida: copiala per intero, senza spazi.');
        $k[$c] = $v;
    }
    return $k;
}

function vg_risposta_servizio(string $tipo, array $r): array
{
    $nome = VG_AGGREGATORI[$tipo];
    // i messaggi non riportano mai l'indirizzo chiamato, che contiene la chiave
    if (in_array($r['stato'], [401, 403], true)) vg_errore("$nome rifiuta la richiesta: controlla la chiave, o il limite di richieste è finito.", 502);
    if ($r['stato'] === 429) vg_errore("Hai raggiunto il limite di richieste di $nome: riprova più tardi.", 429);
    if ($r['stato'] !== 200) vg_errore("$nome non risponde (" . ($r['stato'] ?: 'nessuna connessione') . ').', 502);
    $d = json_decode($r['corpo'], true);
    if (!is_array($d)) vg_errore("Risposta di $nome non leggibile.", 502);
    return $d;
}

/** Una pagina di risultati grezzi: [elenco, totale dichiarato]. */
function vg_pagina_ricerca(string $tipo, array $chiavi, array $r, int $pagina, int $quanti): array
{
    if ($tipo === 'adzuna') {
        $q = ['app_id' => $chiavi['appId'], 'app_key' => $chiavi['appKey'], 'results_per_page' => $quanti, 'what' => $r['q'], 'sort_by' => 'date', 'content-type' => 'application/json'];
        if ($r['dove'] !== '') $q['where'] = $r['dove'];
        if ($r['km']) $q['distance'] = $r['km'];
        $d = vg_risposta_servizio($tipo, vg_scarica("https://api.adzuna.com/v1/api/jobs/{$r['paese']}/search/$pagina?" . http_build_query($q), ['Accept: application/json'], 4_000_000, 20));
        return [is_array($d['results'] ?? null) ? $d['results'] : [], (int) ($d['count'] ?? 0)];
    }
    $corpo = ['keywords' => $r['q'], 'location' => $r['dove'], 'page' => (string) $pagina, 'ResultOnPage' => (string) $quanti];
    if ($r['km']) $corpo['radius'] = (string) $r['km'];
    $d = vg_risposta_servizio($tipo, vg_scarica('https://it.jooble.org/api/' . $chiavi['key'], ['Content-Type: application/json', 'Accept: application/json'], 4_000_000, 20, vg_enc($corpo)));
    return [is_array($d['jobs'] ?? null) ? $d['jobs'] : [], (int) ($d['totalCount'] ?? 0)];
}

/** Un risultato nella forma comune, o null se non è usabile. */
function vg_annuncio_aggregato(string $tipo, mixed $j, string $paese): ?array
{
    if (!is_array($j)) return null;
    $testo = static fn(mixed $v): string => is_string($v) ? vg_testo($v) : '';
    $id = is_string($j['id'] ?? null) || is_int($j['id'] ?? null) || is_float($j['id'] ?? null) ? (string) $j['id'] : '';
    $adzuna = $tipo === 'adzuna';
    $url = $adzuna ? ($j['redirect_url'] ?? null) : ($j['link'] ?? null);
    $titolo = $testo($j['title'] ?? null);
    if ($id === '' || $titolo === '' || !is_string($url) || !preg_match('#^https?://#i', $url)) return null;
    $a = ['provider' => $tipo, 'sourceJobId' => $id, 'url' => $url, 'title' => $titolo, 'publisher' => VG_AGGREGATORI[$tipo]];
    if ($adzuna) {
        $min = $j['salary_min'] ?? null;
        $max = $j['salary_max'] ?? null;
        // la retribuzione «stimata» da Adzuna non è quella dell'annuncio: si ignora
        $dichiarata = is_numeric($min) && $min > 0 && empty($j['salary_is_predicted']);
        $a += [
            'employer' => $testo($j['company']['display_name'] ?? null) ?: null,
            'location' => $testo($j['location']['display_name'] ?? null) ?: null,
            'description' => $testo($j['description'] ?? null),
            'publishedAt' => $j['created'] ?? null,
            'salary' => $dichiarata ? ['min' => (int) $min, 'max' => is_numeric($max) && $max >= $min ? (int) $max : null, 'currency' => VG_ADZUNA_PAESI[$paese], 'period' => 'year'] : null,
            'employmentType' => trim(($j['contract_type'] ?? null) === 'permanent' ? 'permanent' : (($j['contract_type'] ?? null) === 'contract' ? 'fixed-term' : '')) ?: null,
        ];
    } else {
        $paga = $testo($j['salary'] ?? null);
        $a += [
            'employer' => $testo($j['company'] ?? null) ?: null,
            'location' => $testo($j['location'] ?? null) ?: null,
            'description' => trim($testo($j['snippet'] ?? null) . ($paga !== '' ? "\nRetribuzione: $paga" : '')),
            'updatedAt' => $j['updated'] ?? null,
            'employmentType' => $testo($j['type'] ?? null) ?: null,
        ];
    }
    return vg_listing($a);
}

/** Esegue una ricerca salvata. Restituisce [annunci interessanti, quanti ne ha letti]. */
function vg_cerca(int $u, array $fonte, callable $interessa): array
{
    $tipo = $fonte['tipo'];
    $chiavi = vg_chiavi_servizio($u, $tipo) ?? vg_errore('Mancano le chiavi di ' . VG_AGGREGATORI[$tipo] . ': aggiungile nella pagina Fonti.', 409);
    $r = vg_ricerca($tipo, $fonte['codice']);
    $annunci = [];
    $letti = 0;
    for ($pagina = 1; $pagina <= VG_PAGINE_RICERCA; $pagina++) {
        try {
            [$elenco, $totale] = vg_pagina_ricerca($tipo, $chiavi, $r, $pagina, VG_PER_PAGINA);
        } catch (VgErrore $e) {
            if ($pagina === 1) throw $e;
            break; // la seconda pagina non arriva: si tiene la prima
        }
        foreach ($elenco as $j) {
            $letti++;
            $a = vg_annuncio_aggregato($tipo, $j, $r['paese']);
            if ($a !== null && $interessa($a['title'])) $annunci[] = $a;
        }
        if (!$elenco || $letti >= $totale) break;
    }
    return [$annunci, $letti];
}
