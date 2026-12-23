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

const VG_CHIUSO = '/posizione (?:è )?(?:stata )?chiusa|annuncio (?:è )?(?:scaduto|chiuso|non è più (?:disponibile|attivo|online))|offerta (?:è )?scaduta|selezione (?:è )?(?:chiusa|conclusa|terminata)|no longer accepting applications|(?:position|vacancy|job|role) (?:has been|is) (?:filled|closed)|this job is no longer (?:available|open)/iu';

// «until the position is filled» dice che si assume ancora: va tolto prima di cercare i segnali di chiusura (come in extract.ts).
const VG_FINCHE_COPERTA = '/\b(?:until|till|once|when|before|after)\s+(?:(?:the|this|our|a)\s+)?(?:position|vacancy|job|role)\s+(?:has been|is)\s+(?:filled|closed)/iu';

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
    if (preg_match(VG_CHIUSO, preg_replace(VG_FINCHE_COPERTA, ' ', $pagina) ?? $pagina)) return [$voce, 'verified_closed', 'La pagina dice che la selezione è chiusa'];
    if ($posto) return [$voce, 'verified_open', 'Pagina con annuncio strutturato, letta ora'];
    return [$voce, 'unverifiable', 'La pagina non dichiara un annuncio riconoscibile: conferma tu che è aperto'];
}
