'use client';

import { useMemo, useRef, useState } from 'react';
import { Camera, Copy, FileSpreadsheet, LayoutList, Search, Square, X } from 'lucide-react';
import { Alert, Button, Card, Input, cn, downloadBlob } from './ui';
import { sectionsExcelBlob, urlsCsvBlob, urlsExcelBlob, type SfRow } from '@/lib/qa/sectionsReport';
import type { Fp, PageSection, ScanResult } from '@/lib/qa/sections';

type Phase = 'idle' | 'reading' | 'finding' | 'scanning' | 'done';
interface Target { label: string; fp?: Fp; phrase?: string }

const MATCH_LABEL = { exact: 'Exact copy', kind: 'Same kind', text: 'Text found' } as const;

async function api<T>(body: object): Promise<T> {
  const res = await fetch('/api/qa/sections', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Request failed.');
  return j as T;
}
const fixUrl = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);
const terms = (s: string) => s.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);

export default function SectionFinder() {
  const [url, setUrl] = useState('');
  const [how, setHow] = useState<'pick' | 'custom'>('pick');
  const [sections, setSections] = useState<PageSection[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [phrases, setPhrases] = useState('');
  const [where, setWhere] = useState<'headings' | 'anywhere'>('headings');
  const [method, setMethod] = useState<'sitemap' | 'links'>('sitemap');
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [only, setOnly] = useState<'both' | 'exact' | 'kind'>('both');
  const [shots, setShots] = useState(true);
  const [phase, setPhase] = useState<Phase>('idle');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [found, setFound] = useState(0);
  const [results, setResults] = useState<ScanResult[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [view, setView] = useState<'with' | 'without' | 'failed'>('with');
  const [shot, setShot] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [meta, setMeta] = useState({ method: '', filters: '' });
  const stop = useRef(false);
  const busy = phase === 'reading' || phase === 'finding' || phase === 'scanning';

  async function readSections() {
    if (!url.trim()) { setError('Enter a page URL.'); return; }
    setError(''); setSections(null); setPicked(new Set()); setPhase('reading');
    try {
      const r = await api<{ sections: PageSection[] }>({ action: 'sections', url: fixUrl(url) });
      setSections(r.sections);
      if (!r.sections.length) setError('No sections could be found on this page. Use “Custom search” instead.');
    } catch (e) {
      setError(`${(e as Error).message} You can use “Custom search” instead.`);
    }
    setPhase('idle');
  }

  /** Collects the site's pages: sitemap, or header/footer links + 2 levels of inner links. */
  async function findPages(site: string): Promise<{ urls: string[]; how: string }> {
    if (method === 'sitemap') {
      const r = await api<{ urls: string[] }>({ action: 'sitemap', url: site }).catch(() => ({ urls: [] as string[] }));
      if (r.urls.length) return { urls: r.urls, how: 'Sitemap' };
      setNote('No sitemap found — switching to header/footer + inner links (2 levels).');
    }
    const all = new Set<string>([site]);
    const add = (l: string[]) => l.filter((u) => !all.has(u) && all.add(u));
    let level = add((await api<{ links: string[] }>({ action: 'links', urls: [site], hf: true })).links);
    setFound(all.size);
    for (let depth = 1; depth <= 2 && level.length && !stop.current; depth++) {
      const next: string[] = [];
      for (let i = 0; i < level.length && !stop.current && all.size < 3000; i += 25) {
        const r = await api<{ links: string[] }>({ action: 'links', urls: level.slice(i, i + 25), hf: false }).catch(() => ({ links: [] as string[] }));
        next.push(...add(r.links));
        setFound(all.size);
      }
      level = next;
    }
    return { urls: [...all], how: method === 'sitemap' ? 'Header/footer + inner links, 2 levels (no sitemap found)' : 'Header/footer + inner links (2 levels)' };
  }

  async function start() {
    if (!url.trim()) { setError('Enter the URL.'); return; }
    const t: Target[] =
      how === 'pick'
        ? [...picked].sort((a, b) => a - b).map((i) => ({ label: sections![i].name, fp: sections![i].fp }))
        : phrases.split('\n').map((p) => p.trim()).filter(Boolean).slice(0, 5).map((p) => ({ label: `“${p}”`, phrase: p }));
    if (!t.length) { setError(how === 'pick' ? 'Select at least one section.' : 'Paste the section name or text to search for.'); return; }
    setError(''); setNote(''); setResults([]); setFound(0); setTargets(t); setView('with');
    stop.current = false;
    const site = new URL(fixUrl(url)).origin + '/';
    try {
      setPhase('finding');
      const { urls: all, how: m } = await findPages(site);
      const inc = terms(include), exc = terms(exclude);
      const urls = all.filter((u) => (!inc.length || inc.some((x) => u.toLowerCase().includes(x))) && !exc.some((x) => u.toLowerCase().includes(x)));
      setMeta({ method: m, filters: [inc.length && `Include: ${inc.join(', ')}`, exc.length && `Exclude: ${exc.join(', ')}`].filter(Boolean).join(' · ') });
      setFound(urls.length);
      if (!urls.length) throw new Error('No pages found to scan (check the URL filters).');
      setPhase('scanning');
      const size = shots ? 8 : 30;
      const body = { action: 'scan', targets: t, where, only: only === 'both' ? undefined : only, shots };
      for (let i = 0; i < urls.length && !stop.current; i += size) {
        const batch = urls.slice(i, i + size);
        const r = await api<{ results: ScanResult[] }>({ ...body, urls: batch }).catch(() => ({ results: batch.map((u) => ({ url: u, matches: [], error: 'Timed out' })) }));
        setResults((prev) => [...prev, ...r.results]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setPhase('done');
  }

  const withRows = useMemo<(SfRow & { shots: string[] })[]>(
    () =>
      results.filter((r) => r.matches.length).map((r) => ({
        url: r.url,
        sections: r.matches.map((m) => targets[m.t]?.label).join(', '),
        match: r.matches.map((m) => MATCH_LABEL[m.type]).join(', '),
        heading: r.matches.map((m) => m.heading).filter(Boolean).join(' | '),
        shot: r.matches.find((m) => m.shot)?.shot,
        shots: r.matches.map((m) => m.shot || ''),
      })),
    [results, targets],
  );
  const without = results.filter((r) => !r.matches.length && !r.error).map((r) => r.url);
  const failed = results.filter((r) => !r.matches.length && r.error).map((r) => r.url);
  const host = (() => { try { return new URL(fixUrl(url)).hostname; } catch { return 'site'; } })();

  async function download(kind: 'full' | 'xlsx' | 'csv') {
    const urls = withRows.map((r) => r.url);
    if (kind === 'csv') return downloadBlob(urlsCsvBlob(urls), `section-urls-${host}.csv`);
    if (kind === 'xlsx') return downloadBlob(await urlsExcelBlob(urls), `section-urls-${host}.xlsx`);
    downloadBlob(
      await sectionsExcelBlob(withRows, without, {
        source: how === 'pick' ? fixUrl(url) : 'Custom search', site: new URL(fixUrl(url)).origin, searched: targets.map((t) => t.label).join('; '),
        method: meta.method, filters: meta.filters, scanned: results.length, withCount: withRows.length, withoutCount: without.length, failed, date: new Date().toLocaleString(),
      }),
      `section-finder-${host}.xlsx`,
    );
  }

  const radio = (on: boolean) => cn('cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold', on ? 'border-indigo-400 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600');

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-800"><LayoutList className="h-4 w-4 text-indigo-500" /> Section Finder</h2>
        <p className="text-xs text-slate-500">Find every page of a website that has the same section (e.g. FAQ, YouTube video, testimonials, header or footer).</p>
      </div>

      <div className="flex gap-2">
        {(['pick', 'custom'] as const).map((h) => (
          <button key={h} type="button" className={radio(how === h)} onClick={() => setHow(h)} disabled={busy}>
            {h === 'pick' ? '1. Pick a section from a page' : 'Custom search (paste section name / text)'}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input placeholder={how === 'pick' ? 'Page URL that has the section, e.g. https://example.com/about/' : 'Website URL, e.g. https://example.com'} value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} />
        {how === 'pick' && <Button onClick={readSections} loading={phase === 'reading'} disabled={busy} icon={<Search className="h-4 w-4" />}>Find sections</Button>}
      </div>
      {phase === 'reading' && <p className="text-xs text-slate-500">Reading the page and its sections… (up to a minute)</p>}

      {how === 'pick' && sections && sections.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-600">Select the section(s) to find on other pages:</p>
          <div className="grid max-h-[420px] grid-cols-1 gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {sections.map((s, i) => (
              <label key={i} className={cn('cursor-pointer overflow-hidden rounded-lg border', picked.has(i) ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200')}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.shot ? <img src={s.shot} alt={s.name} className="h-28 w-full object-cover object-top" /> : <div className="flex h-28 items-center justify-center bg-slate-50 text-[11px] text-slate-400">No preview</div>}
                <div className="flex items-start gap-2 p-2 text-xs">
                  <input type="checkbox" checked={picked.has(i)} disabled={busy} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                  <span className="font-medium text-slate-700">{s.name}</span>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {how === 'custom' && (
        <div className="space-y-2">
          <textarea className="w-full rounded-lg border border-slate-300 p-2.5 text-sm" rows={3} placeholder={'Section name or text, one per line (up to 5), e.g.\nFrequently Asked Questions'} value={phrases} onChange={(e) => setPhrases(e.target.value)} disabled={busy} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            Look in:
            <button type="button" className={radio(where === 'headings')} onClick={() => setWhere('headings')}>Headings only</button>
            <button type="button" className={radio(where === 'anywhere')} onClick={() => setWhere('anywhere')}>Anywhere on the page</button>
          </div>
        </div>
      )}

      {(how === 'custom' || (sections && sections.length > 0)) && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <b>Find pages by:</b>
            <button type="button" className={radio(method === 'sitemap')} onClick={() => setMethod('sitemap')} disabled={busy}>Sitemap</button>
            <button type="button" className={radio(method === 'links')} onClick={() => setMethod('links')} disabled={busy}>Header/footer + inner links (2 levels)</button>
          </div>
          {how === 'pick' && (
            <div className="flex flex-wrap items-start gap-2">
              <b className="pt-1.5">Match type:</b>
              {(['both', 'exact', 'kind'] as const).map((o) => (
                <button key={o} type="button" className={cn(radio(only === o), 'max-w-[230px] text-left')} onClick={() => setOnly(o)} disabled={busy}>
                  {o === 'both' ? 'Both (default)' : o === 'exact' ? 'Same section only' : 'Same type of section only'}
                  <span className="mt-0.5 block text-[10px] font-normal leading-snug text-slate-500">
                    {o === 'both'
                      ? 'Finds exact copies and similar sections; each result is labelled.'
                      : o === 'exact'
                        ? 'Same design and same text, e.g. the same FAQ block repeated on other pages.'
                        : 'Same design, different text, e.g. an FAQ with other questions. The heading or 30%+ of the text must still match.'}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <Input placeholder="Only URLs containing (optional), e.g. /blog/, /programs/" value={include} onChange={(e) => setInclude(e.target.value)} disabled={busy} />
            <Input placeholder="Skip URLs containing (optional), e.g. /tag/, /author/, ?page=" value={exclude} onChange={(e) => setExclude(e.target.value)} disabled={busy} />
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={shots} onChange={(e) => setShots(e.target.checked)} disabled={busy} /> Take screenshots of matched sections (slower on big sites)</label>
          <div className="flex gap-2">
            <Button onClick={start} loading={phase === 'finding' || phase === 'scanning'} disabled={busy} icon={<Search className="h-4 w-4" />}>Start finding pages</Button>
            {(phase === 'finding' || phase === 'scanning') && <Button variant="danger" onClick={() => { stop.current = true; }} icon={<Square className="h-4 w-4" />}>Stop</Button>}
          </div>
        </div>
      )}

      {error && <Alert tone="error">{error}</Alert>}
      {note && <Alert tone="warning">{note}</Alert>}

      {phase === 'finding' && <p className="text-sm text-slate-600">Finding pages… <b>{found}</b> found so far</p>}
      {(phase === 'scanning' || phase === 'done') && found > 0 && (
        <div className="space-y-1">
          <p className="text-sm text-slate-700">Scanned <b>{results.length}</b> / {found} pages — <b className="text-green-700">{withRows.length}</b> have the section</p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-gradient-to-r from-sky-400 to-indigo-500" style={{ width: `${Math.round((results.length / found) * 100)}%` }} /></div>
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {([['with', `With section (${withRows.length})`], ['without', `Without (${without.length})`], ['failed', `Could not load (${failed.length})`]] as const).map(([k, l]) => (
              <button key={k} type="button" className={radio(view === k)} onClick={() => setView(k)}>{l}</button>
            ))}
            <div className="ml-auto flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => download('full')} icon={<FileSpreadsheet className="h-4 w-4" />}>Download report</Button>
              <Button variant="secondary" onClick={() => download('xlsx')} disabled={!withRows.length}>URLs only (Excel)</Button>
              <Button variant="secondary" onClick={() => download('csv')} disabled={!withRows.length}>CSV</Button>
              <Button variant="secondary" disabled={!withRows.length} icon={<Copy className="h-4 w-4" />}
                onClick={() => { navigator.clipboard.writeText(withRows.map((r) => r.url).join('\n')); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                {copied ? 'Copied!' : 'Copy URLs'}
              </Button>
            </div>
          </div>
          <div className="overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-indigo-50 text-indigo-900">
                <tr><th className="p-2">#</th><th className="p-2">Page URL</th>{view === 'with' && <><th className="p-2">Section(s) found</th><th className="p-2">Match</th><th className="p-2">Heading on page</th><th className="p-2">Screenshot</th></>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view === 'with'
                  ? withRows.map((r, i) => (
                      <tr key={r.url}>
                        <td className="p-2 text-slate-400">{i + 1}</td>
                        <td className="max-w-[320px] break-all p-2"><a href={r.url} target="_blank" rel="noreferrer" className="text-blue-600 underline">{r.url}</a></td>
                        <td className="p-2">{r.sections}</td>
                        <td className="p-2">{r.match}</td>
                        <td className="p-2 text-slate-500">{r.heading}</td>
                        <td className="p-2">
                          {r.shot && (
                            <button type="button" onClick={() => setShot(r.shot!)} className="relative h-12 w-24 overflow-hidden rounded border border-slate-200">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={r.shot} alt="Section screenshot" className="h-full w-full object-cover object-top" />
                              <Camera className="absolute bottom-0.5 right-0.5 h-3 w-3 text-white drop-shadow" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  : (view === 'without' ? without : failed).map((u, i) => (
                      <tr key={u}><td className="p-2 text-slate-400">{i + 1}</td><td className="break-all p-2"><a href={u} target="_blank" rel="noreferrer" className="text-blue-600 underline">{u}</a></td></tr>
                    ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {shot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4" onClick={() => setShot(null)}>
          <div className="relative max-h-full max-w-5xl overflow-auto rounded-xl bg-white p-2" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setShot(null)} className="absolute right-3 top-3 rounded-full bg-white/90 p-1 shadow"><X className="h-4 w-4" /></button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shot} alt="Matched section" className="h-auto w-full" />
          </div>
        </div>
      )}
    </Card>
  );
}
