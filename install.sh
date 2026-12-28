#!/usr/bin/env bash
# Instala el harness en ~/.claude: enlaza skills, agentes y harness a este clon,
# registra el hook que congela los tests y comprueba las dependencias.
# Se puede repetir sin riesgo. Uso: bash install.sh
set -euo pipefail

src="$(cd "$(dirname "$0")" && pwd -P)"
dest="$HOME/.claude"
stamp="$(date +%Y%m%d-%H%M%S)"
ok() { printf '  ✓ %s\n' "$1"; }
warn() { printf '  ⚠ %s\n' "$1"; }

if [ "$src" = "$(cd "$dest" 2>/dev/null && pwd -P)" ]; then
  echo "El clon no puede ser ~/.claude: clónalo en otra carpeta y vuelve a lanzar install.sh desde ahí." >&2
  exit 1
fi

# Claude orquesta y es el único obligatorio: sin él no hay quien use las skills.
# Dentro de una sesión suya (CLAUDECODE) el programa puede no estar en el PATH.
if [ -z "${CLAUDECODE:-}" ] && ! command -v claude >/dev/null; then
  echo "Falta Claude Code, que es quien orquesta: instálalo (https://code.claude.com/docs) y vuelve a lanzar install.sh." >&2
  exit 1
fi

link() {
  local from="$1" to="$2"
  if [ "$from" -ef "$to" ]; then return; fi
  if [ -e "$to" ] || [ -L "$to" ]; then mv "$to" "$to.bak-$stamp"; warn "existía $to: guardado como $to.bak-$stamp"; fi
  ln -s "$from" "$to"
}

echo "Harness de agentes → $dest"
mkdir -p "$dest/skills" "$dest/agents"
for skill in forge polish land calibrate; do link "$src/skills/$skill" "$dest/skills/$skill"; done
for agent in "$src"/agents/*.md; do link "$agent" "$dest/agents/$(basename "$agent")"; done
link "$src/harness" "$dest/harness"
ok "skills, agentes y harness enlazados a $src"

data="${HARNESS_DATA_DIR:-.local/share/devline-harness}"
case "$data" in /*) ;; *) data="$HOME/$data" ;; esac
mkdir -p "$data/ledger" "$data/lessons" "$data/profiles"
chmod 700 "$data"
ok "tus mediciones, lecciones y perfiles: $data"

node - "$dest/settings.json" "$stamp" <<'JS'
const fs = require('fs');
const [file, stamp] = process.argv.slice(2);
const command = 'bash ~/.claude/harness/bin/protect-tests.sh';
const settings = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const pre = ((settings.hooks ??= {}).PreToolUse ??= []);
if (pre.some((h) => (h.hooks ?? []).some((x) => x.command === command))) {
  console.log('  ✓ hook protect-tests ya registrado');
} else {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-${stamp}`);
  pre.push({ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command }] });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  console.log('  ✓ hook protect-tests registrado en settings.json');
}
JS

echo "Dependencias"
# 22.13 trae stripTypeScriptTypes, con el que bite descarta roturas que no compilan.
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)' && ok "node $(node -v)" || warn "node $(node -v): hace falta 22.13 o más"
command -v git >/dev/null && ok "git" || warn "falta git"
command -v python3 >/dev/null && ok "python3 (lo usa el hook)" || warn "falta python3: el hook no podrá congelar los tests"
command -v gitleaks >/dev/null && ok "gitleaks (segunda mirada a los secretos)" || warn "falta gitleaks: preflight busca secretos solo con sus patrones propios"
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then ok "gh con sesión iniciada"; else warn "gh sin instalar o sin sesión: /land y el sweep lo necesitan (gh auth login)"; fi
echo "Proveedores (Claude orquesta siempre; los demás son opcionales)"
node "$dest/harness/bin/trust.mjs" quota | sed 's/^/  /' || true

echo "Tests"
scratch="$(mktemp -d)"; trap 'rm -rf "$scratch"' EXIT
if (cd "$dest/harness" && env -u HARNESS_LEDGER -u HARNESS_POLICY HARNESS_DATA_DIR="$scratch" node --test test/*.test.mjs >/dev/null 2>&1); then ok "tests del harness en verde"; else warn "fallan tests: cd ~/.claude/harness && node --test test/*.test.mjs"; fi
echo "Listo. Abre claude y usa /forge, /land, /polish o /calibrate."
