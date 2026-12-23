<?php
/**
 * Le bacheche di lavoro pubbliche dei datori (le stesse da cui si candida chiunque): endpoint documentati,
 * senza chiavi. Ogni annuncio diventa la stessa forma (Listing, vedi src/domain/types.ts).
 */
declare(strict_types=1);

require_once __DIR__ . '/rete.php';
require_once __DIR__ . '/pagina.php';

const VG_TIPI_FONTE = ['greenhouse', 'lever', 'lever-eu', 'ashby', 'smartrecruiters', 'workable', 'personio', 'teamtailor', 'pinpoint'];
const VG_MAX_DETTAGLI = 40; // annunci letti uno per uno (SmartRecruiters) in un passo

function vg_codice_valido(string $c): bool { return (bool) preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/', $c) && !str_contains($c, '..'); }

function vg_scarica_bacheca(string $url, string $formato, int $massimo): string
{
    $r = vg_scarica($url, ["Accept: $formato"], $massimo, 25);
    if ($r['stato'] === 413) vg_errore('La bacheca è troppo grande da leggere.', 502);
    if ($r['stato'] === 404) vg_errore('Bacheca non trovata: controlla il codice.', 404);
    if ($r['stato'] === 429) vg_errore('La bacheca ha ricevuto troppe richieste: riprova più tardi.', 429);
    if ($r['stato'] !== 200) vg_errore('La bacheca non risponde (' . ($r['stato'] ?: 'nessuna connessione') . ').', 502);
    return $r['corpo'];
}

function vg_scarica_json(string $url): mixed
{
    // le bacheche grandi mandano 12-16 MB in un colpo solo; 32 MB decodificati stanno in meno di 128 MB
    @ini_set('memory_limit', '256M');
    $d = json_decode(vg_scarica_bacheca($url, 'application/json', 32_000_000), true);
    if (!is_array($d)) vg_errore('Risposta della bacheca non leggibile.', 502);
    return $d;
}

/** XML non fidato: niente DTD (e quindi niente entità), niente rete. */
function vg_scarica_xml(string $url, string $radice): SimpleXMLElement
{
    $testo = vg_scarica_bacheca($url, 'application/xml, text/xml', 12_000_000);
    $prima = libxml_use_internal_errors(true);
    // un byte nullo vuol dire UTF-16, dove «<!DOCTYPE» non si vedrebbe
    $x = !str_contains($testo, "\0") && stripos($testo, '<!DOCTYPE') === false ? simplexml_load_string($testo, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOCDATA) : false;
    libxml_clear_errors();
    libxml_use_internal_errors($prima);
    if ($x === false || $x->getName() !== $radice) vg_errore('Risposta della bacheca non leggibile.', 502);
    return $x;
}

/** L'elenco sotto una chiave. Se manca, la bacheca ha cambiato formato: non vuol dire che non ci siano annunci. */
function vg_elenco(array $d, string $chiave): array
{
    if (!is_array($d[$chiave] ?? null)) vg_errore('Risposta della bacheca non leggibile.', 502);
    return $d[$chiave];
}

/** Unisce le sedi senza ripetizioni. */
function vg_sedi(array $sedi): ?string
{
    return implode(' / ', array_unique(array_filter(array_map(static fn($s) => trim((string) $s), $sedi), static fn($s) => $s !== ''))) ?: null;
}

function vg_html(string $html): string { return vg_testo(html_entity_decode($html, ENT_QUOTES | ENT_HTML5, 'UTF-8')); }

function vg_testo_personio(SimpleXMLElement $p): string
{
    $testo = '';
    foreach ($p->jobDescriptions->jobDescription ?? [] as $s) $testo .= vg_html((string) $s->name) . "\n" . vg_testo((string) $s->value) . "\n";
    return trim($testo);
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
 * Gli annunci di una bacheca. $interessa(titolo) evita di leggere nel dettaglio ciò che non serve;
 * $noti sono gli id già in archivio, letti per ultimi quando c'è un tetto ai dettagli.
 * Restituisce [annunci, tutti gli id presenti, elenco completo?, annunci pertinenti non letti].
 */
function vg_leggi_fonte(array $fonte, callable $interessa, array $noti = []): array
{
    $t = rawurlencode($fonte['codice']);
    $nome = $fonte['nome'];
    $annunci = [];
    $presenti = [];
    $completo = true;
    $rimasti = 0;
    switch ($fonte['tipo']) {
        case 'greenhouse':
            foreach (vg_elenco(vg_scarica_json("https://boards-api.greenhouse.io/v1/boards/$t/jobs?content=true"), 'jobs') as $j) {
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
            $elenco = vg_scarica_json("https://$host/v0/postings/$t?mode=json");
            if (!array_is_list($elenco)) vg_errore('Risposta della bacheca non leggibile.', 502);
            foreach ($elenco as $j) {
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
            foreach (vg_elenco(vg_scarica_json("https://api.ashbyhq.com/posting-api/job-board/$t?includeCompensation=true"), 'jobs') as $j) {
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
                foreach (vg_elenco($d, 'content') as $j) {
                    $presenti[] = (string) $j['id'];
                    if ($interessa((string) $j['name'])) $scelti[] = $j;
                }
                if ($da + 100 >= (int) ($d['totalFound'] ?? 0)) break;
            }
            $completo = (int) ($d['totalFound'] ?? 0) <= 1000;
            // prima quelli mai letti: a ogni ricerca se ne aggiungono altri, fino a leggerli tutti
            usort($scelti, static fn($a, $b) => isset($noti[(string) $a['id']]) <=> isset($noti[(string) $b['id']]));
            $rimasti = count(array_filter(array_slice($scelti, VG_MAX_DETTAGLI), static fn($j) => !isset($noti[(string) $j['id']])));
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
        case 'workable':
            // endpoint pubblico documentato da Workable; rimanda a apply.workable.com
            foreach (vg_elenco(vg_scarica_json("https://www.workable.com/api/accounts/$t?details=true"), 'jobs') as $j) {
                $id = (string) ($j['shortcode'] ?? '');
                if ($id === '') continue;
                $presenti[] = $id;
                if (!$interessa((string) ($j['title'] ?? ''))) continue;
                $sedi = [];
                foreach ($j['locations'] ?? [] as $l) if (empty($l['hidden'])) $sedi[] = implode(', ', array_filter([$l['city'] ?? '', $l['country'] ?? '']));
                $annunci[] = vg_listing(['provider' => 'workable', 'sourceJobId' => $id, 'url' => $j['url'] ?? '', 'title' => $j['title'], 'employer' => $nome, 'publisher' => $nome,
                    'location' => vg_sedi($sedi) ?? vg_sedi([implode(', ', array_filter([$j['city'] ?? '', $j['country'] ?? '']))]),
                    'description' => vg_html((string) ($j['description'] ?? '')), 'publishedAt' => $j['published_on'] ?? null,
                    'workplace' => ($j['telecommuting'] ?? false) === true ? 'remote' : null, 'employmentType' => $j['employment_type'] ?? null]);
            }
            break;
        case 'personio':
            // flusso XML pubblico: esiste solo se il datore lo ha acceso
            $scelti = [];
            foreach (vg_scarica_xml("https://$t.jobs.personio.de/xml?language=it", 'workzag-jobs')->position as $p) {
                $id = (string) $p->id;
                if ($id === '') continue;
                $presenti[] = $id;
                if ($interessa((string) $p->name)) $scelti[$id] = [$p, vg_testo_personio($p)];
            }
            // i testi stanno solo nelle lingue in cui il datore li ha scritti: si cercano dove mancano
            foreach (['en', 'de'] as $lingua) {
                if (!in_array('', array_column($scelti, 1), true)) break;
                foreach (vg_scarica_xml("https://$t.jobs.personio.de/xml?language=$lingua", 'workzag-jobs')->position as $p) {
                    $id = (string) $p->id;
                    if (isset($scelti[$id]) && $scelti[$id][1] === '') $scelti[$id][1] = vg_testo_personio($p);
                }
            }
            foreach ($scelti as $id => [$p, $testo]) {
                $sedi = [(string) $p->office];
                foreach ($p->additionalOffices->office ?? [] as $o) $sedi[] = (string) $o;
                // «permanent» di Personio vuol dire dipendente, anche a termine: non prova la durata
                $tipo = (string) $p->employmentType;
                $annunci[] = vg_listing(['provider' => 'personio', 'sourceJobId' => (string) $id, 'url' => "https://$t.jobs.personio.de/job/" . rawurlencode((string) $id), 'title' => (string) $p->name,
                    'employer' => $nome, 'publisher' => $nome, 'location' => vg_sedi($sedi), 'description' => $testo,
                    'publishedAt' => (string) $p->createdAt ?: null, 'employmentType' => $tipo === 'permanent' || $tipo === '' ? null : $tipo]);
            }
            break;
        case 'teamtailor':
            // feed RSS documentato; il codice è il sottodominio, oppure il dominio intero della pagina carriere
            $host = str_contains($fonte['codice'], '.') ? strtolower($fonte['codice']) : "$t.teamtailor.com";
            $completo = false;
            $visti = [];
            // si avanza di quanto arriva davvero, fino a una pagina vuota: il servizio potrebbe darne meno di quanti chiesti
            for ($da = 0, $giri = 0; $giri < 8; $giri++) {
                $prima = count($visti);
                $voci = vg_scarica_xml("https://$host/jobs.rss?offset=$da&per_page=100", 'rss')->channel->item;
                foreach ($voci as $v) {
                    $id = (string) $v->guid;
                    if ($id === '' || isset($visti[$id])) continue;
                    $visti[$id] = true;
                    $presenti[] = $id;
                    if (!$interessa((string) $v->title)) continue;
                    $sedi = [];
                    $tt = $v->children('https://teamtailor.com/locations');
                    foreach ($tt->locations->location ?? [] as $l) $sedi[] = implode(', ', array_filter([(string) $l->city ?: (string) $l->name, (string) $l->country]));
                    $remoto = strtolower((string) $v->remoteStatus);
                    $data = strtotime((string) $v->pubDate);
                    $annunci[] = vg_listing(['provider' => 'teamtailor', 'sourceJobId' => $id, 'url' => (string) $v->link, 'title' => (string) $v->title, 'employer' => $nome, 'publisher' => $nome,
                        'location' => vg_sedi($sedi), 'description' => vg_testo((string) $v->description), 'publishedAt' => $data ? gmdate('c', $data) : null,
                        'workplace' => $remoto === 'fully' ? 'remote' : vg_luogo_lavoro($remoto)]);
                }
                if (count($voci) === 0) { $completo = true; break; }
                if (count($visti) === $prima) { $completo = count($voci) < 100; break; } // pagina già vista
                $da += count($voci);
            }
            break;
        case 'pinpoint':
            foreach (vg_elenco(vg_scarica_json("https://$t.pinpointhq.com/postings.json"), 'data') as $j) {
                $id = (string) ($j['id'] ?? '');
                if ($id === '') continue;
                $presenti[] = $id;
                if (!$interessa((string) ($j['title'] ?? ''))) continue;
                $testo = vg_testo((string) ($j['description'] ?? ''));
                foreach (['key_responsibilities', 'skills_knowledge_expertise', 'benefits'] as $c) {
                    if (!empty($j[$c])) $testo .= "\n" . ($j[$c . '_header'] ?? '') . "\n" . vg_testo((string) $j[$c]);
                }
                $min = $j['compensation_minimum'] ?? null;
                $max = $j['compensation_maximum'] ?? null;
                $valuta = $j['compensation_currency'] ?? null;
                $periodo = $j['compensation_frequency'] ?? '';
                $paga = !empty($j['compensation_visible']) && (is_numeric($min) || is_numeric($max)) && is_string($valuta)
                    ? ['min' => is_numeric($min) ? +$min : null, 'max' => is_numeric($max) ? +$max : null, 'currency' => $valuta, 'period' => in_array($periodo, ['year', 'month'], true) ? $periodo : 'other'] : null;
                $annunci[] = vg_listing(['provider' => 'pinpoint', 'sourceJobId' => $id, 'url' => $j['url'] ?? '', 'title' => $j['title'], 'employer' => $nome, 'publisher' => $nome,
                    'location' => vg_sedi([$j['location']['city'] ?? $j['location']['name'] ?? '']), 'description' => $testo, 'salary' => $paga,
                    'workplace' => vg_luogo_lavoro($j['workplace_type'] ?? ''), 'employmentType' => str_replace('_', ' ', (string) ($j['employment_type'] ?? '')) ?: null,
                    'validThrough' => $j['deadline_at'] ?? null]);
            }
            break;
        default:
            vg_errore('Tipo di fonte sconosciuto.');
    }
    return [$annunci, $presenti, $completo, $rimasti];
}
