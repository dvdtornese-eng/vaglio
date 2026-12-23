<?php
/**
 * Le bacheche di lavoro pubbliche dei datori (le stesse da cui si candida chiunque): endpoint documentati,
 * senza chiavi. Ogni annuncio diventa la stessa forma (Listing, vedi src/domain/types.ts).
 */
declare(strict_types=1);

require_once __DIR__ . '/rete.php';
require_once __DIR__ . '/pagina.php';

const VG_TIPI_FONTE = ['greenhouse', 'lever', 'lever-eu', 'ashby', 'smartrecruiters'];
const VG_MAX_DETTAGLI = 40; // annunci letti uno per uno (SmartRecruiters) in un passo

function vg_codice_valido(string $c): bool { return (bool) preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/', $c) && !str_contains($c, '..'); }

function vg_scarica_json(string $url): mixed
{
    $r = vg_scarica($url, ['Accept: application/json'], 12_000_000, 25);
    if ($r['stato'] === 404) vg_errore('Bacheca non trovata: controlla il codice.', 404);
    if ($r['stato'] !== 200) vg_errore('La bacheca non risponde (' . ($r['stato'] ?: 'nessuna connessione') . ').', 502);
    $d = json_decode($r['corpo'], true);
    if (!is_array($d)) vg_errore('Risposta della bacheca non leggibile.', 502);
    return $d;
}

function vg_listing(array $v): array
{
    $v += ['sourceJobId' => null, 'employer' => null, 'publisher' => null, 'location' => null, 'description' => '', 'publishedAt' => null,
        'updatedAt' => null, 'salary' => null, 'workplace' => null, 'employmentType' => null, 'validThrough' => null];
    // i valori vengono da pagine non fidate: un oggetto al posto di un testo bloccherebbe l'app a ogni apertura
    foreach (['sourceJobId', 'employer', 'publisher', 'location', 'publishedAt', 'updatedAt', 'workplace', 'employmentType', 'validThrough'] as $c) {
        $v[$c] = is_string($v[$c]) || is_int($v[$c]) ? mb_substr((string) $v[$c], 0, 500) : null;
    }
    $v['url'] = is_string($v['url'] ?? null) ? $v['url'] : '';
    $v['title'] = mb_substr(trim((string) $v['title']), 0, 300);
    $v['description'] = mb_substr((string) $v['description'], 0, 20000);
    return $v;
}

function vg_luogo_lavoro(mixed $v): ?string
{
    $v = strtolower(str_replace(['-', '_', ' '], '', (string) $v));
    return ['remote' => 'remote', 'hybrid' => 'hybrid', 'onsite' => 'onsite'][$v] ?? null;
}

/**
 * Gli annunci di una bacheca. $interessa(titolo) evita di leggere nel dettaglio ciò che non serve.
 * Restituisce [annunci, tutti gli id presenti].
 */
function vg_leggi_fonte(array $fonte, callable $interessa): array
{
    $t = rawurlencode($fonte['codice']);
    $nome = $fonte['nome'];
    $annunci = [];
    $presenti = [];
    switch ($fonte['tipo']) {
        case 'greenhouse':
            foreach (vg_scarica_json("https://boards-api.greenhouse.io/v1/boards/$t/jobs?content=true")['jobs'] ?? [] as $j) {
                $id = (string) $j['id'];
                $presenti[] = $id;
                if (!$interessa((string) $j['title'])) continue;
                $annunci[] = vg_listing(['provider' => 'greenhouse', 'sourceJobId' => $id, 'url' => $j['absolute_url'], 'title' => $j['title'],
                    'employer' => $j['company_name'] ?? $nome, 'publisher' => $nome, 'location' => $j['location']['name'] ?? null,
                    'description' => vg_testo(html_entity_decode((string) ($j['content'] ?? ''), ENT_QUOTES | ENT_HTML5, 'UTF-8')),
                    'publishedAt' => $j['first_published'] ?? null, 'updatedAt' => $j['updated_at'] ?? null, 'validThrough' => $j['application_deadline'] ?? null]);
            }
            break;
        case 'lever':
        case 'lever-eu':
            $host = $fonte['tipo'] === 'lever-eu' ? 'api.eu.lever.co' : 'api.lever.co';
            foreach (vg_scarica_json("https://$host/v0/postings/$t?mode=json") as $j) {
                $id = (string) $j['id'];
                $presenti[] = $id;
                if (!$interessa((string) $j['text'])) continue;
                $testo = (string) ($j['descriptionPlain'] ?? '');
                foreach ($j['lists'] ?? [] as $l) $testo .= "\n" . ($l['text'] ?? '') . "\n" . vg_testo((string) ($l['content'] ?? ''));
                $testo .= "\n" . ($j['additionalPlain'] ?? '');
                $s = $j['salaryRange'] ?? null;
                $annunci[] = vg_listing(['provider' => $fonte['tipo'], 'sourceJobId' => $id, 'url' => $j['hostedUrl'], 'title' => $j['text'], 'employer' => $nome, 'publisher' => $nome,
                    'location' => $j['categories']['location'] ?? null, 'description' => $testo,
                    'publishedAt' => isset($j['createdAt']) ? gmdate('c', intdiv((int) $j['createdAt'], 1000)) : null,
                    'salary' => isset($s['min'], $s['currency']) ? ['min' => $s['min'], 'max' => $s['max'] ?? null, 'currency' => $s['currency'], 'period' => str_contains((string) ($s['interval'] ?? ''), 'year') ? 'year' : 'other'] : null,
                    'workplace' => vg_luogo_lavoro($j['workplaceType'] ?? ''), 'employmentType' => $j['categories']['commitment'] ?? null]);
            }
            break;
        case 'ashby':
            foreach (vg_scarica_json("https://api.ashbyhq.com/posting-api/job-board/$t?includeCompensation=true")['jobs'] ?? [] as $j) {
                if (($j['isListed'] ?? true) === false) continue;
                $id = (string) $j['id'];
                $presenti[] = $id;
                if (!$interessa((string) $j['title'])) continue;
                $paga = null;
                foreach ($j['compensation']['summaryComponents'] ?? [] as $c) {
                    if (($c['compensationType'] ?? '') === 'Salary' && ($c['minValue'] ?? null) !== null) {
                        $paga = ['min' => $c['minValue'], 'max' => $c['maxValue'] ?? null, 'currency' => $c['currencyCode'] ?? 'EUR', 'period' => ($c['interval'] ?? '') === '1 YEAR' ? 'year' : 'other'];
                    }
                }
                $annunci[] = vg_listing(['provider' => 'ashby', 'sourceJobId' => $id, 'url' => $j['jobUrl'], 'title' => $j['title'], 'employer' => $nome, 'publisher' => $nome,
                    'location' => $j['location'] ?? null, 'description' => $j['descriptionPlain'] ?? '', 'publishedAt' => $j['publishedAt'] ?? null, 'salary' => $paga,
                    'workplace' => vg_luogo_lavoro($j['workplaceType'] ?? ''), 'employmentType' => $j['employmentType'] ?? null]);
            }
            break;
        case 'smartrecruiters':
            $scelti = [];
            for ($da = 0; $da < 1000; $da += 100) {
                $d = vg_scarica_json("https://api.smartrecruiters.com/v1/companies/$t/postings?limit=100&offset=$da");
                foreach ($d['content'] ?? [] as $j) {
                    $presenti[] = (string) $j['id'];
                    if ($interessa((string) $j['name'])) $scelti[] = $j;
                }
                if ($da + 100 >= (int) ($d['totalFound'] ?? 0)) break;
            }
            foreach (array_slice($scelti, 0, VG_MAX_DETTAGLI) as $j) {
                $d = vg_scarica_json("https://api.smartrecruiters.com/v1/companies/$t/postings/" . rawurlencode((string) $j['id']));
                $testo = '';
                foreach ($d['jobAd']['sections'] ?? [] as $s) $testo .= ($s['title'] ?? '') . "\n" . vg_testo((string) ($s['text'] ?? '')) . "\n";
                $luogo = $j['location'] ?? [];
                $annunci[] = vg_listing(['provider' => 'smartrecruiters', 'sourceJobId' => (string) $j['id'], 'url' => $d['postingUrl'] ?? $d['applyUrl'] ?? '', 'title' => $j['name'],
                    'employer' => $j['company']['name'] ?? $nome, 'publisher' => $nome, 'location' => $luogo['fullLocation'] ?? $luogo['city'] ?? null, 'description' => $testo,
                    'publishedAt' => $j['releasedDate'] ?? null, 'workplace' => !empty($luogo['remote']) ? 'remote' : (!empty($luogo['hybrid']) ? 'hybrid' : null),
                    'employmentType' => $j['typeOfEmployment']['label'] ?? null]);
            }
            break;
        default:
            vg_errore('Tipo di fonte sconosciuto.');
    }
    return [$annunci, $presenti];
}
