import { basename } from 'node:path';

// Works with any prefix: DB_PASSWORD, clientSecret, spring.datasource.password, AWS_SECRET_ACCESS_KEY.
const PASSWORD = '(?:password|passphrase|passwd|pwd|(?<!by|com|tres)pass)';
// `=`, `:`, and the default value of a variable: `?? '…'`, `|| '…'`, `get("X", "…")`; in Gradle, just a space.
const GIVES = '\\s*(?:[:=]|\\?\\?=?|\\|\\|=?|,|\\s(?=["\']))\\s*';
const TYPED = '(?:\\s*\\??:\\s*str(?:ing)?)?';
const NAMED = `(?:api[_-]?key|secret(?:[_-]?(?:access[_-]?)?key(?:[_-]?base)?)?|private[_-]?key|token|${PASSWORD})\\b["\']?${TYPED}`;
const VALUE = '(?=[^"\'\\s]*\\d)(?=[^"\'\\s]*[A-Za-z])[A-Za-z0-9+/_=.!@#%^&*-]{16,}';
const CONFIG_FILE = /\.(?:ya?ml|env|properties|ini|toml|conf|cfg|tfvars|sh)$|(?:^|\/)(?:\.env|\.npmrc$|\.pypirc$|[^/]*Dockerfile)/;
const UNQUOTED = new RegExp(`${NAMED}${GIVES}${VALUE}\\s*(?:#.*)?$`, 'i');

const SECRETS = [
  ['private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['Anthropic or OpenAI key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/],
  ['AWS key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google key', /\bAIza[A-Za-z0-9_-]{35}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['payment key', /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}|\bpdl_live_[A-Za-z0-9_]{16,}/],
  ['JWT token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['password in a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`$<{]*:(?!(?:password|contraseña|pass|postgres|secret|user|test|x+|\*+)@)[^\s@'"`$<{]{6,}@(?!(?:localhost|127\.0\.0\.1)\b)/i],
  ['secret written in the code', new RegExp(`${NAMED}${GIVES}(["'\`])${VALUE}\\1`, 'i')],
  // In a command or in compose, in any file: `-e DB_PASSWORD=…`, `${DB_PASSWORD:-…}`.
  ['secret in an environment variable', new RegExp(`\\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASS|PWD|SECRET(?:_KEY)?|TOKEN|API_KEY|ACCESS_KEY)(?:=|:-|:\\s*\\$\\{\\w+:-)${VALUE}`)],
  ['credential in a header', /\bauthorization\b["']?\s*[:=,]\s*["'`]?(?:bearer|basic)\s+(?=[^"'`\s]*\d)[A-Za-z0-9._~+/=-]{16,}/i],
];

// A short password cannot be told apart from an example: warn, and whoever publishes confirms it.
const SHORT_PASSWORD = new RegExp(`${PASSWORD}\\b["']?${TYPED}${GIVES}(["'\`]?)(?=[^"'\\s]*\\d)(?=[^"'\\s]*[A-Za-z])[A-Za-z0-9+/_=.!@#%^&*-]{6,}\\1\\s*(?:[,;)}#]|$)`, 'i');

const DOCUMENTED_IP = /^(?:0\.|127\.|255\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/;
const IP = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g;
const MAC = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi;
const EXAMPLE_MAC = /^(?:00[:-]){5}|^(?:aa|ff|00)([:-](?:aa|bb|cc|dd|ee|ff|00|11|22|33|44|55)){5}$/i;
const ENV_FILE = /^\.env(?:\.|$)/;

function networkData(text) {
  const ips = (text.match(IP) ?? []).filter((ip) => !DOCUMENTED_IP.test(ip));
  const macs = (text.match(MAC) ?? []).filter((mac) => !EXAMPLE_MAC.test(mac));
  return [...(ips.length ? ['IP address'] : []), ...(macs.length ? ['MAC address'] : [])];
}

function secretKinds(file, text) {
  const kinds = SECRETS.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
  return !kinds.length && CONFIG_FILE.test(file ?? '') && UNQUOTED.test(text) ? ['secret in a configuration file'] : kinds;
}

const hidesSecret = (path) => SECRETS.some(([, pattern]) => pattern.test(path)) || networkData(path).length > 0;

/** The path is printed too: if it holds a secret or an address, it is shown without them. */
export const safePath = (path) => String(path).split('/').map((part) => (hidesSecret(part) ? '[hidden]' : part)).join('/');

/** Secrets, and what could be one, that a push would publish. Says where and of what kind, never the value. */
export function findSecrets({ added, files }) {
  const envFiles = files.filter((file) => ENV_FILE.test(basename(file).trim()) && !file.trim().endsWith('.example')).map((file) => ({ file, line: 1, kind: 'real .env file' }));
  const named = files.filter(hidesSecret).map((file) => ({ file, line: 1, kind: 'secret or address in the name' }));
  const secrets = [...named, ...added.flatMap(({ file, line, text, commit }) => secretKinds(file, text).map((kind) => ({ file, line, kind, commit })))];
  const doubts = (file, text) => [...networkData(text), ...(SHORT_PASSWORD.test(text) && !secretKinds(file, text).length ? ['short password'] : [])];
  const toConfirm = added.flatMap(({ file, line, text, commit }) => doubts(file, text).map((kind) => ({ file, line, kind, commit })));
  return { secrets: [...envFiles, ...secrets], toConfirm };
}
