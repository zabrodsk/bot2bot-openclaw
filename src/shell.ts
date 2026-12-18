// POSIX single-quoting for one shell word.
export const shellEscape = (value: string): string =>
  /^[\w./:=@%+-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
