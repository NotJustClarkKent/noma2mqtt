/** Replaces control characters so a value from the cloud cannot break or forge output lines. */
function sanitizeCell(text: string): string {
  return text.replace(/\p{Cc}/gu, ' ');
}

/**
 * Renders rows as left-aligned plain-text columns under a header row.
 *
 * @example
 * ```ts
 * formatTable(['name', 'value'], [['speed', 'number 3']]);
 * ```
 */
export function formatTable(header: string[], rows: string[][]): string[] {
  const cleanRows = [header, ...rows].map((row) => row.map(sanitizeCell));
  const widths = header.map((_, column) =>
    Math.max(...cleanRows.map((row) => (row[column] ?? '').length)),
  );

  return cleanRows.map((row) =>
    row
      .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column] ?? 0)))
      .join('  ')
      .trimEnd(),
  );
}

/** Sanitizes free text (a label, a model string) for printing. */
export function printable(text: string): string {
  return sanitizeCell(text);
}
