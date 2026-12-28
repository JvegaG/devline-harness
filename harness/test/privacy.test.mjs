import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Sin excepciones: los ejemplos usan `~`, `$HOME` o carpetas que no son de nadie.
const PERSONAL_PATH = /(?:\/home\/|\/Users\/|[A-Za-z]:\\+Users\\+|-home-)[\p{L}\p{N}_]/u;

// Lo que git ignora no se publica: los informes de los evals sí llevan rutas de quien los ejecuta.
const publishable = () => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter(Boolean).map((name) => join(ROOT, name)).filter((file) => lstatSync(file, { throwIfNoEntry: false }));

// Git publica el destino de un enlace como texto.
const textOf = (file) => (lstatSync(file).isSymbolicLink() ? readlinkSync(file) : readFileSync(file, 'utf8'));

const personalPaths = (text) => text.split('\n').flatMap((line, index) => (PERSONAL_PATH.test(line) ? [index + 1] : []));

test('privacidad: ningún archivo lleva la ruta personal de nadie', () => {
  const found = publishable().flatMap((file) => personalPaths(textOf(file)).map((line) => `${relative(ROOT, file)}:${line}`));
  assert.deepEqual(found, []);
});

test('privacidad: la comprobación reconoce rutas de Linux, macOS y Windows', () => {
  const paths = [['', 'home', 'pepe', 'x'].join('/'), ['', 'Users', 'pepe'].join('/'), ['c:', 'Users', 'pepe'].join('\\'), ['', 'home', 'ángel'].join('/'), ['', 'home', 'ana', 'x'].join('/'), ['', 'Users', 'me'].join('/'), ['', 'home', 'pepe', 'x'].join('-')];
  for (const path of paths) assert.deepEqual(personalPaths(path), [1], path);
  assert.deepEqual(personalPaths('~/repo $HOME/x /home/<usuario>/x'), []);
});
