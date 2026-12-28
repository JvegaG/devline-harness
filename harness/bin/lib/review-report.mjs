import { POLICY } from './ledger.mjs';
import { withCurrentArea } from './security-areas.mjs';
import { SEVERITIES } from './vocabulary.mjs';

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isList = Array.isArray;
const isRow = (value) => value !== null && typeof value === 'object' && !isList(value);

function findingProblems(finding, index) {
  const name = `findings[${index}]`;
  return [
    SEVERITIES.includes(finding.severity) ? null : `${name}: severity "${finding.severity}"`,
    isText(finding.title) ? null : `${name}: no title`,
    isText(finding.file) && Number.isInteger(finding.line) ? null : `${name}: no file and line`,
    isText(finding.evidence) ? null : `${name}: no evidence`,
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
  return rows.map((row, index) => (isText(row.module) && Number.isFinite(row.final) ? null : `quality[${index}]: no module or no score`));
}

function previousProblems(rows = []) {
  return rows.map((row, index) => (isText(row.id) && typeof row.fixed === 'boolean' && isText(row.evidence) ? null : `previous[${index}]: id, fixed and evidence are required`));
}

/** An area marked as wrong without its finding is a failure the reviewer saw and nobody would follow up. */
function silentFailures({ security, findings, previous = [] }) {
  const reported = new Set(findings.filter((f) => f.category === 'security').map((f) => f.area));
  const stillOpen = new Set(previous.filter((row) => row.fixed === false).map((row) => row.id));
  return security
    .filter((row) => row.ok === false && row.applies !== false && !reported.has(row.area) && !stillOpen.has(row.previous))
    .map(({ area }) => `security: "${area}" has a failure, but no finding covers it (category "security" and area "${area}", or, in that same security row, "previous": "<id>" of the one that is still open)`);
}

const LISTS = ['findings', 'security', 'failurePaths', 'reuse', 'tests', 'ticketCoverage', 'quality'];

function shapeProblems(report) {
  if (!isRow(report)) return ['the report is not a JSON object'];
  return [...LISTS, ...(report.previous === undefined ? [] : ['previous'])].map((key) => {
    if (!isList(report[key])) return `"${key}" is missing${key === 'security' ? ': the review did not go through the security areas' : ' (it can be empty)'}`;
    return report[key].every(isRow) ? null : `"${key}" has a row that is not an object`;
  }).filter(Boolean);
}

const verdictProblems = (name, rows, field) => rows.map((row, index) => (typeof row[field] === 'boolean' ? null : `${name}[${index}]: ${field} is missing (true or false)`));

/** The report with today's area names: it may have been written before the harness was in English. */
export function withCurrentAreas(report) {
  if (!isRow(report)) return report;
  const { security, findings } = report;
  return { ...report, ...(isList(security) && { security: security.map(withCurrentArea) }), ...(isList(findings) && { findings: findings.map(withCurrentArea) }) };
}

/** What the report lacks to be trusted. Empty if it is complete. */
export function reportProblems(report) {
  const shape = shapeProblems(report);
  if (shape.length) return shape;
  return [
    ...report.findings.flatMap(findingProblems),
    ...securityProblems(report.security),
    ...verdictProblems('failurePaths', report.failurePaths, 'ok'),
    ...verdictProblems('tests', report.tests, 'bites'),
    ...verdictProblems('ticketCoverage', report.ticketCoverage, 'met'),
    ...qualityProblems(report.quality),
    ...previousProblems(report.previous),
    ...silentFailures(report),
  ].filter(Boolean);
}
