'use client';

import { useMemo, useState } from 'react';
import { FileSpreadsheet, Globe, Link2, Loader2, Search } from 'lucide-react';
import { Alert, Button, Card, Input, cn, downloadBlob } from './ui';
import { classifyLink, type LinkCat } from '@/lib/qa/linkStatus';
import { linksExcelBlob, siteLinksExcelBlob, type PageLinks } from '@/lib/qa/linksReport';

interface LinkResult { href: string; text: string; status: number | null }
interface PageResult { name: string; url: string; links: LinkResult[]; total: number; error?: string }
type Filter = 'all' | 'ok' | 'broken' | 'blocked';
type Scope = 'page' | 'site';

const CAT: Record<LinkCat, { badge: string; row: string }> = {
  ok: { badge: 'bg-green-100 text-green-700', row: 'bg-green-50/30' },
  redirect: { badge: 'bg-amber-100 text-amber-700', row: '' },
  broken: { badge: 'bg-red-100 text-red-700', row: 'bg-red-50/40' },
  blocked: { badge: 'bg-orange-100 text-orange-700', row: 'bg-orange-50/20' },
  unreachable: { badge: 'bg-slate-100 text-slate-600', row: '' },
};
const RANK: Record<LinkCat, number> = { broken: 0, blocked: 1, unreachable: 2, redirect: 3, ok: 4 };
const inFilter = (f: Filter, c: LinkCat) =>
  f === 'all' ? true : f === 'ok' ? c === 'ok' || c === 'redirect' : f === 'broken' ? c === 'broken' : c === 'blocked' || c === 'unreachable';

function countOf(links: LinkResult[]) {
  const c = { ok: 0, broken: 0, blocked: 0 };
  for (const l of links) {
    const cat = classifyLink(l.status);
    if (cat === 'ok' || cat === 'redirect') c.ok++;
    else if (cat === 'broken') c.broken++;
    else c.blocked++;
  }
  return c;
}
const sortLinks = (links: LinkResult[]) => [...links].sort((a, b) => RANK[classifyLink(a.status)] - RANK[classifyLink(b.status)]);

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  const worker = async () => { while (i < items.length) { const idx = i++; await fn(items[idx]); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

function LinkRows({ links, filter }: { links: LinkResult[]; filter: Filter }) {
  const shown = sortLinks(links).filter((l) => inFilter(filter, classifyLink(l.status)));
  if (!shown.length) return <tr><td colSpan={3} className="px-3 py-4 text-center text-slate-400">No links in this tab.</td></tr>;
  return (
    <>
      {shown.map((l, i) => {
        const c = classifyLink(l.status);
        return (
          <tr key={i} className={cn('border-b border-slate-100', CAT[c].row)}>
            <td className="px-3 py-2 align-top"><span className={cn('rounded px-2 py-0.5 font-bold', CAT[c].badge)}>{l.status == null ? 'Unreachable' : l.status}</span></td>
            <td className="max-w-[200px] break-words px-3 py-2 align-top text-slate-700">{l.text || <span className="text-slate-400">(no text)</span>}</td>
            <td className="max-w-[320px] break-all px-3 py-2 align-top"><a href={l.href} target="_blank" rel="noreferrer" className="text-blue-600 underline">{l.href}</a></td>
          </tr>
        );
      })}
    </>
  );
}

const TableHead = () => (
  <thead className="bg-slate-100 text-slate-600"><tr>
    <th className="px-3 py-2 font-semibold">Status</th><th className="px-3 py-2 font-semibold">Link text</th><th className="px-3 py-2 font-semibold">URL</th>
  </tr></thead>
);

export default function LinkChecker() {
  const [url, setUrl] = useState('');
  const [scope, setScope] = useState<Scope>('page');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [data, setData] = useState<{ links: LinkResult[]; total: number } | null>(null);
  const [site, setSite] = useState<{ homepage: string; pages: PageResult[] } | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  async function run() {
    if (!url.trim()) return;
    setBusy(true); setError(''); setData(null); setSite(null); setFilter('all'); setProgress('');
    try {
      if (scope === 'page') {
        const res = await fetch('/api/qa/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
        const j = await res.json();
        if (!res.ok) setError(j.error || 'Something went wrong.');
        else setData(j);
      } else {
        setProgress('Finding pages…');
        const dres = await fetch('/api/discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, source: 'main', limit: 500 }) }); // whole website = every page found (500 is the discovery maximum)
        const dj = await dres.json();
        if (!dres.ok) { setError(dj.error || 'Could not find the website pages.'); return; }
        const pages: { url: string; name: string }[] = (dj.pages || []).map((p: { url: string; name: string }) => ({ url: p.url, name: p.name }));
        if (!pages.length) { setError('No pages were found on this website.'); return; }
        const results: PageResult[] = [];
        let done = 0;
        await pool(pages, 3, async (p) => {
          try {
            const res = await fetch('/api/qa/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: p.url }) });
            const j = await res.json();
            if (res.ok) results.push({ name: p.name, url: p.url, links: j.links, total: j.total });
            else results.push({ name: p.name, url: p.url, links: [], total: 0, error: j.error || 'Failed' });
          } catch {
            results.push({ name: p.name, url: p.url, links: [], total: 0, error: 'Request failed' });
          }
          done++; setProgress(`Checked ${done} of ${pages.length} pages…`);
        });
        results.sort((a, b) => countOf(b.links).broken - countOf(a.links).broken);
        setSite({ homepage: dj.homepage || url, pages: results });
      }
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false); setProgress('');
    }
  }

  // ---- page-mode derived ----
  const counts = useMemo(() => countOf(data?.links ?? []), [data]);
  const shownPage = useMemo(() => (data ? sortLinks(data.links).filter((l) => inFilter(filter, classifyLink(l.status))) : []), [data, filter]);

  // ---- site-mode derived ----
  const siteCounts = useMemo(() => {
    const c = { ok: 0, broken: 0, blocked: 0, total: 0 };
    for (const p of site?.pages ?? []) { const x = countOf(p.links); c.ok += x.ok; c.broken += x.broken; c.blocked += x.blocked; c.total += p.links.length; }
    return c;
  }, [site]);

  const active = data ? counts : site ? siteCounts : { ok: 0, broken: 0, blocked: 0 };
  const totalFound = data?.total ?? siteCounts.total;

  // How many links the current view/tab would export (hide the button when there's nothing to download).
  const downloadCount = data
    ? shownPage.length
    : site
      ? site.pages.reduce((n, p) => n + p.links.filter((l) => inFilter(filter, classifyLink(l.status))).length, 0)
      : 0;

  async function download() {
    const host = (() => { try { return new URL(url).hostname; } catch { return 'links'; } })();
    if (data) {
      if (!shownPage.length) return;
      const label = filter === 'all' ? 'All links' : filter === 'ok' ? 'OK links' : filter === 'broken' ? 'Broken links' : 'Could not verify';
      downloadBlob(await linksExcelBlob(shownPage, url, label), `link-report-${host}.xlsx`);
    } else if (site) {
      const pages: PageLinks[] = site.pages.map((p) => ({ name: p.name, url: p.url, links: p.links.filter((l) => inFilter(filter, classifyLink(l.status))) }));
      downloadBlob(await siteLinksExcelBlob(pages, site.homepage), `link-report-${host}-site.xlsx`);
    }
  }

  const TABS: { id: Filter; label: string; activeCls: string }[] = [
    { id: 'all', label: `${totalFound} links found`, activeCls: 'bg-slate-700 text-white' },
    { id: 'ok', label: `${active.ok} OK`, activeCls: 'bg-green-600 text-white' },
    { id: 'broken', label: `${active.broken} broken`, activeCls: 'bg-red-600 text-white' },
    { id: 'blocked', label: `${active.blocked} could not verify`, activeCls: 'bg-orange-500 text-white' },
  ];
  const idle: Record<Filter, string> = { all: 'bg-slate-100 text-slate-600', ok: 'bg-green-100 text-green-700', broken: 'bg-red-100 text-red-700', blocked: 'bg-orange-100 text-orange-700' };

  return (
    <Card>
      <div className="flex items-center gap-2">
        <Link2 className="h-5 w-5 text-violet-600" />
        <h2 className="text-lg font-bold text-slate-900">Link Checker</h2>
      </div>
      <p className="mt-1 text-sm text-slate-500">Enter a page URL to check every link and its HTTP status code.</p>

      {/* Scope */}
      <div className="mt-3 inline-flex rounded-xl border border-violet-100 bg-violet-50/50 p-1">
        {([['page', 'This page only'], ['site', 'Whole website']] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setScope(id)}
            className={cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition', scope === id ? 'bg-white text-violet-700 shadow-sm ring-1 ring-violet-200' : 'text-slate-600 hover:bg-white')}>
            {id === 'site' ? <Globe className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />} {label}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-slate-400">{scope === 'page' ? 'Checks only the links found on the URL you enter.' : 'Finds all pages of the website and checks the links on each, grouped page-by-page. Large sites can take several minutes.'}</p>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()} placeholder="https://example.com" className="flex-1" />
        <Button onClick={run} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {busy ? (progress || 'Checking…') : 'Check Links'}
        </Button>
      </div>

      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}

      {(data || site) && (
        <div className="mt-5">
          <div className="flex flex-wrap items-center gap-2">
            {TABS.map((t) => (
              <button key={t.id} type="button" onClick={() => setFilter(t.id)}
                className={cn('rounded-full px-3 py-1 text-xs font-semibold transition', filter === t.id ? t.activeCls : idle[t.id])}>
                {t.label}
              </button>
            ))}
            {downloadCount > 0 && (
              <button type="button" onClick={download}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow">
                <FileSpreadsheet className="h-3.5 w-3.5" /> Download report
              </button>
            )}
          </div>

          {active.blocked > 0 && (
            <p className="mt-2 text-[11px] text-slate-400">“Could not verify” = the site refused our automated request (common for Facebook, LinkedIn, Instagram and sites with bot protection). These usually work in a real browser — open them to confirm.</p>
          )}

          {/* Page mode table */}
          {data && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <TableHead />
                <tbody>{shownPage.length === 0 ? <tr><td colSpan={3} className="px-3 py-6 text-center text-slate-400">No links in this tab.</td></tr> : <LinkRows links={data.links} filter={filter} />}</tbody>
              </table>
              {data.total > data.links.length && <p className="mt-2 text-xs text-slate-400">Showing the first {data.links.length} of {data.total} links.</p>}
            </div>
          )}

          {site && <p className="mt-2 text-xs text-slate-500">Checked <b>{site.pages.length}</b> page{site.pages.length === 1 ? '' : 's'} across the website.</p>}

          {/* Site mode: per-page sections */}
          {site && (
            <div className="mt-4 space-y-4">
              {site.pages.map((p) => {
                const pc = countOf(p.links);
                const visible = p.links.filter((l) => inFilter(filter, classifyLink(l.status)));
                if (filter !== 'all' && !visible.length && !p.error) return null;
                return (
                  <div key={p.url} className="rounded-xl border border-slate-200">
                    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-2">
                      <span className="text-sm font-bold text-slate-800">{p.name}</span>
                      <a href={p.url} target="_blank" rel="noreferrer" className="max-w-[320px] truncate text-[11px] text-blue-600 underline">{p.url}</a>
                      <span className="ml-auto flex gap-1.5 text-[11px] font-semibold">
                        <span className="rounded bg-green-100 px-2 py-0.5 text-green-700">{pc.ok} OK</span>
                        <span className="rounded bg-red-100 px-2 py-0.5 text-red-700">{pc.broken} broken</span>
                        {pc.blocked > 0 && <span className="rounded bg-orange-100 px-2 py-0.5 text-orange-700">{pc.blocked} ?</span>}
                      </span>
                    </div>
                    {p.error ? (
                      <p className="px-3 py-3 text-xs text-slate-400">Could not check this page: {p.error}</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] text-left text-xs"><TableHead /><tbody><LinkRows links={p.links} filter={filter} /></tbody></table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
