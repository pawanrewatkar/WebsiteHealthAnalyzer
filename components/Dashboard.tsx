'use client';

import { useRef, useState } from 'react';
import { ClipboardCheck, FileSpreadsheet, Gauge, Globe, KeyRound, Link2, LogOut, Monitor, ShieldCheck, Smartphone, Wrench } from 'lucide-react';
import { runTests } from '@/lib/runner';
import type { PageInput, TestMode, TestRun } from '@/lib/types';
import { Alert, cn } from './ui';
import SingleTest from './SingleTest';
import BulkTest from './BulkTest';
import WebsiteTest from './WebsiteTest';
import Progress from './Progress';
import Results from './Results';
import QaTools from './QaTools';
import AuditTest from './AuditTest';
import SpeedHero from './SpeedHero';
import AuditHero from './AuditHero';

// Each mode has its own colour: [active card, icon (active), icon (idle)].
const MODES: { id: TestMode; title: string; desc: string; icon: typeof Link2; color: [string, string, string] }[] = [
  { id: 'single', title: 'Single URL Testing', desc: 'Test one page on Mobile and Desktop', icon: Link2, color: ['border-sky-300 bg-sky-50/70 ring-sky-100 shadow-sky-100', 'bg-gradient-to-br from-sky-300 to-blue-400 text-white', 'bg-sky-50 text-sky-500'] },
  { id: 'bulk', title: 'Bulk URL Testing', desc: 'Upload an Excel file of website URLs', icon: FileSpreadsheet, color: ['border-emerald-300 bg-emerald-50/70 ring-emerald-100 shadow-emerald-100', 'bg-gradient-to-br from-emerald-300 to-teal-400 text-white', 'bg-emerald-50 text-emerald-500'] },
  { id: 'website', title: 'Whole Website Testing', desc: 'Auto-discover and test important pages', icon: Globe, color: ['border-violet-300 bg-violet-50/70 ring-violet-100 shadow-violet-100', 'bg-gradient-to-br from-violet-300 to-fuchsia-400 text-white', 'bg-violet-50 text-violet-500'] },
];

export default function Dashboard({ hasApiKey }: { hasApiKey: boolean }) {
  const [section, setSection] = useState<'speed' | 'audit' | 'qa'>('speed');
  const [mode, setMode] = useState<TestMode>('single');
  const [run, setRun] = useState<TestRun | null>(null);
  const [running, setRunning] = useState(false);
  const [resetKey, setResetKey] = useState(0); // changing it remounts the panels with empty inputs
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const resultsRef = useRef<HTMLDivElement>(null);

  async function start(inputs: PageInput[], testMode: TestMode) {
    if (running || !inputs.length) return;
    const runId = ++runIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = new Date().toISOString();
    setRunning(true);
    setRun({ mode: testMode, startedAt, pages: [] });
    try {
      const pages = await runTests(inputs, {
        signal: controller.signal,
        onUpdate: (p) => runId === runIdRef.current && setRun((r) => (r ? { ...r, pages: p } : r)),
      });
      if (runId !== runIdRef.current) return; // page was refreshed while testing
      setRun({ mode: testMode, startedAt, finishedAt: new Date().toISOString(), cancelled: controller.signal.aborted, pages });
    } finally {
      if (runId === runIdRef.current) {
        setRunning(false);
        setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
      }
    }
  }

  /** Refresh Page: stop any running test, erase results and inputs, and show a fresh dashboard. */
  function refresh() {
    runIdRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setRun(null);
    setRunning(false);
    setResetKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const disabled = running || !hasApiKey;

  return (
    <div className="min-h-screen bg-white">
      <header className="relative overflow-hidden border-b border-indigo-100 bg-gradient-to-r from-sky-50 via-indigo-50 to-violet-100">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-pink-200/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 h-72 w-72 rounded-full bg-sky-200/40 blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          <form action="/api/auth/logout" method="post" className="absolute right-4 top-4 sm:right-6">
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white/80 px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-white hover:text-slate-900">
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          </form>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-violet-400 text-white shadow-md shadow-indigo-200">
              <Gauge className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-800 sm:text-2xl">Website Health Analyzer</h1>
              <p className="text-sm text-slate-500">Page speed, UI, functional testing and improvement suggestions for any website</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-white/80 px-3 py-1"><Smartphone className="h-3.5 w-3.5 text-sky-500" /> Mobile</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-white/80 px-3 py-1"><Monitor className="h-3.5 w-3.5 text-sky-500" /> Desktop</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-white/80 px-3 py-1"><ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Real Lighthouse data</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div className="inline-flex rounded-xl border border-indigo-100 bg-indigo-50/60 p-1" role="tablist" aria-label="Main sections">
          {([
            ['speed', 'Page Speed', Gauge],
            ['audit', 'Website Audit', ClipboardCheck],
            ['qa', 'QA Tools', Wrench],
          ] as const).map(([id, title, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              onClick={() => setSection(id)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition',
                section === id
                  ? id === 'speed'
                    ? 'bg-white text-sky-700 shadow-sm ring-1 ring-sky-200'
                    : 'bg-white text-violet-700 shadow-sm ring-1 ring-violet-200'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900',
              )}
            >
              <Icon className="h-4 w-4" /> {title}
            </button>
          ))}
        </div>

        <div hidden={section !== 'audit'} className="space-y-6">
          <AuditHero />
          <AuditTest />
        </div>

        <div hidden={section !== 'qa'} className="space-y-6">
          <QaTools />
        </div>

        <div hidden={section !== 'speed'} className="space-y-6">
        <SpeedHero />
        {!hasApiKey && (
          <Alert tone="warning">
            <div className="flex gap-3">
              <KeyRound className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Google PageSpeed API key is not configured</p>
                <p className="mt-1">
                  Open <code className="rounded bg-amber-100 px-1">.env.local</code> in the project folder, paste your key after{' '}
                  <code className="rounded bg-amber-100 px-1">GOOGLE_PAGESPEED_API_KEY=</code> and restart <code className="rounded bg-amber-100 px-1">npm run dev</code>.
                  On Vercel, add it under Project Settings → Environment Variables. Get a free key from{' '}
                  <a className="font-semibold underline" href="https://developers.google.com/speed/docs/insights/v5/get-started#APIKey" target="_blank" rel="noreferrer">
                    Google
                  </a>
                  . Page discovery still works without a key.
                </p>
              </div>
            </div>
          </Alert>
        )}

        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3" role="tablist" aria-label="Testing options">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                onClick={() => setMode(m.id)}
                className={cn(
                  'group flex items-start gap-3 rounded-2xl border p-4 text-left transition',
                  mode === m.id ? `${m.color[0]} shadow-md ring-2` : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:shadow-md',
                )}
              >
                <span
                  className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition', mode === m.id ? `${m.color[1]} shadow-md` : m.color[2])}
                >
                  <m.icon className="h-4.5 w-4.5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-900">{m.title}</span>
                  <span className="block text-xs text-slate-500">{m.desc}</span>
                </span>
              </button>
            ))}
          </div>

          {/* Panels stay mounted so their inputs survive switching tabs; Refresh Page remounts them via the key. */}
          <div hidden={mode !== 'single'}>
            <SingleTest key={`single-${resetKey}`} disabled={disabled} onStart={(p) => start(p, 'single')} />
          </div>
          <div hidden={mode !== 'bulk'}>
            <BulkTest key={`bulk-${resetKey}`} disabled={disabled} onStart={(p) => start(p, 'bulk')} />
          </div>
          <div hidden={mode !== 'website'}>
            <WebsiteTest key={`website-${resetKey}`} disabled={disabled} onStart={(p) => start(p, 'website')} />
          </div>
        </section>

        {running && run && <Progress pages={run.pages} onCancel={() => abortRef.current?.abort()} />}

        <div ref={resultsRef} className="scroll-mt-4">
          {!running && run && run.pages.length > 0 && <Results run={run} onRefresh={refresh} />}
        </div>
        </div>
      </main>

      <footer className="border-t border-indigo-100 bg-gradient-to-r from-blue-50 via-indigo-50 to-violet-50 py-6 text-center text-xs text-indigo-400">
        Website Health Analyzer · Page speed from Google PageSpeed Insights API v5 (Lighthouse) · Website Audit by automated Chrome checks
      </footer>
    </div>
  );
}
