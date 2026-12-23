<?php
/** Lettura di una pagina d'annuncio incollata a mano: prima i dati strutturati (JSON-LD JobPosting), poi il testo. */
declare(strict_types=1);

require_once __DIR__ . '/rete.php';

/** HTML non fidato ridotto a testo. */
function vg_testo(string $html): string
{
    $s = preg_replace('#<(script|style|noscript|svg|template)\b[^>]*>.*?</\1>#is', ' ', $html) ?? '';
    $s = preg_replace('#<li\b[^>]*>#i', '• ', $s) ?? '';
    $s = preg_replace('#<(br|/p|/div|/li|/h[1-6]|/tr)\b[^>]*>#i', "\n", $s) ?? '';
    $s = html_entity_decode(strip_tags($s), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $s = preg_replace('/[ \t\x{00a0}]+/u', ' ', $s) ?? '';
    return trim(preg_replace('/ *\n\s*/', "\n", $s) ?? '');
}

function vg_cerca_annuncio(mixed $nodo, int $livello = 0): ?array
{
    if (!is_array($nodo) || $livello > 6) return null;
    if (in_array('JobPosting', (array) ($nodo['@type'] ?? []), true)) return $nodo;
    foreach ($nodo as $figlio) if ($t = vg_cerca_annuncio($figlio, $livello + 1)) return $t;
    return null;
}

// Gli stessi segnali di src/domain/closed.ts: una prova controlla che i due elenchi coincidano.
const VG_CHIUSO = [
    'posizione (?:è )?(?:stata )?chiusa',
    'posizione (?:è|è stata|è già stata) coperta',
    'posizione non (?:è )?più (?:aperta|disponibile|attiva)',
    '(?:annuncio|offerta(?: di lavoro)?) (?:è )?(?:stat[oa] )?(?:scadut[oa]|chius[oa]|non (?:è )?più (?:disponibile|attiv[oa]|online|valid[oa]))',
    '(?:selezione|ricerca) (?:è )?(?:stata )?(?:chiusa|conclusa|terminata)',
    'candidature (?:sono )?(?:state )?chiuse',
    'non (?:si )?accett(?:iamo|ano) più (?:nuove )?candidature',
    'no longer accepting (?:new )?applications',
    'applications (?:for this (?:role|position|job|vacancy) )?(?:are |have )?(?:now )?(?:been )?closed',
    // al singolare serve il verbo; «closed for this role please…» senza virgola è il riquadro di un altro annuncio
    'application (?:for this (?:role|position|job|vacancy) )?(?:is|has been) (?:now )?closed(?! for this (?:role|position|job|vacancy) [a-z])',
    '(?:position|vacancy|job|role) (?:has (?:now |already )?been|is (?:now |already )?) ?(?:filled|closed)',
    '(?:position|job|role|vacancy|posting|opportunity) is no longer (?:available|open|active)',
    '(?:we are|we.re) no longer hiring',
    '(?:job|posting|vacancy) (?:has )?expired',
    '\bjob closed\b',
];
// «fino a copertura», «se la posizione è chiusa»: nella stessa frase, prima, non è un annuncio chiuso.
const VG_CONDIZIONE = '/(?:\b(?:quando|se|finché|fino a (?:quando|che)|una volta che|dopo che|appena|non appena|if|once|when|until|till|before|after|unless)\b)[^.!?,;\n]{0,50}$/iu';

/** «La selezione è chiusa al 15 gennaio» è una scadenza, non una chiusura: quella la legge l'app. */
function vg_dice_chiuso(string $testo): bool
{
    foreach (VG_CHIUSO as $modello) {
        if (!preg_match_all("/$modello(?!\s+(?:al\s+\d|entro\b|fino\b|as soon as\b|non appena\b|quando\b|when\b|once\b|da\s+(?:ccnl|contratto|assicurazione)))/iu", $testo, $m, PREG_OFFSET_CAPTURE)) continue;
        foreach ($m[0] as [, $da]) {
            $prima = substr($testo, max(0, $da - 90), min(90, $da));
            if (!preg_match(VG_CONDIZIONE, mb_scrub($prima, 'UTF-8'))) return true;
        }
    }
    return false;
}

/** Il testo che si legge davvero nella pagina: senza parti nascoste, menu, colonne laterali e piè di pagina. */
function vg_testo_principale(string $html): string
{
    if (!class_exists('DOMDocument') || trim($html) === '') return vg_testo($html);
    $prima = libxml_use_internal_errors(true);
    $doc = new DOMDocument();
    // il testo è già in UTF-8: una dichiarazione diversa nella pagina lo farebbe decodificare due volte
    $html = preg_replace('/<meta[^>]*charset[^>]*>/i', '', $html) ?? $html;
    $letto = $doc->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NONET | LIBXML_PARSEHUGE);
    libxml_clear_errors();
    libxml_use_internal_errors($prima);
    if (!$letto) return vg_testo($html);
    $x = new DOMXPath($doc);
    // un menu che contiene il titolo è un tag lasciato aperto: non si butta la pagina intera
    $via = '//script|//style|//noscript|//template|//nav[not(.//h1)]|//aside[not(.//h1)]|//footer[not(.//h1)]|//*[@hidden]|//*[@aria-hidden="true"]'
        . '|//*[contains(translate(@style, " ", ""), "display:none") or contains(translate(@style, " ", ""), "visibility:hidden")]';
    foreach (iterator_to_array($x->query($via)) as $nodo) $nodo->parentNode?->removeChild($nodo);
    $corpo = $x->query('//body')->item(0);
    return ($corpo ? vg_testo((string) $doc->saveHTML($corpo)) : '') ?: vg_testo($html);
}

/** [annuncio, stato di verifica, nota]. L'annuncio è null se la pagina non si legge. */
function vg_leggi_pagina(string $url): array
{
    $r = vg_scarica($url, ['Accept: text/html,application/xhtml+xml', 'Accept-Language: it,en;q=0.8'], 3_000_000);
    if (in_array($r['stato'], [404, 410], true)) return [null, 'unverifiable', "La pagina non esiste più ({$r['stato']})"];
    if ($r['stato'] !== 200) return [null, 'unverifiable', $r['stato'] ? "La pagina ha risposto {$r['stato']}: non si può dire se è aperto" : 'Pagina non raggiungibile'];
    $html = $r['corpo'];
    if (!mb_check_encoding($html, 'UTF-8')) $html = mb_convert_encoding($html, 'UTF-8', 'ISO-8859-1');
    $posto = null;
    if (preg_match_all('#<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>#is', $html, $m)) {
        foreach ($m[1] as $blocco) if ($posto = vg_cerca_annuncio(json_decode(trim($blocco), true))) break;
    }
    $pagina = vg_testo($html);
    preg_match('#<title[^>]*>(.*?)</title>#is', $html, $t);
    $titolo = html_entity_decode(trim($t[1] ?? ''), ENT_QUOTES | ENT_HTML5, 'UTF-8') ?: (parse_url($url, PHP_URL_HOST) ?: 'Annuncio');
    $voce = ['provider' => 'page', 'url' => $url, 'title' => $titolo, 'description' => $pagina];
    if ($posto) {
        $luogo = $posto['jobLocation'] ?? null;
        if (is_array($luogo) && array_is_list($luogo)) $luogo = $luogo[0] ?? null;
        $citta = is_array($luogo) ? ($luogo['address']['addressLocality'] ?? $luogo['name'] ?? null) : null;
        $paga = $posto['baseSalary'] ?? null;
        $val = is_array($paga) ? ($paga['value'] ?? null) : null;
        $min = is_array($val) ? ($val['minValue'] ?? $val['value'] ?? null) : null;
        $max = is_array($val) ? ($val['maxValue'] ?? $val['value'] ?? null) : null;
        $org = $posto['hiringOrganization'] ?? null;
        $voce = array_merge($voce, [
            'title' => (string) ($posto['title'] ?? $titolo),
            'employer' => is_array($org) ? ($org['name'] ?? null) : (is_string($org) ? $org : null),
            'location' => is_string($citta) ? $citta : null,
            'description' => vg_testo((string) ($posto['description'] ?? '')) ?: $pagina,
            'publishedAt' => is_string($posto['datePosted'] ?? null) ? $posto['datePosted'] : null,
            'validThrough' => is_string($posto['validThrough'] ?? null) ? $posto['validThrough'] : null,
            'employmentType' => implode(', ', array_filter((array) ($posto['employmentType'] ?? []), 'is_string')) ?: null,
            'workplace' => ($posto['jobLocationType'] ?? '') === 'TELECOMMUTE' ? 'remote' : null,
            'salary' => is_numeric($min) || is_numeric($max) ? ['min' => is_numeric($min) ? +$min : null, 'max' => is_numeric($max) ? +$max : null,
                'currency' => (string) ($paga['currency'] ?? 'EUR'), 'period' => ($val['unitText'] ?? '') === 'YEAR' ? 'year' : (($val['unitText'] ?? '') === 'MONTH' ? 'month' : 'other')] : null,
        ]);
    }
    require_once __DIR__ . '/fonti.php';
    $voce = vg_listing($voce);
    if (vg_dice_chiuso(vg_testo_principale($html))) return [$voce, 'verified_closed', 'La pagina dice che la selezione è chiusa'];
    if ($posto) return [$voce, 'verified_open', 'Pagina con annuncio strutturato, letta ora'];
    return [$voce, 'unverifiable', 'La pagina non dichiara un annuncio riconoscibile: conferma tu che è aperto'];
}
