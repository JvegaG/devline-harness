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
// Split on purpose: whole, they would trigger the check on this very file.
const fake = (...parts) => parts.join('');

test('secrets: finds them without showing their value and stops the push', () => {
  onBranch();
  const token = fake('ghp', '_', 'a1B2'.repeat(9));
  repo.commit('src/a.ts', `const x = 1;\nconst t = '${token}';\n`);
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /src\/a\.ts:2 GitHub token/);
  assert.ok(!stdout.includes(token));
});

test('secrets: each kind, and not the examples', () => {
  const kinds = (text, file = 'a.ts') => findSecrets({ added: [{ file, line: 1, text }], files: [file] }).secrets.map((s) => s.kind);
  const secrets = [
    fake('-----BEGIN ', 'OPENSSH PRIVATE KEY-----'), fake('sk-', 'ant-api03-', 'x9'.repeat(20)), fake('AKIA', 'ABCDEFGH12345678'),
    fake('postgres://', 'ana:', 'h4x0rs3cr3t', '@db.internal/x'), fake('api_key = "', 'a1b2c3d4e5f6g7h8i9j0k1', '"'), fake('npm', '_', 'a1B2'.repeat(9)),
  ];
  for (const text of secrets) assert.equal(kinds(text).length, 1, text.slice(0, 12));
  for (const text of ['postgres://user:password@localhost:5432/db', 'const token = process.env.API_TOKEN;', "password: 'changeme'", 'https://example.com/a:b@c', '`postgres://${user}:${password}@db`']) assert.deepEqual(kinds(text), [], text);
  assert.deepEqual(kinds('A=1', 'apps/hub/.env'), ['real .env file']);
  assert.deepEqual(kinds('A=1', 'apps/hub/.env.example'), []);
});

test('secrets: with a prefix, and without quotes in a configuration file', () => {
  const kinds = (text, file) => findSecrets({ added: [{ file, line: 1, text }], files: [file] }).secrets.length;
  const value = 'a1B2'.repeat(6);
  for (const text of [`DB_PASSWORD: "${value}"`, `clientSecret = '${value}'`, `  "access_token": "${value}",`]) assert.equal(kinds(text, 'src/a.ts'), 1, text.slice(0, 14));
  for (const text of [`password: ${value}`, `DB_PASSWORD=${value} # production`]) assert.equal(kinds(text, 'deploy/prod.yaml'), 1, text.slice(0, 14));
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
  assert.equal(kinds(`password: ${value}`, 'notes.md'), 0);
  for (const text of ['password: ${DB_PASSWORD_2024_PROD}', 'max_tokens: 1234567890123456789', 'token_url: https://example.com/oauth2/token']) assert.equal(kinds(text, 'a.yaml'), 0, text);
});

test('secrets: a short password does not stop the push, but it has to be confirmed', () => {
  const doubts = (text) => findSecrets({ added: [{ file: 'a.ts', line: 1, text }], files: ['a.ts'] }).toConfirm.map((d) => d.kind);
  assert.deepEqual(doubts(`const password = '${fake('Tomate', '88')}';`), ['short password']);
  for (const text of ["password: 'changeme'", 'const password = form.password2.value();', 'password: string;']) assert.deepEqual(doubts(text), [], text);
});

test('secrets: sees what one commit added and another removed, because the push publishes both', () => {
  onBranch();
  const sha = repo.commit('src/a.ts', `const t = '${fake('ghp', '_', 'a1B2'.repeat(9))}';\n`);
  repo.commit('src/a.ts', 'const t = 1;\n');
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, new RegExp(`src/a\\.ts:1 GitHub token \\(commit ${sha.slice(0, 8)}\\)`));
});

test('gitleaks: adds what our own patterns miss, and if it is not there it says so', () => {
  const missing = () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); };
  assert.equal(gitleaksFindings({ dir: '.', base: 'main', exec: missing }), null);
  const exec = (cmd, args) => writeFileSync(args[args.indexOf('--report-path') + 1], JSON.stringify([{ File: 'a.ts', StartLine: 3, RuleID: 'x', Commit: 'abcdef1234' }]));
  assert.deepEqual(gitleaksFindings({ dir: '.', base: 'main', exec }), [{ file: 'a.ts', line: 3, kind: 'x (gitleaks)', commit: 'abcdef12' }]);
  assert.throws(() => gitleaksFindings({ dir: '.', base: 'main', exec: () => { throw new Error('broken'); } }), /broken/);
});

test('preflight: does not let you publish if bite was cut with a broken line inside', () => {
  onBranch();
  repo.commit('src/a.ts', 'x();\n');
  repo.write('.git/harness-bite.json', JSON.stringify({ path: 'src/a.ts', original: '', broken: '', mutant: '' }));
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /devline bite was cut/);
});

test('secrets: a .env that was only renamed is published too', () => {
  repo.commit('config.sample', 'A=1\nB=2\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.git('mv', 'config.sample', '.env');
  repo.git('commit', '-qm', 'renombra');
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /\.env:1 real \.env file/);
});

test('secrets: not shown either when they are in the name of a file', () => {
  onBranch();
  const token = fake('ghp', '_', 'a1B2'.repeat(9));
  repo.commit(`${token}/.env`, 'A=1\n');
  const { status, stdout, stderr } = preflight();
  assert.equal(status, 2);
  assert.ok(!`${stdout}${stderr}`.includes(token));
  assert.match(stdout, /\[hidden\]\/\.env:1/);
});

test('preflight preserves a leading space in the path to an empty .env backup', () => {
  onBranch();
  repo.commit(' config/.env.backup', '');
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /^  -  config\/\.env\.backup:1 real \.env file$/m);
});

for (const name of [' .env', '.env ']) {
  test(`preflight warns about "${name}", an .env with a space`, () => {
    onBranch();
    repo.commit(name, '');
    const { status, stdout } = preflight();
    assert.equal(status, 2);
    assert.match(stdout, /real \.env file/);
  });
}

const unsearched = /⚠[^\n]*(?:binary|secrets)/i;

test('secrets: warns that nobody searched a file git treats as binary', () => {
  repo.commit('.gitattributes', '*.dat -diff\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.commit('src/blob.dat', 'x\n');
  const { stdout } = preflight();
  assert.match(stdout, unsearched);
  assert.match(stdout, /src\/blob\.dat/);
});

test('secrets: no binary warning when git shows every file', () => {
  onBranch();
  repo.commit('src/blob.dat', 'x\n');
  assert.doesNotMatch(preflight().stdout, unsearched);
});

test('secrets: finds them in a file whose name has quotes, under its real name', () => {
  onBranch();
  repo.commit('src/a"b.ts', `const t = '${fake('ghp', '_', 'a1B2'.repeat(9))}';\n`);
  const { status, stdout } = preflight();
  assert.equal(status, 2);
  assert.match(stdout, /src\/a"b\.ts:1 GitHub token/);
});

test('secrets: a tag called origin/main does not hide what came before it', () => {
  onBranch();
  repo.commit('src/a.ts', `const key = '${fake('AKIA', 'ABCDEFGH12345678')}';\n`);
  repo.git('tag', 'origin/main');
  repo.commit('src/b.ts', 'const b = 1;\n');
  const { status, stdout } = cli.trust('preflight', '--dir', repo.dir, '--base', 'origin/main');
  assert.equal(status, 2);
  assert.match(stdout, /src\/a\.ts:1 /);
});

test('reuse: changing a declaration does not hide a new copy in another file', () => {
  repo.commit('src/a.ts', 'export function parse(v) {}\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.write('src/a.ts', 'export function parse(v, options) {}\n');
  repo.commit('src/b.ts', 'export function parse(v, options) {}\n');
  assert.match(preflight().stdout, /1 new declaration\(s\); ⚠ 1 already[\s\S]*parse \(src\/b\.ts:1\) ↔ src\/a\.ts:1/);
});

test('network data: warns about real IP and MAC addresses, not example ones or versions', () => {
  const network = (text) => findSecrets({ added: [{ file: 'a.md', line: 1, text }], files: ['a.md'] }).toConfirm.map((n) => n.kind);
  assert.deepEqual(network('http://10.1.2.3:80 and a4:5e:60:c1:22:9f'), ['IP address', 'MAC address']);
  for (const text of ['127.0.0.1', '0.0.0.0', '192.0.2.7', 'v1.2.3', '1.2.3.4.5', 'aa:bb:cc:dd:ee:ff']) assert.deepEqual(network(text), [], text);
});

test('reuse: points out the same name and the same value elsewhere, not what was moved or the tests', () => {
  repo.commit('src/old.ts', 'export function formatDate() {}\nexport function moved() {}\nexport const MAX_WAIT_MS = 45_000;\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.write('src/old.ts', 'export function formatDate() {}\nexport const MAX_WAIT_MS = 45_000;\n');
  repo.write('src/a.test.ts', 'function formatDate() {}\n');
  repo.commit('src/new.ts', 'export const formatDate = () => 1;\nexport function moved() {}\nconst TIME_LIMIT = 45_000;\nexport class Unique {}\n');
  const { status, stdout } = preflight();
  assert.equal(status, 0);
  assert.match(stdout, /3 new declaration\(s\); ⚠ 2 already/);
  assert.match(stdout, /formatDate \(src\/new\.ts:1\) ↔ src\/old\.ts:1 · same name/);
  assert.match(stdout, /TIME_LIMIT \(src\/new\.ts:3\) ↔ src\/old\.ts:2 · same value/);
});

test('reuse: a name half the repo already uses is a habit, not a copy', () => {
  for (const n of [1, 2, 3]) repo.commit(`src/v${n}.ts`, 'const useStyles = 1;\n');
  repo.git('push', '-q', 'origin', 'main');
  onBranch();
  repo.commit('src/v4.ts', 'const useStyles = 1;\n');
  assert.match(preflight().stdout, /1 new declaration\(s\), none/);
});

test('reuse: a file with accents is not a copy of itself, nor from a subfolder', () => {
  onBranch();
  repo.commit('src/canción.ts', 'export function parse() {}\n');
  for (const dir of [repo.dir, join(repo.dir, 'src')]) assert.match(cli.trust('preflight', '--dir', dir, '--base', 'main').stdout, /none with the name/);
});

test('reuse: two new copies of each other appear once, and each `main` is its own', () => {
  onBranch();
  repo.write('src/a.ts', 'function parse() {}\nfunction main() {}\n');
  repo.commit('src/b.ts', 'function parse() {}\nfunction main() {}\n');
  const { stdout } = preflight();
  assert.match(stdout, /2 new declaration\(s\); ⚠ 1 already/);
});

test('size: going over the ceiling exits with 2', () => {
  onBranch();
  repo.commit('src/a.ts', 'x();\n'.repeat(801));
  assert.equal(preflight().status, 2);
  const size = cli.trust('size', '--dir', repo.dir);
  assert.equal(size.status, 2);
  assert.match(size.stdout, /real lines/);
});

test('diff: a line that starts with "++" or "--" is not taken for the header', () => {
  const { added, removed } = changedLines('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1,2 @@\n--- old\n+++ new\n+two\n');
  assert.deepEqual(added, [{ file: 'a', line: 1, text: '++ new' }, { file: 'a', line: 2, text: 'two' }]);
  assert.deepEqual(removed, [{ file: 'a', text: '-- old' }]);
});

const bite = (...extra) => cli.run('bite.mjs', '--dir', repo.dir, '--base', 'main', '--test', 'node check.test.mjs', ...extra);

test('bite: tells the test that notices the break from the one that does not, and leaves the code the same', () => {
  repo.commit('check.test.mjs', "import { isAdult } from './age.mjs';\nif (isAdult(30) !== true || isAdult(5) !== false) process.exit(1);\n");
  onBranch();
  const source = 'export function isAdult(age) {\n  return age >= 18;\n}\n';
  repo.commit('age.mjs', source);
  const weak = bite();
  assert.equal(weak.status, 2, weak.stderr);
  assert.match(weak.stdout, /notice 0 of 1[\s\S]*age\.mjs:2 shifted limit/);
  assert.equal(repo.read('age.mjs'), source);
  repo.commit('check.test.mjs', "import { isAdult } from './age.mjs';\nif (isAdult(18) !== true || isAdult(17) !== false) process.exit(1);\n");
  assert.equal(bite().status, 0);
});

const AGE = 'export function isAdult(age) {\n  return age >= 18;\n}\n';

test('bite: if there is no telling whether the test failed, it does not count as noticed', () => {
  assert.equal(runTests({ dir: repo.dir, command: 'sleep 5', timeoutSeconds: 0.1 }), 'inconclusive');
  assert.equal(runTests({ dir: repo.dir, command: 'exit 3', timeoutSeconds: 5 }), 'fail');
  assert.equal(runTests({ dir: repo.dir, command: 'true', timeoutSeconds: 5 }), 'pass');
});

test('bite: failing to compile is not a test noticing it', () => {
  const fails = (text) => runTests({ dir: repo.dir, command: `echo '${text}' >&2; exit 1`, timeoutSeconds: 5 });
  assert.equal(fails("a.ts:3:5 - error TS18047: user is possibly null"), 'uncompiled');
  assert.equal(fails('error[E0308]: mismatched types'), 'uncompiled');
  assert.equal(fails('SyntaxError: /src/a.tsx: Unexpected token (3:1)'), 'uncompiled');
  assert.equal(fails('SyntaxError: Unexpected token in JSON at position 0'), 'fail');
  assert.equal(fails('expected 1 to be 2'), 'fail');
});

const change = (text, broken) => ({ file: 'age.mjs', line: 2, text, broken });

test('bite: a break that does not even compile is not counted', () => {
  repo.write('age.mjs', AGE);
  assert.equal(biteOnce({ dir: repo.dir, change: change('  return age >= 18;', '  return age >= ;'), run: () => assert.fail('must not run'), backup: join(repo.dir, 'copy') }), 'invalid');
  assert.equal(repo.read('age.mjs'), AGE);
});

test('bite: does not overwrite what someone saved while the tests were running', () => {
  repo.write('age.mjs', AGE);
  const run = () => { repo.write('age.mjs', 'work of someone else\n'); return 'fail'; };
  assert.throws(() => biteOnce({ dir: repo.dir, change: change('  return age >= 18;', '  return age > 18;'), run, backup: join(repo.dir, 'copy') }), /changed while it was being tested/);
  assert.equal(repo.read('age.mjs'), 'work of someone else\n');
});

test('bite: a break TypeScript or Python cannot parse does not count either', () => {
  for (const [file, text, broken] of [['a.ts', 'const a: number = 1;', 'const a: number = ;'], ['a.py', 'a = 1', 'a = = 1']]) {
    repo.write(file, text);
    assert.equal(biteOnce({ dir: repo.dir, change: { file, line: 1, text, broken }, run: () => 'fail', backup: join(repo.dir, 'copy') }), 'invalid', file);
  }
  repo.write('a.js', 'const v = <b>{a === b}</b>;');
  assert.equal(biteOnce({ dir: repo.dir, change: { file: 'a.js', line: 1, text: 'const v = <b>{a === b}</b>;', broken: 'const v = <b>{a !== b}</b>;' }, run: () => 'fail', backup: join(repo.dir, 'copy') }), 'noticed');
});

test('bite: if someone edited the file after a cut, it warns and does not lose the copy', () => {
  repo.commit('age.mjs', AGE);
  const broken = AGE.replace('>=', '>');
  const copy = JSON.stringify({ path: join(repo.dir, 'age.mjs'), original: AGE, broken, mutant: '  return age > 18;' });
  repo.write('.git/harness-bite.json', copy);
  repo.write('age.mjs', `${broken}// note\n`);
  assert.match(bite().stderr, /the broken line "return age > 18;" is still inside/);
  assert.equal(repo.read('.git/harness-bite.json'), copy);
  repo.git('checkout', '-q', 'age.mjs');
  assert.doesNotMatch(bite().stderr, /still inside/);
});

test('bite: if the earlier run was cut, it first puts the file back as it was', () => {
  repo.commit('check.test.mjs', "import { isAdult } from './age.mjs';\nif (isAdult(18) !== true) process.exit(1);\n");
  onBranch();
  repo.commit('age.mjs', AGE);
  const broken = AGE.replace('>=', '>');
  repo.write('age.mjs', broken);
  repo.write('.git/harness-bite.json', JSON.stringify({ path: join(repo.dir, 'age.mjs'), original: AGE, broken }));
  const { status, stdout, stderr } = bite();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /was cut: .*age\.mjs is back as it was/);
  assert.equal(repo.read('age.mjs'), AGE);
});

test('bite: --paths limits what is broken', () => {
  repo.commit('check.test.mjs', '');
  onBranch();
  repo.write('b/one.mjs', 'export const x = 1 === 1;\n');
  repo.commit('a/two.mjs', 'export const x = 1 === 1;\n');
  const { stdout } = bite('--paths', 'a');
  assert.match(stdout, /notice 0 of 1[\s\S]*a\/two\.mjs/);
});

test('bite: does not start with uncommitted changes or with failing tests', () => {
  repo.commit('check.test.mjs', 'process.exit(1);\n');
  onBranch();
  repo.commit('a.mjs', 'if (a) b();\n');
  assert.match(bite().stderr, /already fail/);
  repo.write('a.mjs', 'if (a) c();\n');
  assert.match(bite().stderr, /uncommitted/);
  assert.equal(repo.read('a.mjs'), 'if (a) c();\n');
});

test('bite: what it breaks on each line and how it shares out the limit', () => {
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
