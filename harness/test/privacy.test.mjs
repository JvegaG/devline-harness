import './isolate.mjs';
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = new Set(['.git', 'node_modules', '.harness-out']);
// `ana` y `me` son los usuarios inventados de los ejemplos.
const PERSONAL_PATH = /(?:\/home\/|\/Users\/|[A-Za-z]:\\+Users\\+|-home-)(?!(?:ana|me)(?=[/\\"`),:;]|'(?![\p{L}\p{N}])|$))[\p{L}\p{N}_][\p{L}\p{N}_.-]*/u;

const filesIn = (dir) => readdirSync(dir, { withFileTypes: true })
  .filter(({ name }) => !SKIP.has(name))
  .flatMap((entry) => (entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)]));

// Git publica el destino de un enlace como texto.
const textOf = (file) => (lstatSync(file).isSymbolicLink() ? readlinkSync(file) : readFileSync(file, 'utf8'));

const personalPaths = (text) => text.split('\n').flatMap((line, index) => (PERSONAL_PATH.test(line) ? [index + 1] : []));

test('privacidad: ningún archivo lleva la ruta personal de nadie', () => {
  const found = filesIn(ROOT).flatMap((file) => personalPaths(textOf(file)).map((line) => `${relative(ROOT, file)}:${line}`));
  assert.deepEqual(found, []);
});

test('privacidad: la comprobación reconoce rutas de Linux, macOS y Windows', () => {
  for (const path of [['', 'home', 'pepe', 'x'].join('/'), ['', 'Users', 'pepe'].join('/'), ['c:', 'Users', 'pepe'].join('\\'), ['', 'home', 'ana-perez'].join('/'), ['', 'Users', 'me.smith'].join('/'), ['', 'home', 'ángel'].join('/'), ['', 'home', 'ana maria', 'x'].join('/'), ['', 'Users', "ana's Mac"].join('/'), ['', 'Users', "ana'2"].join('/'), ['', 'home', 'pepe', 'x'].join('-')]) assert.deepEqual(personalPaths(path), [1], path);
  assert.deepEqual(personalPaths('/home/ana/repo ~/repo $HOME/x'), []);
});
