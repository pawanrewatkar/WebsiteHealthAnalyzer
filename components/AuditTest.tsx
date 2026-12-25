'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Accessibility, CalendarDays, ClipboardCheck, FileText, Download, FileCheck, FileSpreadsheet, Gauge, History, ListChecks, Loader2, Monitor, Presentation, RotateCcw, Search, Smartphone, Tablet, Trash2, X } from 'lucide-react';
import { normalizeUrl } from '@/lib/urls';
import type { DiscoveredPage, PageResult } from '@/lib/types';
import { runTests } from '@/lib/runner';
import { clearAudits, deleteAudit, listAudits, MAX_SAVED_AUDITS, saveAudit, type SavedAudit } from '@/lib/audit/history';
import type { ChecklistGroup, CheckLevel } from '@/lib/audit/checklist';

/**
 * The checklist ("View all checks" / "View checks") is hidden for now.
 * To show it again, set NEXT_PUBLIC_SHOW_CHECKLIST=true (in .env.local and on Vercel) and rebuild.
 * While hidden, the checklist text is never loaded in the browser.
 */
const SHOW_CHECKLIST = process.env.NEXT_PUBLIC_SHOW_CHECKLIST === 'true';
import { auditExcelBlob, buildRows, deviceText, pagesExcelBlob, type PageMeta } from '@/lib/audit/report';
import { AUDIT_DEVICES, DEVICE_ORDER, DUMMY_FORM, type A11yPageData, type AuditCallResult, type AuditDevice, type AuditFinding, type AuditOptions, type AuditRow, type FormValues } from '@/lib/audit/types';
import PageSourcePicker from './PageSourcePicker';
import { Alert, Button, Card, Input, PanelHeader, cn, downloadBlob } from './ui';

const AUDITS: { key: keyof AuditOptions; name: ChecklistGroup['audit'] | 'Accessibility'; desc: string; on: string; link: string }[] = [
  { key: 'ui', name: 'UI Audit', desc: 'Layout, typography, colours, images, responsiveness', on: 'border-pink-200 bg-pink-50/60', link: 'text-pink-600' },
  { key: 'functional', name: 'Functional Audit', desc: 'Links, menu, forms, newsletter, script errors', on: 'border-amber-200 bg-amber-50/60', link: 'text-amber-700' },
  { key: 'accessibility', name: 'Accessibility', desc: 'WCAG 2.2 Level A & AA rules (contrast, labels, alt text, ARIA, keyboard)', on: 'border-sky-200 bg-sky-50/60', link: 'text-sky-700' },
  { key: 'suggestions', name: 'Suggestions', desc: 'What can be improved to engage users more', on: 'border-emerald-200 bg-emerald-50/60', link: 'text-emerald-700' },
];
const DEVICE_ICON = { mobile: Smartphone, ipad: Tablet, desktop: Monitor };
const LEVEL: Record<CheckLevel, [string, string]> = {
  auto: ['🟢', 'Tested automatically'],
  partial: ['🟡', 'Partly automatic'],
  manual: ['🔵', 'Needs tester'],
};
const PRIORITY_CLS = { P1: 'bg-red-100 text-red-700', P2: 'bg-yellow-100 text-yellow-800', P3: 'bg-green-100 text-green-700' };

function Checks({ audit, filter = '' }: { audit?: ChecklistGroup['audit']; filter?: string }) {
  const [CHECKLIST, setList] = useState<ChecklistGroup[]>([]);
  useEffect(() => {
    import('@/lib/audit/checklist').then((m) => setList(m.CHECKLIST));
  }, []);
  const f = filter.toLowerCase();
  return (
    <div className="space-y-3">
      {CHECKLIST.filter((g) => !audit || g.audit === audit).map((g) => {
        const items = g.items.filter((i) => !f || i.text.toLowerCase().includes(f) || g.title.toLowerCase().includes(f));
        if (!items.length) return null;
        return (
          <div key={g.audit + g.title}>
            <p className="text-xs font-semibold text-slate-700">
              {!audit && <span className="text-blue-600">{g.audit} · </span>}
              {g.title} ({items.length})
            </p>
            <ul className="mt-1 space-y-0.5">
              {items.map((i) => (
                <li key={i.text} className="text-xs text-slate-600" title={LEVEL[i.level][1]}>
                  {LEVEL[i.level][0]} {i.text}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

const Legend = () => (
  <p className="text-[11px] text-slate-500">
    {Object.values(LEVEL).map(([e, t]) => (
      <span key={t} className="mr-3">
        {e} {t}
      </span>
    ))}
  </p>
);

/** Current time in ms (kept outside the component for the React compiler). */
const nowMs = () => Date.now();

/** About 40 s per check, 2 checks in parallel. */
function estimate(checks: number): string {
  const min = Math.max(1, Math.round((checks * 40) / 2 / 60));
  return min < 60 ? `about ${min} min` : `about ${Math.floor(min / 60)} h ${min % 60} min`;
}

async function call(body: object, signal: AbortSignal): Promise<AuditCallResult> {
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(75_000);
    try {
      const res = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, timeout]),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      if (res.status < 500 || attempt >= 1) return { findings: [], error: data.error || (res.status >= 500 ? `Server error ${res.status} – the audit browser could not start or timed out on the server` : `Error ${res.status}`) };
    } catch (e) {
      if (signal.aborted) throw e;
      if (attempt >= 1) return { findings: [], error: 'The audit request timed out.' };
    }
  }
}

export default function AuditTest() {
  const [url, setUrl] = useState('');
  const [pages, setPages] = useState<DiscoveredPage[]>([]);
  const [homepage, setHomepage] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [devices, setDevices] = useState<Set<AuditDevice>>(new Set(DEVICE_ORDER));
  const [options, setOptions] = useState<AuditOptions>({ ui: true, functional: true, suggestions: true, accessibility: true });
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState('');
  const [manual, setManual] = useState(false);
  const [stagingUrl, setStagingUrl] = useState("");
  const [form, setForm] = useState<FormValues>({ name: '', email: '', phone: '', message: '' });
  const [finding, setFinding] = useState(false);
  const [source, setSource] = useState<'main' | 'sitemap'>('main');
  const [limit, setLimit] = useState(15);
  const [pageFilter, setPageFilter] = useState('');
  const [extra, setExtra] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const [tab, setTab] = useState<'defect' | 'suggestion' | 'a11y'>('defect');
  const [ran, setRan] = useState<{ defects: boolean; suggestions: boolean; a11y?: boolean }>({ defects: true, suggestions: true });
  const [audited, setAudited] = useState<{ pages: { url: string; name: string }[]; devices: AuditDevice[] }>({ pages: [], devices: [] });
  const [includeSpeed, setIncludeSpeed] = useState(false);
  const [includeA11y, setIncludeA11y] = useState(true);
  const [pptBusy, setPptBusy] = useState('');
  const speedRef = useRef<PageResult[] | null>(null); // page speed results reused for repeat downloads
  const savedRef = useRef<SavedAudit | null>(null); // the audit currently shown (as saved in this browser)
  const a11yRef = useRef<{ pages: A11yPageData[]; prev?: { module: string; pageUrl: string }[] }>({ pages: [] }); // accessibility report data
  const [history, setHistory] = useState<SavedAudit[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const refreshHistory = () => listAudits().then(setHistory).catch(() => setHistory([]));
  useEffect(() => {
    refreshHistory();
  }, []);

  /** Runs Page Speed once for the audited pages (when ticked) and reuses it for both reports. */
  async function getSpeed(): Promise<PageResult[] | undefined> {
    if (!includeSpeed) return undefined;
    if (!speedRef.current) {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setPptBusy(`Testing page speed… 0 of ${audited.pages.length}`);
      speedRef.current = await runTests(audited.pages, {
        signal: ctrl.signal,
        onUpdate: (ps) => setPptBusy(`Testing page speed… ${ps.filter((p) => !['pending', 'running'].includes(p.status)).length} of ${ps.length}`),
      });
      if (!speedRef.current.some((p) => p.mobile || p.desktop)) setError('Page speed could not be tested (check the Google PageSpeed API key). The report was created without page speed.');
      else if (savedRef.current) {
        // Keep the speed results with the saved audit, so re-downloads need no new tests.
        savedRef.current = { ...savedRef.current, speed: speedRef.current };
        await saveAudit(savedRef.current).catch(() => {});
        refreshHistory();
      }
    }
    return speedRef.current;
  }

  async function downloadExcel() {
    if (!rows) return;
    try {
      const speed = await getSpeed();
      setPptBusy('Creating Excel…');
      downloadBlob(await auditExcelBlob(rows, homepage, { ...ran, a11y: hasA11y }, speed, { ...a11yRef.current, pages: a11yRef.current.pages, audited: audited.pages, devices: audited.devices }), `website-audit-${new URL(homepage).hostname}.xlsx`);
    } catch (e) {
      setError(`The Excel could not be created: ${(e as Error).message}`);
    } finally {
      setPptBusy('');
    }
  }

  async function downloadPpt() {
    if (!rows) return;
    try {
      const speed = await getSpeed();
      setPptBusy('Creating PPT…');
      const { auditPptBlob } = await import('@/lib/audit/ppt');
      // Company logo from /public/brand (optional; a text badge is used if the file is missing).
      const logo = await fetch('/brand/arista-logo.png').then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? new Promise<string>((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result as string); fr.readAsDataURL(b); }) : undefined)).catch(() => undefined);
      const blob = await auditPptBlob({ site: homepage, rows, devices: audited.devices, pages: audited.pages, ran, speed, date: new Date(), a11y: includeA11y && hasA11y, logo });
      downloadBlob(blob, `website-health-report-${new URL(homepage).hostname}.pptx`);
    } catch (e) {
      setError(`The PPT could not be created: ${(e as Error).message}`);
    } finally {
      setPptBusy('');
    }
  }
  const [view, setView] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  async function findPages() {
    const u = normalizeUrl(url);
    if (!u) return setError('Please enter a valid public website URL, for example https://example.com');
    setError('');
    setFinding(true);
    setPages([]);
    try {
      const res = await fetch('/api/discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: u, source, limit }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Page discovery failed.');
      setPages(data.pages);
      setHomepage(data.homepage);
      setUrl(data.homepage);
      setSelected(new Set(data.pages.map((p: DiscoveredPage) => p.url)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFinding(false);
    }
  }

  /** Skip page discovery: put just this one page in the list and go straight to devices + checks. */
  function singlePage() {
    const u = normalizeUrl(url);
    if (!u) return setError('Please enter a valid public page URL, for example https://example.com/contact');
    setError('');
    const home = new URL(u).origin + '/';
    const isRoot = new URL(u).pathname.replace(/\/+$/, '') === '';
    setHomepage(home);
    setPages([{ url: u, name: isRoot ? 'Homepage' : new URL(u).pathname.replace(/\/$/, '').split('/').pop()?.replace(/[-_]/g, ' ') || 'Page', pageType: isRoot ? 'homepage' : 'other' }]);
    setSelected(new Set([u]));
  }

  function addPage() {
    const u = normalizeUrl(extra);
    if (!u) return setError('Please enter a valid page URL.');
    if (homepage && new URL(u).hostname.replace(/^www\./, '') !== new URL(homepage).hostname.replace(/^www\./, '')) return setError('The page must be on the same website.');
    setError('');
    const isRoot = new URL(u).pathname.replace(/\/+$/, '') === '';
    if (!pages.some((p) => p.url === u))
      setPages([...pages, { url: u, name: isRoot ? 'Homepage' : new URL(u).pathname.replace(/\/$/, '').split('/').pop()?.replace(/[-_]/g, ' ') || 'Page', pageType: isRoot ? 'homepage' : 'other' }]);
    setSelected(new Set([...selected, u]));
    setExtra('');
  }

  const formValues = (): FormValues => manual
    ? { name: form.name || DUMMY_FORM.name, email: form.email || DUMMY_FORM.email, phone: form.phone || DUMMY_FORM.phone, message: form.message || DUMMY_FORM.message }
    : { ...DUMMY_FORM, email: DUMMY_FORM.email.replace('@', `+${nowMs().toString(36)}@`) };

  async function start() {
    const list = pages.filter((p) => selected.has(p.url));
    const devs = DEVICE_ORDER.filter((d) => devices.has(d));
    if (!list.length || !devs.length || !Object.values(options).some(Boolean)) return;
    if (manual && options.functional && form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return setError('Please enter a valid email address in the form details.');
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;
    const tasks: object[] = [];
    for (const p of list) {
      const isHome = p.pageType === 'homepage' || p.url === homepage;
      devs.forEach((device, i) => tasks.push({ url: p.url, pageName: p.name, isHome, device, phase: 'page', options, form: formValues(), checkLinks: i === 0 }));
      if (options.functional) tasks.push({ url: p.url, pageName: p.name, isHome, device: devs[0], phase: 'forms', options, form: formValues(), checkLinks: false, formUrl: stagingUrl.trim() || undefined });
    }
    const findings: AuditFinding[] = [];
    const metas: PageMeta[] = [];
    const errs: string[] = [];
    const a11yPages: A11yPageData[] = [];
    setRunning(true);
    setRows(null);
    setFailures([]);
    setProgress({ done: 0, total: tasks.length });
    let next = 0;
    const worker = async () => {
      while (next < tasks.length && !controller.signal.aborted) {
        const t = tasks[next++] as { url: string; pageName: string; device: AuditDevice; phase: string };
        try {
          const r = await call(t, controller.signal);
          findings.push(...r.findings);
          if (r.meta && t.phase === 'page') metas.push({ pageUrl: t.url, pageName: t.pageName, device: t.device, h1Size: r.meta.h1Size });
          if (options.accessibility && t.phase === 'page') a11yPages.push({ url: t.url, name: t.pageName, device: t.device, meta: r.meta?.a11y, error: r.error });
          if (r.error) errs.push(`${t.pageName} (${AUDIT_DEVICES[t.device].label}${t.phase === 'forms' ? ', forms' : ''}): ${r.error}`);
        } catch {
          return;
        }
        setProgress((p) => ({ ...p, done: p.done + 1 }));
      }
    };
    await Promise.all([worker(), worker()]);
    setRan({ defects: options.ui || options.functional, suggestions: options.suggestions, a11y: !!options.accessibility });
    setAudited({ pages: list.map((p) => ({ url: p.url, name: p.name })), devices: devs });
    speedRef.current = null;
    const built = buildRows(findings, metas, list.map((p) => p.url));
    // Earlier accessibility round of the same website (for "Still present" / "Fixed since last test").
    const prevRun = options.accessibility ? history.find((a) => a.homepage === homepage && a.ran.a11y) : undefined;
    const prevA11y = prevRun ? prevRun.rows.filter((r) => r.kind === 'a11y').map((r) => ({ module: r.module, pageUrl: r.pageUrl })) : undefined;
    a11yRef.current = { pages: a11yPages, prev: prevA11y };
    setRows(built);
    setFailures(errs);
    setRunning(false);
    setTab(options.ui || options.functional ? 'defect' : options.suggestions ? 'suggestion' : 'a11y');
    // Save to "Recent audits" (this browser only).
    if (!controller.signal.aborted && errs.length < tasks.length) {
      const rec: SavedAudit = {
        id: `${nowMs()}`,
        savedAt: new Date().toISOString(),
        homepage,
        pages: list.map((p) => ({ url: p.url, name: p.name })),
        devices: devs,
        ran: { defects: options.ui || options.functional, suggestions: options.suggestions, a11y: !!options.accessibility },
        rows: built,
        ...(options.accessibility ? { a11yPages, prevA11y } : {}),
      };
      savedRef.current = rec;
      setOpenId(rec.id);
      await saveAudit(rec).catch(() => {});
      refreshHistory();
    }
  }

  /** Re-opens a saved audit: results, screenshots and saved page speed come back without re-testing. */
  function openSaved(a: SavedAudit) {
    abortRef.current?.abort();
    savedRef.current = a;
    setOpenId(a.id);
    speedRef.current = a.speed ?? null;
    setHomepage(a.homepage);
    setUrl(a.homepage);
    setAudited({ pages: a.pages, devices: a.devices });
    setRan(a.ran);
    setIncludeSpeed(!!a.speed);
    a11yRef.current = { pages: a.a11yPages || [], prev: a.prevA11y };
    setRows(a.rows);
    setFailures([]);
    setRunning(false);
    setTab(a.ran.defects ? 'defect' : 'suggestion');
    setTimeout(() => document.getElementById('audit-results')?.scrollIntoView({ behavior: 'smooth' }), 50);
  }

  function clear() {
    abortRef.current?.abort();
    setRows(null);
    setFailures([]);
    setPages([]);
    setUrl('');
    setRunning(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const shown = useMemo(() => (rows || []).filter((r) => r.kind === tab), [rows, tab]);
  const count = (k: string, p?: string) => (rows || []).filter((r) => r.kind === k && (!p || r.priority === p)).length;
  // Some accessibility issues (contrast, tap targets, alt text) come from the UI audit, so show the Accessibility tab whenever any exist.
  const hasA11y = !!ran.a11y || count('a11y') > 0;

  return (
    <div className="space-y-6">
      <Card>
        <PanelHeader
          icon={<ClipboardCheck className="h-5 w-5" />}
          title="Website Audit"
          description="Automatically audit a website for UI issues, functional defects and improvement suggestions."
        >
          {SHOW_CHECKLIST && (
            <Button variant="secondary" icon={<ListChecks className="h-4 w-4" />} onClick={() => setShowAll(true)}>
              View all checks
            </Button>
          )}
        </PanelHeader>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" onKeyDown={(e) => e.key === 'Enter' && findPages()} disabled={running} />
          <Button icon={<Search className="h-4 w-4" />} loading={finding} disabled={running} onClick={findPages}>
            Find Pages
          </Button>
          <Button variant="secondary" icon={<FileCheck className="h-4 w-4" />} disabled={running || finding} onClick={singlePage}>
            Test this page only
          </Button>
        </div>
        <PageSourcePicker source={source} onSource={setSource} limit={limit} onLimit={setLimit} disabled={running} />
        {error && (
          <div className="mt-3">
            <Alert tone="error">{error}</Alert>
          </div>
        )}

        {pages.length > 0 && (
          <div className="mt-5 space-y-5">
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <p className="mr-auto text-sm font-semibold text-slate-800">
                  Pages ({selected.size} of {pages.length} selected)
                </p>
                <Input className="w-48! py-1.5! text-xs" placeholder="Search pages…" value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} />
                <Button variant="secondary" className="px-3! py-1.5! text-xs" disabled={running} onClick={() => setSelected(new Set(pages.map((p) => p.url)))}>
                  Select all
                </Button>
                <Button variant="secondary" className="px-3! py-1.5! text-xs" disabled={running} onClick={() => setSelected(new Set())}>
                  Clear
                </Button>
                <Button
                  variant="secondary"
                  className="px-3! py-1.5! text-xs"
                  icon={<Download className="h-3.5 w-3.5" />}
                  onClick={async () => downloadBlob(await pagesExcelBlob(pages, selected, homepage), `pages-${new URL(homepage).hostname}.xlsx`)}
                >
                  Download list
                </Button>
              </div>
              <div className="grid max-h-64 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2">
                {pages.filter((p) => !pageFilter || (p.name + p.url).toLowerCase().includes(pageFilter.toLowerCase())).map((p) => (
                  <label key={p.url} className="flex items-center gap-2 truncate text-xs text-slate-700">
                    <input type="checkbox" checked={selected.has(p.url)} onChange={() => setSelected(toggle(selected, p.url))} disabled={running} />
                    <span className="font-medium">{p.name}</span>
                    <span className="truncate text-slate-400">{p.url}</span>
                  </label>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <Input className="py-1.5! text-xs" placeholder="Add a page URL from this website, e.g. https://example.com/contact" value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPage()} disabled={running} />
                <Button variant="secondary" className="px-3! py-1.5! text-xs" disabled={running || !extra.trim()} onClick={addPage}>
                  + Add page
                </Button>
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Devices</p>
              <div className="flex flex-wrap gap-2">
                {DEVICE_ORDER.map((d) => {
                  const Icon = DEVICE_ICON[d];
                  return (
                    <label key={d} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm', devices.has(d) ? 'border-sky-200 bg-sky-50/70 text-slate-800' : 'border-slate-200')}>
                      <input type="checkbox" checked={devices.has(d)} onChange={() => setDevices(toggle(devices, d))} disabled={running} />
                      <Icon className="h-4 w-4 text-sky-500" /> {AUDIT_DEVICES[d].label}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">What to audit</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {AUDITS.map((a) => (
                  <div key={a.key} className={cn('rounded-xl border-2 p-3 transition', options[a.key] ? a.on : 'border-slate-200')}>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-1" checked={options[a.key]} onChange={() => setOptions({ ...options, [a.key]: !options[a.key] })} disabled={running} />
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">{a.name}</span>
                        <span className="block text-xs text-slate-500">{a.desc}</span>
                      </span>
                    </label>
                    {SHOW_CHECKLIST && (
                      <button type="button" className={cn('mt-2 text-xs font-semibold', a.link)} onClick={() => setOpen(open === a.key ? null : a.key)}>
                        {open === a.key ? '▲ Hide checks' : '▼ View checks'}
                      </button>
                    )}
                    {SHOW_CHECKLIST && open === a.key && (
                      <div className="mt-2 max-h-72 overflow-y-auto">
                        <Checks audit={a.name as ChecklistGroup['audit']} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {SHOW_CHECKLIST && (
                <div className="mt-2">
                  <Legend />
                </div>
              )}
            </div>

            {options.functional && (
              <div className="rounded-xl border-2 border-indigo-100 bg-indigo-50/40 p-3">
                <p className="text-sm font-semibold text-slate-800">Form details</p>
                <div className="mt-2 flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="radio" checked={!manual} onChange={() => setManual(false)} disabled={running} /> Use dummy data
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" checked={manual} onChange={() => setManual(true)} disabled={running} /> Fill details manually
                  </label>
                </div>
                {manual && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {(['name', 'email', 'phone', 'message'] as const).map((k) => (
                      <Input key={k} placeholder={`${k[0].toUpperCase()}${k.slice(1)} (default: ${DUMMY_FORM[k]})`} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} disabled={running} />
                    ))}
                  </div>
                )}
                <div className="mt-3">
                  <Input placeholder="Staging URL (optional) – a copy of this page where CAPTCHA is off, so protected forms can be fully submitted" value={stagingUrl} onChange={(e) => setStagingUrl(e.target.value)} disabled={running} />
                  <p className="mt-1 text-[11px] text-slate-500">CAPTCHA-protected forms are never bypassed. To test their full submission, enter a staging URL where CAPTCHA is disabled.</p>
                </div>
                <p className="mt-2 text-xs text-amber-700">⚠ Forms are really submitted to test the success message – the website owner will receive these test entries. Pop-ups are closed automatically. Functional audit also runs non-intrusive security checks (HTTPS, headers, cookies, mixed content).</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={start} loading={running} disabled={!selected.size || !devices.size || !Object.values(options).some(Boolean)}>
                Start Audit
              </Button>
              {!running && selected.size > 0 && devices.size > 0 && (
                <span className="text-xs text-slate-500">Estimated time: {estimate(selected.size * devices.size + (options.functional ? selected.size : 0))}</span>
              )}
              {running && (
                <>
                  <span className="text-sm text-slate-600">
                    Auditing… {progress.done} of {progress.total} checks done (about 30–60 seconds each)
                  </span>
                  <Button variant="ghost" onClick={() => abortRef.current?.abort()}>
                    Cancel
                  </Button>
                </>
              )}
            </div>
            {running && (
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-gradient-to-r from-blue-600 to-indigo-600 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
              </div>
            )}
          </div>
        )}
      </Card>

      {history.length > 0 && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <History className="h-4 w-4 text-violet-500" /> Recent audits
              </h2>
              <p className="text-xs text-slate-500">Last {MAX_SAVED_AUDITS} audits saved in this browser only. Open one to see the results and download the reports again.</p>
            </div>
            <button
              type="button"
              className="text-xs font-semibold text-slate-500 hover:text-red-600"
              onClick={async () => {
                if (!confirm('Delete all saved audits from this browser?')) return;
                await clearAudits().catch(() => {});
                refreshHistory();
              }}
            >
              Clear all
            </button>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((a) => {
              const d = a.rows.filter((r) => r.kind === 'defect');
              const p1 = d.filter((r) => r.priority === 'P1').length;
              const active = openId === a.id && !!rows;
              return (
                <div
                  key={a.id}
                  className={cn(
                    'group flex flex-col rounded-2xl border p-5 transition',
                    active ? 'border-violet-300 bg-gradient-to-br from-violet-50 to-sky-50 shadow-md shadow-violet-100' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-lg hover:shadow-violet-100/60',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-violet-500 text-base font-bold uppercase text-white shadow-md shadow-violet-200">
                      {new URL(a.homepage).hostname.replace(/^www\./, '')[0]}
                    </span>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openSaved(a)} disabled={running}>
                      <p className="truncate text-base font-bold text-slate-900" title={a.homepage}>
                        {new URL(a.homepage).hostname.replace(/^www\./, '')}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                          {new Date(a.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <FileText className="h-3.5 w-3.5 text-slate-400" /> {a.pages.length} page(s)
                        </span>
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label="Delete saved audit"
                      className="text-slate-400 hover:text-red-600"
                      onClick={async () => {
                        await deleteAudit(a.id).catch(() => {});
                        refreshHistory();
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {/* One-line footer: counts on the left, open link on the right */}
                  <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11px] font-semibold">
                      {a.ran.defects && <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">{d.length} defects</span>}
                      {p1 > 0 && <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">{p1} P1</span>}
                      {a.ran.suggestions && <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700" title="Suggestions">{a.rows.filter((r) => r.kind === 'suggestion').length} sugg.</span>}
                      {a.ran.a11y && <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-700" title="Accessibility issues">{a.rows.filter((r) => r.kind === 'a11y').length} a11y</span>}
                      {a.speed && <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-indigo-700">speed</span>}
                    </div>
                    <button type="button" onClick={() => openSaved(a)} disabled={running} className="shrink-0 text-xs font-semibold text-violet-600 hover:text-violet-800">
                      {active ? 'Viewing ↓' : 'Open →'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {rows && (
        <Card className="scroll-mt-4" id="audit-results">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Audit Results</h2>
              <p className="text-xs text-slate-500">
                {[
                  ran.defects && `${count('defect')} defects (P1: ${count('defect', 'P1')}, P2: ${count('defect', 'P2')}, P3: ${count('defect', 'P3')})`,
                  ran.suggestions && `${count('suggestion')} suggestions`,
                  hasA11y && `${count('a11y')} accessibility issues`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {/* Toolbar: all actions on one line, same height. */}
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2">
            <button type="button" onClick={clear} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:shadow">
              <RotateCcw className="h-4 w-4 text-slate-500" /> New Audit
            </button>
            <label
              className={cn(
                'inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-semibold shadow-sm transition',
                includeSpeed ? 'border-sky-300 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:border-sky-200',
              )}
            >
              <input type="checkbox" className="accent-sky-600" checked={includeSpeed} onChange={() => setIncludeSpeed(!includeSpeed)} disabled={!!pptBusy} />
              <Gauge className="h-4 w-4 text-sky-600" /> Include Page Speed
            </label>
            {hasA11y && (
              <label
                className={cn(
                  'inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-semibold shadow-sm transition',
                  includeA11y ? 'border-sky-300 bg-sky-100 text-sky-800' : 'border-slate-200 bg-white text-slate-600 hover:border-sky-200',
                )}
              >
                <input type="checkbox" className="accent-sky-600" checked={includeA11y} onChange={() => setIncludeA11y(!includeA11y)} disabled={!!pptBusy} />
                <Accessibility className="h-4 w-4 text-sky-600" /> Accessibility in PPT
              </label>
            )}
            {pptBusy && (
              <span className="inline-flex h-10 items-center gap-2 px-2 text-xs font-medium text-sky-700">
                <Loader2 className="h-4 w-4 animate-spin" /> {pptBusy}
              </span>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              <button type="button" onClick={downloadPpt} disabled={!!pptBusy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-orange-400 to-pink-500 px-4 text-sm font-semibold text-white shadow-md shadow-orange-200 transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-50">
                <Presentation className="h-4 w-4" /> Download PPT
              </button>
              <button type="button" onClick={downloadExcel} disabled={!!pptBusy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 text-sm font-semibold text-white shadow-md shadow-emerald-200 transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-50">
                <FileSpreadsheet className="h-4 w-4" /> Download report
              </button>
            </div>
          </div>
          {failures.length > 0 && (
            <div className="mt-3">
              <Alert tone="warning">
                Some checks could not run: {failures.slice(0, 5).join(' · ')}
                {failures.length > 5 ? ` and ${failures.length - 5} more` : ''}
              </Alert>
            </div>
          )}
          <div className="mt-4 flex gap-2 border-b border-slate-200">
            {(['defect', 'suggestion', 'a11y'] as const).filter((k) => (k === 'defect' ? ran.defects : k === 'a11y' ? hasA11y : ran.suggestions)).map((k) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-semibold', tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500')}>
                {k === 'defect' ? `Functional & UI (${count('defect')})` : k === 'a11y' ? `Accessibility (${count('a11y')})` : `Suggestions (${count('suggestion')})`}
              </button>
            ))}
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-green-700 text-white">
                <tr>
                  {(tab === 'a11y' ? ['ID', 'Page URL', 'WCAG', 'Level', 'Issue', 'Standard (required)', 'Current implementation', 'How to improve', 'Evidence', 'Device', 'Priority'] : tab === 'defect' ? ['Defect ID', 'Page URL', 'Description', 'Evidence', 'Device', 'Browser', 'UI/Functional', 'Priority'] : ['Sr. No.', 'Page/Module', 'Suggestions', 'Screenshot', 'Priority']).map((h) => (
                    <th key={h} className="px-2 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-2 py-6 text-center text-slate-500">
                      Nothing found by the automated checks.
                    </td>
                  </tr>
                )}
                {shown.map((r) => {
                  const ev = (
                    <td className="px-2 py-2 align-top">
                      {r.shots.map((s) => (
                        <button key={s.device} type="button" className="block text-blue-600 underline" onClick={() => setView(s.data)}>
                          {AUDIT_DEVICES[s.device].label}- View screenshot
                        </button>
                      ))}
                    </td>
                  );
                  const pr = (
                    <td className="px-2 py-2 align-top">
                      <span className={cn('rounded px-2 py-0.5 font-bold', PRIORITY_CLS[r.priority])}>{r.priority}</span>
                    </td>
                  );
                  if (tab === 'a11y')
                    return (
                      <tr key={r.id} className="border-b border-slate-100">
                        <td className="px-2 py-2 align-top font-semibold">{r.id}</td>
                        <td className="max-w-[160px] break-all px-2 py-2 align-top text-slate-600">{r.pageUrl}</td>
                        <td className="px-2 py-2 align-top">{r.a11y?.criterion}</td>
                        <td className="px-2 py-2 align-top font-semibold">{r.a11y?.level}</td>
                        <td className="px-2 py-2 align-top text-slate-800">{r.module}</td>
                        <td className="px-2 py-2 align-top text-slate-600">{r.a11y?.standard}</td>
                        <td className="max-w-[220px] break-words px-2 py-2 align-top text-slate-600">{r.a11y?.current}</td>
                        <td className="max-w-[220px] break-words px-2 py-2 align-top text-slate-600">{r.a11y?.fix}</td>
                        {ev}
                        <td className="px-2 py-2 align-top">{deviceText(r)}</td>
                        {pr}
                      </tr>
                    );
                  return tab === 'defect' ? (
                    <tr key={r.id} className="border-b border-slate-100">
                      <td className="px-2 py-2 align-top font-semibold">{r.id}</td>
                      <td className="max-w-[180px] whitespace-pre-line break-all px-2 py-2 align-top text-slate-600">{r.pageUrl}</td>
                      <td className="px-2 py-2 align-top text-slate-800">{r.description}</td>
                      {ev}
                      <td className="px-2 py-2 align-top">{deviceText(r)}</td>
                      <td className="px-2 py-2 align-top">Chrome</td>
                      <td className="px-2 py-2 align-top">{r.type}</td>
                      {pr}
                    </tr>
                  ) : (
                    <tr key={r.id} className="border-b border-slate-100">
                      <td className="px-2 py-2 align-top font-semibold">{r.id}</td>
                      <td className="px-2 py-2 align-top">{r.module}</td>
                      <td className="px-2 py-2 align-top text-slate-800">
                        {r.description}
                        <span className="mt-1 block break-all text-slate-400">{r.pageUrl}</span>
                      </td>
                      {ev}
                      {pr}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {SHOW_CHECKLIST && showAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowAll(false)}>
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">What this audit covers</h3>
              <button type="button" aria-label="Close" onClick={() => setShowAll(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <div className="mt-3">
              <Input placeholder="Search checks…" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <div className="mt-2">
                <Legend />
              </div>
            </div>
            <div className="mt-3 overflow-y-auto">
              <Checks filter={filter} />
            </div>
          </div>
        </div>
      )}

      {view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4" onClick={() => setView(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/jpeg;base64,${view}`} alt="Issue screenshot" className="max-h-[90vh] max-w-full rounded-lg shadow-2xl" />
        </div>
      )}
    </div>
  );
}
