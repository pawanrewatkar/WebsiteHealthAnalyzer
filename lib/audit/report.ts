import { describe } from './describe';
import { AUDIT_DEVICES, DEVICE_ORDER, type A11yPageData, type AuditDevice, type AuditFinding, type AuditRow } from './types';
import type { PageResult } from '@/lib/types';

const RANK = { P1: 0, P2: 1, P3: 2 } as const;

export interface PageMeta {
  pageUrl: string;
  pageName: string;
  device: AuditDevice;
  h1Size?: string;
}

/** Merges the same issue found on several devices into one row and numbers the rows. */
export function buildRows(findings: AuditFinding[], metas: PageMeta[], pageOrder: string[]): AuditRow[] {
  const all = [...findings];
  // Cross-page check: H1 size consistency (per device, first device with 2+ sizes).
  for (const d of DEVICE_ORDER) {
    const m = metas.filter((x) => x.device === d && x.h1Size);
    const sizes = new Set(m.map((x) => x.h1Size));
    if (m.length > 1 && sizes.size > 1) {
      const detail = m.map((x) => `${x.h1Size} on ${x.pageName}`).join(', ');
      const f = describe({ check: 'font-inconsistent', ref: null, label: '', section: 'page', data: { detail } }, { pageUrl: m[0].pageUrl, pageName: 'All pages', device: d });
      if (f) all.push({ ...f, key: 'font-inconsistent|site' });
      break;
    }
  }
  const map = new Map<string, AuditRow>();
  const pagesOf = new Map<string, { url: string; name: string }[]>();
  for (const f of all) {
    let row = map.get(f.key);
    if (!row) {
      row = { id: '', check: f.check, a11y: f.a11y, kind: f.kind, type: f.type, module: f.module, description: f.description, priority: f.priority, pageUrl: f.pageUrl, pageName: f.pageName, devices: [], shots: [] };
      map.set(f.key, row);
    }
    if (!(pagesOf.get(f.key) || pagesOf.set(f.key, []).get(f.key)!).some((p) => p.url === f.pageUrl)) pagesOf.get(f.key)!.push({ url: f.pageUrl, name: f.pageName });
    if (!row.devices.includes(f.device)) row.devices.push(f.device);
    if (RANK[f.priority] < RANK[row.priority]) row.priority = f.priority;
    if (f.shot && !row.shots.some((s) => s.device === f.device)) row.shots.push({ device: f.device, data: f.shot });
  }
  // Site-wide issues found on several pages: one row listing every page.
  for (const [key, row] of map) {
    const list = (pagesOf.get(key) || []).sort((a, b) => pageOrder.indexOf(a.url) - pageOrder.indexOf(b.url));
    if (list.length < 2) continue;
    const short = (n: string) => n.replace(/\s*page$/i, '') || 'Home';
    const names = list.map((p) => short(p.name)).join(', ');
    const first = short(row.pageName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    row.description = row.description.replace(new RegExp(`\\b([Tt])he ${first} page`, 'g'), (_m, t: string) => `${t === 'T' ? 'M' : 'm'}ultiple pages (${names})`);
    row.pageUrl = list.map((p) => p.url).join('\n');
    row.pageName = names;
  }
  const rows = [...map.values()];
  rows.forEach((r) => {
    r.devices.sort((a, b) => DEVICE_ORDER.indexOf(a) - DEVICE_ORDER.indexOf(b));
    r.shots.sort((a, b) => DEVICE_ORDER.indexOf(a.device) - DEVICE_ORDER.indexOf(b.device));
  });
  const pageIdx = (u: string) => (pageOrder.indexOf(u.split('\n')[0]) + 1 || 999);
  rows.sort((a, b) => pageIdx(a.pageUrl) - pageIdx(b.pageUrl) || RANK[a.priority] - RANK[b.priority]);
  let d = 0;
  let s = 0;
  let a = 0;
  for (const r of rows) r.id = r.kind === 'defect' ? `bug_${String(++d).padStart(2, '0')}` : r.kind === 'a11y' ? `A11Y_${String(++a).padStart(2, '0')}` : `S_${String(++s).padStart(2, '0')}`;
  return rows;
}

export const deviceText = (r: AuditRow) => r.devices.map((d) => AUDIT_DEVICES[d].label).join(' / ');

const GREEN = 'FF0D904F';
const PRIORITY_FILL: Record<string, string> = { P1: 'FFFF0000', P2: 'FFFFFF00', P3: 'FFB6D7A8' };
const SHOT_HEIGHT = 380; // px in the Screenshots tab

/** Builds the audit Excel in the user's format: Functional & UI, Suggestions, Screenshots. */
/** Builds the audit Excel. Only the tabs for the audits that were run are included. */
export async function auditExcelBlob(allRows: AuditRow[], site: string, include: { defects: boolean; suggestions: boolean; a11y?: boolean } = { defects: true, suggestions: true }, speed?: PageResult[], a11yData?: A11yReportData): Promise<Blob> {
  const rows = allRows.filter((r) => (r.kind === 'defect' ? include.defects : r.kind === 'a11y' ? !!include.a11y : include.suggestions));
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Website Health Analyzer – Website Audit';
  const defects = rows.filter((r) => r.kind === 'defect');
  const suggestions = rows.filter((r) => r.kind === 'suggestion');
  const access = rows.filter((r) => r.kind === 'a11y');

  const sheet = (name: string, headers: string[], widths: number[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = widths.map((width) => ({ width }));
    const h = ws.addRow(headers);
    h.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    h.height = 22;
    return ws;
  };
  const fui = include.defects && sheet('Functional & UI', ['Defect ID', 'Page URL', 'Description', 'Evidence', 'Device', 'Browser', 'UI/Functional', 'Priority'], [10, 33, 72, 30, 19, 13, 14, 10]);
  const sug = include.suggestions && sheet('Suggestions', ['Sr. No.', 'Page/Module', 'Suggestions', 'Screenshot', 'Priority'], [9, 22, 64, 30, 10]);
  const accSummary = include.a11y && sheet('Accessibility Summary', ['Item', 'Details'], [30, 110]);
  const acc = include.a11y && sheet(A11Y_ISSUES, ['ID', 'Page', 'URL', 'Device', 'Severity', 'WCAG criterion', 'What is wrong', 'Who is affected', 'Steps to see it (NVDA keys)', 'How to fix', 'Status', 'Evidence screenshot'], [10, 18, 30, 14, 10, 13, 50, 28, 44, 44, 13, 24]);
  const accPages = include.a11y && sheet('Page Results', ['Page', 'URL', 'Devices tested', 'Result', 'High', 'Medium', 'Low', 'Notes'], [22, 40, 22, 14, 8, 9, 8, 70]);
  const accTabs = include.a11y && sheet('Keyboard Tab Order', ['Page', 'Stop', 'Name read', 'Role', 'Focus visible', 'Hidden under header', 'In embedded frame', 'Note'], [22, 7, 40, 14, 13, 18, 16, 50]);
  const accPassed = include.a11y && sheet('What Passed', ['Check', 'WCAG', 'Result'], [60, 14, 60]);
  if (speed?.some((p) => p.mobile || p.desktop)) performanceSheet(wb.addWorksheet('Performance'), speed);
  const shotsWs = sheet('Screenshots', ['Ref', 'Issue ID', 'Page URL', 'Device', 'Screenshot', 'Back'], [16, 10, 36, 10, 75, 16]);

  // Screenshot rows first, so issue rows can link to them.
  const firstShotRow = new Map<string, number>();
  const issueRowNo = new Map<string, number>();
  defects.forEach((r, i) => issueRowNo.set(r.id, i + 2));
  suggestions.forEach((r, i) => issueRowNo.set(r.id, i + 2));
  access.forEach((r, i) => issueRowNo.set(r.id, i + 2));
  for (const r of rows) {
    for (const s of r.shots) {
      const d = AUDIT_DEVICES[s.device];
      const h = SHOT_HEIGHT;
      const w = Math.round((d.width / d.height) * h);
      const row = shotsWs.addRow([`${r.id}-${d.label}`, r.id, r.pageUrl, d.label, '']);
      const rowNo = row.number;
      if (!firstShotRow.has(r.id)) firstShotRow.set(r.id, rowNo);
      const back = row.getCell(6);
      back.value = { text: `← Back to ${r.id}`, hyperlink: `#'${r.kind === 'defect' ? 'Functional & UI' : r.kind === 'a11y' ? A11Y_ISSUES : 'Suggestions'}'!A${issueRowNo.get(r.id)}` };
      back.font = { color: { argb: 'FF1155CC' }, underline: true };
      row.height = h * 0.75 + 8;
      row.alignment = { vertical: 'top', wrapText: true };
      const img = wb.addImage({ base64: s.data, extension: 'jpeg' });
      shotsWs.addImage(img, { tl: { col: 4.05, row: rowNo - 1 + 0.05 }, ext: { width: w, height: h } });
    }
  }

  const evidence = (r: AuditRow) => {
    const row = firstShotRow.get(r.id);
    if (!row) return 'Not captured';
    return { text: r.shots.map((s) => `${AUDIT_DEVICES[s.device].label}- View screenshot`).join('\n'), hyperlink: `#'Screenshots'!A${row}` };
  };
  const style = (row: import('exceljs').Row, priorityCol: number, linkCol: number) => {
    row.alignment = { vertical: 'top', wrapText: true };
    const p = row.getCell(priorityCol);
    p.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PRIORITY_FILL[String(p.value)] } };
    p.font = { bold: true };
    p.alignment = { vertical: 'top', horizontal: 'center' };
    const l = row.getCell(linkCol);
    if (typeof l.value === 'object') l.font = { color: { argb: 'FF1155CC' }, underline: true };
  };
  if (fui) for (const r of defects) style(fui.addRow([r.id, r.pageUrl, r.description, evidence(r), deviceText(r), 'Chrome', r.type, r.priority]), 8, 4);
  if (sug) for (const r of suggestions) style(sug.addRow([r.id, r.module, `${r.description}\n\n${r.pageUrl}`, evidence(r), r.priority]), 5, 4);
  if (fui && !defects.length) fui.addRow(['', site, 'No UI or functional defects were found by the automated checks.']);
  if (sug && !suggestions.length) sug.addRow(['', '', 'No suggestions were found by the automated checks.']);
  if (acc && accSummary && accPages && accTabs && accPassed) {
    const prev = a11yData?.prev;
    const status = (r: AuditRow) => (!prev ? 'Open' : prev.some((p) => p.module === r.module && p.pageUrl === r.pageUrl) ? 'Still present' : 'New');
    for (const r of access) {
      const h = a11yHelp(r);
      const row = acc.addRow([r.id, r.pageName, r.pageUrl, deviceText(r), SEVERITY[r.priority], `${r.a11y?.criterion || ''}${r.a11y?.level && !/Manual|Best/.test(r.a11y?.criterion || '') ? ` (${r.a11y.level})` : ''}`, `${r.module}.\n${r.a11y?.current || ''}`, h.who, h.steps, r.a11y?.fix || '', status(r), evidence(r)]);
      row.alignment = { vertical: 'top', wrapText: true };
      const sev = row.getCell(5);
      sev.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PRIORITY_FILL[r.priority] } };
      sev.font = { bold: true };
      if (status(r) === 'Still present') row.getCell(11).font = { bold: true, color: { argb: 'FFDC2626' } };
      if (typeof row.getCell(12).value === 'object') row.getCell(12).font = { color: { argb: 'FF1155CC' }, underline: true };
    }
    if (!access.length) acc.addRow(['', '', site, '', '', '', 'No WCAG 2.2 A / AA accessibility issues were found by the automated checks.']);
    a11ySheets({ summary: accSummary, pages: accPages, tabs: accTabs, passed: accPassed }, access, site, a11yData, status);
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Excel list of all found pages (name, URL, type, selected). */
export async function pagesExcelBlob(pages: { url: string; name: string; pageType: string }[], selected: Set<string>, site: string): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Website Health Analyzer';
  const ws = wb.addWorksheet('Pages', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [{ width: 8 }, { width: 40 }, { width: 70 }, { width: 14 }, { width: 12 }];
  const h = ws.addRow(['Sr. No.', 'Page Name', 'Page URL', 'Page Type', 'Selected']);
  h.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
  });
  pages.forEach((p, i) => {
    const row = ws.addRow([i + 1, p.name, { text: p.url, hyperlink: p.url }, p.pageType[0].toUpperCase() + p.pageType.slice(1), selected.has(p.url) ? 'Yes' : 'No']);
    row.getCell(3).font = { color: { argb: 'FF1155CC' }, underline: true };
  });
  ws.addRow([]);
  ws.addRow(['', `Website: ${site}`, `Total pages found: ${pages.length}`]);
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const SPEED_FILL = (s: number | null | undefined) => (s == null ? 'FFD9D9D9' : s >= 90 ? 'FF00FF00' : s >= 50 ? 'FFFBBC04' : 'FFFF0000');
const STATUS_TEXT: Record<string, [string, string]> = { pass: ['Pass', 'FF15803D'], warning: ['Warning', 'FFB45309'], fail: ['Fail', 'FFDC2626'], na: ['N/A', 'FF64748B'] };
const BLOCK_FILL = ['FF00FFFF', 'FFA4C2F4', 'FFA2C4C9', 'FFD9D2E9', 'FFFCE5CD'];

/** "Performance" tab in the user's sheet layout: one block per page, Mobile + Desktop metrics, Speed score. */
function performanceSheet(ws: import('exceljs').Worksheet, speed: PageResult[]) {
  ws.columns = [{ width: 11 }, { width: 34 }, { width: 16 }, { width: 15 }, { width: 11 }, { width: 12 }];
  const grey = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF3F3F3' } };
  speed.filter((p) => p.mobile || p.desktop).forEach((p, i) => {
    const color = BLOCK_FILL[i % BLOCK_FILL.length];
    const title = ws.addRow([p.name]);
    ws.mergeCells(title.number, 1, title.number, 5);
    title.getCell(1).value = { text: `${p.name} – ${p.url}`, hyperlink: p.url };
    title.getCell(6).value = 'Speed';
    [1, 6].forEach((c) => {
      title.getCell(c).font = { bold: true };
      title.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
      title.getCell(c).alignment = { horizontal: 'center' };
    });
    for (const device of ['mobile', 'desktop'] as const) {
      const r = p[device];
      const head = ws.addRow(['Device', 'Metric', 'Observed Value', 'Expected Value', 'Status']);
      head.eachCell((c) => ((c.font = { bold: true }), (c.fill = grey)));
      if (!r) {
        ws.addRow([device === 'mobile' ? 'Mobile' : 'Desktop', p.errors[device] || 'Test failed']);
        continue;
      }
      const first = head.number + 1;
      for (const m of r.metrics) {
        const [label, argb] = STATUS_TEXT[m.status];
        const row = ws.addRow([device === 'mobile' ? 'Mobile' : 'Desktop', `${m.short} (${m.label})`, m.observed, m.expected, label]);
        row.eachCell((c) => (c.fill = grey));
        row.getCell(3).font = { bold: true };
        row.getCell(5).font = { bold: true, color: { argb } };
      }
      ws.mergeCells(first, 6, first + r.metrics.length - 1, 6);
      const score = ws.getCell(first, 6);
      score.value = r.score ?? 'N/A';
      score.font = { bold: true, size: 14 };
      score.alignment = { horizontal: 'center', vertical: 'middle' };
      score.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SPEED_FILL(r.score) } };
    }
    ws.addRow([]);
    ws.addRow([]);
  });
}

// ---------------------------------------------------------------- accessibility report tabs

export interface A11yReportData {
  pages: A11yPageData[];
  prev?: { module: string; pageUrl: string }[];
  audited: { url: string; name: string }[];
  devices: AuditDevice[];
}

const A11Y_ISSUES = 'Accessibility Issues';
const SEVERITY: Record<string, string> = { P1: 'High', P2: 'Medium', P3: 'Low' };

/** Who is affected and how to see the problem (NVDA keys), from the WCAG criterion and issue title. Plain English. */
const HELP: [RegExp, string, string][] = [
  [/1\.2\./, 'Deaf and hard-of-hearing people', 'Play the video with the sound off: you should be able to turn on captions that show everything that is said.'],
  [/1\.4\.2/, 'Blind screen reader users (the sound talks over NVDA)', 'Start NVDA and open the page: if sound starts by itself, try to stop it with the keyboard.'],
  [/3\.3\.8/, 'People with memory or reading difficulties, and blind users (CAPTCHA)', 'Try to log in by pasting a password or using a password manager; try the CAPTCHA with keyboard only and with NVDA on.'],
  [/Manual/, 'Keyboard and screen reader users', 'Open the page, press Tab into the embedded part and check you can use it. With NVDA on (Ctrl+Alt+N), check every item is read out.'],
  [/1\.4\.10|320px/, 'People who zoom in a lot (low vision) and small-phone users', 'Make the browser window 320px wide (or zoom to 400%) and scroll down: nothing should need side-scrolling or be cut off.'],
  [/2\.4\.(7|11|13)/, 'Keyboard users (people who cannot use a mouse)', 'Press Tab from the top of the page until you reach the highlighted item. Look for a clear outline around it that is not hidden under a sticky bar.'],
  [/2\.2\.2/, 'People with attention or reading difficulties, and screen reader users', 'Watch the slider for 5 seconds, then Tab through it and look for a Pause or Stop button.'],
  [/4\.1\.3/, 'Blind screen reader users', 'Start NVDA (Ctrl+Alt+N), Tab to the button, press Enter, and listen: NVDA should read the new content, progress or error.'],
  [/3\.3\.|1\.3\.5|form|field|label|autocomplete/i, 'Screen reader users, and people with memory or movement difficulties', 'Start NVDA, press F to move between form fields and listen to each label and “required”. Then press the submit button with the form empty and listen for the errors.'],
  [/2\.1\.|2\.4\.3|2\.4\.1\b|Keyboard/, 'Keyboard and screen reader users', 'Use only the keyboard: Tab / Shift+Tab to move, Enter or Space to press, Esc to close. Follow the example in “What is wrong”.'],
  [/1\.1\.1|image|alt/i, 'Blind screen reader users', 'Start NVDA, press G to move from image to image and listen to what is read for the highlighted image.'],
  [/1\.4\.(1|3|6|11)|contrast|colou?r/i, 'People with low vision or colour blindness, and phone users in sunlight', 'No screen reader needed: look at the highlighted text in the screenshot and check it with a contrast checker (e.g. WebAIM Contrast Checker).'],
  [/2\.4\.4|link/i, 'Screen reader users', 'Start NVDA, press Insert+F7, choose “Links” and read the list: each link should make sense on its own.'],
  [/heading|h1/i, 'Screen reader users', 'Start NVDA and press H to jump between headings (1–6 for each level), or Insert+F7 → Headings.'],
  [/list|table/i, 'Screen reader users', 'Start NVDA and press L to jump to lists or T to tables; listen for “list with N items” and the column headers.'],
  [/2\.5\.3/, 'Voice control users (e.g. Dragon, Windows Voice Access)', 'Start NVDA and Tab to the item: the name read out must include the words shown on screen.'],
  [/3\.1\.|lang/i, 'Screen reader users (words are pronounced wrongly)', 'Start NVDA and read the page with Insert+Down arrow: the voice should use the right language.'],
  [/1\.4\.4|zoom|viewport/i, 'People with low vision on phones', 'On a phone, try to pinch-zoom the page to 200%.'],
  [/2\.4\.2|title/i, 'Screen reader users', 'Start NVDA and press Insert+T to hear the page title.'],
  [/4\.1\.2|1\.3\.1|aria|role/i, 'Screen reader and voice control users', 'Start NVDA and Tab to the highlighted item: listen for its name, its role (button, checkbox…) and its state (checked, expanded).'],
];
export function a11yHelp(r: AuditRow): { who: string; steps: string } {
  const text = `${r.a11y?.criterion || ''} ${r.module}`;
  const hit = HELP.find(([re]) => re.test(text));
  return hit ? { who: hit[1], steps: hit[2] } : { who: 'People using assistive technology (screen reader, keyboard, zoom)', steps: 'Open the page, find the highlighted item in the screenshot, then Tab to it with NVDA on and listen.' };
}

/** Checks the tool runs (for "What Passed"). where: which device run does the check. */
const CATALOGUE: { name: string; sc: string; re: RegExp; where?: AuditDevice }[] = [
  { name: 'Automated WCAG 2.2 A/AA scan (axe-core) on the page and embedded frames', sc: 'Many', re: /^$/ },
  { name: 'One main heading (h1) per page', sc: '1.3.1', re: /main heading|heading-one|level-one heading/i },
  { name: 'Heading levels in order', sc: '1.3.1', re: /heading levels/i },
  { name: 'Images: alt text present and meaningful (no file names / “image”)', sc: '1.1.1', re: /image|alt/i },
  { name: 'Links and buttons have clear names (no “Click here”, no symbols only)', sc: '2.4.4, 4.1.2', re: /link text|symbol|discernible|accessible name/i },
  { name: 'Spoken name includes the visible label', sc: '2.5.3', re: /reads different words|label-content/i },
  { name: 'New-tab and PDF links warn the user', sc: '3.2.2', re: /new tab or a pdf/i },
  { name: 'Links that go nowhere', sc: '4.1.2', re: /goes nowhere/i },
  { name: 'Real lists and tables', sc: '1.3.1', re: /bullet points|table|list/i },
  { name: 'Hidden items cannot take focus (aria-hidden)', sc: '4.1.2', re: /aria-hidden/i },
  { name: 'Frames have meaningful titles', sc: '4.1.2', re: /frame/i },
  { name: 'Page language set (also inside frames)', sc: '3.1.1', re: /lang/i },
  { name: 'Form fields: labels, required marked in code, autocomplete', sc: '1.3.5, 3.3.2', re: /form|field|label|autocomplete|required/i },
  { name: 'Custom controls (quiz answers, cards, accordions) have role and state', sc: '4.1.2', re: /no role|selectable|selected state|open or closed|aria/i },
  { name: 'Moving sliders / carousels / videos can be paused', sc: '2.2.2', re: /pause/i },
  { name: 'No sound that plays by itself; videos have captions', sc: '1.4.2, 1.2.2', re: /sound plays|captions/i },
  { name: 'Product options, swatches and filters work with the keyboard', sc: '2.1.1', re: /only be chosen with a mouse/i },
  { name: 'No empty headings; big titles coded as headings; page has a main area', sc: '1.3.1', re: /empty heading|looks like a heading|main” area/i },
  { name: 'Fields have real labels (not only placeholder text)', sc: '3.3.2', re: /placeholder/i },
  { name: 'Menu / toggle buttons say if they are open', sc: '4.1.2', re: /toggle button/i },
  { name: 'Login allows paste / password managers; CAPTCHA checked', sc: '3.3.8', re: /password field|captcha/i },
  { name: 'Text contrast, including text on images and gradients (measured from screenshots)', sc: '1.4.3', re: /contrast|hard to read/i },
  { name: 'Everything clickable can be reached with Tab', sc: '2.1.1', re: /cannot be reached/i },
  { name: 'Keyboard: focus is clearly visible at every Tab stop', sc: '2.4.7', re: /no visible focus|too faint/i, where: 'desktop' },
  { name: 'Keyboard: focus not hidden under a sticky header', sc: '2.4.11', re: /sticky header/i, where: 'desktop' },
  { name: 'Keyboard: logical Tab order, no traps, no hidden stops', sc: '2.4.3, 2.1.2', re: /tab order|keyboard trap|hidden elements/i, where: 'desktop' },
  { name: 'Keyboard: focus moves to new content after Start / Next', sc: '2.4.3', re: /focus is lost/i, where: 'desktop' },
  { name: 'Keyboard: Enter and Space both work; Esc closes pop-ups', sc: '2.1.1', re: /space key|esc key|into the pop-up/i, where: 'desktop' },
  { name: 'Screen reader: changes and errors are announced', sc: '4.1.3', re: /not announced/i, where: 'desktop' },
  { name: '“Skip to main content” link', sc: '2.4.1', re: /skip to main|bypass/i },
  { name: 'Reflow: content fits at 320px wide without side-scrolling', sc: '1.4.10', re: /320px/i, where: 'mobile' },
];

const FALSE_ALARMS = [
  'Breadcrumb links (“Home / Shop”) reported as “links inside text” – removed automatically.',
  'Slider items that were still animating when focused – checked again after a short wait before reporting.',
  'Focus outlines are measured with animations switched off, so fading outlines are not reported as faint.',
  'CAPTCHA frames (hCaptcha / reCAPTCHA), analytics frames and video players – not reported as issues.',
  'Text on images – only reported when the contrast measured from a screenshot is too low.',
  'Forms with the browser’s own required-field check – treated as accessible (the browser announces the error).',
];

const NOT_TESTED = [
  'Listening with a real screen reader: the tool reads the same information NVDA uses, but a person should still listen to a few key pages (about 10% manual check).',
  'Whether alt text describes the image correctly (only missing, file-name and “image” alt texts are found).',
  'Videos and audio: captions, transcripts and audio description.',
  'Content inside third-party frames that block automated tools (listed as “Manual check”).',
  'Logged-in areas, checkout and payment. Forms are only submitted empty – never with real data.',
  'PDF documents linked from the pages, and plain-language / reading level.',
  'The keyboard Tab walk and button tests run on the Desktop run only; reflow at 320px runs on the Mobile run only.',
  'Header and footer are included; an issue repeated on every page is listed once, with all its pages.',
];

function a11ySheets(ws: { summary: import('exceljs').Worksheet; pages: import('exceljs').Worksheet; tabs: import('exceljs').Worksheet; passed: import('exceljs').Worksheet }, access: AuditRow[], site: string, data: A11yReportData | undefined, status: (r: AuditRow) => string) {
  const pages = data?.audited.length ? data.audited : [...new Map(access.flatMap((r) => r.pageUrl.split('\n').map((u) => [u, { url: u, name: u }] as const))).values()];
  const devices = data?.devices || [];
  const onPage = (u: string) => access.filter((r) => r.pageUrl.split('\n').includes(u));
  const bold = (row: import('exceljs').Row) => { row.font = { bold: true }; return row; };
  const section = (w: import('exceljs').Worksheet, title: string) => { const row = w.addRow([title]); row.font = { bold: true, color: { argb: 'FFFFFFFF' } }; row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } }; };
  const wrap = (row: import('exceljs').Row) => (row.alignment = { vertical: 'top', wrapText: true });

  // Page Results
  const results: Record<string, number> = { Pass: 0, Fail: 0, 'Partly tested': 0 };
  for (const p of pages) {
    const runs = (data?.pages || []).filter((x) => x.url === p.url);
    const list = onPage(p.url);
    const n = (pr: string) => list.filter((r) => r.priority === pr).length;
    const notes: string[] = [];
    for (const x of runs) if (x.error) notes.push(`${AUDIT_DEVICES[x.device].label}: ${x.error}`);
    const missing = devices.filter((d) => !runs.some((x) => x.device === d));
    if (data && missing.length) notes.push(`Not tested on ${missing.map((d) => AUDIT_DEVICES[d].label).join(', ')} (the test did not finish).`);
    const manual = list.filter((r) => /Manual/.test(r.a11y?.criterion || ''));
    if (manual.length) notes.push(`Manual check needed: ${manual.map((r) => r.a11y?.element).join('; ')}`);
    const tabs = runs.find((x) => x.meta?.tabOrder?.length)?.meta?.tabOrder?.length;
    if (tabs) notes.push(`Keyboard: ${tabs} Tab stops checked.`);
    const real = list.filter((r) => !manual.includes(r));
    const result = runs.some((x) => x.error) || (data && missing.length) || (!real.length && manual.length) ? 'Partly tested' : real.length ? 'Fail' : 'Pass';
    results[result]++;
    const row = ws.pages.addRow([p.name, p.url, runs.map((x) => AUDIT_DEVICES[x.device].label).join(', ') || devices.map((d) => AUDIT_DEVICES[d].label).join(', '), result, n('P1'), n('P2'), n('P3'), notes.join('\n')]);
    wrap(row);
    row.getCell(4).font = { bold: true, color: { argb: result === 'Pass' ? 'FF15803D' : result === 'Fail' ? 'FFDC2626' : 'FFB45309' } };
  }

  // Keyboard Tab Order
  let anyTabs = false;
  for (const p of pages) {
    const run = (data?.pages || []).find((x) => x.url === p.url && x.meta?.tabOrder?.length);
    if (!run) continue;
    anyTabs = true;
    for (const t of run.meta!.tabOrder!) {
      const row = ws.tabs.addRow([p.name, t.n, t.name, t.role, t.visible, t.underHeader ? 'Yes – hidden' : 'No', t.inFrame ? 'Yes' : '', t.note || '']);
      wrap(row);
      if (t.visible !== 'Yes') row.getCell(5).font = { bold: true, color: { argb: 'FFDC2626' } };
      if (t.underHeader) row.getCell(6).font = { bold: true, color: { argb: 'FFDC2626' } };
    }
  }
  if (!anyTabs) ws.tabs.addRow(['', '', devices.includes('desktop') ? 'No Tab stops were recorded (the page had no focusable items, or the test ran out of time).' : 'The keyboard Tab walk runs on the Desktop run only – Desktop was not selected.']);

  // What Passed
  const tested = (d?: AuditDevice) => !d || !devices.length || devices.includes(d);
  section(ws.passed, 'Checks run by the tool');
  for (const c of CATALOGUE) {
    // The axe-core scan entry fails when any axe rule failed (their fix text links to the axe guidance).
    const failing = c.re.source === '^$' ? access.some((r) => /Guidance: https?:/.test(r.a11y?.fix || '')) : access.some((r) => c.re.test(r.module));
    const res = !tested(c.where) ? `Not tested (runs on the ${AUDIT_DEVICES[c.where!].label} run)` : failing ? 'Issues found – see Accessibility Issues' : 'Passed – no issues found';
    const row = ws.passed.addRow([c.name, c.sc, res]);
    wrap(row);
    row.getCell(3).font = { color: { argb: res.startsWith('Passed') ? 'FF15803D' : res.startsWith('Issues') ? 'FFDC2626' : 'FF64748B' } };
  }
  const axePassed = [...new Set((data?.pages || []).flatMap((x) => x.meta?.passed || []))].filter((h) => !access.some((r) => r.module === h)).sort();
  if (axePassed.length) {
    section(ws.passed, `Automated rules passed on every tested page (${axePassed.length})`);
    for (const h of axePassed) wrap(ws.passed.addRow([h, '', 'Passed']));
  }
  const fixed = (data?.prev || []).filter((p) => !access.some((r) => r.module === p.module && r.pageUrl === p.pageUrl));
  if (data?.prev) {
    section(ws.passed, `Fixed since the last test (${fixed.length})`);
    if (!fixed.length) ws.passed.addRow(['Nothing from the last test has been fixed yet.']);
    for (const f of fixed) wrap(ws.passed.addRow([f.module, '', `Fixed – ${f.pageUrl.split('\n').length > 1 ? 'several pages' : f.pageUrl}`]));
  }
  section(ws.passed, 'False alarms ignored automatically');
  for (const f of FALSE_ALARMS) wrap(ws.passed.addRow([f]));

  // Summary
  const sum = (k: string, v: string | number) => { const row = ws.summary.addRow([k, v]); wrap(row); row.getCell(1).font = { bold: true }; return row; };
  section(ws.summary, 'Scope');
  sum('Website', site);
  sum('Date', new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
  sum('Standard', 'WCAG 2.2, Level A and AA');
  sum('Pages tested', `${pages.length}: ${pages.map((p) => p.name).join(', ')}`);
  sum('Devices', `${devices.map((d) => `${AUDIT_DEVICES[d].label} (${AUDIT_DEVICES[d].width}×${AUDIT_DEVICES[d].height})`).join(', ')}${devices.includes('mobile') ? '; reflow checked at 320px wide' : ''}`);
  sum('Method', [
    '1. Automated scan with axe-core (WCAG 2.2 A/AA) on the page and inside embedded frames (quizzes, widgets).',
    '2. Screen reader check of what NVDA would read: headings, alt text, link and button names, labels, lists, tables, frames, roles and states.',
    '3. Real keyboard test (Desktop): Tab through every stop, measure the focus outline, check it is not hidden under a sticky bar, check order and traps.',
    '4. Press buttons with the keyboard (Start / Next / answers / show more / pop-ups): focus, announcements, Enter + Space, Esc.',
    '5. Empty form submit (no real data): errors linked to fields and announced.',
    '6. Contrast of text on images and gradients measured from screenshots; moving sliders checked for a pause button; reflow at 320px.',
    'Every issue has a screenshot with the problem marked in a red box.',
  ].join('\n'));
  section(ws.summary, 'Totals');
  sum('Issues found', access.length);
  sum('High / Medium / Low', `${access.filter((r) => r.priority === 'P1').length} / ${access.filter((r) => r.priority === 'P2').length} / ${access.filter((r) => r.priority === 'P3').length}`);
  if (data?.prev) {
    sum('Still present from the last test', access.filter((r) => status(r) === 'Still present').length);
    sum('Fixed since the last test', fixed.length);
  }
  sum('Pages: Pass / Fail / Partly tested', `${results.Pass} / ${results.Fail} / ${results['Partly tested']}`);
  section(ws.summary, 'What was not tested (manual check)');
  for (const t of NOT_TESTED) wrap(ws.summary.addRow(['', t]));
  const notes = [...new Set((data?.pages || []).flatMap((x) => (x.meta?.content || []).map((c) => `${x.name}: ${c}`)))];
  section(ws.summary, 'Content notes (not accessibility issues)');
  if (!notes.length) ws.summary.addRow(['', 'No content problems noticed (empty pages, test links, placeholder text, old copyright year).']);
  for (const n of notes) wrap(ws.summary.addRow(['', n]));
  bold(ws.summary.getRow(1));
}
