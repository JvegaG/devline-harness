import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = new Set(['.git', 'node_modules', '.harness-out']);
// `ana` y `me` son los usuarios inventados de los ejemplos.
const PERSONAL_PATH = /(?:\/home\/|\/Users\/|[A-Z]:\\+Users\\+)(?!(?:ana|me)\b)[A-Za-z0-9_][\w.-]*/;

const filesIn = (dir) => readdirSync(dir, { withFileTypes: true })
  .filter(({ name }) => !SKIP.has(name))
  .flatMap((entry) => (entry.isDirectory() ? filesIn(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []));

const personalPaths = (text) => text.split('\n').flatMap((line, index) => (PERSONAL_PATH.test(line) ? [index + 1] : []));

test('privacidad: ningún archivo lleva la ruta personal de nadie', () => {
  const found = filesIn(ROOT).flatMap((file) => personalPaths(readFileSync(file, 'utf8')).map((line) => `${relative(ROOT, file)}:${line}`));
  assert.deepEqual(found, []);
});

test('privacidad: la comprobación reconoce rutas de Linux, macOS y Windows', () => {
  for (const path of [['', 'home', 'pepe', 'x'].join('/'), ['', 'Users', 'pepe'].join('/'), ['C:', 'Users', 'pepe'].join('\\')]) assert.deepEqual(personalPaths(path), [1], path);
  assert.deepEqual(personalPaths('/home/ana/repo ~/repo $HOME/x'), []);
});
