/**
 * Reads dropped files in the browser (nothing is uploaded) and routes them:
 *  - a .csv in FORESIGHT's own format → dataset straight away
 *  - raw .xlsx ATS exports → dataset plus a report to preview before it replaces the current data
 */
import type { Dataset } from '../types';
import { parseActualsCsv } from './importCsv';
import { buildDatasetFromExports, detectKind, sheetToRows, type Cell, type ImportReport, type Row } from './importExcel';

export type LoadResult =
  | { kind: 'csv'; dataset: Dataset; warnings: string[] }
  | { kind: 'excel'; dataset: Dataset; report: ImportReport; files: { name: string; role: string }[] };

const isExcel = (f: File) => /\.xlsx$/i.test(f.name);

export async function loadFiles(files: File[]): Promise<LoadResult> {
  if (!files.length) throw new Error('No file selected.');
  const excel = files.filter(isExcel);
  if (!excel.length) {
    const csv = files.find((f) => /\.csv$/i.test(f.name));
    if (!csv) throw new Error('Use an .xlsx export or a .csv file (older .xls files: open in Excel and save as .xlsx).');
    const { dataset, warnings } = parseActualsCsv(await csv.text());
    return { kind: 'csv', dataset, warnings };
  }

  // Loaded on demand: the Excel reader is only downloaded when someone imports a workbook.
  const { readSheet } = await import('read-excel-file/browser');
  let requisitions: Row[] | undefined;
  let hires: Row[] | undefined;
  const roles: { name: string; role: string }[] = [];
  for (const f of excel) {
    const { headers, rows } = sheetToRows((await readSheet(f)) as Cell[][]);
    const kind = detectKind(headers);
    if (kind === 'requisitions' && !requisitions) requisitions = rows;
    else if (kind === 'hires' && !hires) hires = rows;
    roles.push({ name: f.name, role: kind === 'requisitions' ? 'Requisitions (main data)' : kind === 'hires' ? 'Hires (SLA misses)' : 'Not used: columns not recognised' });
  }
  if (!requisitions) {
    throw new Error(
      'No requisitions export found. FORESIGHT needs a file with one row per requisition and the columns "approved date", "mapped business sector" and "original openings" (e.g. "new openings trended.xlsx").',
    );
  }
  const { dataset, report } = buildDatasetFromExports(requisitions, hires);
  dataset.meta = {
    label: roles.filter((r) => !r.role.startsWith('Not')).map((r) => r.name).join(' + '),
    mapping: report.mapping,
    notes: report.notes,
  };
  return { kind: 'excel', dataset, report, files: roles };
}
