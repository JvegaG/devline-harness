import { basename } from 'node:path';

// Vale con cualquier prefijo: DB_PASSWORD, clientSecret, spring.datasource.password, AWS_SECRET_ACCESS_KEY.
const PASSWORD = '(?:password|passphrase|passwd|pwd|(?<!by|com|tres)pass)';
// `=`, `:`, y el valor por defecto de una variable: `?? '…'`, `|| '…'`, `get("X", "…")`; en Gradle, solo un espacio.
const GIVES = '\\s*(?:[:=]|\\?\\?=?|\\|\\|=?|,|\\s(?=["\']))\\s*';
const TYPED = '(?:\\s*\\??:\\s*str(?:ing)?)?';
const NAMED = `(?:api[_-]?key|secret(?:[_-]?(?:access[_-]?)?key(?:[_-]?base)?)?|private[_-]?key|token|${PASSWORD})\\b["\']?${TYPED}`;
const VALUE = '(?=[^"\'\\s]*\\d)(?=[^"\'\\s]*[A-Za-z])[A-Za-z0-9+/_=.!@#%^&*-]{16,}';
const CONFIG_FILE = /\.(?:ya?ml|env|properties|ini|toml|conf|cfg|tfvars|sh)$|(?:^|\/)(?:\.env|\.npmrc$|\.pypirc$|[^/]*Dockerfile)/;
const UNQUOTED = new RegExp(`${NAMED}${GIVES}${VALUE}\\s*(?:#.*)?$`, 'i');

const SECRETS = [
  ['clave privada', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/],
  ['token de GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['clave de Anthropic u OpenAI', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/],
  ['clave de AWS', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['clave de Google', /\bAIza[A-Za-z0-9_-]{35}/],
  ['token de Slack', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['token de npm', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['clave de pago', /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}|\bpdl_live_[A-Za-z0-9_]{16,}/],
  ['token JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['contraseña en una URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`$<{]*:(?!(?:password|contraseña|pass|postgres|secret|user|test|x+|\*+)@)[^\s@'"`$<{]{6,}@(?!(?:localhost|127\.0\.0\.1)\b)/i],
  ['secreto escrito en el código', new RegExp(`${NAMED}${GIVES}(["'\`])${VALUE}\\1`, 'i')],
  // En una orden o en compose, en cualquier archivo: `-e DB_PASSWORD=…`, `${DB_PASSWORD:-…}`.
  ['secreto en una variable de entorno', new RegExp(`\\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASS|PWD|SECRET(?:_KEY)?|TOKEN|API_KEY|ACCESS_KEY)(?:=|:-|:\\s*\\$\\{\\w+:-)${VALUE}`)],
  ['credencial en una cabecera', /\bauthorization\b["']?\s*[:=,]\s*["'`]?(?:bearer|basic)\s+(?=[^"'`\s]*\d)[A-Za-z0-9._~+/=-]{16,}/i],
];

// Una contraseña corta no se distingue de la de un ejemplo: se avisa y lo confirma quien publica.
const SHORT_PASSWORD = new RegExp(`${PASSWORD}\\b["']?${TYPED}${GIVES}(["'\`]?)(?=[^"'\\s]*\\d)(?=[^"'\\s]*[A-Za-z])[A-Za-z0-9+/_=.!@#%^&*-]{6,}\\1\\s*(?:[,;)}#]|$)`, 'i');

const DOCUMENTED_IP = /^(?:0\.|127\.|255\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/;
const IP = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g;
const MAC = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi;
const EXAMPLE_MAC = /^(?:00[:-]){5}|^(?:aa|ff|00)([:-](?:aa|bb|cc|dd|ee|ff|00|11|22|33|44|55)){5}$/i;
const ENV_FILE = /^\.env(?:\.|$)/;

function networkData(text) {
  const ips = (text.match(IP) ?? []).filter((ip) => !DOCUMENTED_IP.test(ip));
  const macs = (text.match(MAC) ?? []).filter((mac) => !EXAMPLE_MAC.test(mac));
  return [...(ips.length ? ['dirección IP'] : []), ...(macs.length ? ['dirección MAC'] : [])];
}

function secretKinds(file, text) {
  const kinds = SECRETS.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
  return !kinds.length && CONFIG_FILE.test(file ?? '') && UNQUOTED.test(text) ? ['secreto en un archivo de configuración'] : kinds;
}

const hidesSecret = (path) => SECRETS.some(([, pattern]) => pattern.test(path)) || networkData(path).length > 0;

/** La ruta también sale por pantalla: si lleva un secreto o una dirección, se enseña sin ellos. */
export const safePath = (path) => String(path).split('/').map((part) => (hidesSecret(part) ? '[oculto]' : part)).join('/');

/** Secretos, y lo que podría serlo, que un push publicaría. Dice dónde y de qué tipo, nunca el valor. */
export function findSecrets({ added, files }) {
  const envFiles = files.filter((file) => ENV_FILE.test(basename(file)) && !file.endsWith('.example')).map((file) => ({ file, line: 1, kind: 'archivo .env real' }));
  const named = files.filter(hidesSecret).map((file) => ({ file, line: 1, kind: 'secreto o dirección en el nombre' }));
  const secrets = [...named, ...added.flatMap(({ file, line, text, commit }) => secretKinds(file, text).map((kind) => ({ file, line, kind, commit })))];
  const doubts = (file, text) => [...networkData(text), ...(SHORT_PASSWORD.test(text) && !secretKinds(file, text).length ? ['contraseña corta'] : [])];
  const toConfirm = added.flatMap(({ file, line, text, commit }) => doubts(file, text).map((kind) => ({ file, line, kind, commit })));
  return { secrets: [...envFiles, ...secrets], toConfirm };
}
