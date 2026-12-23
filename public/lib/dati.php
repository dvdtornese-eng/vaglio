<?php
/** Archivio di Vaglio. Ogni riga ha il suo utente_id e ogni query lo usa: ognuno vede solo le proprie cose. */
declare(strict_types=1);

function vg_schema(PDO $pdo): void
{
    $pdo->exec('
      CREATE TABLE IF NOT EXISTS vg_chiavi (utente_id INTEGER NOT NULL, chiave TEXT NOT NULL, valore TEXT NOT NULL, PRIMARY KEY (utente_id, chiave));
      CREATE TABLE IF NOT EXISTS vg_criteri (utente_id INTEGER NOT NULL, versione INTEGER NOT NULL, json TEXT NOT NULL, creato TEXT NOT NULL, PRIMARY KEY (utente_id, versione));
      CREATE TABLE IF NOT EXISTS vg_fonti (id INTEGER PRIMARY KEY, utente_id INTEGER NOT NULL, tipo TEXT NOT NULL, codice TEXT NOT NULL, nome TEXT NOT NULL,
        recruiter INTEGER NOT NULL DEFAULT 0, attiva INTEGER NOT NULL DEFAULT 1, ultimo_controllo TEXT, ultimo_esito TEXT, messaggio TEXT, UNIQUE (utente_id, tipo, codice));
      CREATE TABLE IF NOT EXISTS vg_annunci (id INTEGER PRIMARY KEY, utente_id INTEGER NOT NULL, chiave TEXT NOT NULL, fonte_id INTEGER, annuncio TEXT NOT NULL,
        precedente TEXT, verifica_stato TEXT NOT NULL, verifica_data TEXT NOT NULL, verifica_nota TEXT NOT NULL, correzioni TEXT, percorsi TEXT,
        visto TEXT NOT NULL, aggiornato TEXT NOT NULL, segnalato TEXT, UNIQUE (utente_id, chiave));
      CREATE TABLE IF NOT EXISTS vg_candidature (id INTEGER PRIMARY KEY, utente_id INTEGER NOT NULL, annuncio_id INTEGER, datore TEXT NOT NULL, titolo TEXT NOT NULL,
        stato TEXT NOT NULL, data TEXT, nota TEXT NOT NULL, creato TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS vg_seguiti (utente_id INTEGER NOT NULL, chiave TEXT NOT NULL, json TEXT NOT NULL, aggiornato TEXT NOT NULL, PRIMARY KEY (utente_id, chiave));
      CREATE TABLE IF NOT EXISTS vg_report (id INTEGER PRIMARY KEY, utente_id INTEGER NOT NULL, data_locale TEXT NOT NULL, versione INTEGER NOT NULL, creato TEXT NOT NULL,
        json TEXT NOT NULL, UNIQUE (utente_id, data_locale, versione));
      CREATE TABLE IF NOT EXISTS vg_giri (id INTEGER PRIMARY KEY, utente_id INTEGER NOT NULL, chiave TEXT NOT NULL, origine TEXT NOT NULL, stato TEXT NOT NULL,
        iniziato TEXT NOT NULL, finito TEXT, coda TEXT NOT NULL, esiti TEXT NOT NULL, UNIQUE (utente_id, chiave));
    ');
}

/** Cancella tutto ciò che è di una persona. Con $tieniPassword resta l'accesso in modalità autonoma. */
function vg_cancella_persona(int $u, bool $tieniPassword = false): void
{
    foreach (['vg_annunci', 'vg_candidature', 'vg_seguiti', 'vg_criteri', 'vg_fonti', 'vg_giri', 'vg_report'] as $t) vg_q("DELETE FROM $t WHERE utente_id = ?", [$u]);
    vg_q('DELETE FROM vg_chiavi WHERE utente_id = ?' . ($tieniPassword ? " AND chiave <> 'password'" : ''), [$u]);
}

/**
 * Il sito ospite, eliminando un account, non conosce queste tabelle e può ridare lo stesso id a un account nuovo:
 * ogni id resta legato alla data di creazione dell'account, e se cambia i dati di prima spariscono.
 */
function vg_intesta(int $u, string $creato): void
{
    $prima = vg_chiave($u, 'intestatario');
    if ($prima === $creato) return;
    if ($prima !== null) vg_cancella_persona($u);
    vg_chiave_scrivi($u, 'intestatario', $creato);
}

/** Per la ricerca pianificata: l'account esiste ed è attivo? I dati di un account eliminato si cancellano qui. */
function vg_persona_attiva(int $u): bool
{
    if (!vg_su_sito()) return true;
    $r = vg_uno('SELECT attivo, creato FROM utenti WHERE id = ?', [$u]);
    if ($r === null) { vg_cancella_persona($u); return false; }
    vg_intesta($u, (string) $r['creato']);
    return (bool) $r['attivo'];
}

function vg_ora(): string { return gmdate('Y-m-d\TH:i:s\Z'); }

function vg_q(string $sql, array $p = []): PDOStatement
{
    $q = vg_db()->prepare($sql);
    $q->execute($p);
    return $q;
}
function vg_uno(string $sql, array $p = []): ?array { $r = vg_q($sql, $p)->fetch(PDO::FETCH_ASSOC); return $r === false ? null : $r; }
function vg_tutti(string $sql, array $p = []): array { return vg_q($sql, $p)->fetchAll(PDO::FETCH_ASSOC); }

function vg_chiave(int $u, string $chiave): ?string { return vg_uno('SELECT valore FROM vg_chiavi WHERE utente_id = ? AND chiave = ?', [$u, $chiave])['valore'] ?? null; }
function vg_chiave_scrivi(int $u, string $chiave, string $valore): void
{
    vg_q('INSERT INTO vg_chiavi (utente_id, chiave, valore) VALUES (?, ?, ?) ON CONFLICT (utente_id, chiave) DO UPDATE SET valore = excluded.valore', [$u, $chiave, $valore]);
}

/** I criteri attuali: [versione, oggetto]. La validazione completa la fa l'app con il suo schema. */
function vg_criteri(int $u): array
{
    $r = vg_uno('SELECT versione, json FROM vg_criteri WHERE utente_id = ? ORDER BY versione DESC LIMIT 1', [$u]);
    return $r === null ? [0, new stdClass()] : [(int) $r['versione'], json_decode($r['json'])];
}

function vg_dec(?string $json): mixed { return $json === null ? null : json_decode($json); }
function vg_enc(mixed $v): string { return (string) json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE); }

/** Tutto ciò che serve all'app per mostrare e giudicare. */
function vg_stato(int $u): array
{
    [$versione, $criteri] = vg_criteri($u);
    $voci = array_map(static fn(array $r): array => [
        'id' => (string) $r['id'],
        'sourceId' => $r['fonte_id'] === null ? null : (string) $r['fonte_id'],
        'recruiterSource' => (bool) $r['recruiter'],
        'listing' => vg_dec($r['annuncio']),
        'previous' => vg_dec($r['precedente']),
        'verification' => ['state' => $r['verifica_stato'], 'checkedAt' => $r['verifica_data'], 'note' => $r['verifica_nota']],
        'overrides' => vg_dec($r['correzioni']) ?? new stdClass(),
        'routes' => vg_dec($r['percorsi']),
        'firstSeenAt' => $r['visto'],
        'updatedAt' => $r['aggiornato'],
        'reportedAt' => $r['segnalato'],
    ], vg_tutti('SELECT a.*, COALESCE(f.recruiter, 0) AS recruiter FROM vg_annunci a LEFT JOIN vg_fonti f ON f.id = a.fonte_id AND f.utente_id = a.utente_id WHERE a.utente_id = ? ORDER BY a.id', [$u]));
    $candidature = array_map(static fn(array $r): array => [
        'id' => (string) $r['id'], 'opportunityId' => $r['annuncio_id'] === null ? null : (string) $r['annuncio_id'], 'employer' => $r['datore'], 'title' => $r['titolo'],
        'status' => $r['stato'], 'date' => $r['data'], 'note' => $r['nota'], 'createdAt' => $r['creato'],
    ], vg_tutti('SELECT * FROM vg_candidature WHERE utente_id = ? ORDER BY id', [$u]));
    $seguiti = [];
    foreach (vg_tutti('SELECT chiave, json FROM vg_seguiti WHERE utente_id = ?', [$u]) as $r) $seguiti[$r['chiave']] = vg_dec($r['json']);
    $fonti = array_map(static fn(array $r): array => [
        'id' => (string) $r['id'], 'kind' => $r['tipo'], 'token' => $r['codice'], 'name' => $r['nome'], 'recruiter' => (bool) $r['recruiter'], 'enabled' => (bool) $r['attiva'],
        'checkedAt' => $r['ultimo_controllo'], 'result' => $r['ultimo_esito'], 'message' => $r['messaggio'],
    ], vg_tutti('SELECT * FROM vg_fonti WHERE utente_id = ? ORDER BY nome', [$u]));
    $report = array_map(static fn(array $r): array => ['id' => (string) $r['id'], 'localDate' => $r['data_locale'], 'version' => (int) $r['versione'], 'createdAt' => $r['creato']],
        vg_tutti('SELECT id, data_locale, versione, creato FROM vg_report WHERE utente_id = ? ORDER BY id DESC LIMIT 200', [$u]));
    $giro = vg_uno('SELECT * FROM vg_giri WHERE utente_id = ? ORDER BY id DESC LIMIT 1', [$u]);
    return [
        'settingsVersion' => $versione,
        'settings' => $criteri,
        'prefs' => vg_dec(vg_chiave($u, 'aspetto')) ?? new stdClass(),
        'items' => $voci,
        'applications' => $candidature,
        'followUps' => (object) $seguiti,
        'sources' => $fonti,
        // solo se le chiavi ci sono: i valori non lasciano mai il server
        'services' => ['adzuna' => vg_chiave($u, 'adzuna') !== null, 'jooble' => vg_chiave($u, 'jooble') !== null],
        'reports' => $report,
        'run' => $giro === null ? null : ['id' => (string) $giro['id'], 'status' => $giro['stato'], 'trigger' => $giro['origine'], 'startedAt' => $giro['iniziato'],
            'finishedAt' => $giro['finito'], 'results' => vg_dec($giro['esiti']) ?? [], 'pending' => count(vg_dec($giro['coda']) ?? [])],
    ];
}

/** Il seguito di una candidatura (prossimo passo, appunti, domande): un documento per chiave, riscritto per intero. */
function vg_salva_seguito(int $u, mixed $chiave, mixed $dati, mixed $vecchie): void
{
    $valida = static fn(mixed $k): bool => is_string($k) && preg_match('/^(annuncio|nome|evento):/', $k) === 1 && mb_strlen($k) <= 600;
    if (!$valida($chiave)) vg_errore('Candidatura non riconosciuta.');
    if ($dati !== null && (!is_array($dati) || ($dati !== [] && array_is_list($dati)))) vg_errore('Dati non validi.');
    $json = $dati === null ? null : vg_enc((object) $dati);
    if ($json !== null && strlen($json) > 40_000) vg_errore('Troppi appunti su questa candidatura: eliminane qualcuno.', 413);
    $db = vg_db();
    $db->exec('BEGIN IMMEDIATE');
    // le chiavi di prima (il datore ha cambiato nome, l'annuncio si è collegato dopo) vengono riassorbite
    foreach (array_slice(is_array($vecchie) ? $vecchie : [], 0, 20) as $k) if ($valida($k) && $k !== $chiave) vg_q('DELETE FROM vg_seguiti WHERE utente_id = ? AND chiave = ?', [$u, $k]);
    if ($json === null) vg_q('DELETE FROM vg_seguiti WHERE utente_id = ? AND chiave = ?', [$u, $chiave]);
    else {
        if (!vg_uno('SELECT 1 FROM vg_seguiti WHERE utente_id = ? AND chiave = ?', [$u, $chiave])
            && (int) vg_uno('SELECT COUNT(*) AS n FROM vg_seguiti WHERE utente_id = ?', [$u])['n'] >= 1000) { $db->exec('ROLLBACK'); vg_errore('Hai già 1000 schede di candidatura.', 409); }
        vg_q('INSERT INTO vg_seguiti (utente_id, chiave, json, aggiornato) VALUES (?, ?, ?, ?) ON CONFLICT (utente_id, chiave) DO UPDATE SET json = excluded.json, aggiornato = excluded.aggiornato', [$u, $chiave, $json, vg_ora()]);
    }
    $db->exec('COMMIT');
}

/**
 * Stacca candidature e seguito da un annuncio tolto. SQLite può riusare il suo numero per l'annuncio successivo,
 * che altrimenti risulterebbe già candidato: restano uniti fra loro sotto un numero negativo mai usato.
 */
function vg_stacca_candidature(int $u, int $id): void
{
    if ($id <= 0) return;
    $tolto = -(time() * 100_000 + $id % 100_000);
    vg_q('UPDATE vg_candidature SET annuncio_id = ? WHERE annuncio_id = ? AND utente_id = ?', [$tolto, $id, $u]);
    vg_q('UPDATE vg_seguiti SET chiave = ? WHERE chiave = ? AND utente_id = ?', ["annuncio:$tolto", "annuncio:$id", $u]);
}

/** I tragitti calcolati per un annuncio: li scrivono il browser e il calcolo pianificato. */
function vg_salva_percorsi(int $u, int $id, mixed $percorsi): void
{
    vg_q('UPDATE vg_annunci SET percorsi = ? WHERE id = ? AND utente_id = ?', [vg_enc($percorsi), $id, $u]);
}

/** Salva il report del giorno e segna gli annunci come già segnalati. Restituisce la versione. */
function vg_salva_report(int $u, mixed $report, array $ids): int
{
    $data = is_array($report) ? (string) ($report['localDate'] ?? '') : '';
    if (!preg_match('/^\d{4}-\d\d-\d\d$/', $data)) vg_errore('Report non valido.');
    $db = vg_db();
    $db->exec('BEGIN IMMEDIATE');
    $v = 1 + (int) vg_uno('SELECT COALESCE(MAX(versione), 0) AS v FROM vg_report WHERE utente_id = ? AND data_locale = ?', [$u, $data])['v'];
    vg_q('INSERT INTO vg_report (utente_id, data_locale, versione, creato, json) VALUES (?,?,?,?,?)', [$u, $data, $v, vg_ora(), vg_enc($report)]);
    foreach (array_slice($ids, 0, 500) as $n) vg_q('UPDATE vg_annunci SET segnalato = ?, precedente = NULL WHERE id = ? AND utente_id = ?', [vg_ora(), (int) $n, $u]);
    $db->exec('COMMIT');
    return $v;
}

/** Valori sicuri per ciò che arriva dal JSON di un report: l'ha scritto il browser, può mancare o essere strano. */
function vg_storico_intero(mixed $v): int { return (is_int($v) || is_float($v)) && $v >= 0 && $v <= 1_000_000_000 ? (int) $v : 0; }
function vg_storico_testo(mixed $v): string { return is_string($v) || is_int($v) ? mb_substr((string) $v, 0, 2000) : ''; }
function vg_storico_oggetto(mixed $v): array { return is_array($v) ? $v : []; }

/** I numeri di tutti gli annunci al momento del report: null se non furono registrati. */
function vg_storico_numeri(mixed $s): ?array
{
    $s = vg_storico_oggetto($s);
    if (!is_int($s['total'] ?? null) || !is_array($s['groups'] ?? null)) return null;
    $gruppi = [];
    foreach (['confirmed', 'clarify', 'excluded', 'unverifiable'] as $g) $gruppi[$g] = vg_storico_intero($s['groups'][$g] ?? 0);
    $fermi = [];
    foreach (array_slice(vg_storico_oggetto($s['stops'] ?? []), 0, 50) as $f) {
        if (!is_array($f) || vg_storico_testo($f['id'] ?? '') === '') continue;
        $fermi[] = ['id' => vg_storico_testo($f['id']), 'label' => vg_storico_testo($f['label'] ?? ''), 'stops' => vg_storico_intero($f['stops'] ?? 0),
            'only' => vg_storico_intero($f['only'] ?? 0), 'asks' => vg_storico_intero($f['asks'] ?? 0)];
    }
    return ['total' => vg_storico_intero($s['total']), 'groups' => $gruppi, 'stops' => $fermi];
}

/** Gli ultimi report in forma breve, dal più recente: ciò che serve per andamento e proposte già fatte. */
function vg_storico(int $u): array
{
    $storico = [];
    // una riga alla volta: 180 report interi insieme occuperebbero troppa memoria
    foreach (vg_q('SELECT id, data_locale, versione, creato, json FROM vg_report WHERE utente_id = ? ORDER BY id DESC LIMIT 180', [$u]) as $r) {
        $rep = vg_storico_oggetto(json_decode($r['json'], true));
        $conti = vg_storico_oggetto($rep['counts'] ?? null);
        $schede = [];
        foreach (['confirmed', 'clarify', 'updates'] as $gruppo) {
            foreach (array_slice(vg_storico_oggetto($rep[$gruppo] ?? null), 0, 500) as $c) {
                if (!is_array($c) || vg_storico_testo($c['id'] ?? '') === '') continue;
                $schede[] = ['id' => vg_storico_testo($c['id']), 'group' => $gruppo, 'employer' => vg_storico_testo($c['employer'] ?? ''), 'title' => vg_storico_testo($c['title'] ?? ''),
                    'url' => vg_storico_testo($c['url'] ?? ''), 'score' => vg_storico_intero($c['score'] ?? 0)];
            }
        }
        $copertura = $rep['coverage'] ?? null;
        $storico[] = [
            'id' => (string) $r['id'], 'localDate' => $r['data_locale'], 'version' => (int) $r['versione'], 'createdAt' => $r['creato'],
            // se non è scritta non si può dire che la ricerca fosse completa
            'coverage' => in_array($copertura, ['complete', 'partial', 'failed'], true) ? $copertura : 'partial',
            'target' => vg_storico_intero($rep['target'] ?? 0),
            'counts' => ['confirmed' => vg_storico_intero($conti['confirmed'] ?? 0), 'missing' => vg_storico_intero($conti['missing'] ?? 0),
                'clarify' => vg_storico_intero($conti['clarify'] ?? 0), 'updates' => vg_storico_intero($conti['updates'] ?? 0)],
            'stats' => vg_storico_numeri($rep['stats'] ?? null),
            'cards' => $schede,
        ];
    }
    return $storico;
}
