const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Un texto ajeno en una sola línea: sin saltos, colores ni caracteres que hagan leer algo distinto de lo que hay. */
export const visible = (text) => String(text).replace(HIDDEN, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);

export const shellQuote = (text) => `'${String(text).replaceAll("'", "'\\''")}'`;
