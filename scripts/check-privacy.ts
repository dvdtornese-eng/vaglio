// Controllo di riservatezza: nessun dato personale e nessun segreto nel repository.
//   node scripts/check-privacy.ts
// Legge i file seguiti da git e quelli nuovi non ignorati. Due controlli:
//  1. schemi generici (chiavi private, token, email, credenziali FTP);
//  2. termini riservati, uno per riga, in private/denylist.txt (mai su git) e/o nel file indicato da
//     VAGLIO_DENYLIST_FILE. Maiuscole e accenti non contano, si confrontano parole intere. Una riga che comincia
//     con "=" distingue maiuscole e accenti (per i nomi che sono anche parole comuni); "#" è un commento.
// Stampa file:riga e il nome della regola, mai il testo trovato: i registri di un repository pubblico sono pubblici.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const git = (args: string[], cwd?: string): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const root = git(['rev-parse', '--show-toplevel']).trim();
const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root).split('\0').filter(Boolean);

interface Term { re: RegExp; exact: boolean; entry: number; list: string }

const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const escape = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

function loadTerms(): Term[] {
  const fromEnv = process.env.VAGLIO_DENYLIST_FILE;
  if (fromEnv && !existsSync(resolve(fromEnv))) {
    console.error('check-privacy: il file indicato da VAGLIO_DENYLIST_FILE non esiste.');
    process.exit(2);
  }
  const lists = new Set([resolve(root, 'private/denylist.txt')]);
  if (fromEnv) lists.add(resolve(fromEnv));
  const terms: Term[] = [];
  let n = 0;
  for (const path of lists) {
    if (!existsSync(path)) continue;
    n++;
    readFileSync(path, 'utf8').split(/\r?\n/).forEach((line, i) => {
      let t = line.trim();
      if (!t || t.startsWith('#')) return;
      const exact = t.startsWith('=');
      if (exact) t = t.slice(1).trim();
      else t = fold(t);
      if (!t) return;
      const body = t.split(/\s+/).map(escape).join('[\\s_-]+');
      terms.push({ re: new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'u'), exact, entry: i + 1, list: `lista ${n}` });
    });
  }
  return terms;
}

const EXAMPLE_DOMAIN = /(^|\.)(example(\.[a-z]{2,})?|esempio\.[a-z]{2,}|test|invalid|localhost)$/i;
const ASSET_EXTENSION = /\.(png|jpe?g|gif|webp|avif|svg|css|js|ts)$/i;
const allowedEmail = (address: string): boolean => {
  const [local = '', domain = ''] = address.split('@');
  return /^no-?reply$/i.test(local) || /(^|\.)noreply\./i.test(domain) || EXAMPLE_DOMAIN.test(domain)
    || ASSET_EXTENSION.test(domain) || address.toLowerCase() === 'git@github.com';
};

// Un valore che rimanda altrove (variabile, segnaposto) non è un segreto scritto nel file.
const PLACEHOLDER = /^(\$|<|\{|%|\*|\.\.\.|…|process\.|getenv|secrets\.|vars\.|env\.)/;

const RULES: { name: string; re: RegExp; ignore?: (match: RegExpExecArray) => boolean }[] = [
  { name: 'chiave privata', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----/g },
  { name: 'token GitHub', re: /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g },
  { name: 'chiave di un servizio', re: /\b(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9_-]{24,}|gsk_[A-Za-z0-9]{40,}|xox[abprs]-[A-Za-z0-9-]{10,}|npm_[A-Za-z0-9]{36})/g },
  { name: 'token JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { name: 'token Bearer', re: /\bBearer\s+[A-Za-z0-9._~+/-]{30,}/g },
  {
    name: 'credenziali in un indirizzo',
    re: /\b(?:ftps?|sftp|https?|smtps?|postgres(?:ql)?|mysql):\/\/([^\s/:@'"`$<{]+):([^\s/@'"`$<{]+)@/g,
    // la coppia finta delle prove («user:secret») non è una credenziale
    ignore: (m) => /^(user|utente)$/i.test(m[1]!) && /^(secret|segreto|pass|password)$/i.test(m[2]!),
  },
  {
    name: 'credenziale FTP o chiave scritta in chiaro',
    // con ":" il valore deve chiudere la riga (YAML, JSON): «NOME: e una frase» in un messaggio non è un'assegnazione
    re: /\b(?:FTP_(?:PASSWORD|USERNAME|SERVER)|VAGLIO_OROLOGIO_CHIAVE)["']?(?:[ \t]*=[ \t]*["'`]?([^\s"'`,;)]{3,})|[ \t]*:[ \t]*["'`]?([^\s"'`,;)]{3,})["'`]?[ \t]*(?=$|[,#}\r]))/g,
    ignore: (m) => PLACEHOLDER.test(m[1] ?? m[2]!),
  },
  { name: 'indirizzo email', re: /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g, ignore: (m) => allowedEmail(m[0]) },
];

const terms = loadTerms();
const hits: string[] = [];
let binary = 0;

function checkTerms(text: string, where: string): void {
  const folded = fold(text);
  for (const t of terms) if (t.re.test(t.exact ? text : folded)) hits.push(`${where}: termine riservato (${t.list}, riga ${t.entry})`);
}

for (const file of files) {
  if (file.startsWith('private/')) hits.push(`${file}:0: la cartella private/ non deve stare su git`);
  const path = resolve(root, file);
  let stat;
  try { stat = lstatSync(path); } catch { continue; } // cancellato ma non ancora tolto dall'indice
  checkTerms(file, `${file}:0 (nome del file)`);
  if (!stat.isFile()) continue;
  const content = readFileSync(path);
  if (content.includes(0)) { binary++; continue; }
  content.toString('utf8').split('\n').forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    checkTerms(line, where);
    for (const rule of RULES) {
      for (const m of line.matchAll(rule.re)) {
        if (rule.ignore?.(m)) continue;
        hits.push(`${where}: ${rule.name}`);
        break;
      }
    }
  });
}

const scope = terms.length ? `${terms.length} termini riservati e schemi generici` : 'solo schemi generici (nessuna lista di termini riservati)';
const skipped = binary ? `, ${binary} file binari letti solo nel nome` : '';
if (hits.length) {
  for (const h of hits) console.error(h);
  console.error(`check-privacy: ${hits.length} segnalazioni in ${files.length} file (${scope}${skipped}).`);
  process.exit(1);
}
console.log(`check-privacy: nessuna segnalazione in ${files.length} file (${scope}${skipped}).`);
