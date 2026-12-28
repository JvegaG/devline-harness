#!/usr/bin/env bash
# Lanza una tarea de GPT (Codex) y dice si GPT confirmó que la terminó, sin que Claude lea el log.
# uso: gpt.sh <etiqueta> <dir-trabajo> <write|review|read> <low|medium|high> <fichero-prompt>
#   write   implementa; se le añaden harness/principles.md y contracts/write.md
#   review  revisa un PR; se le añade el encargo completo de agents/reviewer.md
#   read    solo lectura, con el prompt tal cual
# Deja el informe de GPT en .harness-out/<etiqueta>.json y el estado en .harness-out/<etiqueta>.delivery.json.
# Sale con 0 solo si GPT terminó; 4 sin cuota (imprime CUOTA), 5 sin confirmar, 6 a medias, 7 si falló.
set -uo pipefail
label="$1"; mode="$3"; effort="$4"
workdir=$(cd "$2" && pwd) || exit 1
case "$5" in /*) prompt_file="$5" ;; *) prompt_file="$PWD/$5" ;; esac
here=$(cd "$(dirname "$(realpath "$0")")" && pwd); harness="$here/.."
case "$mode" in write|review|read) ;; *) echo "gpt.sh: modo «$mode» desconocido (write, review o read)" >&2; exit 1 ;; esac
[ -r "$prompt_file" ] || { node "$here/lib/gpt-delivery.mjs" forget "$workdir" "$label"; echo "gpt.sh: no se puede leer $prompt_file" >&2; exit 1; }

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then . "$NVM_DIR/nvm.sh" >/dev/null; nvm use 24 >/dev/null 2>&1 || true; fi
codex_dir="${HARNESS_CODEX_DIR:-$HOME/.claude/plugins/cache/openai-codex/codex}"
companion=$(ls -d "$codex_dir"/*/scripts/codex-companion.mjs 2>/dev/null | sort -V | tail -1)

cd "$workdir" || exit 1
mkdir -p .harness-out
if common=$(git rev-parse --git-common-dir 2>/dev/null); then
  mkdir -p "$common/info"
  grep -qx '.harness-out/' "$common/info/exclude" 2>/dev/null || echo '.harness-out/' >> "$common/info/exclude"
fi

# Sin el plugin de Codex (otra máquina, la nube) se responde como sin cuota: las skills siguen solo con Claude.
if [ -z "$companion" ]; then node "$here/lib/gpt-delivery.mjs" absent "$workdir" "$label" "$mode"; echo "CUOTA"; exit 4; fi

# El encargo va en un archivo: como argumento, uno largo no cabe y Codex ni arranca.
request=$(mktemp); answer=$(mktemp); trap 'rm -f "$request" "$answer"' EXIT
without_frontmatter() { awk 'NR==1 && /^---$/ {skip=1; next} skip && /^---$/ {skip=0; next} !skip' "$1"; }
{
  printf '[%s]\n' "$label"; cat "$prompt_file"
  case "$mode" in
    write) printf '\n\n'; cat "$harness/principles.md"; printf '\n\n'; cat "$harness/contracts/write.md" ;;
    review) printf '\n\n'; without_frontmatter "$harness/../agents/reviewer.md"; printf '\n\n'; cat "$harness/security.md"; printf '\n\n'; cat "$harness/rubric.md"; printf '\n\n'; cat "$harness/contracts/review-readonly.md" ;;
  esac
} > "$request" || exit 1

# Revisar y juzgar con el modelo más capaz; escribir con el rápido. GPT_MODEL lo sobrescribe.
write_flag=""; model="${GPT_MODEL:-gpt-6.2-astra}"
if [ "$mode" = "write" ]; then write_flag="--write"; model="${GPT_MODEL:-gpt-6.2-sol}"; fi
logdir="$HOME/.cache/devline-harness"; mkdir -p "$logdir" || exit 1
log="$logdir/gpt-${label//[^A-Za-z0-9_-]/_}.log"
echo "=== GPT ($model) · $label · $(date '+%F %T') ===" > "$log"
echo "$log"

node "$here/lib/gpt-delivery.mjs" start "$workdir" "$label" "$mode" "$$" || exit 1
# El log se comparte por etiqueta y dos repos pueden usar la misma a la vez: la respuesta se lee de un archivo propio.
node "$companion" task $write_flag --fresh --model "$model" --effort "$effort" --prompt-file "$request" 2>&1 | tee -a "$log" > "$answer"
node "$here/lib/gpt-delivery.mjs" finish "$workdir" "$label" "${PIPESTATUS[0]}" "$answer"
