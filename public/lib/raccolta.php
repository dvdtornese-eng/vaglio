<?php
/** La raccolta: legge le fonti una alla volta (l'hosting condiviso ha tempi brevi) e conserva ciò che trova. */
declare(strict_types=1);

require_once __DIR__ . '/fonti.php';
require_once __DIR__ . '/aggregatori.php';

const VG_MAX_ANNUNCI = 3000;      // per persona
const VG_MAX_RICONTROLLI = 30;    // pagine incollate a mano, per giro

function vg_parole(string $s): string
{
    if (class_exists('Normalizer')) $s = preg_replace('/\p{M}/u', '', Normalizer::normalize($s, Normalizer::FORM_KD) ?: $s) ?? $s;
    return ' ' . trim(preg_replace('/[^\p{L}\p{N}+#&]+/u', ' ', mb_strtolower($s)) ?? '') . ' ';
}

/** Il primo setaccio, uguale a quello dell'app: parole intere nel titolo. Vale solo se i titoli fuori ruolo si scartano. */
function vg_filtro_titoli(int $u): callable
{
    $c = vg_criteri($u)[1];
    $ruoli = array_filter((array) ($c->search->roleKeywords ?? []), 'is_string');
    if (!$ruoli || (($c->search->onIrrelevant ?? 'exclude') !== 'exclude')) return static fn(string $t): bool => true;
    $cercate = array_map('vg_parole', $ruoli);
    return static function (string $titolo) use ($cercate): bool {
        $t = vg_parole($titolo);
        foreach ($cercate as $p) if (trim($p) !== '' && str_contains($t, $p)) return true;
        return false;
    };
}

function vg_url_canonico(string $url): string
{
    $p = parse_url($url);
    if (empty($p['host'])) return $url;
    parse_str($p['query'] ?? '', $q);
    foreach (array_keys($q) as $k) if (preg_match('/^(utm_.*|gclid|fbclid|msclkid|trk|trackingid|refid|ref|source|src|gh_src|lever-source.*|lever-origin|ashby_src)$/i', (string) $k)) unset($q[$k]);
    ksort($q);
    return strtolower($p['scheme'] ?? 'https') . '://' . strtolower($p['host']) . (rtrim($p['path'] ?? '', '/') ?: '/') . ($q ? '?' . http_build_query($q) : '');
}

/** Inserisce o aggiorna un annuncio. Ciò che era stato segnalato resta in «precedente», per mostrare le differenze. */
function vg_salva_annuncio(int $u, array $a, string $stato, string $nota, ?int $fonte): int
{
    $chiave = $a['sourceJobId'] !== null ? $a['provider'] . ':' . $a['sourceJobId'] : 'url:' . hash('sha256', vg_url_canonico($a['url']) ?: $a['title'] . $a['description']);
    $ora = vg_ora();
    $riga = vg_uno('SELECT * FROM vg_annunci WHERE utente_id = ? AND chiave = ?', [$u, $chiave]);
    if ($riga === null) {
        if ((int) vg_uno('SELECT COUNT(*) AS n FROM vg_annunci WHERE utente_id = ?', [$u])['n'] >= VG_MAX_ANNUNCI) vg_errore('Archivio pieno: elimina gli annunci vecchi.', 409);
        vg_q('INSERT INTO vg_annunci (utente_id, chiave, fonte_id, annuncio, verifica_stato, verifica_data, verifica_nota, visto, aggiornato) VALUES (?,?,?,?,?,?,?,?,?)',
            [$u, $chiave, $fonte, vg_enc($a), $stato, $ora, $nota, $ora, $ora]);
        return (int) vg_db()->lastInsertId();
    }
    $prima = json_decode($riga['annuncio'], true);
    // ritrovare una pista in un aggregatore non è una verifica: esito e data restano quelli di prima
    if ($stato === 'discovered') [$stato, $ora, $nota] = [$riga['verifica_stato'], $riga['verifica_data'], $riga['verifica_nota']];
    $campi = ['title', 'location', 'salary', 'workplace', 'employmentType', 'description', 'validThrough'];
    $cambiato = false;
    foreach ($campi as $c) if (($prima[$c] ?? null) != ($a[$c] ?? null)) $cambiato = true;
    $precedente = $riga['precedente'];
    if ($cambiato && $riga['segnalato'] !== null && $precedente === null) $precedente = $riga['annuncio'];
    vg_q('UPDATE vg_annunci SET annuncio = ?, precedente = ?, verifica_stato = ?, verifica_data = ?, verifica_nota = ?, aggiornato = ?, percorsi = ? WHERE id = ? AND utente_id = ?',
        [vg_enc($a), $precedente, $stato, $ora, $nota, $cambiato ? vg_ora() : $riga['aggiornato'], ($prima['location'] ?? null) != ($a['location'] ?? null) ? null : $riga['percorsi'], $riga['id'], $u]);
    return (int) $riga['id'];
}

function vg_segna_verifica(int $u, int $id, string $stato, string $nota): void
{
    vg_q('UPDATE vg_annunci SET verifica_stato = ?, verifica_data = ?, verifica_nota = ? WHERE id = ? AND utente_id = ?', [$stato, vg_ora(), $nota, $id, $u]);
}

/** Legge una fonte e aggiorna l'archivio. Restituisce quanti annunci interessanti ha trovato. */
function vg_raccogli_fonte(int $u, array $fonte): array
{
    if (vg_e_aggregatore($fonte['tipo'])) return vg_raccogli_ricerca($u, $fonte);
    [$annunci, $presenti] = vg_leggi_fonte($fonte, vg_filtro_titoli($u));
    $db = vg_db();
    $db->beginTransaction();
    try {
        foreach ($annunci as $a) vg_salva_annuncio($u, $a, 'verified_open', 'Presente ora nella bacheca del datore', (int) $fonte['id']);
        // chi non è più in elenco non è per forza chiuso: si dice solo ciò che si sa
        foreach (vg_tutti('SELECT id, annuncio FROM vg_annunci WHERE utente_id = ? AND fonte_id = ?', [$u, $fonte['id']]) as $r) {
            $id = (string) (json_decode($r['annuncio'], true)['sourceJobId'] ?? '');
            if (!in_array($id, $presenti, true)) vg_segna_verifica($u, (int) $r['id'], 'unverifiable', 'Non è più nell\'elenco della bacheca');
        }
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
    return ['total' => count($presenti), 'kept' => count($annunci)];
}

/** Come vg_raccogli_fonte, per Adzuna e Jooble: solo piste, e chi non compare più non viene toccato. */
function vg_raccogli_ricerca(int $u, array $fonte): array
{
    [$annunci, $letti] = vg_cerca($u, $fonte, vg_filtro_titoli($u));
    $nota = 'Pista da ' . VG_AGGREGATORI[$fonte['tipo']] . ': controlla sulla pagina del datore che sia ancora aperto';
    $db = vg_db();
    $db->beginTransaction();
    try {
        foreach ($annunci as $a) vg_salva_annuncio($u, $a, 'discovered', $nota, (int) $fonte['id']);
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
    return ['total' => $letti, 'kept' => count($annunci)];
}

function vg_riverifica(int $u, int $id): array
{
    $r = vg_uno('SELECT * FROM vg_annunci WHERE id = ? AND utente_id = ?', [$id, $u]) ?? vg_errore('Annuncio non trovato.', 404);
    $a = json_decode($r['annuncio'], true);
    if ($r['fonte_id'] !== null) {
        $f = vg_uno('SELECT * FROM vg_fonti WHERE id = ? AND utente_id = ?', [$r['fonte_id'], $u]);
        if ($f) return vg_raccogli_fonte($u, $f);
    }
    if (($a['url'] ?? '') === '') vg_errore('Questo annuncio non ha un link da ricontrollare.');
    if (vg_e_aggregatore((string) ($a['provider'] ?? '')) || vg_indirizzo_aggregatore($a['url'])) vg_errore('È il link di un aggregatore: cerca la pagina del datore e aggiungila con «Aggiungi annuncio».', 409);
    [$nuovo, $stato, $nota] = vg_leggi_pagina($a['url']);
    // un annuncio scritto a mano tiene il suo testo: della pagina si prende solo l'esito
    if ($nuovo && $a['provider'] === 'page') vg_salva_annuncio($u, array_merge($nuovo, ['url' => $a['url']]), $stato, $nota, null);
    else vg_segna_verifica($u, $id, $stato, $nota);
    return ['total' => 1, 'kept' => 1];
}

/** Apre un giro (o riprende quello in corso). $chiave è unica: lo stesso giro pianificato non parte due volte. */
function vg_giro_avvia(int $u, string $origine, string $chiave): array
{
    vg_q("UPDATE vg_giri SET stato = 'failed', finito = ? WHERE utente_id = ? AND stato = 'running' AND iniziato < ?", [vg_ora(), $u, gmdate('Y-m-d\TH:i:s\Z', time() - 3600)]);
    $aperto = vg_uno("SELECT * FROM vg_giri WHERE utente_id = ? AND stato = 'running'", [$u]);
    if ($aperto) return $aperto;
    $coda = array_map(static fn(array $r): string => 'f:' . $r['id'], vg_tutti('SELECT id FROM vg_fonti WHERE utente_id = ? AND attiva = 1 ORDER BY id', [$u]));
    foreach (vg_tutti("SELECT id, annuncio FROM vg_annunci WHERE utente_id = ? AND fonte_id IS NULL AND verifica_stato <> 'verified_closed' ORDER BY verifica_data LIMIT " . VG_MAX_RICONTROLLI, [$u]) as $r) {
        $a = json_decode($r['annuncio'], true);
        if (($a['url'] ?? '') !== '' && !vg_e_aggregatore((string) ($a['provider'] ?? '')) && !vg_indirizzo_aggregatore($a['url'])) $coda[] = 'a:' . $r['id'];
    }
    vg_q('INSERT OR IGNORE INTO vg_giri (utente_id, chiave, origine, stato, iniziato, coda, esiti) VALUES (?,?,?,?,?,?,?)',
        [$u, $chiave, $origine, $coda ? 'running' : 'failed', vg_ora(), vg_enc($coda), vg_enc($coda ? [] : [['name' => 'Nessuna fonte', 'ok' => false, 'message' => 'Aggiungi almeno una fonte o un annuncio.']])]);
    return vg_uno('SELECT * FROM vg_giri WHERE utente_id = ? AND chiave = ?', [$u, $chiave]);
}

/** Un passo: un elemento della coda. Restituisce true se resta altro da fare. */
function vg_giro_passo(int $u, int $giro): bool
{
    $g = vg_uno("SELECT * FROM vg_giri WHERE id = ? AND utente_id = ? AND stato = 'running'", [$giro, $u]);
    if (!$g) return false;
    $coda = json_decode($g['coda'], true) ?: [];
    $voce = array_shift($coda);
    // l'elemento esce dalla coda prima di lavorarlo: se la richiesta si interrompe non si ripete all'infinito
    $preso = vg_q('UPDATE vg_giri SET coda = ? WHERE id = ? AND utente_id = ? AND coda = ?', [vg_enc($coda), $giro, $u, $g['coda']])->rowCount();
    if (!$preso) return true;
    $esito = null;
    if ($voce !== null) {
        [$tipo, $id] = explode(':', $voce);
        if ($tipo === 'f' && ($f = vg_uno('SELECT * FROM vg_fonti WHERE id = ? AND utente_id = ?', [$id, $u]))) {
            try {
                $n = vg_raccogli_fonte($u, $f);
                $esito = ['name' => $f['nome'], 'ok' => true, 'message' => vg_e_aggregatore($f['tipo'])
                    ? "{$n['total']} risultati, {$n['kept']} piste da verificare" : "{$n['total']} annunci in bacheca, {$n['kept']} da valutare"];
            } catch (VgErrore $e) {
                $esito = ['name' => $f['nome'], 'ok' => false, 'message' => $e->getMessage()];
            }
            vg_q('UPDATE vg_fonti SET ultimo_controllo = ?, ultimo_esito = ?, messaggio = ? WHERE id = ? AND utente_id = ?', [vg_ora(), $esito['ok'] ? 'ok' : 'errore', $esito['message'], $id, $u]);
        } elseif ($tipo === 'a') {
            try { vg_riverifica($u, (int) $id); } catch (VgErrore $e) { $esito = ['name' => 'Annuncio ' . $id, 'ok' => false, 'message' => $e->getMessage()]; }
        }
    }
    $attuale = vg_uno('SELECT esiti FROM vg_giri WHERE id = ? AND utente_id = ?', [$giro, $u]);
    $esiti = json_decode($attuale['esiti'], true) ?: [];
    if ($esito) $esiti[] = $esito;
    if ($coda) {
        vg_q('UPDATE vg_giri SET esiti = ? WHERE id = ? AND utente_id = ?', [vg_enc($esiti), $giro, $u]);
        return true;
    }
    $falliti = count(array_filter($esiti, static fn($e) => !$e['ok']));
    $riusciti = count($esiti) - $falliti;
    vg_q('UPDATE vg_giri SET esiti = ?, stato = ?, finito = ? WHERE id = ? AND utente_id = ?', [vg_enc($esiti), $falliti === 0 ? 'completed' : ($riusciti ? 'partial' : 'failed'), vg_ora(), $giro, $u]);
    return false;
}
