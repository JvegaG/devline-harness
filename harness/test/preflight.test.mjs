import './isolate.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { changedLines } from '../bin/lib/added-lines.mjs';
import { bite as biteOnce, breakLine, pickBreaks, runTests } from '../bin/lib/bite.mjs';
import { gitleaksFindings } from '../bin/lib/gitleaks.mjs';
import { findSecrets } from '../bin/lib/secrets.mjs';
import { clean, createCli, createRepo } from './helpers.mjs';

let repo;
let cli;
beforeEach(() => { repo = createRepo(); cli = createCli(); });
afterEach(clean);

const preflight = () => cli.trust('preflight', '--dir', repo.dir, '--base', 'main');
const onBranch = () => repo.git('checkout', '-qb', 'feat/a');
// Partidos a propósito: enteros harían saltar el control sobre este mismo archivo.
const fake = (...parts) => parts.join('');

test('secretos: los encuentra sin enseñar su valor y corta la subida', () => {
  onBranch();
  const token = fake('ghp', '_', 'a1B2'.repeat(9));
  repo.commit('src/a.ts', `const x = 1;\nconst t = '${token}';\n`);
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /src\/a\.ts:2 token de GitHub/);
  assert.ok(!stdout.includes(token));
});

test('secretos: cada tipo, y los ejemplos no', () => {
  const kinds = (text, file = 'a.ts') => findSecrets({ added: [{ file, line: 1, text }], files: [file] }).secrets.map((s) => s.kind);
  const secrets = [
    fake('-----BEGIN ', 'OPENSSH PRIVATE KEY-----'), fake('sk-', 'ant-api03-', 'x9'.repeat(20)), fake('AKIA', 'ABCDEFGH12345678'),
    fake('postgres://', 'ana:', 'h4x0rs3cr3t', '@db.internal/x'), fake('api_key = "', 'a1b2c3d4e5f6g7h8i9j0k1', '"'), fake('npm', '_', 'a1B2'.repeat(9)),
  ];
  for (const text of secrets) assert.equal(kinds(text).length, 1, text.slice(0, 12));
  for (const text of ['postgres://user:password@localhost:5432/db', 'const token = process.env.API_TOKEN;', "password: 'changeme'", 'https://example.com/a:b@c', '`postgres://${user}:${password}@db`']) assert.deepEqual(kinds(text), [], text);
  assert.deepEqual(kinds('A=1', 'apps/hub/.env'), ['archivo .env real']);
  assert.deepEqual(kinds('A=1', 'apps/hub/.env.example'), []);
});

test('secretos: con prefijo, y sin comillas en un archivo de configuración', () => {
  const kinds = (text, file) => findSecrets({ added: [{ file, line: 1, text }], files: [file] }).secrets.length;
  const value = 'a1B2'.repeat(6);
  for (const text of [`DB_PASSWORD: "${value}"`, `clientSecret = '${value}'`, `  "access_token": "${value}",`]) assert.equal(kinds(text, 'src/a.ts'), 1, text.slice(0, 14));
  for (const text of [`password: ${value}`, `DB_PASSWORD=${value} # producción`]) assert.equal(kinds(text, 'deploy/prod.yaml'), 1, text.slice(0, 14));
  for (const text of [`AWS_SECRET_ACCESS_KEY: ${value}`, `SECRET_KEY_BASE=${value}`]) assert.equal(kinds(text, 'a.yml'), 1, text.slice(0, 14));
  assert.equal(kinds(`ENV DB_PASSWORD=${value}`, 'api/Dockerfile'), 1);
  assert.equal(kinds(`//registry.npmjs.org/:_authToken=${value}`, '.npmrc'), 1);
  assert.equal(kinds(`const clientSecret: string = '${value}';`, 'a.ts'), 1);
  assert.equal(kinds(fake('redis://', ':h4x0rs3cr3t', '@cache.internal'), 'a.ts'), 1);
  for (const text of [`process.env.JWT_SECRET ?? '${value}'`, `os.environ.get("JWT_SECRET", "${value}")`, `const token = \`${value}\`;`, `headers: { Authorization: 'Bearer ${value}' }`]) assert.equal(kinds(text, 'a.ts'), 1, text.slice(0, 30));
  assert.equal(kinds(`docker run -e POSTGRES_PASSWORD=${value} postgres`, 'LEEME.md'), 1);
  assert.equal(kinds(`      PGPASS: \${DB_PASSWORD:-${value}}`, 'compose.yml'), 1);
  assert.equal(kinds(`      POSTGRES_PASSWORD: \${PG:-${value}}`, 'compose.yml'), 1);
  for (const text of [`dbPass = '${value}'`, `smtpPass: '${value}'`, `passphrase: '${value}'`, `password: str = "${value}"`, `storePassword "${value}"`]) assert.equal(kinds(text, 'a.ts'), 1, text.slice(0, 16));
  assert.equal(kinds(`bypass: '${value}'`, 'a.ts'), 0);
  assert.equal(kinds(`SMTP_PASS=${value}`, 'deploy.sh'), 1);
  assert.equal(kinds(`password: ${value}`, 'notas.md'), 0);
  for (const text of ['password: ${DB_PASSWORD_2024_PROD}', 'max_tokens: 1234567890123456789', 'token_url: https://example.com/oauth2/token']) assert.equal(kinds(text, 'a.yaml'), 0, text);
});

test('secretos: una contraseña corta no corta la subida, pero se pide confirmarla', () => {
  const doubts = (text) => findSecrets({ added: [{ file: 'a.ts', line: 1, text }], files: ['a.ts'] }).toConfirm.map((d) => d.kind);
  assert.deepEqual(doubts(`const password = '${fake('Tomate', '88')}';`), ['contraseña corta']);
  for (const text of ["password: 'changeme'", 'const password = form.password2.value();', 'password: string;']) assert.deepEqual(doubts(text), [], text);
});

test('secretos: ve lo que un commit añadió y otro quitó, porque el push publica los dos', () => {
  onBranch();
  const sha = repo.commit('src/a.ts', `const t = '${fake('ghp', '_', 'a1B2'.repeat(9))}';\n`);
  repo.commit('src/a.ts', 'const t = 1;\n');
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, new RegExp(`src/a\\.ts:1 token de GitHub \\(commit ${sha.slice(0, 8)}\\)`));
});

test('gitleaks: suma lo que no ven los patrones propios, y si falta se dice', () => {
  const missing = () => { throw Object.assign(new Error('no está'), { code: 'ENOENT' }); };
  assert.equal(gitleaksFindings({ dir: '.', base: 'main', exec: missing }), null);
  const exec = (cmd, args) => writeFileSync(args[args.indexOf('--report-path') + 1], JSON.stringify([{ File: 'a.ts', StartLine: 3, RuleID: 'x', Commit: 'abcdef1234' }]));
  assert.deepEqual(gitleaksFindings({ dir: '.', base: 'main', exec }), [{ file: 'a.ts', line: 3, kind: 'x (gitleaks)', commit: 'abcdef12' }]);
  assert.throws(() => gitleaksFindings({ dir: '.', base: 'main', exec: () => { throw new Error('roto'); } }), /roto/);
});

test('preflight: no deja publicar si bite se cortó con una línea rota dentro', () => {
  onBranch();
  repo.commit('src/a.ts', 'x();\n');
  repo.write('.git/harness-bite.json', JSON.stringify({ path: 'src/a.ts', original: '', broken: '', mutant: '' }));
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /bite\.mjs se cortó/);
});

test('secretos: un .env que solo cambió de nombre también se publica', () => {
  repo.commit('config.sample', 'A=1\nB=2\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.git('mv', 'config.sample', '.env');
  repo.git('commit', '-qm', 'renombra');
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /\.env:1 archivo \.env real/);
});

test('secretos: tampoco se enseñan si están en el nombre de un archivo', () => {
  onBranch();
  const token = fake('ghp', '_', 'a1B2'.repeat(9));
  repo.commit(`${token}/.env`, 'A=1\n');
  const { status, stdout, stderr } = preflight();
  assert.equal(status, 2);
  assert.ok(!`${stdout}${stderr}`.includes(token));
  assert.match(stdout, /\[oculto\]\/\.env:1/);
});

test('reutilizar: cambiar una declaración no esconde una copia nueva en otro archivo', () => {
  repo.commit('src/a.ts', 'export function parse(v) {}\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.write('src/a.ts', 'export function parse(v, options) {}\n');
  repo.commit('src/b.ts', 'export function parse(v, options) {}\n');
  assert.match(preflight().stdout, /1 declaración\(es\) nueva\(s\); ⚠ 1 ya[\s\S]*parse \(src\/b\.ts:1\) ↔ src\/a\.ts:1/);
});

test('datos de red: avisa de IP y MAC reales, no de las de ejemplo ni de versiones', () => {
  const network = (text) => findSecrets({ added: [{ file: 'a.md', line: 1, text }], files: ['a.md'] }).toConfirm.map((n) => n.kind);
  assert.deepEqual(network('http://10.1.2.3:80 y a4:5e:60:c1:22:9f'), ['dirección IP', 'dirección MAC']);
  for (const text of ['127.0.0.1', '0.0.0.0', '192.0.2.7', 'v1.2.3', '1.2.3.4.5', 'aa:bb:cc:dd:ee:ff']) assert.deepEqual(network(text), [], text);
});

test('reutilizar: señala el mismo nombre y el mismo valor en otro sitio, no lo movido ni los tests', () => {
  repo.commit('src/old.ts', 'export function formatDate() {}\nexport function moved() {}\nexport const MAX_WAIT_MS = 45_000;\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.write('src/old.ts', 'export function formatDate() {}\nexport const MAX_WAIT_MS = 45_000;\n');
  repo.write('src/a.test.ts', 'function formatDate() {}\n');
  repo.commit('src/new.ts', 'export const formatDate = () => 1;\nexport function moved() {}\nconst TIME_LIMIT = 45_000;\nexport class Unique {}\n');
  const { status, stdout } = preflight();
  assert.equal(status, 0);
  assert.match(stdout, /3 declaración\(es\) nueva\(s\); ⚠ 2 ya/);
  assert.match(stdout, /formatDate \(src\/new\.ts:1\) ↔ src\/old\.ts:1 · mismo nombre/);
  assert.match(stdout, /TIME_LIMIT \(src\/new\.ts:3\) ↔ src\/old\.ts:2 · mismo valor/);
});

test('reutilizar: un nombre que ya usa medio repo es costumbre, no copia', () => {
  for (const n of [1, 2, 3]) repo.commit(`src/v${n}.ts`, 'const useStyles = 1;\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.commit('src/v4.ts', 'const useStyles = 1;\n');
  assert.match(preflight().stdout, /1 declaración\(es\) nueva\(s\), ninguna/);
});

test('reutilizar: un archivo con acentos no es copia de sí mismo, ni desde una subcarpeta', () => {
  onBranch();
  repo.commit('src/canción.ts', 'export function parse() {}\n');
  for (const dir of [repo.dir, join(repo.dir, 'src')]) assert.match(cli.trust('preflight', '--dir', dir, '--base', 'main').stdout, /ninguna con el nombre/);
});

test('reutilizar: dos copias nuevas entre sí salen una vez, y cada `main` es suyo', () => {
  onBranch();
  repo.write('src/a.ts', 'function parse() {}\nfunction main() {}\n');
  repo.commit('src/b.ts', 'function parse() {}\nfunction main() {}\n');
  const { stdout } = preflight();
  assert.match(stdout, /2 declaración\(es\) nueva\(s\); ⚠ 1 ya/);
});

test('tamaño: pasar el techo sale con 2', () => {
  onBranch();
  repo.commit('src/a.ts', 'x();\n'.repeat(801));
  assert.equal(preflight().status, 2);
  const size = cli.trust('size', '--dir', repo.dir);
  assert.equal(size.status, 2);
  assert.match(size.stdout, /líneas reales/);
});

test('diff: una línea que empieza por «++» o «--» no se confunde con la cabecera', () => {
  const { added, removed } = changedLines('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1,2 @@\n--- viejo\n+++ nuevo\n+dos\n');
  assert.deepEqual(added, [{ file: 'a', line: 1, text: '++ nuevo' }, { file: 'a', line: 2, text: 'dos' }]);
  assert.deepEqual(removed, [{ file: 'a', text: '-- viejo' }]);
});

const bite = (...extra) => cli.run('bite.mjs', '--dir', repo.dir, '--base', 'main', '--test', 'node check.test.mjs', ...extra);

test('bite: distingue la prueba que nota la rotura de la que no, y deja el código igual', () => {
  repo.commit('check.test.mjs', "import { isAdult } from './age.mjs';\nif (isAdult(30) !== true || isAdult(5) !== false) process.exit(1);\n");
  onBranch();
  const source = 'export function isAdult(age) {\n  return age >= 18;\n}\n';
  repo.commit('age.mjs', source);
  const weak = bite();
  assert.equal(weak.status, 2, weak.stderr);
  assert.match(weak.stdout, /notan 0 de 1[\s\S]*age\.mjs:2 límite corrido/);
  assert.equal(repo.read('age.mjs'), source);
  repo.commit('check.test.mjs', "import { isAdult } from './age.mjs';\nif (isAdult(18) !== true || isAdult(17) !== false) process.exit(1);\n");
  assert.equal(bite().status, 0);
});

const AGE = 'export function isAdult(age) {\n  return age >= 18;\n}\n';

test('bite: si no se sabe si la prueba falló, no cuenta como notada', () => {
  assert.equal(runTests({ dir: repo.dir, command: 'sleep 5', timeoutSeconds: 0.1 }), 'inconclusive');
  assert.equal(runTests({ dir: repo.dir, command: 'exit 3', timeoutSeconds: 5 }), 'fail');
  assert.equal(runTests({ dir: repo.dir, command: 'true', timeoutSeconds: 5 }), 'pass');
});

test('bite: que no compile no es que una prueba lo note', () => {
  const fails = (text) => runTests({ dir: repo.dir, command: `echo '${text}' >&2; exit 1`, timeoutSeconds: 5 });
  assert.equal(fails("a.ts:3:5 - error TS18047: user is possibly null"), 'uncompiled');
  assert.equal(fails('error[E0308]: mismatched types'), 'uncompiled');
  assert.equal(fails('SyntaxError: /src/a.tsx: Unexpected token (3:1)'), 'uncompiled');
  assert.equal(fails('SyntaxError: Unexpected token in JSON at position 0'), 'fail');
  assert.equal(fails('expected 1 to be 2'), 'fail');
});

const change = (text, broken) => ({ file: 'age.mjs', line: 2, text, broken });

test('bite: una rotura que ni compila no se cuenta', () => {
  repo.write('age.mjs', AGE);
  assert.equal(biteOnce({ dir: repo.dir, change: change('  return age >= 18;', '  return age >= ;'), run: () => assert.fail('no debe probar'), backup: join(repo.dir, 'copia') }), 'invalid');
  assert.equal(repo.read('age.mjs'), AGE);
});

test('bite: no pisa lo que alguien guardó mientras corrían las pruebas', () => {
  repo.write('age.mjs', AGE);
  const run = () => { repo.write('age.mjs', 'trabajo de otro\n'); return 'fail'; };
  assert.throws(() => biteOnce({ dir: repo.dir, change: change('  return age >= 18;', '  return age > 18;'), run, backup: join(repo.dir, 'copia') }), /cambió mientras se probaba/);
  assert.equal(repo.read('age.mjs'), 'trabajo de otro\n');
});

test('bite: tampoco cuenta una rotura ilegible en TypeScript o Python', () => {
  for (const [file, text, broken] of [['a.ts', 'const a: number = 1;', 'const a: number = ;'], ['a.py', 'a = 1', 'a = = 1']]) {
    repo.write(file, text);
    assert.equal(biteOnce({ dir: repo.dir, change: { file, line: 1, text, broken }, run: () => 'fail', backup: join(repo.dir, 'copia') }), 'invalid', file);
  }
  repo.write('a.js', 'const v = <b>{a === b}</b>;');
  assert.equal(biteOnce({ dir: repo.dir, change: { file: 'a.js', line: 1, text: 'const v = <b>{a === b}</b>;', broken: 'const v = <b>{a !== b}</b>;' }, run: () => 'fail', backup: join(repo.dir, 'copia') }), 'noticed');
});

test('bite: si tras un corte alguien editó el archivo, avisa y no pierde la copia', () => {
  repo.commit('age.mjs', AGE);
  const broken = AGE.replace('>=', '>');
  const copy = JSON.stringify({ path: join(repo.dir, 'age.mjs'), original: AGE, broken, mutant: '  return age > 18;' });
  repo.write('.git/harness-bite.json', copy);
  repo.write('age.mjs', `${broken}// nota\n`);
  assert.match(bite().stderr, /sigue dentro la línea rota «return age > 18;»/);
  assert.equal(repo.read('.git/harness-bite.json'), copy);
  repo.git('checkout', '-q', 'age.mjs');
  assert.doesNotMatch(bite().stderr, /sigue dentro/);
});

test('bite: si la ejecución anterior se cortó, primero devuelve el archivo a como estaba', () => {
  repo.commit('check.test.mjs', "import { isAdult } from './age.mjs';\nif (isAdult(18) !== true) process.exit(1);\n");
  onBranch();
  repo.commit('age.mjs', AGE);
  const broken = AGE.replace('>=', '>');
  repo.write('age.mjs', broken);
  repo.write('.git/harness-bite.json', JSON.stringify({ path: join(repo.dir, 'age.mjs'), original: AGE, broken }));
  const { status, stdout, stderr } = bite();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /se cortó: .*age\.mjs vuelve a estar como antes/);
  assert.equal(repo.read('age.mjs'), AGE);
});

test('bite: --paths limita qué se rompe', () => {
  repo.commit('check.test.mjs', '');
  onBranch();
  repo.write('b/uno.mjs', 'export const x = 1 === 1;\n');
  repo.commit('a/dos.mjs', 'export const x = 1 === 1;\n');
  const { stdout } = bite('--paths', 'a');
  assert.match(stdout, /notan 0 de 1[\s\S]*a\/dos\.mjs/);
});

test('bite: no empieza con cambios sin guardar ni con las pruebas en rojo', () => {
  repo.commit('check.test.mjs', 'process.exit(1);\n');
  onBranch();
  repo.commit('a.mjs', 'if (a) b();\n');
  assert.match(bite().stderr, /ya fallan/);
  repo.write('a.mjs', 'if (a) c();\n');
  assert.match(bite().stderr, /sin commitear/);
  assert.equal(repo.read('a.mjs'), 'if (a) c();\n');
});

test('bite: qué rompe en cada línea y cómo reparte el tope', () => {
  assert.equal(breakLine('  if (ready) {').broken, '  if (!(ready)) {');
  assert.equal(breakLine('if (ready(a)) send();').broken, 'if (!(ready(a))) send();');
  assert.equal(breakLine('  if (a('), null);
  assert.equal(breakLine("if (s === ')') f();").broken, "if (!(s === ')')) f();");
  assert.equal(breakLine('if (a or b):', 'x.py').broken, 'if (not (a or b)):');
  assert.equal(breakLine('  return a === b;').broken, '  return a !== b;');
  assert.equal(breakLine('  save(user);').broken, '  ;');
  assert.equal(breakLine('  process.exitCode = 2;').broken, '  process.exitCode = 0;');
  assert.equal(breakLine('process.exit(0);').broken, 'process.exit(1);');
  assert.equal(breakLine('const f = (a) => a;'), null);
  assert.equal(breakLine("import { a } from 'b';"), null);
  assert.equal(breakLine('// a === b'), null);
  const rows = ['a.ts', 'a.ts', 'a.ts', 'b.ts', 'c.test.ts'].map((file, i) => ({ file, line: i + 1, text: 'x === y' }));
  const picked = pickBreaks(rows, { max: 2, isTest: (file) => file.includes('.test.') });
  assert.deepEqual(picked.map(({ file, line }) => [file, line]), [['a.ts', 2], ['b.ts', 4]]);
});
