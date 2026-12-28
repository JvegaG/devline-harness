const SPENT = String.raw`(?<![a-z])(?:exceeded|exhausted|reached|hit)(?![a-z])`;
// «disk quota exceeded» o «memory limit exceeded» son fallos de la máquina, y `quota.ts` es un archivo.
const ALLOWANCE = String.raw`(?:(?<![a-z])(?:rate|usage|requests?|api|daily|weekly|monthly|hourly|plan)[ _-]limits?|(?<!disk )(?<![a-z])quota(?!\.[a-z])|(?<![a-z])(?:credits|capacity))(?![a-z])`;
const NOTICES = [
  'RESOURCE_EXHAUSTED',
  'too[ _]many[ _]requests',
  String.raw`(?:status|code|error|http(?:/[\d.]+)?)["']?\s*[:=]?\s*429(?!\d)`,
  'rate[ _]limit[ _]error',
  '(?:out of|insufficient)[ _](?:credits|quota)',
  `${SPENT}.{0,60}?${ALLOWANCE}`,
  `${ALLOWANCE}.{0,40}?${SPENT}`,
];

/** Frases con las que un programa dice que se acabó la cuota. La palabra suelta no basta. */
export const QUOTA_SPENT = new RegExp(`^.*(?:${NOTICES.join('|')}).*$`, 'im');
