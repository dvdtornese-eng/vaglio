#!/usr/bin/env bash
# Carica dist/ in <FTP_CARTELLA>/_privato/apps/vaglio/ con FTPS, controllando con chi si sta parlando.
# Gli hosting condivisi spesso presentano un certificato intestato a loro e non al dominio del cliente (Aruba: aruba.it).
# In quel caso non si spegne il controllo: si verifica che il certificato sia valido e di Aruba, e ogni trasferimento
# accetta solo quella chiave. FTP_CERTIFICATO=ignora resta come ultima risorsa.
set -euo pipefail

: "${FTP_SERVER:?}" "${FTP_USERNAME:?}" "${FTP_PASSWORD:?}"
DA="${1:-dist}"
CARTELLA="${FTP_CARTELLA:-/www.tornil.it/}"
APPS="${CARTELLA%/}/_privato/apps/"
APPS="/${APPS#/}"
DEST="${APPS}vaglio/"

SITO="ftp://$FTP_SERVER"
CURL=(curl -sS --ssl-reqd --connect-timeout 30 -u "$FTP_USERNAME:$FTP_PASSWORD")

elenca() { "${CURL[@]}" --list-only --max-time 60 "$SITO$1" | tr -d '\r'; }

if [ "${FTP_CERTIFICATO:-}" = "ignora" ]; then
  CURL+=(--insecure)
  echo "::warning::FTP_CERTIFICATO=ignora: il certificato del server FTP non viene controllato."
else
  codice=0
  elenca "$APPS" >/dev/null 2>&1 || codice=$?
  if [ "$codice" = 60 ]; then
    dove="$FTP_SERVER"
    [[ "$dove" == *:* ]] || dove="$dove:21"
    # -verify_return_error: una catena non valida (autofirmato, scaduto) ferma tutto
    if ! catena=$(openssl s_client -starttls ftp -connect "$dove" -verify_return_error </dev/null 2>/dev/null); then
      echo "::error::Il certificato del server FTP non è valido: non carico niente."; exit 1
    fi
    foglia=$(openssl x509 <<<"$catena")
    nomi=$(openssl x509 -noout -ext subjectAltName <<<"$foglia")
    if ! grep -E 'DNS:([^, ]*\.)?aruba\.it(,|$)' <<<"$nomi" >/dev/null; then
      echo "::error::Il certificato del server FTP non è né del server indicato né di Aruba: non carico niente."; exit 1
    fi
    chiave=$(openssl x509 -pubkey -noout <<<"$foglia" | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64)
    CURL+=(--insecure --pinnedpubkey "sha256//$chiave") # il nome non coincide: vale solo questa chiave
    echo "::notice::Certificato di Aruba verificato: i trasferimenti accettano solo la sua chiave."
  fi
fi

# se la cartella delle app del sito non c'è o è vuota, il percorso è sbagliato: non si carica niente
elenco=$(elenca "$APPS" || true)
if ! grep -vxE '\.{0,2}' <<<"$elenco" >/dev/null; then
  echo "::error::Sul server non trovo la cartella _privato/apps/ (o non riesco a entrare): controlla FTP_CARTELLA, utente e password."
  exit 1
fi

# prima i file nuovi, per ultima la pagina che li nomina
mapfile -t file < <(cd "$DA" && find . -type f ! -path ./index.html | sed 's#^\./##' | LC_ALL=C sort)
file+=(index.html)
invii=()
for f in "${file[@]}"; do invii+=(-T "$DA/$f" "$SITO$DEST$f"); done
"${CURL[@]}" --ftp-create-dirs --fail-early --max-time 600 "${invii[@]}"
echo "Caricati ${#file[@]} file."

# gli assets hanno il nome che cambia a ogni versione: quelli vecchi si tolgono
tolti=0
while IFS= read -r nome; do
  case "$nome" in ''|.|..) continue ;; esac
  nome="${nome##*/}"
  [ -e "$DA/assets/$nome" ] && continue
  if "${CURL[@]}" --list-only --max-time 60 -Q "DELE ${DEST#/}assets/$nome" "$SITO/" >/dev/null; then tolti=$((tolti + 1)); fi
done < <(elenca "${DEST}assets/")
echo "Tolti $tolti file vecchi."
