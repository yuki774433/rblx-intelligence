#!/usr/bin/env bash
# Guarda o banco de dados entre execuções como arquivo de uma release do próprio repositório.
#   banco.sh baixar  traz a cópia mais nova para data/rblx.db (na primeira vez, a do ramo semente)
#   banco.sh enviar  publica uma cópia conferida e só depois apaga as antigas
set -euo pipefail

TAG=banco
DB=data/rblx.db
# Ponto de partida do projeto: um banco já coletado, num ramo à parte. Só é usado quando ainda não há cópia na release.
semente() {
  if git fetch -q --depth 1 origin semente 2>/dev/null; then
    git show FETCH_HEAD:semente.db.zst | zstd -d -q -f -o "$DB"
    echo "Banco iniciado pelo ramo semente ($(du -h "$DB" | cut -f1))"
  else
    echo "Sem cópia e sem ramo semente: a base começa vazia."
  fi
}
list() { gh release view "$TAG" --json assets --jq '.assets[].name' | grep -E '^rblx-[0-9]{8}-[0-9]{6}\.db\.zst$' | sort; }

case "${1:-}" in
  baixar)
    mkdir -p data
    if ! gh api "repos/$GITHUB_REPOSITORY/releases/tags/$TAG" >/dev/null 2>erro.txt; then
      # Só começa do zero quando a release realmente não existe. Qualquer outra falha para aqui,
      # porque continuar com um banco vazio jogaria fora o histórico.
      grep -q "HTTP 404" erro.txt || { cat erro.txt; exit 1; }
      gh release create "$TAG" --title "Banco de dados" --latest=false \
        --notes "Cópias do banco com todo o histórico coletado. Criadas pela coleta automática; não apague a mais nova."
      semente
      exit 0
    fi
    newest=$(list | tail -n 1 || true)
    [ -n "$newest" ] || { semente; exit 0; }
    gh release download "$TAG" --pattern "$newest" --dir . --clobber
    zstd -d -q -f --rm "$newest" -o "$DB"
    echo "Banco restaurado de $newest ($(du -h "$DB" | cut -f1))"
    ;;
  enviar)
    name="rblx-$(date -u +%Y%m%d-%H%M%S).db.zst"
    zstd -T0 -10 -q -f data/copia.db -o "$name"
    gh release upload "$TAG" "$name"
    echo "Enviado $name ($(du -h "$name" | cut -f1))"
    # Ficam as 3 mais novas e a última de cada um dos 7 dias mais recentes.
    all=$(list)
    keep=$({ echo "$all" | tail -n 3; echo "$all" | awk -F- '{ last[$2] = $0 } END { for (d in last) print last[d] }' | sort | tail -n 7; } | sort -u)
    comm -23 <(echo "$all") <(echo "$keep") | while read -r old; do
      [ -n "$old" ] && gh release delete-asset "$TAG" "$old" --yes
    done
    ;;
  *) echo "Use: banco.sh baixar|enviar"; exit 2 ;;
esac
