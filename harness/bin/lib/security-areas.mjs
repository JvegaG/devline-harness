/** Names the security areas had before the harness was in English. */
const FORMER_AREAS = {
  entradas: 'inputs', permisos: 'permissions', inyeccion: 'injection', secretos: 'secrets', 'datos-privados': 'private-data',
  red: 'network', archivos: 'files', abuso: 'abuse', dependencias: 'dependencies', modelos: 'models',
};

/** The same row with the current name of its area. What was saved before keeps its meaning. */
export const withCurrentArea = (row) => (Object.hasOwn(FORMER_AREAS, row?.area ?? '') ? { ...row, area: FORMER_AREAS[row.area] } : row);
