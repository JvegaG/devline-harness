import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// No exceptions: examples use `~`, `$HOME` or folders that belong to nobody.
const PERSONAL_PATH = /(?:\/home\/|\/Users\/|[A-Za-z]:\\+Users\\+|-home-)[\p{L}\p{N}_]/u;

// What git ignores is not published: the eval reports do carry the paths of whoever runs them.
const publishable = () => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter(Boolean).map((name) => join(ROOT, name)).filter((file) => lstatSync(file, { throwIfNoEntry: false }));

// Git publishes the target of a link as text.
const textOf = (file) => (lstatSync(file).isSymbolicLink() ? readlinkSync(file) : readFileSync(file, 'utf8'));

const personalPaths = (text) => text.split('\n').flatMap((line, index) => (PERSONAL_PATH.test(line) ? [index + 1] : []));

test("privacy: no file carries anyone's personal path", () => {
  const found = publishable().flatMap((file) => personalPaths(textOf(file)).map((line) => `${relative(ROOT, file)}:${line}`));
  assert.deepEqual(found, []);
});

test('privacy: the check recognises Linux, macOS and Windows paths', () => {
  const paths = [['', 'home', 'pepe', 'x'].join('/'), ['', 'Users', 'pepe'].join('/'), ['c:', 'Users', 'pepe'].join('\\'), ['', 'home', 'ángel'].join('/'), ['', 'home', 'ana', 'x'].join('/'), ['', 'Users', 'me'].join('/'), ['', 'home', 'pepe', 'x'].join('-')];
  for (const path of paths) assert.deepEqual(personalPaths(path), [1], path);
  assert.deepEqual(personalPaths('~/repo $HOME/x /home/<usuario>/x'), []);
});
