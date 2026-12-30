import './isolate.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { clean, createCli, createRepo, openPr, reviewReport } from './helpers.mjs';
afterEach(clean);
const record = (cli, report, sha, ...args) => cli.trust(
  'record', '--report', cli.file('report.json', reviewReport(report)),
  '--agent', 'reviewer-gpt', '--repo', 'demo', '--pr', '7', '--lang', 'ts',
  '--model', 'gpt-6.2-astra', '--sha', sha, ...args,
);
const finding = (line, extra) => ({
  severity: 'low', file: 'base.ts', line, title: `Problem on line ${line}`,
  evidence: 'The return value is ignored', category: 'bug', area: 'inputs', ...extra,
});
const preExistingRow = (line, extra) => finding(line, {
  why: 'The same failure exists on the base branch', ...extra,
});
const findings = (count, category) =>
  Array.from({ length: count }, (_, index) => finding(index + 1, { category }));
const output = ({ stdout, stderr }) => stdout + stderr;
const success = (result) => {
  assert.equal(result.status, 0, output(result));
  return result.stdout;
};
const rejected = (cli, result) => {
  assert.deepEqual(cli.events(), []);
  assert.equal(result.status, 1, output(result));
  return output(result);
};
for (const severity of ['medium', 'high']) {
  test(`record rejects a ${severity} style finding atomically`, () => {
    const cli = createCli();
    rejected(cli, record(cli, {
      findings: [finding(1), finding(2, { category: 'style', severity })],
    }, createRepo().sha()));
  });
}
test('record rejects six style findings and asks for the five most useful', () => {
  const cli = createCli();
  assert.match(rejected(cli, record(cli, { findings: findings(6, 'style') }, createRepo().sha())),
    /keep[^.\n]*(?:5|five)[^.\n]*most useful/i);
});
for (const [count, category] of [[5, 'style'], [12, 'bug']]) {
  test(`record accepts ${count} low ${category} findings`, () => {
    const cli = createCli();
    const notice = success(record(cli, { findings: findings(count, category) }, createRepo().sha()));
    assert.equal(cli.events().filter(({ type }) => type === 'finding').length, count);
    if (category !== 'style') return;
    assert.match(notice, /(?:only|just) style|style[- ]only/i);
    assert.match(notice, /(?:do not|must not|never|don’t|don't)[^.\n]*fix[^.\n]*(?:alone|on their own|by themselves|separately|in isolation|just for)/i);
    assert.match(notice, /(?:no|not|never|don’t|don't)[^.\n]*(?:another|new|re-?)\s*review/i);
  });
}
test('record honors the style cap in the user policy', () => {
  const sha = createRepo().sha();
  for (const [maxStyleFindings, count] of [[2, 2], [2, 3], [5, 5]]) {
    const cli = createCli();
    cli.file('.local/share/devline-harness/policy.json', { land: { maxStyleFindings } });
    const result = record(cli, { findings: findings(count, 'style') }, sha);
    if (count <= maxStyleFindings) {
      success(result);
      assert.equal(cli.events().filter(({ type }) => type === 'finding').length, count);
    } else {
      assert.match(rejected(cli, result), /keep[^.\n]*(?:2|two)[^.\n]*most useful/i);
    }
  }
});
test('record rejects a user policy that raises the style cap to six', () => {
  const cli = createCli();
  cli.file('.local/share/devline-harness/policy.json', { land: { maxStyleFindings: 6 } });
  assert.match(rejected(cli, record(cli, {}, createRepo().sha())), /maxStyleFindings[^\n]*can only be lowered/i);
});
function reviewBranch() {
  const repo = createRepo();
  repo.commit('base.ts', 'old value\nignore input\nignore status\nignore count\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('base.ts', 'new header\nnew value\nignore input\nignore status\nignore count\n');
  return repo;
}
const gitArgs = (repo) => ['--dir', repo.dir, '--base', 'origin/main'];

for (const field of ['severity', 'title', 'file', 'line', 'evidence', 'why']) {
  test(`record rejects a preExisting row without ${field}`, () => {
    const cli = createCli();
    const repo = reviewBranch();
    const row = preExistingRow(3);
    const notice = rejected(cli, record(cli, {
      findings: [finding(1)], preExisting: [row, { ...row, [field]: undefined }],
    }, repo.sha(), ...gitArgs(repo)));
    assert.match(notice, /preExisting\[1\]/);
    assert.match(notice, new RegExp(`\\b${field}\\b`));
  });
}
test('record requires text in preExisting why', () => {
  const cli = createCli();
  const repo = reviewBranch();
  const preExisting = [preExistingRow(3, { why: 42 })];
  assert.match(rejected(cli, record(cli, { preExisting }, repo.sha(), ...gitArgs(repo))),
    /preExisting\[0\][^\n]*why/);
});
test('record requires both Git arguments for preExisting rows', () => {
  const repo = reviewBranch();
  const cli = createCli();
  for (const [args, missing] of [
    [['--dir', repo.dir], /--base/], [['--base', 'origin/main'], /--dir/],
  ]) {
    assert.match(rejected(cli, record(cli, { preExisting: [preExistingRow(3)] }, repo.sha(), ...args)), missing);
  }
});
for (const severity of ['low', 'medium', 'high']) {
  test(`record rejects a ${severity} preExisting style row`, () => {
    const repo = reviewBranch();
    const cli = createCli();
    const preExisting = [preExistingRow(3, { category: 'style', severity })];
    assert.match(rejected(cli, record(cli, { preExisting }, repo.sha(), ...gitArgs(repo))),
      /preExisting\[0\][^\n]*style/i);
  });
}
test('record rejects a base that already contains the reviewed commit', () => {
  const repo = reviewBranch();
  const cli = createCli();
  assert.match(rejected(cli, record(cli, { preExisting: [preExistingRow(3)] },
    repo.sha(), '--dir', repo.dir, '--base', repo.sha())), /already contains/);
});
for (const [line, change] of [[1, 'added'], [2, 'changed']]) {
  test(`record rejects a pre-existing claim on a line the PR ${change}`, () => {
    const repo = reviewBranch();
    const cli = createCli();
    assert.match(rejected(cli, record(cli, { findings: [finding(1)], preExisting: [preExistingRow(line)] },
      repo.sha(), ...gitArgs(repo))), new RegExp(`base\\.ts:${line}\\b`));
  });
}
function fileChanges() {
  const repo = createRepo();
  repo.commit('src/a.js', 'ignore input\n');
  repo.commit('removed.js');
  repo.commit('guard.js', 'if (!value) return;\nuse(value);\n');
  repo.commit('untouched.js');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.git('mv', 'src/a.js', 'src/renamed.js');
  repo.git('rm', 'removed.js');
  repo.commit('guard.js', 'use(value);\n');
  return repo;
}
for (const [place, file] of [
  ['a path starting with ./', './src/renamed.js'],
  ['a directory', 'src'],
  ['a deleted file', 'removed.js'],
  ['the old name of a renamed file', 'src/a.js'],
]) {
  test(`record rejects a preExisting row on ${place}`, () => {
    const repo = fileChanges();
    const cli = createCli();
    const preExisting = [preExistingRow(1, { file })];
    const notice = rejected(cli, record(cli, { preExisting }, repo.sha(), ...gitArgs(repo)));
    assert.ok(notice.includes(file), notice);
    assert.match(notice, /is not a file of/);
  });
}
for (const [place, line] of [['line zero', 0], ['a line past the end', 6]]) {
  test(`record rejects a preExisting row on ${place}`, () => {
    const repo = reviewBranch();
    const cli = createCli();
    assert.match(rejected(cli, record(cli, { preExisting: [preExistingRow(line)] },
      repo.sha(), ...gitArgs(repo))), /does not exist/);
  });
}
test('record accepts the new name of a rename-only file', () => {
  const repo = fileChanges();
  const cli = createCli();
  const preExisting = [preExistingRow(1, { file: 'src/renamed.js' })];
  assert.match(success(record(cli, { preExisting }, repo.sha(), ...gitArgs(repo))), /src\/renamed\.js:1/);
});
test('record warns on surviving lines in changed files', () => {
  const repo = reviewBranch();
  const printed = success(record(createCli(), { preExisting: [preExistingRow(3)] }, repo.sha(), ...gitArgs(repo)));
  assert.match(printed, /base\.ts:3[^\n]*this PR changes that file/);
});
test('record warns on surviving lines after a deletion and leaves untouched files unmarked', () => {
  const repo = fileChanges();
  const preExisting = ['guard.js', 'untouched.js'].map((file) => preExistingRow(1, { file }));
  const printed = success(record(createCli(), { preExisting }, repo.sha(), ...gitArgs(repo)));
  assert.match(printed, /guard\.js:1[^\n]*this PR changes that file/);
  assert.match(printed, /untouched\.js:1/);
  assert.doesNotMatch(printed, /untouched\.js:1[^\n]*this PR changes that file/);
});

const verdict = (cli, repo, ...args) =>
  success(cli.trust('verdict', '--pr', '7', '--dir', repo.dir, '--lang', 'ts', '--kind', 'docs', ...args));
test('record and verdict escape preExisting titles and explanations on one line', () => {
  const repo = reviewBranch();
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const title = 'Old title\n\u001b[31mred';
  const why = 'Old reason\n\u001b[32mgreen';
  const report = { preExisting: [preExistingRow(3, { severity: 'medium', title, why })] };
  const recorded = success(record(cli, report, repo.sha(), ...gitArgs(repo)));
  for (const printed of [recorded, verdict(cli, repo)]) {
    assert.match(printed, /Old title\\u\{a\}\\u\{1b\}\[31mred[^\n]*Old reason\\u\{a\}\\u\{1b\}\[32mgreen/);
    assert.doesNotMatch(printed, /\u001b/);
  }
});
test('record escapes normal finding titles on one line', () => {
  const title = 'New title\n\u001b[31mred';
  const printed = success(record(createCli(), { findings: [finding(1, { title })] }, createRepo().sha()));
  assert.match(printed, /New title\\u\{a\}\\u\{1b\}\[31mred/);
  assert.doesNotMatch(printed, /\u001b/);
});
test('pre-existing findings on shifted lines are informational across review passes', () => {
  const repo = reviewBranch();
  const first = repo.sha();
  const second = repo.commit('notes.md');
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const preExisting = [
    preExistingRow(3, { severity: 'high', category: 'security' }),
    preExistingRow(4, { severity: 'medium' }),
    preExistingRow(5),
  ];
  const security = reviewReport().security.map((row) => row.area === 'inputs'
    ? { ...row, applies: true, ok: false, evidence: 'Input validation is missing' } : row);
  const report = { preExisting, security, ticketCoverage: [{ criterion: 'Save the record', met: false, evidence: 'No write' }] };
  success(record(cli, report, first, ...gitArgs(repo)));
  assert.ok(cli.events().every(({ type }) => type !== 'finding'));
  success(record(cli, report, second, ...gitArgs(repo)));
  const pending = success(cli.trust('pending'));
  for (const { title } of preExisting) assert.ok(!pending.includes(title), pending);
  const printed = verdict(cli, repo);
  assert.match(printed, /unmet acceptance criteria[^\n]*\n(?:[^\n]*\n)*?\s*Already there before this PR/i);
  assert.doesNotMatch(printed, /neither fixed nor deferred|\d+ open findings?/i);
  const section = printed.split('Already there before this PR')[1];
  for (const { title } of preExisting.slice(0, 2)) assert.equal(section.split(title).length - 1, 1, printed);
  assert.ok(!section.includes(preExisting[2].title), printed);
});
for (const [behaviour, nextReport] of [
  ['clears old rows when the next list is empty', { preExisting: [] }],
  ['keeps old rows when the next report omits the list', {}],
]) {
  test(`verdict ${behaviour}`, () => {
    const repo = reviewBranch();
    const first = repo.sha();
    const second = repo.commit('notes.md');
    const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
    const preExisting = [preExistingRow(3, { severity: 'medium' })];
    success(record(cli, { preExisting }, first, ...gitArgs(repo)));
    const previous = JSON.parse(verdict(cli, repo, '--json')).preExisting;
    assert.equal(previous.length, 1);
    assert.match(previous[0], /base\.ts:3[^\n]*Problem on line 3/);
    success(record(cli, nextReport, second, ...gitArgs(repo)));
    assert.deepEqual(JSON.parse(verdict(cli, repo, '--json')).preExisting, nextReport.preExisting ?? previous);
    if (nextReport.preExisting) assert.doesNotMatch(verdict(cli, repo), /Already there before this PR|Problem on line 3/);
    else assert.match(verdict(cli, repo), /Problem on line 3/);
  });
}
test('verdict combines reviewers, deduplicating rows and keeping distinct locations', () => {
  const repo = reviewBranch();
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const rows = [3, 4, 5].map((line) => preExistingRow(line, { severity: 'medium', title: 'Shared title' }));
  success(record(cli, { preExisting: rows.slice(0, 2) }, repo.sha(), ...gitArgs(repo)));
  success(record(cli, { preExisting: rows.slice(1) }, repo.sha(), ...gitArgs(repo),
    '--agent', 'reviewer-claude', '--model', 'claude-opus-5-6'));
  const printed = verdict(cli, repo);
  for (const line of [3, 4, 5]) {
    assert.equal(printed.match(new RegExp(`base\\.ts:${line}[^\\n]*Shared title`, 'g'))?.length, 1, printed);
  }
});
test('verdict prints the serious preExisting rows right below it, before the deferred failures', () => {
  const repo = reviewBranch();
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const findings = [finding(1, { severity: 'medium', title: 'Deferred failure' })];
  const preExisting = [preExistingRow(3, { severity: 'medium' })];
  success(record(cli, { findings, preExisting }, repo.sha(), ...gitArgs(repo)));
  const { id } = cli.events().find(({ type }) => type === 'finding');
  success(cli.trust('defer', id, '--to', '8', '--reason', 'Fix in the next PR'));
  assert.match(verdict(cli, repo), /Already there before this PR[\s\S]*known failure[^\n]*\n[^\n]*Deferred failure/);
});

function changedRepo(file, before, after, prepare = () => {}) {
  const repo = createRepo();
  repo.commit(file, before);
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  prepare(repo);
  repo.commit(file, after);
  return repo;
}
const claim = (repo, line, file, dir = repo.dir) => {
  const cli = createCli();
  const preExisting = [preExistingRow(line, { file })];
  const args = ['--dir', dir, '--base', 'origin/main'];
  return { cli, result: record(cli, { preExisting }, repo.sha(), ...args) };
};
const rejectedAsWritten = ({ cli, result }) =>
  assert.match(rejected(cli, result), /lines this PR wrote/);

test('record uses a full base SHA even when a local branch has that name', () => {
  const repo = reviewBranch();
  const base = repo.sha('main');
  const later = repo.commit('notes.md');
  repo.git('update-ref', `refs/heads/${base}`, later);
  const cli = createCli();
  rejectedAsWritten({ cli, result: record(cli, { preExisting: [preExistingRow(1)] },
    repo.sha(), '--dir', repo.dir, '--base', base) });
});
test('record accepts old lines in untouched files with pathspec-like names', () => {
  const repo = createRepo();
  const files = [':README.md', ':(glob)x.ts'];
  for (const file of files) repo.commit(file);
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('notes.md');
  for (const file of files) assert.ok(success(claim(repo, 1, file).result).includes(`${file}:1`));
});
test('record rejects a missing colon-prefixed file even if the unprefixed file exists', () => {
  const repo = changedRepo('README.md', 'old\nkept\n', 'new\nkept\n');
  const { cli, result } = claim(repo, 2, ':README.md');
  assert.match(rejected(cli, result), /:README\.md[^\n]*is not a file/);
});
test('record rejects a preExisting row on a submodule', () => {
  const repo = createRepo();
  const file = 'vendor/lib';
  repo.git('update-index', '--add', '--cacheinfo', `160000,${repo.sha()},${file}`);
  repo.git('commit', '-qm', 'Add submodule entry');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  // Without its folder, the `git add -A` of the next commit would take the submodule out.
  mkdirSync(join(repo.dir, file), { recursive: true });
  repo.commit('notes.md');
  assert.match(repo.git('ls-tree', 'HEAD', '--', file), /^160000 /);
  const { cli, result } = claim(repo, 1, file);
  assert.match(rejected(cli, result), /vendor\/lib[^\n]*is not a file of/);
});
test('record rejects a line of a file that takes the place of a submodule, without an error of git', () => {
  const repo = createRepo();
  repo.git('update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},lib`);
  repo.git('commit', '-qm', 'Add submodule entry');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('lib', 'new\n');
  rejectedAsWritten(claim(repo, 1, 'lib'));
});
test('record rejects a folder even if it holds a file whose name ends like it', () => {
  const repo = createRepo();
  repo.commit('d/x\td', 'old\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('notes.md');
  const { cli, result } = claim(repo, 1, 'd');
  assert.match(rejected(cli, result), /is not a file of/);
});
test('a policy.json with null says which file is broken', () => {
  const cli = createCli();
  const path = cli.file('.local/share/devline-harness/policy.json', 'null');
  const result = cli.trust('pending');
  assert.equal(result.status, 1);
  assert.match(output(result), /broken policy: [^\n]*policy\.json/);
});
test('record names exactly the 25 PR-written lines among 50 preExisting rows', () => {
  const lines = Array.from({ length: 50 }, (_, index) => index + 1);
  const written = lines.filter((line) => line % 2 === 0);
  const repo = changedRepo('base.ts',
    lines.map((line) => `old ${line}\n`).join(''),
    lines.map((line) => `${written.includes(line) ? 'new' : 'old'} ${line}\n`).join(''));
  const cli = createCli();
  const notice = rejected(cli, record(cli, { preExisting: lines.map((line) => preExistingRow(line)) },
    repo.sha(), ...gitArgs(repo)));
  assert.match(notice, /lines this PR wrote/);
  const locations = [...notice.matchAll(/base\.ts:(\d+)/g)].map(([, line]) => Number(line));
  assert.deepEqual(locations.sort((a, b) => a - b), written);
});

test('record rejects a PR line in a file that .gitattributes hides from diffs', () => {
  const repo = changedRepo('base.ts', 'old\nkept\n', 'new\nkept\n',
    ({ commit }) => commit('.gitattributes', '*.ts -diff\n'));
  rejectedAsWritten(claim(repo, 1, 'base.ts'));
});
test('record rejects a PR line in a file with a NUL byte', () => {
  const repo = changedRepo('base.ts', 'a\0b\nold\n', 'a\0b\nnew\n');
  rejectedAsWritten(claim(repo, 2, 'base.ts'));
});
const canCreate = (name) => {
  try {
    writeFileSync(join(createRepo().dir, name), '');
    return true;
  } catch {
    return false;
  }
};
for (const [kind, file] of [['a quote', 'a"b.ts'], ['a backslash', 'a\\b.ts'], ['a tab', 'a\tb.ts']]) {
  test(`record rejects a PR line in a file whose name has ${kind}`, (context) => {
    if (!canCreate(file)) return context.skip('the file system rejects the name');
    rejectedAsWritten(claim(changedRepo(file, 'old\n', 'new\n'), 1, file));
  });
}
test('record tells PR lines from untouched ones with diff.interHunkContext set', () => {
  const repo = changedRepo('base.ts', 'a\nb\nc\nd\ne\n', 'A\nb\nc\nD\ne\n');
  repo.git('config', 'diff.interHunkContext', '5');
  rejectedAsWritten(claim(repo, 1, 'base.ts'));
  rejectedAsWritten(claim(repo, 4, 'base.ts'));
  success(claim(repo, 2, 'base.ts').result);
});
test('record rejects a PR line from a subfolder with diff.relative set', () => {
  const repo = changedRepo('src/a.ts', 'old\n', 'new\n');
  repo.git('config', 'diff.relative', 'true');
  rejectedAsWritten(claim(repo, 1, 'src/a.ts', join(repo.dir, 'src')));
});
test('record accepts an old line of a rename-only file with diff.renames off', () => {
  const repo = fileChanges();
  repo.git('config', 'diff.renames', 'false');
  success(claim(repo, 1, 'src/renamed.js').result);
});

test('record accepts a line of a squash-merged branch below once main is brought in', () => {
  const repo = createRepo();
  repo.git('checkout', '-qb', 'below');
  repo.commit('a.ts', 'below bug\n');
  repo.git('checkout', '-qb', 'above');
  repo.commit('b.ts', 'above\n');
  repo.git('checkout', '-q', 'main');
  repo.git('merge', '-q', '--squash', 'below');
  repo.git('commit', '-qm', 'below (#6)');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'above');
  repo.git('merge', '-q', '--no-edit', 'origin/main');
  success(claim(repo, 1, 'a.ts').result);
});
test('record accepts a line the PR changed and then put back', () => {
  const repo = changedRepo('a.ts', 'old bug\nx\n', 'try\nx\n');
  repo.commit('a.ts', 'old bug\nx\n');
  repo.commit('b.ts');
  success(claim(repo, 1, 'a.ts').result);
});
test('record rejects a line where merging main undid its fix', () => {
  const repo = createRepo();
  repo.commit('a.ts', 'unsafe(input)\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('b.ts');
  repo.git('checkout', '-q', 'main');
  repo.commit('a.ts', 'safe(input)\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'feature');
  repo.git('merge', '-q', '-s', 'ours', '--no-edit', 'origin/main');
  rejectedAsWritten(claim(repo, 1, 'a.ts'));
});
test('record tells the edited line of a renamed file from an old one', () => {
  const repo = createRepo();
  const lines = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`);
  repo.commit('a.ts', `${lines.join('\n')}\n`);
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.git('mv', 'a.ts', 'b.ts');
  repo.commit('b.ts', `${lines.with(1, 'edited').join('\n')}\n`);
  rejectedAsWritten(claim(repo, 2, 'b.ts'));
  success(claim(repo, 5, 'b.ts').result);
});
for (const [kind, attributes] of [['a new file', ''], ['a new file hidden by -diff', '*.ts -diff\n']]) {
  test(`record rejects every line of ${kind}`, () => {
    const repo = reviewBranch();
    repo.commit('.gitattributes', attributes);
    repo.commit('new.ts', 'one\ntwo\n');
    for (const line of [1, 2]) rejectedAsWritten(claim(repo, line, 'new.ts'));
  });
}
test('record --base origin/main is not replaced by a tag of that name', () => {
  const repo = reviewBranch();
  repo.commit('evil.ts', 'new bug\n');
  repo.git('tag', 'origin/main');
  repo.commit('notes.md');
  rejectedAsWritten(claim(repo, 1, 'evil.ts'));
});

const failingInputs = () => reviewReport().security.map((row) => row.area === 'inputs'
  ? { ...row, applies: true, ok: false, evidence: 'Input validation is missing' } : row);
test('a Spanish area in a preExisting security row covers the failing area', () => {
  const repo = reviewBranch();
  const security = failingInputs();
  const uncovered = createCli();
  rejected(uncovered, record(uncovered, { security }, repo.sha()));
  const preExisting = [preExistingRow(3, { category: 'security', area: 'entradas' })];
  success(record(createCli(), { security, preExisting }, repo.sha(), ...gitArgs(repo)));
});
test('record and verdict mark preExisting security rows', () => {
  const repo = reviewBranch();
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const preExisting = [preExistingRow(3, { category: 'security', severity: 'medium' })];
  const recorded = success(record(cli, { preExisting }, repo.sha(), ...gitArgs(repo)));
  for (const printed of [recorded, verdict(cli, repo)]) {
    assert.match(printed, /\[security\][^\n]*Problem on line 3|Problem on line 3[^\n]*\[security\]/);
  }
});
test('a later commit of another reviewer replaces the preExisting list', () => {
  const repo = reviewBranch();
  const first = repo.sha();
  const second = repo.commit('notes.md');
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const preExisting = [preExistingRow(3, { severity: 'medium' })];
  success(record(cli, { preExisting }, first, ...gitArgs(repo)));
  success(record(cli, { preExisting: [] }, second, ...gitArgs(repo),
    '--agent', 'reviewer-claude', '--model', 'claude-opus-5-6'));
  assert.deepEqual(JSON.parse(verdict(cli, repo, '--json')).preExisting, []);
  assert.doesNotMatch(verdict(cli, repo), /Problem on line 3/);
});

for (const category of ['Style', 'estilo', 'nonsense']) {
  test(`record rejects the unknown category ${category} and names the valid ones`, () => {
    const cli = createCli();
    const report = { findings: [finding(1), finding(2, { category })] };
    const notice = rejected(cli, record(cli, report, createRepo().sha()));
    for (const valid of [/\bbug\b/, /\bsecurity\b/, /\bstyle\b/]) assert.match(notice, valid);
  });
}
test('record accepts a finding without a category', () => {
  const cli = createCli();
  success(record(cli, { findings: [finding(1, { category: undefined })] }, createRepo().sha()));
  assert.equal(cli.events().filter(({ type }) => type === 'finding').length, 1);
});
const hostileTitle = 'Bad title\n\u001b[31mred';
const escapedTitle = /Bad title\\u\{a\}\\u\{1b\}\[31mred/;
test('the style error escapes the title on one line', () => {
  const cli = createCli();
  const report = { findings: [finding(1, { category: 'style', severity: 'high', title: hostileTitle })] };
  const notice = rejected(cli, record(cli, report, createRepo().sha()));
  assert.match(notice, escapedTitle);
  assert.doesNotMatch(notice, /\u001b/);
});
test('verdict and pending escape finding titles', () => {
  const repo = reviewBranch();
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const findings = [finding(1, { severity: 'medium', title: hostileTitle })];
  success(record(cli, { findings }, repo.sha()));
  for (const printed of [verdict(cli, repo), success(cli.trust('pending'))]) {
    assert.match(printed, escapedTitle);
    assert.doesNotMatch(printed, /\u001b/);
  }
});
test('style findings stay out of pending and of the trust report', () => {
  const cli = createCli();
  const kinds = ['bug', 'style', 'style', 'style', 'bug'];
  const report = { findings: kinds.map((category, i) => finding(i + 1, { category })) };
  success(record(cli, report, createRepo().sha()));
  const pending = success(cli.trust('pending'));
  assert.deepEqual([1, 2, 3, 4, 5].filter((line) => pending.includes(`Problem on line ${line}`)), [1, 5]);
  assert.match(success(cli.trust('report')), /\| reviewer-gpt \|[^\n]*\| \* \| ts \| 2 \|/);
});

const rules = (repo, cli = createCli(), ...args) => cli.trust('review-rules', '--dir', repo.dir, ...args);
const warning = /(?:warn|⚠)[^\n]*REVIEW\.md|(?:PR|branch)[^\n]*(?:changes?|adds?|modifies?)[^\n]*REVIEW\.md|REVIEW\.md[^\n]*(?:changed|added|modified|differs)[^\n]*(?:PR|branch)/i;
const absent = /no REVIEW\.md|REVIEW\.md[^\n]*(?:not found|does not exist|missing)/i;
for (const change of ['rewrite', 'add', 'untouched', 'absent']) {
  test(`review-rules: REVIEW.md is ${change === 'rewrite' ? 'rewritten' : change === 'add' ? 'added' : change}`, () => {
    const repo = createRepo();
    const hasMainRules = ['rewrite', 'untouched'].includes(change);
    if (hasMainRules) repo.commit('REVIEW.md', 'Main rule\n');
    repo.git('push', '-q', 'origin', 'main');
    repo.git('checkout', '-qb', 'stack');
    if (change === 'rewrite') repo.commit('REVIEW.md', 'Stack rule\n');
    repo.git('checkout', '-qb', 'feature');
    if (['rewrite', 'add'].includes(change)) repo.commit('REVIEW.md', 'PR rule\n');
    else repo.commit('notes.md');
    const result = rules(repo);
    const printed = success(result);
    assert.match(printed, hasMainRules ? /^  \| Main rule$/m : absent);
    assert.doesNotMatch(printed, /Stack rule|PR rule/);
    if (['rewrite', 'add'].includes(change)) assert.match(output(result), warning);
    else assert.doesNotMatch(output(result), warning);
    if (change === 'add') assert.match(printed, /\bmain\b/i);
  });
}
test('review-rules prefers --main, then origin/HEAD, origin/main, origin/master, main and master', () => {
  const repo = createRepo({ main: 'trunk' });
  const refs = [
    ['refs/remotes/origin/trunk', 'Remote trunk'],
    ['refs/remotes/origin/main', 'Remote main'],
    ['refs/remotes/origin/master', 'Remote master'],
    ['refs/heads/main', 'Local main'],
    ['refs/heads/master', 'Local master'],
  ];
  const cli = createCli();
  const chosen = repo.commit('REVIEW.md', 'Explicit rules\n');
  repo.git('branch', 'chosen', chosen);
  for (const [ref, rule] of refs) repo.git('update-ref', ref, repo.commit('REVIEW.md', `${rule}\n`));
  repo.git('symbolic-ref', 'refs/remotes/origin/HEAD', refs[0][0]);
  assert.match(success(rules(repo, cli, '--main', 'chosen')), /^  \| Explicit rules$/m);
  for (const [ref, rule] of refs) {
    assert.ok(success(rules(repo, cli)).split('\n').includes(`  | ${rule}`), ref);
    repo.git('update-ref', '-d', ref);
  }
});
test('review-rules rejects a missing explicit --main even when main exists', () => {
  const result = rules(createRepo(), createCli(), '--main', 'missing-main');
  assert.equal(result.status, 1, output(result));
  assert.match(output(result), /--main[^\n]*missing-main[^\n]*does not exist/);
  assert.doesNotMatch(output(result), absent);
});
test('review-rules requires --main for a trunk-only repo even with a profile branch', () => {
  const repo = createRepo({ main: 'trunk' });
  repo.commit('REVIEW.md', 'Trunk rule\n');
  repo.git('remote', 'remove', 'origin');
  const cli = createCli();
  const local = rules(repo, cli);
  assert.equal(local.status, 1, output(local));
  assert.match(output(local), /--main/);
  assert.match(success(rules(repo, cli, '--main', 'trunk')), /^  \| Trunk rule$/m);

  repo.git('remote', 'add', 'origin', 'https://github.com/ana/demo.git');
  cli.env.GIT_ALLOW_PROTOCOL = 'file';
  const profile = '.local/share/devline-harness/profiles/github.com/ana/demo.json';
  mkdirSync(dirname(join(cli.home, profile)), { recursive: true });
  cli.file(profile, { ticket: { branchFrom: 'trunk' } });
  const profiled = rules(repo, cli);
  assert.equal(profiled.status, 1, output(profiled));
  assert.match(output(profiled), /--main/);
});
test('review-rules uses the stack base for its warning and main for its text', () => {
  const repo = createRepo();
  repo.commit('REVIEW.md', 'Main rule\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'stack');
  repo.commit('REVIEW.md', 'Stack rule\n');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('notes.md');
  const cli = createCli();
  assert.match(success(rules(repo, cli)), warning);
  const result = rules(repo, cli, '--base', 'stack');
  assert.match(success(result), /^  \| Main rule$/m);
  assert.doesNotMatch(output(result), /Stack rule/);
  assert.doesNotMatch(output(result), warning);
});
test('review-rules reports Git errors without claiming REVIEW.md is absent', () => {
  const result = rules(createRepo(), createCli(), '--base', 'missing-base');
  assert.equal(result.status, 1, output(result));
  assert.match(output(result), /missing-base/);
  assert.doesNotMatch(output(result), absent);
});
test('review-rules quotes every line and escapes controls', () => {
  const repo = createRepo();
  repo.git('remote', 'remove', 'origin');
  repo.commit('REVIEW.md', 'One rule\n\u001b[31mRed\u001b[0m\n');
  const printed = success(rules(repo));
  assert.match(printed, /^  \| One rule\n  \| [^\n]*\[31mRed[^\n]*\[0m$/m);
  assert.doesNotMatch(printed, /\u001b/);
  for (const action of [/remove[^.\n]*security area/i, /lower[^.\n]*severity/i, /(?:ask[^.\n]*run|run[^.\n]*command)/i]) {
    assert.match(printed, action);
  }
});
test('review-rules rejects more than 30000 bytes', () => {
  const repo = createRepo();
  const limit = 30_000;
  repo.git('remote', 'remove', 'origin');
  repo.commit('REVIEW.md', 'é'.repeat(limit / 2));
  success(rules(repo));
  repo.commit('REVIEW.md', 'é'.repeat(limit / 2) + 'x');
  const result = rules(repo);
  assert.equal(result.status, 1, output(result));
  assert.match(output(result), /REVIEW\.md[^\n]*bytes/);
});

function ruledRepo(rule = 'Main rule\n') {
  const repo = createRepo();
  repo.commit('REVIEW.md', rule);
  repo.git('push', '-q', 'origin', 'main');
  return repo;
}
const impostorCommit = (repo) => {
  repo.git('checkout', '-qb', 'impostor');
  return repo.commit('REVIEW.md', 'Impostor rule\n');
};
for (const [kind, create] of [['tag', 'tag'], ['local branch', 'branch']]) {
  test(`review-rules: a ${kind} called origin/main does not replace the remote branch`, () => {
    const repo = ruledRepo();
    repo.git('remote', 'set-head', 'origin', '-d');
    repo.git(create, 'origin/main', impostorCommit(repo));
    assert.match(success(rules(repo)), /^  \| Main rule$/m);
  });
}
test('review-rules: a tag called main does not replace the local branch', () => {
  const repo = ruledRepo();
  repo.git('remote', 'remove', 'origin');
  repo.git('tag', 'main', impostorCommit(repo));
  assert.match(success(rules(repo)), /^  \| Main rule$/m);
});
for (const branch of ['origin/main', 'origin/master']) {
  test(`review-rules ignores a local ${branch} branch when there is no remote`, () => {
    const repo = ruledRepo();
    repo.git('remote', 'remove', 'origin');
    repo.git('branch', branch, impostorCommit(repo));
    const printed = success(rules(repo));
    assert.match(printed, /^  \| Main rule$/m);
    assert.doesNotMatch(printed, /^  \| Impostor rule$/m);
  });
}
test('review-rules --main refuses a tag', () => {
  const repo = ruledRepo();
  repo.git('tag', 'release', impostorCommit(repo));
  const result = rules(repo, createCli(), '--main', 'release');
  assert.equal(result.status, 1, output(result));
  assert.match(output(result), /release/);
  assert.doesNotMatch(output(result), /Impostor rule/);
});
test('review-rules --main origin/main reads the remote branch, not a local one of that name', () => {
  const repo = ruledRepo();
  repo.git('branch', 'origin/main', impostorCommit(repo));
  assert.match(success(rules(repo, createCli(), '--main', 'origin/main')), /^  \| Main rule$/m);
});
test('review-rules --base origin/main still warns with a tag of that name on HEAD', () => {
  const repo = ruledRepo();
  repo.git('checkout', '-qb', 'feature');
  repo.commit('REVIEW.md', 'PR rule\n');
  repo.git('tag', 'origin/main');
  const result = rules(repo, createCli(), '--base', 'origin/main');
  assert.match(success(result), /^  \| Main rule$/m);
  assert.match(output(result), warning);
});
test('review-rules works the same from a subfolder', () => {
  const repo = ruledRepo();
  repo.git('checkout', '-qb', 'feature');
  repo.commit('REVIEW.md', 'PR rule\n');
  repo.commit('src/a.ts');
  const cli = createCli();
  const fromRoot = rules(repo, cli);
  const fromSubfolder = cli.trust('review-rules', '--dir', join(repo.dir, 'src'));
  assert.equal(success(fromSubfolder), success(fromRoot));
  assert.equal(fromSubfolder.stderr, fromRoot.stderr);
  assert.match(output(fromSubfolder), warning);
});
test('review-rules prints CRLF and tabs without escapes', () => {
  const printed = success(rules(ruledRepo('First rule\r\n\tSecond rule\r\n')));
  assert.match(printed, /^  \| First rule$/m);
  assert.match(printed, /^  \| \s*Second rule$/m);
  assert.doesNotMatch(printed, /\\u\{(?:d|9)\}|\r/);
});
test('review-rules states the style cap on its first line', () => {
  const repo = ruledRepo();
  const firstLine = (cli) => success(rules(repo, cli)).split('\n')[0];
  assert.match(firstLine(createCli()), /\b5\b/);
  const cli = createCli();
  cli.file('.local/share/devline-harness/policy.json', { land: { maxStyleFindings: 2 } });
  assert.match(firstLine(cli), /\b2\b/);
  assert.doesNotMatch(firstLine(cli), /\b5\b/);
});

test('policy rejects a negative style cap', () => {
  const cli = createCli();
  cli.file('.local/share/devline-harness/policy.json', { land: { maxStyleFindings: -1 } });
  const result = record(cli, { findings: [finding(1)] }, createRepo().sha());
  assert.match(rejected(cli, result), /cannot be negative/);
});

test('the PR template includes a heading for risk and how to undo it', () => {
  const template = readFileSync(new URL('../../.github/pull_request_template.md', import.meta.url), 'utf8');
  assert.match(template, /^#+ Risk and how to undo it$/m);
});
test('the forge PR body instructions ask for risk and how to undo it', () => {
  const skill = readFileSync(new URL('../../skills/forge/SKILL.md', import.meta.url), 'utf8');
  assert.match(skill, /\bBody:[^\n]*\brisk\b[^\n]*\bhow to undo it\b/i);
});
