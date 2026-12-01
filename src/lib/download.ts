/** Save text as a file through a temporary object URL (CSV / JSON exports). */
export function downloadFile(name: string, body: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([body], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/**
 * A CSV cell's text made inert for spreadsheets: one that starts (after whitespace) with = + - @, tab or CR runs as a
 * formula on open, quoted or not, and exports carry other players' names and titles. A leading ' shows it as text. A
 * plain number (a negative price gap) can't be a formula and stays a number.
 */
export function csvText(v: unknown): string {
  const s = String(v ?? '');
  return /^\s*[=+\-@\t\r]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s) ? `'${s}` : s;
}
/** One CSV cell: `csvText`, quoted (RFC 4180) when it holds a comma, quote or line break (a bare CR too). */
export const csvCell = (v: unknown): string => {
  const s = csvText(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** `YYYY-MM-DD` for export file names. */
export const dateStamp = () => new Date().toISOString().slice(0, 10);
