const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Someone else's text on one line: no line breaks, colours or characters that make it read as something else. */
export const visible = (text) => String(text).replace(HIDDEN, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);

/** JSON that reads as what it is and parses back to the same value. */
export const safeJson = (value) => JSON.stringify(value, null, 2)
  .replace(HIDDEN, (char) => (char === '\n' ? char : [...Array(char.length).keys()].map((at) => `\\u${char.charCodeAt(at).toString(16).padStart(4, '0')}`).join('')));

const bytesOf = (char) => [...Buffer.from(char)].map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`).join('');

/** A single bash argument. Anything invisible becomes an escape, so the command can be copied as it is. */
export function shellQuote(text) {
  const plain = String(text);
  if (plain.search(HIDDEN) < 0) return `'${plain.replaceAll("'", "'\\''")}'`;
  return `$'${plain.replace(/[\\']/g, '\\$&').replace(HIDDEN, bytesOf)}'`;
}
