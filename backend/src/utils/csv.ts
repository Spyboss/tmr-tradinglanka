/**
 * Minimal RFC 4180 CSV helpers.
 *
 * Excel parses a quoted field literally, so any value containing a comma, a
 * double quote or a line break has to be wrapped in quotes with internal quotes
 * doubled. A customer address almost always contains a comma, so building CSV by
 * joining raw values silently produces extra columns - which is what the inline
 * export in frontend/src/pages/Inventory/InventoryReport.jsx does. Use these
 * helpers instead of joining strings by hand.
 */

/** Byte order mark. Without it Excel on Windows reads the file as the ANSI codepage and mangles non-ASCII text. */
export const CSV_BOM = '\uFEFF';

/** Excel expects CRLF; a bare LF can make it fold the whole file into a single row. */
export const CSV_EOL = '\r\n';

export const escapeCsvValue = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  if (raw === '') return '';
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
};

export const toCsvRow = (values: unknown[]): string => values.map(escapeCsvValue).join(',');
