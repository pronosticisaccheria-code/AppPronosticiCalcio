/**
 * Spreadsheet helpers: tables addressed by column name, Config reading, Log writing.
 * Columns are always found by header name, never by position.
 */
const Sheets = (() => {
  const LOG_KEEP_ROWS = 500;

  const sheet = (name) => {
    const s = SpreadsheetApp.getActive().getSheetByName(name);
    if (!s) throw new Error(`Scheda mancante: ${name}`);
    return s;
  };

  /** Returns { header, rows, col } for the first `width` columns (default: all). */
  const readRange = (name, width) => {
    const s = sheet(name);
    const lastRow = s.getLastRow();
    const lastCol = width || s.getLastColumn();
    const values = s.getRange(1, 1, Math.max(lastRow, 1), lastCol).getValues();
    const header = values.shift().map(String);
    const col = Object.fromEntries(header.map((h, i) => [h, i]));
    return { sheet: s, header, rows: values, col };
  };

  /** Rows as objects, skipping rows whose first cell is empty. */
  const readObjects = (name) => {
    const { header, rows } = readRange(name);
    return rows
      .filter((r) => r[0] !== '')
      .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
  };

  /** Config as { key: value }. Empty cells stay ''. */
  const config = () => Object.fromEntries(readObjects('Config').map((r) => [r.key, r.value]));

  /** Appends one row to Log and trims old rows. Never pass secrets here. */
  const log = (level, source, message) => {
    const s = sheet('Log');
    s.appendRow([new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), level, source, String(message).slice(0, 2000)]);
    const extra = s.getLastRow() - 1 - LOG_KEEP_ROWS;
    if (extra > 50) s.deleteRows(2, extra);
  };

  return { sheet, readRange, readObjects, config, log };
})();
