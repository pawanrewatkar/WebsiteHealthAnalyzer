// Section Finder Excel exports (runs in the browser).
export interface SfRow { url: string; sections: string; match: string; heading: string; shot?: string }
export interface SfSummary { source: string; site: string; searched: string; method: string; filters: string; scanned: number; withCount: number; withoutCount: number; failed: string[]; date: string }

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const IMG_W = 360, IMG_H = 225;

function header(ws: import('exceljs').Worksheet, cols: string[]) {
  const r = ws.addRow(cols);
  r.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
}
const link = (url: string) => ({ text: url, hyperlink: url });

/** Full report: pages with the section (with screenshots), pages without, summary. */
export async function sectionsExcelBlob(rows: SfRow[], without: string[], s: SfSummary): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Website Health Analyzer';

  const ws = wb.addWorksheet('Pages with section', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [{ width: 6 }, { width: 60 }, { width: 34 }, { width: 22 }, { width: 40 }, { width: 50 }];
  header(ws, ['#', 'Page URL', 'Section(s) found', 'Match', 'Section heading on that page', 'Screenshot']);
  rows.forEach((r, i) => {
    const row = ws.addRow([i + 1, link(r.url), r.sections, r.match, r.heading, r.shot ? '' : '—']);
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell(2).font = { color: { argb: 'FF2563EB' }, underline: true };
    if (r.shot) {
      const id = wb.addImage({ base64: r.shot, extension: 'jpeg' });
      row.height = IMG_H * 0.75 + 6;
      ws.addImage(id, { tl: { col: 5.05, row: row.number - 1 + 0.03 }, ext: { width: IMG_W, height: IMG_H } });
    }
  });

  const wo = wb.addWorksheet('Pages without section');
  wo.columns = [{ width: 6 }, { width: 80 }];
  header(wo, ['#', 'Page URL']);
  without.forEach((u, i) => { const r = wo.addRow([i + 1, link(u)]); r.getCell(2).font = { color: { argb: 'FF2563EB' }, underline: true }; });

  const sm = wb.addWorksheet('Summary');
  sm.columns = [{ width: 30 }, { width: 90 }];
  header(sm, ['Item', 'Value']);
  for (const [k, v] of [
    ['Source page', s.source], ['Website', s.site], ['Searched for', s.searched], ['Pages found by', s.method], ['URL filters', s.filters || 'None'],
    ['Pages scanned', s.scanned], ['Pages WITH the section', s.withCount], ['Pages WITHOUT the section', s.withoutCount],
    ['Pages that could not load', s.failed.length ? `${s.failed.length}: ${s.failed.slice(0, 50).join(', ')}` : 'None'], ['Scan date', s.date],
  ] as [string, string | number][]) sm.addRow([k, v]).alignment = { vertical: 'top', wrapText: true };
  wb.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];

  return new Blob([await wb.xlsx.writeBuffer()], { type: XLSX });
}

/** Just the matching URLs, one column. */
export async function urlsExcelBlob(urls: string[]): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('URLs');
  ws.columns = [{ width: 90 }];
  header(ws, ['Page URL']);
  urls.forEach((u) => { ws.addRow([link(u)]).getCell(1).font = { color: { argb: 'FF2563EB' }, underline: true }; });
  return new Blob([await wb.xlsx.writeBuffer()], { type: XLSX });
}

export const urlsCsvBlob = (urls: string[]) =>
  new Blob(['\ufeffPage URL\r\n' + urls.map((u) => `"${u.replace(/"/g, '""')}"`).join('\r\n')], { type: 'text/csv;charset=utf-8' });
