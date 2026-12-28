import { POLICY } from './ledger.mjs';
import { SEVERITIES } from './vocabulary.mjs';

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isList = Array.isArray;
const isRow = (value) => value !== null && typeof value === 'object' && !isList(value);

function findingProblems(finding, index) {
  const name = `findings[${index}]`;
  return [
    SEVERITIES.includes(finding.severity) ? null : `${name}: severidad «${finding.severity}»`,
    isText(finding.title) ? null : `${name}: sin título`,
    isText(finding.file) && Number.isInteger(finding.line) ? null : `${name}: sin archivo y línea`,
    isText(finding.evidence) ? null : `${name}: sin evidencia`,
  ];
}

function securityProblems(rows) {
  const byArea = new Map(rows.map((row) => [row.area, row]));
  return POLICY.land.securityAreas.map((area) => {
    const row = byArea.get(area);
    if (!row) return `security: falta el área «${area}»`;
    if (typeof row.ok !== 'boolean' && row.applies !== false) return `security: «${area}» no dice si está bien`;
    return isText(row.evidence) ? null : `security: «${area}» no dice qué se miró`;
  });
}

function qualityProblems(rows) {
  return rows.map((row, index) => (isText(row.module) && Number.isFinite(row.final) ? null : `quality[${index}]: sin módulo o sin nota`));
}

function previousProblems(rows = []) {
  return rows.map((row, index) => (isText(row.id) && typeof row.fixed === 'boolean' && isText(row.evidence) ? null : `previous[${index}]: necesita id, fixed y evidence`));
}

/** Un área marcada mal y sin su hallazgo es un fallo que el revisor vio y nadie seguiría. */
function silentFailures({ security, findings, previous = [] }) {
  const reported = new Set(findings.filter((f) => f.category === 'security').map((f) => f.area));
  const stillOpen = new Set(previous.filter((row) => row.fixed === false).map((row) => row.id));
  return security
    .filter((row) => row.ok === false && row.applies !== false && !reported.has(row.area) && !stillOpen.has(row.previous))
    .map(({ area }) => `security: «${area}» tiene un fallo, pero ningún hallazgo lo recoge (category "security" y area "${area}", o, en esa misma fila de security, "previous": "<id>" del que sigue abierto)`);
}

const LISTS = ['findings', 'security', 'failurePaths', 'reuse', 'tests', 'quality'];

function shapeProblems(report) {
  if (!isRow(report)) return ['el informe no es un objeto JSON'];
  return [...LISTS, ...['previous', 'ticketCoverage'].filter((key) => report[key] !== undefined)].map((key) => {
    if (!isList(report[key])) return `falta «${key}»${key === 'security' ? ': la revisión no recorrió las áreas de seguridad' : ' (puede ir vacía)'}`;
    return report[key].every(isRow) ? null : `«${key}» tiene una fila que no es un objeto`;
  }).filter(Boolean);
}

const verdictProblems = (name, rows, field) => rows.map((row, index) => (typeof row[field] === 'boolean' ? null : `${name}[${index}]: falta ${field} (true o false)`));

/** Qué le falta al informe para poder fiarse de él. Vacío si está completo. */
export function reportProblems(report) {
  const shape = shapeProblems(report);
  if (shape.length) return shape;
  return [
    ...report.findings.flatMap(findingProblems),
    ...securityProblems(report.security),
    ...verdictProblems('failurePaths', report.failurePaths, 'ok'),
    ...verdictProblems('tests', report.tests, 'bites'),
    ...verdictProblems('ticketCoverage', report.ticketCoverage ?? [], 'met'),
    ...qualityProblems(report.quality),
    ...previousProblems(report.previous),
    ...silentFailures(report),
  ].filter(Boolean);
}
