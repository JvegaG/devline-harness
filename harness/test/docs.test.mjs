/** The English and Spanish documentation say the same things in the same places, and no link is broken. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUIDES = {
  'getting-started': 'primeros-pasos',
  forge: 'forge',
  land: 'land',
  polish: 'polish',
  calibrate: 'calibrate',
  providers: 'proveedores',
  configuration: 'configuracion',
  troubleshooting: 'problemas',
  'measuring-trust': 'medir-la-confianza',
  limits: 'limites',
  evolution: 'evolucion',
  evals: 'evals',
  sources: 'fuentes',
  migrating: 'migrar',
};
const PAIRS = [
  ['README.md', 'README.es.md'],
  ...Object.entries(GUIDES).map(([en, es]) => [`docs/en/${en}.md`, `docs/es/${es}.md`]),
];

const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const withoutCode = (text) => text.replace(/^```[\s\S]*?^```/gm, '');
const headings = (text) => [...withoutCode(text).matchAll(/^(#+) (.+)$/gm)].map(([, level, title]) => ({ level: level.length, title }));
const links = (text) => [...withoutCode(text).matchAll(/\]\(([^)\s]+)[^)]*\)/g)].map(([, target]) => target);
const anchor = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

const KEYWORDS = /^(?:actor|participant|state|loop|opt|alt|else|end|note|timeline|title|section|flowchart|sequenceDiagram|stateDiagram-v2)\b/i;

/** What a diagram says without its words: the kind of each line and which box goes to which, numbered as they appear. */
function skeleton(diagram) {
  const boxes = new Map();
  const number = (name) => boxes.get(name) ?? boxes.set(name, boxes.size).get(name);
  return diagram.trim().split('\n').map((raw) => {
    const line = raw.trim().replace(/"[^"]*"/g, '');
    const edge = /^(\w+|\[\*\]).*?(->>|-->)\s*(\w+|\[\*\])/.exec(line);
    if (edge) return `${number(edge[1])} ${edge[2]} ${number(edge[3])}`;
    const named = /^(?:actor|participant|state)\s+(?:as\s+)?(\w+)/.exec(line);
    return named ? `box ${number(named[1])}` : KEYWORDS.exec(line)?.[0].toLowerCase() ?? 'text';
  });
}

/** What has to match between two languages: the order of titles, code, table rows and list items, the pages linked and the arrows of the diagrams. */
function shape(file, translate) {
  const text = read(file);
  return {
    headings: headings(text).map(({ level }) => level),
    code: [...text.matchAll(/^```(\w+)/gm)].map(([, language]) => language),
    tableRows: withoutCode(text).split('\n').filter((line) => line.startsWith('|')).length,
    listItems: withoutCode(text).split('\n').filter((line) => /^(?:- |\d+\. )/.test(line)).length,
    diagrams: [...text.matchAll(/^```mermaid\n([\s\S]*?)^```/gm)].map(([, diagram]) => skeleton(diagram)),
    links: links(text).map((target) => (/^https?:/.test(target) ? target : translate(relative(ROOT, join(ROOT, dirname(file), target))))),
  };
}

/** Both languages give the same name to the same page; the link to the other language matches the one coming back. */
const spanishOf = Object.fromEntries(PAIRS);
const englishOf = Object.fromEntries(PAIRS.map(([en, es]) => [es, en]));
const pageId = (path) => path.replace(/#.*$/, '').replace(/^.*$/, (page) => englishOf[page] ?? page);

test('every guide exists in both languages, and there are no others', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'docs/en')).sort(), Object.keys(GUIDES).map((name) => `${name}.md`).sort());
  assert.deepEqual(readdirSync(join(ROOT, 'docs/es')).sort(), Object.values(GUIDES).map((name) => `${name}.md`).sort());
});

for (const [english, spanish] of PAIRS) {
  test(`${english} and ${spanish} have the same structure and link to each other`, () => {
    assert.deepEqual(shape(spanish, pageId), shape(english, pageId));
    const linked = (file) => links(read(file)).map((target) => join(dirname(file), target));
    assert.ok(linked(english).includes(spanishOf[english]), `${english} does not link to ${spanish}`);
    assert.ok(linked(spanish).includes(english), `${spanish} does not link to ${english}`);
  });
}

test('a new user never reads about migrating: only the guide for it does, and it starts by saying so', () => {
  for (const file of ['README.md', 'README.es.md']) assert.doesNotMatch(read(file), /install\.sh|uninstall\.sh|--uninstall|migra|git clone/i, file);
  assert.match(read('docs/en/migrating.md').split('\n\n')[2], /^\*\*If this is your first installation, you do not need this\.\*\*/);
  assert.match(read('docs/es/migrar.md').split('\n\n')[2], /^\*\*Si es tu primera instalación, no necesitas esto\.\*\*/);
});

test('no internal link is broken', () => {
  const broken = [...PAIRS.flat(), 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'evals/README.md', 'harness/README.md'].flatMap((file) =>
    links(read(file))
      .filter((target) => !/^https?:/.test(target))
      .filter((target) => {
        const [path, section] = target.split('#');
        const page = path ? join(dirname(file), path) : file;
        if (!existsSync(join(ROOT, page))) return true;
        return Boolean(section) && !headings(read(page)).some(({ title }) => anchor(title) === section);
      })
      .map((target) => `${file} → ${target}`),
  );
  assert.deepEqual(broken, []);
});

test('each page links only to pages in its own language, except the link at the top', () => {
  const strayed = [[englishOf, 0], [spanishOf, 1]].flatMap(([otherLanguage, own]) =>
    PAIRS.map((pair) => pair[own]).flatMap((file) =>
      links(read(file)).slice(1)
        .filter((target) => Object.hasOwn(otherLanguage, join(dirname(file), target.replace(/#.*$/, ''))))
        .map((target) => `${file} → ${target}`)));
  assert.deepEqual(strayed, []);
});
