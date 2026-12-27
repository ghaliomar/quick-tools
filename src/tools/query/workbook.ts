// Reads the sheets of an .xlsx file as Arrow tables. Loaded only when one is opened.
import type { Table } from 'apache-arrow';
import readXlsxFile from 'read-excel-file/browser';
import { arrowTable, sheetColumns, type Cell } from './excel';

export interface WorkbookSheet {
  sheet: string;
  /** Null for an empty sheet. */
  table: Table | null;
}

export async function readWorkbook(file: File): Promise<WorkbookSheet[]> {
  const sheets = await readXlsxFile(file);
  return sheets.map(({ sheet, data }) => {
    const columns = sheetColumns(data as Cell[][]);
    return { sheet, table: columns ? arrowTable(columns) : null };
  });
}
