import { POLICY } from './ledger.mjs';
import { withCurrentArea } from './security-areas.mjs';
import { finalScore } from './rubric-score.mjs';
import { visible } from './visible.mjs';
import { CATEGORIES, SEVERITIES, STYLE } from './vocabulary.mjs';

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isList = Array.isArray;
const isRow = (value) => value !== null && typeof value === 'object' && !isList(value);

function rowProblems(finding, name) {
  return [
    SEVERITIES.includes(finding.severity) ? null : `${name}: severity "${finding.severity}"`,
    // Reports from before may not have it; with another spelling, taste would escape its limit.
    finding.category == null || CATEGORIES.includes(finding.category) ? null : `${name}: category "${visible(finding.category)}", use ${CATEGORIES.join(', ')}`,
    isText(finding.title) ? null : `${name}: no title`,
    isText(finding.file) && Number.isInteger(finding.line) ? null : `${name}: no file and line`,
    isText(finding.evidence) ? null : `${name}: no evidence`,
  ];
}

function preExistingProblems(rows = []) {
  return rows.flatMap((row, index) => [
    ...rowProblems(row, `preExisting[${index}]`),
    isText(row.why) ? null : `preExisting[${index}]: "why" is missing: why it is not from this PR, nor made worse by it`,
    row.category === STYLE ? `preExisting[${index}]: old code is not reviewed for ${STYLE}` : null,
  ]);
}

/** The limit is only for taste: a real failure is always reported, so it cannot travel as style nor be left out for it. */
function styleProblems(findings) {
  const style = findings.filter(({ category }) => category === STYLE);
  const { maxStyleFindings: max } = POLICY.land;
  return [
    ...style.filter(({ severity }) => severity !== 'low').map(({ title }) => `"${visible(title)}" is ${STYLE} and is not low: if it breaks something, it has another category`),
    style.length > max ? `${style.length} ${STYLE} findings: keep the ${max} most useful ones. The reviewer chooses them: give the report back` : null,
  ];
}

function securityProblems(rows) {
  const byArea = new Map(rows.map((row) => [row.area, row]));
  return POLICY.land.securityAreas.map((area) => {
    const row = byArea.get(area);
    if (!row) return `security: the area "${area}" is missing`;
    if (typeof row.ok !== 'boolean' && row.applies !== false) return `security: "${area}" does not say whether it is right`;
    return isText(row.evidence) ? null : `security: "${area}" does not say what was checked`;
  });
}

function qualityProblems(rows) {
  return rows.map((row, index) => (isText(row.module) && Number.isFinite(finalScore(row)) ? null : `quality[${index}]: no module, or a dimension without its score from 0 to 10`));
}

function previousProblems(rows = []) {
  return rows.map((row, index) => (isText(row.id) && typeof row.fixed === 'boolean' && isText(row.evidence) ? null : `previous[${index}]: id, fixed and evidence are required`));
}

/** An area marked as wrong without its finding is a failure the reviewer saw and nobody would follow up. */
function silentFailures({ security, findings, preExisting = [], previous = [] }) {
  const reported = new Set([...findings, ...preExisting].filter((f) => f.category === 'security').map((f) => f.area));
  const stillOpen = new Set(previous.filter((row) => row.fixed === false).map((row) => row.id));
  return security
    .filter((row) => row.ok === false && row.applies !== false && !reported.has(row.area) && !stillOpen.has(row.previous))
    .map(({ area }) => `security: "${area}" has a failure, but no finding covers it (category "security" and area "${area}", or, in that same security row, "previous": "<id>" of the one that is still open)`);
}

const LISTS = ['findings', 'security', 'failurePaths', 'reuse', 'tests', 'ticketCoverage', 'quality'];
const OPTIONAL = ['preExisting', 'previous'];

function shapeProblems(report) {
  if (!isRow(report)) return ['the report is not a JSON object'];
  return [...LISTS, ...OPTIONAL.filter((key) => report[key] !== undefined)].map((key) => {
    if (!isList(report[key])) return `"${key}" is missing${key === 'security' ? ': the review did not go through the security areas' : ' (it can be empty)'}`;
    return report[key].every(isRow) ? null : `"${key}" has a row that is not an object`;
  }).filter(Boolean);
}

const verdictProblems = (name, rows, field) => rows.map((row, index) => (typeof row[field] === 'boolean' ? null : `${name}[${index}]: ${field} is missing (true or false)`));

/** The report with today's area names: it may have been written before the harness was in English. */
export function withCurrentAreas(report) {
  if (!isRow(report)) return report;
  const current = ['security', 'findings', 'preExisting'].filter((key) => isList(report[key]));
  return { ...report, ...Object.fromEntries(current.map((key) => [key, report[key].map(withCurrentArea)])) };
}

/** What the report lacks to be trusted. Empty if it is complete. */
export function reportProblems(report) {
  const shape = shapeProblems(report);
  if (shape.length) return shape;
  return [
    ...report.findings.flatMap((row, index) => rowProblems(row, `findings[${index}]`)),
    ...preExistingProblems(report.preExisting),
    ...styleProblems(report.findings),
    ...securityProblems(report.security),
    ...verdictProblems('failurePaths', report.failurePaths, 'ok'),
    ...verdictProblems('tests', report.tests, 'bites'),
    ...verdictProblems('ticketCoverage', report.ticketCoverage, 'met'),
    ...qualityProblems(report.quality),
    ...previousProblems(report.previous),
    ...silentFailures(report),
  ].filter(Boolean);
}
