const SPENT = String.raw`(?<![a-z])(?:exceeded|exhausted|reached|hit)(?![a-z])`;
// "disk quota exceeded" and "memory limit exceeded" are failures of the machine; `quota.ts` and `rate-limit.test.ts` are files.
const ALLOWANCE = String.raw`(?:(?<![a-z])(?:your|rate|usage|requests?|api|daily|weekly|monthly|hourly|plan|tier|credit)[ _-]limits?|(?<!disk )(?<![a-z])quota|(?<![a-z])credits|(?<![a-z])your capacity)(?!\.?[a-z])`;
const NOTICES = [
  '(?:RESOURCE|MODEL_CAPACITY)_EXHAUSTED',
  'too[ _]many[ _]requests',
  String.raw`(?:status|code|error|http(?:/[\d.]+)?)["']?\s*[:=]?\s*429(?!\d)`,
  'rate[ _]limit[ _]error',
  '(?:out of|insufficient)[ _](?:credits|quota)',
  `${SPENT}.{0,60}?${ALLOWANCE}`,
  `${ALLOWANCE}.{0,40}?${SPENT}`,
];

/** How a program says it is out of quota. The word on its own is not enough. */
export const QUOTA_SPENT = new RegExp(`^.*(?:${NOTICES.join('|')}).*$`, 'im');
