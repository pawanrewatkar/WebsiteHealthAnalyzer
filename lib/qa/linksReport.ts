import { classifyLink, CAT_FILL, CAT_RESULT } from './linkStatus';

export interface LinkRow { href: string; text: string; status: number | null }

/** Builds a colorful Excel report of link-check results. Columns wrap so content fits in each cell. */
export async function linksExcelBlob(links: LinkRow[], pageUrl: string, scopeLabel: string): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Website Health Analyzer';

  const ws = wb.addWorksheet('Links', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.columns = [
    { width: 6 }, // Sr.
    { width: 10 }, // Status
    { width: 18 }, // Result
    { width: 36 }, // Link text
    { width: 85 }, // URL
  ];

  // Title rows.
  const t1 = ws.addRow([`Link Checker report — ${scopeLabel}`]);
  ws.mergeCells(t1.number, 1, t1.number, 5);
  t1.getCell(1).font = { bold: true, size: 13, color: { argb: 'FF0D904F' } };
  const t2 = ws.addRow([`Page: ${pageUrl}`]);
  ws.mergeCells(t2.number, 1, t2.number, 5);
  t2.getCell(1).font = { italic: true, color: { argb: 'FF555555' } };

  const head = ws.addRow(['Sr.', 'Status', 'Result', 'Link Text', 'URL']);
  head.height = 20;
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D904F' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  links.forEach((l, i) => {
    const cat = classifyLink(l.status);
    const fill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: CAT_FILL[cat] } };
    const row = ws.addRow([i + 1, l.status == null ? 'N/A' : l.status, CAT_RESULT[cat], l.text || '(no text)', l.href]);
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell(1).alignment = { vertical: 'top', horizontal: 'center' };
    row.getCell(2).fill = fill;
    row.getCell(2).font = { bold: true };
    row.getCell(2).alignment = { vertical: 'top', horizontal: 'center' };
    row.getCell(3).fill = fill;
    const u = row.getCell(5);
    u.value = { text: l.href, hyperlink: l.href };
    u.font = { color: { argb: 'FF1155CC' }, underline: true };
  });

  if (!links.length) ws.addRow(['', '', '', '', 'No links in this view.']);

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export interface PageLinks { name: string; url: string; links: LinkRow[] }

/** Whole-website report: one sheet, grouped by page, colorful, wrapped cells. */
export async function siteLinksExcelBlob(pages: PageLinks[], homepage: string): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Website Health Analyzer';
  const ws = wb.addWorksheet('Links by page', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.columns = [{ width: 26 }, { width: 10 }, { width: 18 }, { width: 34 }, { width: 70 }];

  const t1 = ws.addRow([`Link Checker — whole website`]);
  ws.mergeCells(t1.number, 1, t1.number, 5);
  t1.getCell(1).font = { bold: true, size: 13, color: { argb: 'FF0D904F' } };
  const t2 = ws.addRow([`Site: ${homepage}`]);
  ws.mergeCells(t2.number, 1, t2.number, 5);
  t2.getCell(1).font = { italic: true, color: { argb: 'FF555555' } };

  const head = ws.addRow(['Page', 'Status', 'Result', 'Link Text', 'URL']);
  head.height = 20;
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D904F' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  for (const p of pages) {
    for (const l of p.links) {
      const cat = classifyLink(l.status);
      const fill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: CAT_FILL[cat] } };
      const row = ws.addRow([`${p.name}\n${p.url}`, l.status == null ? 'N/A' : l.status, CAT_RESULT[cat], l.text || '(no text)', l.href]);
      row.alignment = { vertical: 'top', wrapText: true };
      row.getCell(2).fill = fill;
      row.getCell(2).font = { bold: true };
      row.getCell(2).alignment = { vertical: 'top', horizontal: 'center' };
      row.getCell(3).fill = fill;
      const u = row.getCell(5);
      u.value = { text: l.href, hyperlink: l.href };
      u.font = { color: { argb: 'FF1155CC' }, underline: true };
    }
  }
  if (!pages.some((p) => p.links.length)) ws.addRow(['', '', '', '', 'No links found.']);

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
