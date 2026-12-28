const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Un texto ajeno en una sola línea: sin saltos, colores ni caracteres que hagan leer algo distinto de lo que hay. */
export const visible = (text) => String(text).replace(HIDDEN, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);

/** JSON que se lee sin sorpresas y que, al interpretarlo, da el mismo valor. */
export const safeJson = (value) => JSON.stringify(value, null, 2)
  .replace(HIDDEN, (char) => (char === '\n' ? char : [...Array(char.length).keys()].map((at) => `\\u${char.charCodeAt(at).toString(16).padStart(4, '0')}`).join('')));

const bytesOf = (char) => [...Buffer.from(char)].map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`).join('');

/** Un solo argumento para bash. Lo que no se ve va como código, para que la orden se pueda copiar tal cual. */
export function shellQuote(text) {
  const plain = String(text);
  if (plain.search(HIDDEN) < 0) return `'${plain.replaceAll("'", "'\\''")}'`;
  return `$'${plain.replace(/[\\']/g, '\\$&').replace(HIDDEN, bytesOf)}'`;
}
